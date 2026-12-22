"""Services, change event and read-only entities inside a real Home Assistant core."""

from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
import yaml
from homeassistant.auth.const import GROUP_ID_USER
from homeassistant.const import STATE_UNAVAILABLE, STATE_UNKNOWN
from homeassistant.core import Context, HomeAssistant
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError, Unauthorized
from homeassistant.helpers import device_registry as dr, entity_registry as er
from homeassistant.setup import async_setup_component
from homeassistant.util import dt as dt_util
from pytest_homeassistant_custom_component.common import (
    MockConfigEntry,
    MockUser,
    async_capture_events,
)

from custom_components.ha_sentence_manager.config_flow import CONF_ALLOW_HOUSEHOLD_READ
from custom_components.ha_sentence_manager.const import DOMAIN, EVENT_SENTENCES_CHANGED

COMPONENT = Path(__file__).resolve().parents[1] / "custom_components" / DOMAIN


@pytest.fixture
async def setup(hass: HomeAssistant, tmp_path):
    hass.config.config_dir = str(tmp_path)
    assert await async_setup_component(hass, "homeassistant", {})
    entry = MockConfigEntry(domain=DOMAIN, unique_id=DOMAIN, title="HA Sentence Manager")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    reload_service = AsyncMock()
    hass.services.async_register("conversation", "reload", reload_service)
    return entry, reload_service


async def _call(hass, service, data=None, *, user=None, response=True):
    return await hass.services.async_call(
        DOMAIN,
        service,
        data or {},
        blocking=True,
        return_response=response,
        context=Context(user_id=user.id) if user else None,
    )


async def test_crud_services_share_card_storage_fire_event_and_reload(hass, setup, hass_admin_user):
    entry, reload_service = setup
    events = async_capture_events(hass, EVENT_SENTENCES_CHANGED)

    created = await _call(hass, "create_sentence", {
        "language": "en", "intent": "HassTurnOn",
        "sentences": ["turn on the QA lamp"], "slots": {"name": "QA lamp"}, "response": "Done",
    }, user=hass_admin_user)
    sentence_id = created["id"]
    assert sentence_id.startswith("en:HassTurnOn:v2_")
    assert reload_service.await_count == 1
    assert reload_service.await_args.args[0].context.user_id == hass_admin_user.id

    # The card's storage sees exactly what the service wrote.
    saved = yaml.safe_load(
        (Path(hass.config.config_dir) / "custom_sentences" / "en" / "ha_sentence_manager_HassTurnOn.yaml").read_text()
    )
    assert saved["intents"]["HassTurnOn"]["data"] == [
        {"sentences": ["turn on the QA lamp"], "slots": {"name": "QA lamp"}, "response": "Done"}
    ]

    listed = await _call(hass, "list_sentences", {"language": "en"}, user=hass_admin_user)
    row, = listed["sentences"]
    assert row["id"] == sentence_id and row["revision"]

    await _call(hass, "update_sentence", {
        "sentence_id": sentence_id, "sentences": ["turn on the QA lamp", "QA lamp on"],
        "revision": row["revision"], "reload": False,
    }, user=hass_admin_user)
    assert reload_service.await_count == 1
    row, = (await _call(hass, "list_sentences", user=hass_admin_user))["sentences"]
    assert row["sentences"] == ["turn on the QA lamp", "QA lamp on"]
    assert row["response"] == "Done"

    # A stale revision is a conflict, exactly as for the card.
    with pytest.raises(HomeAssistantError) as err:
        await _call(hass, "update_sentence", {
            "sentence_id": sentence_id, "response": "x", "revision": "stale",
        }, user=hass_admin_user, response=False)
    assert err.value.translation_key == "sentence_conflict"

    # Automations may omit the revision; the current file revision is used.
    await _call(hass, "delete_sentence", {"sentence_id": sentence_id}, response=False)
    assert (await _call(hass, "list_sentences"))["sentences"] == []
    assert reload_service.await_count == 2

    with pytest.raises(ServiceValidationError) as err:
        await _call(hass, "delete_sentence", {"sentence_id": sentence_id}, response=False)
    assert err.value.translation_key == "sentence_not_found"

    with pytest.raises(ServiceValidationError) as err:
        await _call(hass, "create_sentence", {
            "language": "en", "intent": "../escape", "sentences": ["x"],
        }, response=False)
    assert err.value.translation_key == "invalid_sentence"

    assert [(e.data["action"], e.data["sentence_id"], e.data["language"], e.data["intent"]) for e in events] == [
        ("create", sentence_id, "en", "HassTurnOn"),
        ("update", sentence_id, "en", "HassTurnOn"),
        ("delete", sentence_id, "en", "HassTurnOn"),
    ]
    assert events[0].context.user_id == hass_admin_user.id
    assert all("sentences" not in e.data for e in events)


async def test_services_are_admin_only(hass, setup, hass_read_only_user):
    household_group = await hass.auth.async_get_group(GROUP_ID_USER)
    household = MockUser(groups=[household_group]).add_to_hass(hass)
    for user in (hass_read_only_user, household):
        for service, data, response in (
            ("list_sentences", {}, True),
            ("create_sentence", {"language": "en", "intent": "HassTurnOn", "sentences": ["x"]}, False),
            ("update_sentence", {"sentence_id": "en:HassTurnOn:v2_00000000", "response": "x"}, False),
            ("delete_sentence", {"sentence_id": "en:HassTurnOn:v2_00000000"}, False),
            ("reload", {}, False),
        ):
            with pytest.raises(Unauthorized):
                await _call(hass, service, data, user=user, response=response)
    assert (await _call(hass, "list_sentences"))["sentences"] == []


async def test_websocket_saves_fire_the_same_event(hass, setup, hass_ws_client):
    events = async_capture_events(hass, EVENT_SENTENCES_CHANGED)
    client = await hass_ws_client(hass)
    await client.send_json({
        "id": 1, "type": "ha_sentence_manager/create",
        "language": "pl", "intent": "QaIntent", "sentences": ["test qa"],
    })
    result = await client.receive_json()
    assert result["success"], result
    event, = events
    assert event.data["action"] == "create"
    assert event.data["sentence_id"] == result["result"]["id"]
    assert event.context.user_id is not None


async def test_read_only_entities_have_device_and_translations(hass, setup):
    entry, _ = setup
    registry = er.async_get(hass)
    counter = registry.async_get_entity_id("sensor", DOMAIN, f"{entry.entry_id}_sentence_count")
    last_change = registry.async_get_entity_id("sensor", DOMAIN, f"{entry.entry_id}_last_change")
    button = registry.async_get_entity_id("button", DOMAIN, f"{entry.entry_id}_reload")
    # The README documents these default English entity IDs.
    assert (counter, last_change, button) == (
        "sensor.ha_sentence_manager_managed_sentence_entries",
        "sensor.ha_sentence_manager_last_sentence_change",
        "button.ha_sentence_manager_reload_sentences",
    )
    devices = dr.async_get(hass)
    device_ids = set()
    for entity_id, key in ((counter, "sentence_count"), (last_change, "last_change"), (button, "reload")):
        entity = registry.async_get(entity_id)
        assert entity.translation_key == key
        assert entity.has_entity_name
        device_ids.add(entity.device_id)
    device_id, = device_ids
    device = devices.async_get(device_id)
    assert device.entry_type is dr.DeviceEntryType.SERVICE
    assert (DOMAIN, entry.entry_id) in device.identifiers

    assert hass.states.get(last_change).state == STATE_UNKNOWN
    before = dt_util.utcnow()
    await hass.data[DOMAIN]["storage"].create(
        {"language": "en", "intent": "HassTurnOff", "sentences": ["off qa"]}
    )
    await hass.async_block_till_done()
    changed = dt_util.parse_datetime(hass.states.get(last_change).state)
    assert changed is not None and changed >= before.replace(microsecond=0)
    assert hass.states.get(counter).state == "1"

    hass.config_entries.async_update_entry(entry, options={CONF_ALLOW_HOUSEHOLD_READ: False})
    await hass.async_block_till_done()
    assert hass.states.get(last_change).state == STATE_UNAVAILABLE


def test_services_yaml_has_no_inline_names_and_full_translations():
    services = yaml.safe_load((COMPONENT / "services.yaml").read_text())
    assert set(services) == {"reload", "create_sentence", "update_sentence", "delete_sentence", "list_sentences"}
    for language in ("en", "pl"):
        strings = json.loads((COMPONENT / "translations" / f"{language}.json").read_text())
        for service, spec in services.items():
            spec = spec or {}
            assert "name" not in spec and "description" not in spec
            translated = strings["services"][service]
            assert translated["name"] and translated["description"]
            for field, field_spec in (spec.get("fields") or {}).items():
                assert "name" not in field_spec and "description" not in field_spec
                assert translated["fields"][field]["name"]
                assert translated["fields"][field]["description"]
            assert set(translated.get("fields", {})) == set(spec.get("fields") or {})
        for key in ("not_loaded", "sentence_not_found", "invalid_sentence", "sentence_conflict"):
            assert strings["exceptions"][key]["message"]
        assert strings["entity"]["sensor"]["last_change"]["name"]


async def test_inactive_administrator_is_refused(hass, setup, hass_admin_user):
    await hass.auth.async_deactivate_user(hass_admin_user)
    for service, data, response in (
        ("list_sentences", {}, True),
        ("create_sentence", {"language": "en", "intent": "HassTurnOn", "sentences": ["x"]}, False),
        ("reload", {}, False),
    ):
        with pytest.raises(Unauthorized):
            await _call(hass, service, data, user=hass_admin_user, response=response)


async def test_automation_calls_work_but_list_hides_sentence_content(hass, setup, hass_admin_user):
    created = await _call(hass, "create_sentence", {
        "language": "en", "intent": "HassTurnOn", "sentences": ["secret phrase"],
        "slots": {"name": "string"}, "response": "secret response",
    })
    assert created["id"].startswith("en:HassTurnOn:")
    anonymous, = (await _call(hass, "list_sentences"))["sentences"]
    assert set(anonymous) == {"id", "language", "intent", "revision"}
    assert anonymous["id"] == created["id"]
    full, = (await _call(hass, "list_sentences", user=hass_admin_user))["sentences"]
    assert full["sentences"] == ["secret phrase"] and full["response"] == "secret response"
    await _call(hass, "delete_sentence", {"sentence_id": created["id"]})
