"""Exercise the counter and reload button through native Home Assistant."""

from unittest.mock import AsyncMock, patch

import pytest
from homeassistant.auth.const import GROUP_ID_USER
from homeassistant.const import STATE_UNAVAILABLE
from homeassistant.core import Context, HomeAssistant
from homeassistant.exceptions import Unauthorized
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry, MockUser

from custom_components.ha_sentence_manager.const import DOMAIN
from custom_components.ha_sentence_manager.config_flow import CONF_ALLOW_HOUSEHOLD_READ
from custom_components.ha_sentence_manager.storage import SentenceStorage


@pytest.fixture
async def configured_entities(hass: HomeAssistant, tmp_path):
    hass.config.config_dir = str(tmp_path)
    reload_service = AsyncMock()
    assert await async_setup_component(hass, "homeassistant", {})
    entry = MockConfigEntry(domain=DOMAIN, unique_id=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    hass.services.async_register("conversation", "reload", reload_service)
    registry = er.async_get(hass)
    counter = registry.async_get_entity_id("sensor", DOMAIN, f"{entry.entry_id}_sentence_count")
    button = registry.async_get_entity_id("button", DOMAIN, f"{entry.entry_id}_reload")
    assert counter and button
    return entry, counter, button, reload_service


async def test_count_updates_and_hides_when_access_is_restricted(hass, configured_entities):
    entry, counter, _, _ = configured_entities
    storage = hass.data[DOMAIN]["storage"]
    assert hass.states.get(counter).state == "0"

    saved = await storage.create({
        "language": "en", "intent": "HassTurnOn", "sentences": ["Turn on the QA light"],
    })
    await hass.async_block_till_done()
    assert hass.states.get(counter).state == "1"

    hass.config_entries.async_update_entry(entry, options={CONF_ALLOW_HOUSEHOLD_READ: False})
    await hass.async_block_till_done()
    assert hass.states.get(counter).state == STATE_UNAVAILABLE

    row = await storage.get_one(saved)
    assert row is not None
    assert await storage.delete(saved, row["revision"])
    hass.config_entries.async_update_entry(entry, options={})
    await hass.async_block_till_done()
    assert hass.states.get(counter).state == "0"

    with patch.object(SentenceStorage, "list_all", side_effect=ValueError("Unreadable fixture")):
        hass.config_entries.async_update_entry(entry, options={CONF_ALLOW_HOUSEHOLD_READ: True})
        await hass.async_block_till_done()
        assert hass.states.get(counter).state == STATE_UNAVAILABLE

    assert await hass.config_entries.async_unload(entry.entry_id)
    assert storage.on_change is None


async def test_reload_button_forwards_admin_and_rejects_household(
    hass, configured_entities, hass_admin_user, hass_read_only_user
):
    _, _, button, reload_service = configured_entities
    reload_service.assert_not_awaited()
    household_group = await hass.auth.async_get_group(GROUP_ID_USER)
    household = MockUser(groups=[household_group]).add_to_hass(hass)
    for user in (hass_read_only_user, household):
        with pytest.raises(Unauthorized):
            await hass.services.async_call(
                "button", "press", {"entity_id": button}, blocking=True, context=Context(user_id=user.id)
            )
        reload_service.assert_not_awaited()
    await hass.services.async_call(
        "button", "press", {"entity_id": button}, blocking=True, context=Context(user_id=hass_admin_user.id)
    )
    reload_service.assert_awaited_once()
    assert reload_service.await_args.args[0].context.user_id == hass_admin_user.id
