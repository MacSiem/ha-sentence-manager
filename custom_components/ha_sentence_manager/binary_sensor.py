"""Problem sensor: a managed sentence file or template Assist cannot load."""

from __future__ import annotations

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .coordinator import SentenceCountCoordinator, async_get_coordinator
from .sensor import SentenceCoordinatorEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    """Add the validation problem sensor."""
    coordinator = await async_get_coordinator(hass, entry)
    async_add_entities([SentenceValidationProblemSensor(entry, coordinator)])


class SentenceValidationProblemSensor(SentenceCoordinatorEntity, BinarySensorEntity):
    """On while any managed sentence would stop Assist in its language."""

    _attr_device_class = BinarySensorDeviceClass.PROBLEM

    def __init__(self, entry: ConfigEntry, coordinator: SentenceCountCoordinator) -> None:
        super().__init__(entry, coordinator, "validation_problem")

    @property
    def is_on(self) -> bool | None:
        errors = (self.coordinator.data or {}).get("errors")
        return None if errors is None else errors > 0
