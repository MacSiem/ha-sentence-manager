"""Diagnostics for Sentence Manager: version, option flags and counts only.

No sentence text, intent names, file paths, languages or user IDs leave
Home Assistant through this file.
"""

from __future__ import annotations

from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import DOMAIN, VERSION
from .websocket_api import CONF_HOUSEHOLD_READ_USERS, all_household_can_read


async def async_get_config_entry_diagnostics(
    hass: HomeAssistant, entry: ConfigEntry
) -> dict[str, Any]:
    """Return counts and option flags for a support request."""
    bucket = hass.data.get(DOMAIN, {})
    coordinator = bucket.get("coordinator")
    storage = bucket.get("storage")
    validation = None
    if storage is not None:
        try:
            summary = await storage.validation_summary()
        except Exception:  # noqa: BLE001 - diagnostics must not fail on unreadable files
            summary = None
        if summary is not None:
            validation = {
                "entries": summary["entries"],
                "errors": summary["errors"],
                "languages": summary["languages"],
                "kinds": summary["kinds"],
            }
    data = coordinator.data if coordinator is not None else None
    return {
        "version": VERSION,
        "options": {
            "allow_household_read": all_household_can_read(entry),
            "household_read_users": len(entry.options.get(CONF_HOUSEHOLD_READ_USERS, []) or []),
        },
        "entities": None if data is None else {"sentence_count": data.get("count"), "validation_errors": data.get("errors")},
        "last_update_success": None if coordinator is None else coordinator.last_update_success,
        "validation": validation,
    }
