"""WebSocket API for HA Sentence Manager.

Exposes five commands consumed by the bundled Lovelace card. The read
command (``list``) follows the entry options, and four commands are admin-only
(``create``/``update``/``delete``/``reload``):

* ``ha_sentence_manager/list``    – list every persisted sentence (optional language filter)
* ``ha_sentence_manager/create``  – add a new sentence for a (language, intent) pair
* ``ha_sentence_manager/update``  – patch sentences / slots / response on an existing entry
* ``ha_sentence_manager/delete``  – remove an entry (and its file if nothing else is in it)
* ``ha_sentence_manager/reload``  – ask the conversation integration to reload sentences

The storage helper (``SentenceStorage``) is looked up from
``hass.data[DOMAIN]["storage"]`` on each call, which keeps these handlers
stateless and safe to register at integration setup.
"""

from __future__ import annotations

from functools import partial
import json
import logging
from typing import TYPE_CHECKING, Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant

from .const import DOMAIN
from .storage import (
    InvalidEntryError,
    InvalidSentenceError,
    SentenceConflictError,
    SentenceFileError,
    SentenceFolderError,
    SentenceStorage,
    error_place,
    plain_slot_value,
)

if TYPE_CHECKING:
    from homeassistant.config_entries import ConfigEntry

_LOGGER = logging.getLogger(__name__)


CONF_ALLOW_HOUSEHOLD_READ = "allow_household_read"
CONF_HOUSEHOLD_READ_USERS = "household_read_users"


def all_household_can_read(entry: ConfigEntry) -> bool:
    """Return whether all household accounts can read sentence data."""
    return entry.options.get(CONF_ALLOW_HOUSEHOLD_READ, True) is True


def _storage(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg_id: int
) -> SentenceStorage | None:
    """Return the loaded entry's storage, or report ``not_loaded``.

    The commands stay registered after the entry is unloaded.
    """
    storage = hass.data.get(DOMAIN, {}).get("storage")
    if storage is None:
        connection.send_error(
            msg_id,
            "not_loaded",
            "Sentence Manager is not loaded. Add it or enable it under Settings"
            " → Devices & services, or reload it there, and try again.",
            translation_key="not_loaded",
            translation_domain=DOMAIN,
        )
    return storage


def _send_failed(
    connection: websocket_api.ActiveConnection, msg_id: int, action: str, err: Exception
) -> None:
    """Report an unexpected error without its text, which may quote sentences."""
    _LOGGER.error("%s failed: %s", action, error_place(err))
    connection.send_error(
        msg_id,
        f"{action}_failed",
        f"The {action} request failed ({type(err).__name__}). See the Home Assistant log.",
    )


def _send_storage_error(
    connection: websocket_api.ActiveConnection, msg_id: int, action: str, err: Exception
) -> None:
    """Report why a change was refused; nothing was saved in any of these cases."""
    if isinstance(err, SentenceConflictError):
        connection.send_error(
            msg_id,
            "conflict",
            "The sentence file changed since it was read. List the sentences again and retry.",
        )
        return
    if isinstance(err, SentenceFileError):
        connection.send_error(
            msg_id,
            "file_unreadable",
            f"Home Assistant cannot read {err.placeholders['file']}, so nothing was changed.",
            translation_key=err.translation_key,
            translation_domain=DOMAIN,
            translation_placeholders=err.placeholders,
        )
        return
    if isinstance(err, ValueError) and not isinstance(err, SentenceFolderError):
        _send_invalid(connection, msg_id, err)
        return
    _send_failed(connection, msg_id, action, err)


def _send_invalid(
    connection: websocket_api.ActiveConnection, msg_id: int, err: ValueError
) -> None:
    """Report a rejected row; template errors carry a translation key."""
    if isinstance(err, InvalidSentenceError):
        connection.send_error(
            msg_id,
            "invalid_payload",
            str(err),
            translation_key=err.translation_key,
            translation_domain=DOMAIN,
            translation_placeholders=err.placeholders,
        )
        return
    # Only the integration's own errors have a text that never quotes the entry.
    reason = str(err) if isinstance(err, InvalidEntryError) else "the entry is not valid"
    connection.send_error(msg_id, "invalid_payload", reason)


async def _async_require_read(
    hass: HomeAssistant, connection: websocket_api.ActiveConnection
) -> None:
    """Check current HA identity and config-entry options before exposing data."""
    from homeassistant.config_entries import ConfigEntryState
    from homeassistant.exceptions import Unauthorized

    if connection.user is None:
        raise Unauthorized
    user = await hass.auth.async_get_user(connection.user.id)
    if user is None or not user.is_active:
        raise Unauthorized

    for entry in hass.config_entries.async_entries(
        DOMAIN, include_ignore=False, include_disabled=False
    ):
        if entry.state is not ConfigEntryState.LOADED:
            continue
        if (
            user.is_admin
            or all_household_can_read(entry)
            or user.id in entry.options.get(CONF_HOUSEHOLD_READ_USERS, [])
        ):
            return
        raise Unauthorized
    # No loaded entry, so no read policy and no storage: only an administrator
    # goes on, to be told that the integration is not loaded.
    if not user.is_admin:
        raise Unauthorized


@websocket_api.websocket_command(
    {
        vol.Required("type"): "ha_sentence_manager/list",
        vol.Optional("language"): str,
    }
)
@websocket_api.async_response
async def _ws_list(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Return every persisted sentence, optionally filtered by language."""
    await _async_require_read(hass, connection)
    if (storage := _storage(hass, connection, msg["id"])) is None:
        return
    try:
        items = await storage.list_all(msg.get("language"))
    except Exception as err:  # noqa: BLE001 — surface as a WS error
        await _async_require_read(hass, connection)
        _send_failed(connection, msg["id"], "list", err)
        return
    await _async_require_read(hass, connection)
    connection.send_result(msg["id"], items)


# Upper bounds for one sentence entry. Far above what the card or Home
# Assistant's own intents use (at most a few dozen sentences of a few hundred
# characters per entry, one or two slots); they only stop payloads that would
# write an oversized YAML file into custom_sentences/.
MAX_SENTENCES = 1000
MAX_SENTENCE_LENGTH = 2000
MAX_SLOTS = 100
MAX_SLOT_NAME_LENGTH = 255
MAX_SLOT_VALUE_LENGTH = 2000
MAX_RESPONSE_LENGTH = 10000

SENTENCES_FIELD = vol.All(
    [vol.All(str, vol.Length(
        max=MAX_SENTENCE_LENGTH,
        msg=f"a sentence can be at most {MAX_SENTENCE_LENGTH} characters long",
    ))],
    vol.Length(max=MAX_SENTENCES, msg=f"at most {MAX_SENTENCES} sentences per entry"),
)


def _slot_value(value: Any, *, from_card: bool = False) -> Any:
    """Accept text, or the JSON values a hand-edited file may hold, within one limit."""
    if not isinstance(value, (str, bool, int, float, list, tuple, dict, type(None))):
        raise vol.Invalid("expected str")
    try:
        plain = plain_slot_value(value, from_card=from_card)
    except ValueError as err:
        raise vol.Invalid(str(err)) from err
    size = len(plain) if isinstance(plain, str) else len(json.dumps(plain, ensure_ascii=False))
    if size > MAX_SLOT_VALUE_LENGTH:
        raise vol.LengthInvalid(
            f"a slot value can be at most {MAX_SLOT_VALUE_LENGTH} characters long"
        )
    return plain


def _slots_field(slot_value: Any) -> Any:
    return vol.All(
        {
            vol.All(str, vol.Length(
                max=MAX_SLOT_NAME_LENGTH,
                msg=f"a slot name can be at most {MAX_SLOT_NAME_LENGTH} characters long",
            )): slot_value,
        },
        vol.Length(max=MAX_SLOTS, msg=f"at most {MAX_SLOTS} slots per entry"),
    )


SLOTS_FIELD = _slots_field(_slot_value)
# A browser writes a large float such as 1e16 as a whole number.
CARD_SLOTS_FIELD = _slots_field(partial(_slot_value, from_card=True))
RESPONSE_FIELD = vol.All(str, vol.Length(
    max=MAX_RESPONSE_LENGTH,
    msg=f"a response can be at most {MAX_RESPONSE_LENGTH} characters long",
))

# Field rules shared by the card's WebSocket command and the create service.
SENTENCE_CREATE_FIELDS: dict[Any, Any] = {
    vol.Required("intent"): str,
    vol.Required("sentences"): SENTENCES_FIELD,
    vol.Required("language"): str,
    vol.Optional("slots", default=dict): SLOTS_FIELD,
    vol.Optional("response", default=""): RESPONSE_FIELD,
}



def _none_or(field: Any) -> Any:
    """Allow None (storage clears the value) and keep the field's own error text."""
    schema = vol.Schema(field)

    def validate(value: Any) -> Any:
        return None if value is None else schema(value)

    return validate


# The card's update patch: the same bounds; storage ignores other keys and
# treats an empty slots/response value as "clear".
SENTENCE_PATCH = vol.Schema(
    {
        vol.Optional("sentences"): SENTENCES_FIELD,
        vol.Optional("slots"): _none_or(CARD_SLOTS_FIELD),
        vol.Optional("response"): _none_or(RESPONSE_FIELD),
    },
    extra=vol.ALLOW_EXTRA,
)


_CREATE_SCHEMA = vol.Schema(
    {
        **SENTENCE_CREATE_FIELDS,
        vol.Optional("slots", default=dict): CARD_SLOTS_FIELD,
        vol.Optional("undo_of"): str,
    }
)


def _checked(
    connection: websocket_api.ActiveConnection, msg_id: int, schema: vol.Schema, data: Any
) -> Any:
    """Return the checked data, or report ``invalid_format`` and return ``None``.

    Home Assistant logs the value its own command schema refuses, which here
    would be a sentence, so the commands leave these fields to this check.
    """
    try:
        return schema(data)
    except vol.Invalid as err:
        # The rule and the field; the full path would name a slot of the entry.
        field = f" in {err.path[0]}" if err.path and err.path[0] in SENTENCE_CREATE_FIELDS else ""
        connection.send_error(msg_id, websocket_api.ERR_INVALID_FORMAT, f"{err.msg}{field}")
        return None


@websocket_api.websocket_command(
    {
        vol.Required("type"): "ha_sentence_manager/create",
        **dict.fromkeys(SENTENCE_CREATE_FIELDS, object),
        # Undo in the card: the ID of the entry that was deleted.
        vol.Optional("undo_of"): object,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_create(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Create a new sentence entry and return its generated id."""
    payload = _checked(
        connection, msg["id"], _CREATE_SCHEMA,
        {key: value for key, value in msg.items() if key not in ("id", "type")},
    )
    if payload is None:
        return
    if (storage := _storage(hass, connection, msg["id"])) is None:
        return
    restored = "undo_of" in payload and storage.can_restore(
        payload["undo_of"], payload["language"], payload["intent"]
    )
    try:
        sentence_id = await storage.create(
            payload, context=connection.context(msg)
        )
    except Exception as err:  # noqa: BLE001
        _send_storage_error(connection, msg["id"], "create", err)
        return
    result: dict[str, Any] = {"id": sentence_id}
    if "undo_of" in payload:
        # False: only the fields sent by the card were saved.
        result["restored"] = restored
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "ha_sentence_manager/update",
        vol.Required("sentence_id"): str,
        vol.Required("patch"): object,
        vol.Required("revision"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_update(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Patch sentences / slots / response on an existing entry."""
    patch = _checked(connection, msg["id"], SENTENCE_PATCH, msg["patch"])
    if patch is None:
        return
    if (storage := _storage(hass, connection, msg["id"])) is None:
        return
    try:
        ok = await storage.update(
            msg["sentence_id"],
            patch,
            msg["revision"],
            context=connection.context(msg),
            keep_slot_types=True,
        )
    except Exception as err:  # noqa: BLE001
        _send_storage_error(connection, msg["id"], "update", err)
        return
    connection.send_result(msg["id"], {"ok": ok})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "ha_sentence_manager/delete",
        vol.Required("sentence_id"): str,
        vol.Required("revision"): str,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_delete(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Delete an entry; the file is removed when nothing else is in it."""
    if (storage := _storage(hass, connection, msg["id"])) is None:
        return
    try:
        ok = await storage.delete(
            msg["sentence_id"], msg["revision"], context=connection.context(msg)
        )
    except Exception as err:  # noqa: BLE001
        _send_storage_error(connection, msg["id"], "delete", err)
        return
    # ``undo``: create takes the ID as ``undo_of`` and restores the whole entry.
    connection.send_result(msg["id"], {"ok": ok, "undo": True} if ok else {"ok": ok})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "ha_sentence_manager/reload",
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def _ws_reload(
    hass: HomeAssistant,
    connection: websocket_api.ActiveConnection,
    msg: dict[str, Any],
) -> None:
    """Tell the ``conversation`` integration to reload sentence files."""
    try:
        await hass.services.async_call(
            "conversation", "reload", {}, blocking=True
        )
    except Exception as err:  # noqa: BLE001
        _send_failed(connection, msg["id"], "reload", err)
        return
    connection.send_result(msg["id"], {"ok": True})


def async_register_commands(hass: HomeAssistant) -> None:
    """Register every websocket command exported by this module."""
    for handler in (_ws_list, _ws_create, _ws_update, _ws_delete, _ws_reload):
        websocket_api.async_register_command(hass, handler)
