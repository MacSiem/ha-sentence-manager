"""Administrator-only Home Assistant services for managed sentences.

The services call the same :class:`SentenceStorage` methods, with the same
field rules, as the card's WebSocket commands. Every successful change fires
``ha_sentence_manager_changed`` (see :mod:`const`) and, unless ``reload`` is
false, asks the conversation integration to reload the sentence files.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
import logging
from typing import Any

import voluptuous as vol

from homeassistant.auth.models import User
from homeassistant.core import (
    HomeAssistant,
    ServiceCall,
    ServiceResponse,
    SupportsResponse,
)
from homeassistant.exceptions import (
    HomeAssistantError,
    ServiceValidationError,
    Unauthorized,
    UnknownUser,
)
import homeassistant.helpers.config_validation as cv

from .const import (
    DOMAIN,
    SERVICE_CREATE,
    SERVICE_DELETE,
    SERVICE_LIST,
    SERVICE_RELOAD,
    SERVICE_UPDATE,
)
from .storage import (
    InvalidEntryError,
    InvalidSentenceError,
    SentenceConflictError,
    SentenceFileError,
    SentenceFolderError,
    SentenceStorage,
    error_place,
    validate_sentence_templates,
)
from .websocket_api import (
    RESPONSE_FIELD,
    SENTENCE_CREATE_FIELDS,
    SENTENCES_FIELD,
    SLOTS_FIELD,
)

_LOGGER = logging.getLogger(__name__)

ATTR_RELOAD = "reload"
ATTR_SENTENCE_ID = "sentence_id"
ATTR_REVISION = "revision"
ATTR_LANGUAGE = "language"

_ANONYMOUS_LIST_FIELDS = ("id", "language", "intent", "revision")

_RELOAD_FIELD = {vol.Optional(ATTR_RELOAD, default=True): cv.boolean}

CREATE_SCHEMA = vol.Schema({**SENTENCE_CREATE_FIELDS, **_RELOAD_FIELD})
UPDATE_SCHEMA = vol.All(
    vol.Schema(
        {
            vol.Required(ATTR_SENTENCE_ID): str,
            # Same value types as the card's create command; update keeps the
            # language and intent encoded in the sentence ID.
            vol.Optional("sentences"): SENTENCES_FIELD,
            vol.Optional("slots"): SLOTS_FIELD,
            vol.Optional("response"): RESPONSE_FIELD,
            vol.Optional(ATTR_REVISION): str,
            **_RELOAD_FIELD,
        }
    ),
    cv.has_at_least_one_key("sentences", "slots", "response"),
)
DELETE_SCHEMA = vol.Schema(
    {
        vol.Required(ATTR_SENTENCE_ID): str,
        vol.Optional(ATTR_REVISION): str,
        **_RELOAD_FIELD,
    }
)
LIST_SCHEMA = vol.Schema({vol.Optional(ATTR_LANGUAGE): str})


def _storage(hass: HomeAssistant) -> SentenceStorage:
    """Return the loaded entry's storage; services outlive the entry."""
    storage = hass.data.get(DOMAIN, {}).get("storage")
    if storage is None:
        raise ServiceValidationError(
            translation_domain=DOMAIN, translation_key="not_loaded"
        )
    return storage


async def _async_require_admin(hass: HomeAssistant, call: ServiceCall) -> User | None:
    """Match Home Assistant's admin-service rule, including response services.

    Calls without a user (automations, scripts) are allowed, as for
    ``async_register_admin_service``, and get ``None``; 2025.2 cannot register
    response services through that helper. A named user must exist, be active
    and be an administrator.
    """
    if not call.context.user_id:
        return None
    user = await hass.auth.async_get_user(call.context.user_id)
    if user is None:
        raise UnknownUser(context=call.context)
    if not user.is_active or not user.is_admin:
        raise Unauthorized(context=call.context)
    return user


def _not_found(sentence_id: str) -> ServiceValidationError:
    return ServiceValidationError(
        translation_domain=DOMAIN,
        translation_key="sentence_not_found",
        translation_placeholders={"sentence_id": sentence_id},
    )


def _invalid(err: Exception) -> ServiceValidationError:
    if isinstance(err, InvalidSentenceError):
        return ServiceValidationError(
            translation_domain=DOMAIN,
            translation_key=err.translation_key,
            translation_placeholders=err.placeholders,
        )
    return ServiceValidationError(
        translation_domain=DOMAIN,
        translation_key="invalid_sentence",
        translation_placeholders={
            # Only the integration's own errors have a text that never quotes the entry.
            "error": str(err) if isinstance(err, InvalidEntryError) else "wrong value"
        },
    )


def _conflict() -> HomeAssistantError:
    return HomeAssistantError(
        translation_domain=DOMAIN, translation_key="sentence_conflict"
    )


@contextmanager
def _storage_errors(action: str) -> Iterator[None]:
    """Turn storage errors into translated ones, without the original.

    Home Assistant logs a chained error with its text, which may quote sentences.
    """
    try:
        yield
    except HomeAssistantError:
        raise
    except SentenceConflictError:
        raise _conflict() from None
    except SentenceFileError as err:
        raise HomeAssistantError(
            translation_domain=DOMAIN,
            translation_key=err.translation_key,
            translation_placeholders=err.placeholders,
        ) from None
    except Exception as err:  # noqa: BLE001
        if isinstance(err, ValueError) and not isinstance(err, SentenceFolderError):
            raise _invalid(err) from None
        _LOGGER.error("%s failed: %s", action, error_place(err))
        raise HomeAssistantError(
            translation_domain=DOMAIN, translation_key="sentence_files_failed"
        ) from None


async def _async_current_revision(
    storage: SentenceStorage, sentence_id: str, revision: str | None
) -> str:
    """Use the caller's revision, or the file's current one for automations."""
    if revision:
        return revision
    row = await storage.get_one(sentence_id)
    if row is None or not row.get("revision"):
        raise _not_found(sentence_id)
    return row["revision"]


async def _async_reload_conversation(hass: HomeAssistant, call: ServiceCall) -> None:
    try:
        await hass.services.async_call(
            "conversation", "reload", {}, blocking=True, context=call.context
        )
    except Unauthorized:
        raise
    except Exception as err:  # noqa: BLE001
        _LOGGER.error("reload failed: %s", error_place(err))
        raise HomeAssistantError(
            translation_domain=DOMAIN, translation_key="reload_failed"
        ) from None


def async_register_services(hass: HomeAssistant) -> None:
    """Register the integration services once, from ``async_setup``."""

    async def _handle_reload(call: ServiceCall) -> None:
        await _async_require_admin(hass, call)
        _storage(hass)  # Refuse while no entry is loaded.
        await _async_reload_conversation(hass, call)
        # Hand-edited files: show the new count and validation result now.
        if (coordinator := hass.data.get(DOMAIN, {}).get("coordinator")) is not None:
            await coordinator.async_refresh()

    async def _handle_create(call: ServiceCall) -> ServiceResponse:
        await _async_require_admin(hass, call)
        payload = {
            "language": call.data["language"],
            "intent": call.data["intent"],
            "sentences": call.data["sentences"],
            "slots": call.data.get("slots") or {},
            "response": call.data.get("response") or "",
        }
        with _storage_errors("create"):
            sentence_id = await _storage(hass).create(payload, context=call.context)
        if call.data[ATTR_RELOAD]:
            await _async_reload_conversation(hass, call)
        return {"id": sentence_id}

    async def _handle_update(call: ServiceCall) -> ServiceResponse:
        await _async_require_admin(hass, call)
        storage = _storage(hass)
        sentence_id = call.data[ATTR_SENTENCE_ID]
        patch: dict[str, Any] = {
            key: call.data[key]
            for key in ("sentences", "slots", "response")
            if key in call.data
        }
        if "sentences" in patch:
            with _storage_errors("update"):
                validate_sentence_templates(patch["sentences"])
        with _storage_errors("update"):
            revision = await _async_current_revision(
                storage, sentence_id, call.data.get(ATTR_REVISION)
            )
            changed = await storage.update(
                sentence_id, patch, revision, context=call.context
            )
        if not changed:
            raise _not_found(sentence_id)
        if call.data[ATTR_RELOAD]:
            await _async_reload_conversation(hass, call)
        return {"id": sentence_id}

    async def _handle_delete(call: ServiceCall) -> ServiceResponse:
        await _async_require_admin(hass, call)
        storage = _storage(hass)
        sentence_id = call.data[ATTR_SENTENCE_ID]
        with _storage_errors("delete"):
            revision = await _async_current_revision(
                storage, sentence_id, call.data.get(ATTR_REVISION)
            )
            changed = await storage.delete(sentence_id, revision, context=call.context)
        if not changed:
            raise _not_found(sentence_id)
        if call.data[ATTR_RELOAD]:
            await _async_reload_conversation(hass, call)
        return {"id": sentence_id}

    async def _handle_list(call: ServiceCall) -> ServiceResponse:
        user = await _async_require_admin(hass, call)
        with _storage_errors("list"):
            items = await _storage(hass).list_all(call.data.get(ATTR_LANGUAGE))
        if user is None:
            # Automations and scripts get what they need to update or delete an
            # entry, not the phrases, slots and responses themselves.
            items = [
                {key: item[key] for key in _ANONYMOUS_LIST_FIELDS if key in item}
                for item in items
            ]
        return {"sentences": items}

    registrations = (
        (SERVICE_RELOAD, _handle_reload, vol.Schema({}), SupportsResponse.NONE),
        (SERVICE_CREATE, _handle_create, CREATE_SCHEMA, SupportsResponse.OPTIONAL),
        (SERVICE_UPDATE, _handle_update, UPDATE_SCHEMA, SupportsResponse.OPTIONAL),
        (SERVICE_DELETE, _handle_delete, DELETE_SCHEMA, SupportsResponse.OPTIONAL),
        (SERVICE_LIST, _handle_list, LIST_SCHEMA, SupportsResponse.ONLY),
    )
    for service, handler, schema, supports_response in registrations:
        hass.services.async_register(
            DOMAIN, service, handler, schema=schema, supports_response=supports_response
        )
