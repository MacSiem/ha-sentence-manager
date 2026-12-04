"""Expose the existing administrator-only sentence reload as a button."""

from homeassistant.components.button import ButtonEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddEntitiesCallback

from .const import DOMAIN
from .entity import sentence_manager_device_info


async def async_setup_entry(
    hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddEntitiesCallback
) -> None:
    """Add the reload button."""
    async_add_entities([SentenceReloadButton(entry)])


class SentenceReloadButton(ButtonEntity):
    """Call the integration service with the original Home Assistant context."""

    _attr_has_entity_name = True
    _attr_translation_key = "reload"
    _attr_entity_category = EntityCategory.CONFIG
    _attr_icon = "mdi:reload"

    def __init__(self, entry: ConfigEntry) -> None:
        self._attr_unique_id = f"{entry.entry_id}_reload"
        self._attr_device_info = sentence_manager_device_info(entry)

    async def async_press(self) -> None:
        await self.hass.services.async_call(
            DOMAIN, "reload", blocking=True, context=self._context,
        )
