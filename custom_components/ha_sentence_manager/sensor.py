"""Read-only sensors: managed entry count, validation errors and last change."""

from __future__ import annotations

from datetime import datetime
from typing import Any

from homeassistant.components.sensor import (
    RestoreSensor,
    SensorDeviceClass,
    SensorEntity,
    SensorStateClass,
)
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import SIGNAL_SENTENCES_CHANGED
from .coordinator import SentenceCountCoordinator, async_get_coordinator
from .entity import sentence_manager_device_info
from .websocket_api import all_household_can_read


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    """Add the counters and the last-change sensor."""
    coordinator = await async_get_coordinator(hass, entry)
    async_add_entities(
        [
            SentenceCountSensor(entry, coordinator),
            SentenceValidationErrorsSensor(entry, coordinator),
            SentenceLastChangeSensor(entry),
        ]
    )


class SentenceCoordinatorEntity(CoordinatorEntity[SentenceCountCoordinator]):
    """Shared device, unique ID and household read policy."""

    _attr_has_entity_name = True

    def __init__(self, entry: ConfigEntry, coordinator: SentenceCountCoordinator, key: str) -> None:
        super().__init__(coordinator)
        self._attr_translation_key = key
        self._attr_unique_id = f"{entry.entry_id}_{key}"
        self._attr_device_info = sentence_manager_device_info(entry)

    @property
    def available(self) -> bool:
        return (
            all_household_can_read(self.coordinator.entry)
            and super().available
            and self.coordinator.data is not None
        )


class SentenceCountSensor(SentenceCoordinatorEntity, SensorEntity):
    """How many sentence entries the integration manages."""

    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(self, entry: ConfigEntry, coordinator: SentenceCountCoordinator) -> None:
        super().__init__(entry, coordinator, "sentence_count")

    @property
    def available(self) -> bool:
        return super().available and self.coordinator.data.get("count") is not None

    @property
    def native_value(self) -> int | None:
        return (self.coordinator.data or {}).get("count")


class SentenceValidationErrorsSensor(SentenceCoordinatorEntity, SensorEntity):
    """Managed templates or files Assist could not load (counts only)."""

    _attr_state_class = SensorStateClass.MEASUREMENT
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, entry: ConfigEntry, coordinator: SentenceCountCoordinator) -> None:
        super().__init__(entry, coordinator, "validation_errors")

    @property
    def native_value(self) -> int | None:
        return (self.coordinator.data or {}).get("errors")

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        kinds = (self.coordinator.data or {}).get("kinds")
        return dict(kinds) if kinds else None


class SentenceLastChangeSensor(RestoreSensor):
    """When a managed sentence was last created, changed or deleted.

    Counts saves made through the card, the services and the WebSocket API;
    hand edits of the YAML files are not tracked. Follows the same household
    read policy as the counter.
    """

    _attr_has_entity_name = True
    _attr_translation_key = "last_change"
    _attr_device_class = SensorDeviceClass.TIMESTAMP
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
