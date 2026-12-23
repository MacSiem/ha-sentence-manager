"""One shared read of the managed sentence files for the integration's entities."""

from __future__ import annotations

import asyncio
from datetime import datetime, timedelta
import logging
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed

from .const import DOMAIN, SIGNAL_SENTENCES_CHANGED
from .issues import async_update_folder_issue, async_update_validation_issue
from .storage import SentenceStorage, error_place
from .websocket_api import all_household_can_read

_LOGGER = logging.getLogger(__name__)


class SentenceCountCoordinator(DataUpdateCoordinator[dict[str, Any] | None]):
    """Count the managed entries and check them the way Assist loads them.

    Data is ``None`` while the household read policy hides sentence data,
    otherwise ``{"count": int | None, "errors": int, "kinds": {...}}``.
    ``count`` is ``None`` when a managed file cannot be read completely, as
    before 5.4; the validation result still reports that file.
    """

    def __init__(
        self, hass: HomeAssistant, entry: ConfigEntry, storage: SentenceStorage
    ) -> None:
        super().__init__(
            hass, _LOGGER, name=DOMAIN, update_interval=timedelta(minutes=1),
            always_update=False,
        )
        self.entry = entry
        self.storage = storage

    async def _async_update_data(self) -> dict[str, Any] | None:
        # The repairs are for administrators and do not depend on the
        # household read policy, so the files are checked in either case.
        try:
            summary = await self.storage.validation_summary()
        except Exception as err:  # noqa: BLE001 - an unreadable file is counted, not raised
            _LOGGER.debug("Could not check managed sentences: %s", error_place(err))
            async_update_folder_issue(self.hass, True)
            if not all_household_can_read(self.entry):
                return None
            raise UpdateFailed("Could not check managed sentences") from None
        async_update_folder_issue(self.hass, False)
        async_update_validation_issue(self.hass, summary)
        if not all_household_can_read(self.entry):
            return None
        try:
            count: int | None = len(await self.storage.list_all(require_complete=True))
        except Exception:  # noqa: BLE001 - the validation result reports the file
            count = None
        if not all_household_can_read(self.entry):
            return None
        return {"count": count, "errors": summary["errors"], "kinds": summary["kinds"]}


async def async_get_coordinator(
    hass: HomeAssistant, entry: ConfigEntry
) -> SentenceCountCoordinator:
    """Return the entry's coordinator, created and refreshed once.

    The sensor and binary sensor platforms set up concurrently; both get the
    same instance. It refreshes after every saved change and when the
    household read policy changes, and is dropped on unload.
    """
    bucket = hass.data[DOMAIN]
    lock: asyncio.Lock = bucket.setdefault("_coordinator_lock", asyncio.Lock())
    async with lock:
        if (coordinator := bucket.get("coordinator")) is not None:
            return coordinator
        coordinator = SentenceCountCoordinator(hass, entry, bucket["storage"])
        await coordinator.async_refresh()

        @callback
        def _storage_changed(_action: str, _changed_at: datetime) -> None:
            hass.async_create_task(coordinator.async_request_refresh())

        async def _policy_changed(hass: HomeAssistant, entry: ConfigEntry) -> None:
            if not all_household_can_read(entry):
                coordinator.async_set_updated_data(None)
            else:
                await coordinator.async_refresh()

        # Released with the runtime: Home Assistant 2025.2 does not run
        # async_on_unload callbacks after a failed setup.
        bucket["coordinator_stops"] = [
            async_dispatcher_connect(hass, SIGNAL_SENTENCES_CHANGED, _storage_changed),
            entry.add_update_listener(_policy_changed),
        ]
        bucket["coordinator"] = coordinator
        return coordinator
