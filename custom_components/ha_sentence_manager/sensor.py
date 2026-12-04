"""Read-only sensors: managed entry count and the time of the last change."""

from datetime import datetime, timedelta
import logging

from homeassistant.components.sensor import (
    RestoreSensor,
    SensorDeviceClass,
    SensorEntity,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity, DataUpdateCoordinator, UpdateFailed

from .const import DOMAIN, SIGNAL_SENTENCES_CHANGED
from .entity import sentence_manager_device_info
from .storage import SentenceStorage
from .websocket_api import all_household_can_read

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    """Add the managed sentence counter."""
    storage = hass.data[DOMAIN]["storage"]
    coordinator = SentenceCountCoordinator(hass, entry, storage)
    await coordinator.async_refresh()
    async_add_entities(
        [SentenceCountSensor(entry, storage, coordinator), SentenceLastChangeSensor(entry)]
    )


class SentenceCountCoordinator(DataUpdateCoordinator[int | None]):
    """Read the same managed entries as the card."""

    def __init__(
        self, hass: HomeAssistant, entry: ConfigEntry, storage: SentenceStorage
    ) -> None:
        super().__init__(
            hass, _LOGGER, name=DOMAIN, update_interval=timedelta(minutes=1),
            always_update=False,
        )
        self.entry = entry
        self.storage = storage

    async def _async_update_data(self) -> int | None:
        if not all_household_can_read(self.entry):
            return None
        try:
            count = len(await self.storage.list_all(require_complete=True))
            return count if all_household_can_read(self.entry) else None
        except (OSError, ValueError) as err:
            raise UpdateFailed("Could not count managed sentences") from err


class SentenceCountSensor(CoordinatorEntity[SentenceCountCoordinator], SensorEntity):
    """Expose the count and update on storage changes."""

    _attr_has_entity_name = True
    _attr_translation_key = "sentence_count"
    _attr_icon = "mdi:counter"

    def __init__(
        self, entry: ConfigEntry, storage: SentenceStorage, coordinator: SentenceCountCoordinator
    ) -> None:
        super().__init__(coordinator)
        self.storage = storage
        self._attr_unique_id = f"{entry.entry_id}_sentence_count"
        self._attr_device_info = sentence_manager_device_info(entry)

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        self.async_on_remove(
            async_dispatcher_connect(
                self.hass, SIGNAL_SENTENCES_CHANGED, self._async_storage_changed
            )
        )
        self.async_on_remove(self.coordinator.entry.add_update_listener(self._async_policy_changed))

    @callback
    def _async_storage_changed(self, _action: str, _changed_at: datetime) -> None:
        self.hass.async_create_task(self.coordinator.async_request_refresh())

    async def _async_policy_changed(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        if not all_household_can_read(entry):
            self.coordinator.async_set_updated_data(None)
        else:
            await self.coordinator.async_refresh()

    @property
    def available(self) -> bool:
        return all_household_can_read(self.coordinator.entry) and super().available

    @property
    def native_value(self) -> int | None:
        return self.coordinator.data


class SentenceLastChangeSensor(RestoreSensor):
    """When a managed sentence was last created, changed or deleted.

    Counts saves made through the card, the services and the WebSocket API;
    hand edits of the YAML files are not tracked. Follows the same household
    read policy as the counter.
    """

    _attr_has_entity_name = True
    _attr_translation_key = "last_change"
    _attr_device_class = SensorDeviceClass.TIMESTAMP
    _attr_icon = "mdi:history"
    _attr_should_poll = False

    def __init__(self, entry: ConfigEntry) -> None:
        self.entry = entry
        self._attr_unique_id = f"{entry.entry_id}_last_change"
        self._attr_device_info = sentence_manager_device_info(entry)

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        if (last := await self.async_get_last_sensor_data()) is not None and isinstance(
            last.native_value, datetime
        ):
            self._attr_native_value = last.native_value
        self.async_on_remove(
            async_dispatcher_connect(self.hass, SIGNAL_SENTENCES_CHANGED, self._async_changed)
        )
        self.async_on_remove(self.entry.add_update_listener(self._async_policy_changed))

    @callback
    def _async_changed(self, _action: str, changed_at: datetime) -> None:
        self._attr_native_value = changed_at
        self.async_write_ha_state()

    async def _async_policy_changed(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.async_write_ha_state()

    @property
    def available(self) -> bool:
        return all_household_can_read(self.entry)
