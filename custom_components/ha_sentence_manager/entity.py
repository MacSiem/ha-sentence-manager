"""Shared device description for the integration's own entities."""

from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo

from .const import DOMAIN, VERSION


def sentence_manager_device_info(entry: ConfigEntry) -> DeviceInfo:
    """Group the sensors and the reload button under one service device."""
    return DeviceInfo(
        identifiers={(DOMAIN, entry.entry_id)},
        name=entry.title or "HA Sentence Manager",
        manufacturer="MacSiem",
        model="HA Sentence Manager",
        sw_version=VERSION,
        entry_type=DeviceEntryType.SERVICE,
    )
