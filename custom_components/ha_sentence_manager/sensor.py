"""Count successfully read managed sentences without reloading Assist."""

from datetime import timedelta
import logging

from homeassistant.components.sensor import SensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity, DataUpdateCoordinator, UpdateFailed

from .const import DOMAIN
from .storage import SentenceStorage

_LOGGER = logging.getLogger(__name__)


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    """Add the managed sentence counter."""
    storage = hass.data[DOMAIN]["storage"]
    coordinator = SentenceCountCoordinator(hass, storage)
    await coordinator.async_refresh()
    async_add_entities([SentenceCountSensor(entry, storage, coordinator)])


class SentenceCountCoordinator(DataUpdateCoordinator[int]):
    """Read the same managed entries as the card."""

    def __init__(self, hass: HomeAssistant, storage: SentenceStorage) -> None:
        super().__init__(
            hass, _LOGGER, name=DOMAIN, update_interval=timedelta(minutes=1),
            always_update=False,
        )
        self.storage = storage

    async def _async_update_data(self) -> int:
        try:
            return len(await self.storage.list_all(require_complete=True))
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

    async def async_added_to_hass(self) -> None:
        await super().async_added_to_hass()
        self.storage.on_change = self._async_storage_changed

    async def async_will_remove_from_hass(self) -> None:
        self.storage.on_change = None
        await super().async_will_remove_from_hass()

    @callback
    def _async_storage_changed(self) -> None:
        self.hass.async_create_task(self.coordinator.async_request_refresh())

    @property
    def native_value(self) -> int | None:
        return self.coordinator.data
