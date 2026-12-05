"""WebSocket API for HA Sentence Manager.

Exposes five commands consumed by the bundled Lovelace card. The read
command (``list``) follows the entry options, and four commands are admin-only
(``create``/``update``/``delete``/``reload``):

* ``ha_sentence_manager/list``    – list every persisted sentence (optional language filter)
* ``ha_sentence_manager/create``  – add a new sentence for a (language, intent) pair
* ``ha_sentence_manager/update``  – patch sentences / slots / response on an existing entry
* ``ha_sentence_manager/delete``  – remove an entry (and its file if it ends up empty)
* ``ha_sentence_manager/reload``  – ask the conversation integration to reload sentences

The storage helper (``SentenceStorage``) is looked up from
``hass.data[DOMAIN]["storage"]`` on each call, which keeps these handlers
stateless and safe to register at integration setup.
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING, Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant

from .const import DOMAIN
from .storage import InvalidSentenceError, SentenceConflictError, SentenceStorage

if TYPE_CHECKING:
    from homeassistant.config_entries import ConfigEntry

_LOGGER = logging.getLogger(__name__)


CONF_ALLOW_HOUSEHOLD_READ = "allow_household_read"
CONF_HOUSEHOLD_READ_USERS = "household_read_users"


def all_household_can_read(entry: ConfigEntry) -> bool:
    """Return whether all household accounts can read sentence data."""
    return entry.options.get(CONF_ALLOW_HOUSEHOLD_READ, True) is True


def _storage(hass: HomeAssistant) -> SentenceStorage:
    """Return the storage instance registered by ``async_setup_entry``."""
    return hass.data[DOMAIN]["storage"]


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
    connection.send_error(msg_id, "invalid_payload", str(err))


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
        break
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
    try:
        items = await _storage(hass).list_all(msg.get("language"))
    except Exception as err:  # noqa: BLE001 — surface as a WS error
        await _async_require_read(hass, connection)
        _LOGGER.exception("list failed: %s", err)
        connection.send_error(msg["id"], "list_failed", str(err))
        return
    await _async_require_read(hass, connection)
    connection.send_result(msg["id"], items)


# Field rules shared by the card's WebSocket command and the create service.
SENTENCE_CREATE_FIELDS: dict[Any, Any] = {
    vol.Required("intent"): str,
    vol.Required("sentences"): [str],
    vol.Required("language"): str,
    vol.Optional("slots", default=dict): {str: str},
    vol.Optional("response", default=""): str,
}


@websocket_api.websocket_command(
    {
        vol.Required("type"): "ha_sentence_manager/create",
        **SENTENCE_CREATE_FIELDS,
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
    payload = {
        "language": msg["language"],
        "intent": msg["intent"],
        "sentences": msg["sentences"],
        "slots": msg.get("slots") or {},
        "response": msg.get("response") or "",
    }
    try:
        sentence_id = await _storage(hass).create(
            payload, context=connection.context(msg)
        )
    except ValueError as err:
        _send_invalid(connection, msg["id"], err)
        return
    except Exception as err:  # noqa: BLE001
        _LOGGER.exception("create failed: %s", err)
        connection.send_error(msg["id"], "create_failed", str(err))
        return
    connection.send_result(msg["id"], {"id": sentence_id})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "ha_sentence_manager/update",
        vol.Required("sentence_id"): str,
        vol.Required("patch"): dict,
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
    try:
        ok = await _storage(hass).update(
            msg["sentence_id"],
            msg["patch"],
            msg["revision"],
            context=connection.context(msg),
        )
    except SentenceConflictError as err:
        connection.send_error(msg["id"], "conflict", str(err))
        return
    except InvalidSentenceError as err:
        _send_invalid(connection, msg["id"], err)
        return
    except Exception as err:  # noqa: BLE001
        _LOGGER.exception("update failed: %s", err)
        connection.send_error(msg["id"], "update_failed", str(err))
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
    """Delete an entry; the file is removed when it ends up empty."""
    try:
        ok = await _storage(hass).delete(
            msg["sentence_id"], msg["revision"], context=connection.context(msg)
        )
    except SentenceConflictError as err:
        connection.send_error(msg["id"], "conflict", str(err))
        return
    except Exception as err:  # noqa: BLE001
        _LOGGER.exception("delete failed: %s", err)
        connection.send_error(msg["id"], "delete_failed", str(err))
        return
    connection.send_result(msg["id"], {"ok": ok})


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
        _LOGGER.exception("reload failed: %s", err)
        connection.send_error(msg["id"], "reload_failed", str(err))
        return
    connection.send_result(msg["id"], {"ok": True})


def async_register_commands(hass: HomeAssistant) -> None:
    """Register every websocket command exported by this module."""
    for handler in (_ws_list, _ws_create, _ws_update, _ws_delete, _ws_reload):
        websocket_api.async_register_command(hass, handler)
