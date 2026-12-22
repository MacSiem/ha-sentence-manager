"""HA Sentence Manager — Home Assistant integration entry points.

Wires :class:`SentenceStorage` and the WebSocket API handlers into Home
Assistant, then registers the bundled Lovelace card as a frontend
resource so users only have to install the integration — the card is
served and registered automatically.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from contextlib import suppress
from functools import partial
import logging

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import Context, HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.typing import ConfigType
from homeassistant.util import dt as dt_util

from .const import DOMAIN, EVENT_SENTENCES_CHANGED, SIGNAL_SENTENCES_CHANGED
from .frontend import (
    async_card_rollback,
    async_panel_rollback,
    async_register_card,
    async_register_panel,
    async_register_static,
    async_unregister_card,
    async_unregister_panel,
)
from .issues import async_clear_issues
from .services import async_register_services
from .storage import SentenceStorage
from .websocket_api import async_register_commands

_LOGGER = logging.getLogger(__name__)

# Sentinels under hass.data so we register the static path / JS url and
# the websocket commands at most once per HA process even across
# config-entry reloads (HA's websocket_api raises on duplicate names).
_FRONTEND_REGISTERED = "_frontend_registered"
_PANEL_REGISTERED = "_panel_registered"
_WS_REGISTERED = "_ws_registered"
_PLATFORMS = (Platform.BINARY_SENSOR, Platform.BUTTON, Platform.SENSOR)

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)

_Undo = list[Callable[[], Awaitable[None]]]


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register the services, which exist whether or not an entry is loaded."""
    async_register_services(hass)
    return True


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up HA Sentence Manager from a config entry.

    A failed or cancelled attempt is rolled back: Home Assistant does not call
    ``async_unload_entry`` for it, and the next attempt must start clean.
    """
    undo: _Undo = []
    try:
        await _async_setup_steps(hass, entry, undo)
    except BaseException:
        await _async_roll_back(undo)
        raise
    _LOGGER.debug("HA Sentence Manager set up (entry_id=%s)", entry.entry_id)
    return True


async def _async_setup_steps(
    hass: HomeAssistant, entry: ConfigEntry, undo: _Undo
) -> None:
    """Run the setup, recording how to take back what each step creates."""
    bucket = hass.data.setdefault(DOMAIN, {})
    undo.append(partial(_async_release_runtime, hass))
    storage = bucket["storage"] = SentenceStorage(hass)

    @callback
    def _sentences_changed(
        action: str, sentence_id: str, context: Context | None
    ) -> None:
        """Announce a saved change to automations and to the entities."""
        parsed = SentenceStorage._parse_id(sentence_id)
        language, intent = (parsed[0], parsed[1]) if parsed else (None, None)
        hass.bus.async_fire(
            EVENT_SENTENCES_CHANGED,
            {
                "action": action,
                "sentence_id": sentence_id,
                "language": language,
                "intent": intent,
            },
            context=context,
        )
        async_dispatcher_send(hass, SIGNAL_SENTENCES_CHANGED, action, dt_util.utcnow())

    storage.on_change = _sentences_changed

    if not bucket.get(_WS_REGISTERED):
        async_register_commands(hass)
        bucket[_WS_REGISTERED] = True

    if not bucket.get(_FRONTEND_REGISTERED):
        await async_register_static(hass)
        # Recorded before registering, so a half-done registration is undone.
        undo.append(await async_card_rollback(hass))
        await async_register_card(hass)
        bucket[_FRONTEND_REGISTERED] = True
        undo.append(partial(_async_forget, bucket, _FRONTEND_REGISTERED))
    if not bucket.get(_PANEL_REGISTERED):
        undo.append(async_panel_rollback(hass))
        bucket[_PANEL_REGISTERED] = await async_register_panel(hass)
        undo.append(partial(_async_forget, bucket, _PANEL_REGISTERED))

    # One at a time, so no platform is still setting up when one of them fails.
    for platform in _PLATFORMS:
        undo.append(partial(_async_unload_platform, hass, entry, platform))
        await hass.config_entries.async_forward_entry_setups(entry, [platform])


async def _async_forget(bucket: dict, flag: str) -> None:
    bucket.pop(flag, None)


async def _async_unload_platform(
    hass: HomeAssistant, entry: ConfigEntry, platform: Platform
) -> None:
    # ValueError: the platform never got as far as loading this entry.
    with suppress(ValueError):
        await hass.config_entries.async_forward_entry_unload(entry, platform)


async def _async_release_runtime(hass: HomeAssistant) -> None:
    """Drop repairs, the coordinator and storage. Sentence files stay."""
    async_clear_issues(hass)
    bucket = hass.data.get(DOMAIN, {})
    for stop in bucket.pop("coordinator_stops", ()):
        stop()
    if (coordinator := bucket.pop("coordinator", None)) is not None:
        # Its own async_on_unload registration is skipped in the same way.
        await coordinator.async_shutdown()
    storage = bucket.pop("storage", None)
    if storage is not None:
        storage.on_change = None


async def _async_roll_back(undo: _Undo) -> None:
    """Undo newest first; a failing step must not hide the setup error."""
    for step in reversed(undo):
        try:
            await step()
        except Exception:  # noqa: BLE001
            _LOGGER.exception("Could not clean up after the failed setup")


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload the config entry.

    Remove owned resource and sidebar panel; the static path remains safe to
    reuse if this integration is reinstalled in the same HA process.
    """
    if not await hass.config_entries.async_unload_platforms(entry, _PLATFORMS):
        return False
    await _async_release_runtime(hass)
    bucket = hass.data.get(DOMAIN, {})
    if bucket.pop(_PANEL_REGISTERED, False):
        async_unregister_panel(hass)
    if bucket.pop(_FRONTEND_REGISTERED, False):
        await async_unregister_card(hass)
    _LOGGER.debug("HA Sentence Manager unloaded (entry_id=%s)", entry.entry_id)
    return True
