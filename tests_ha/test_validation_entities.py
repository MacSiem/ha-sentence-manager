"""5.4 entities: validation problem and error count, measurement counters,
icons, translations and privacy-safe diagnostics, in a real Home Assistant core."""

from __future__ import annotations

import json
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from homeassistant.components.sensor import SensorStateClass
from homeassistant.const import STATE_OFF, STATE_ON, STATE_UNAVAILABLE, EntityCategory
from homeassistant.core import Context, HomeAssistant
from homeassistant.helpers import entity_registry as er
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_sentence_manager import diagnostics
from custom_components.ha_sentence_manager.config_flow import CONF_ALLOW_HOUSEHOLD_READ
from custom_components.ha_sentence_manager.const import DOMAIN

COMPONENT = Path(__file__).resolve().parents[1] / "custom_components" / DOMAIN
PRIVATE = "Synthetic private phrase"


@pytest.fixture
async def setup(hass: HomeAssistant, tmp_path):
    hass.config.config_dir = str(tmp_path)
    reload_service = AsyncMock()
    assert await async_setup_component(hass, "homeassistant", {})
    entry = MockConfigEntry(domain=DOMAIN, unique_id=DOMAIN, title="HA Sentence Manager")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    hass.services.async_register("conversation", "reload", reload_service)
    registry = er.async_get(hass)
    ids = {
        key: registry.async_get_entity_id(platform, DOMAIN, f"{entry.entry_id}_{key}")
        for platform, key in (
            ("sensor", "sentence_count"),
            ("sensor", "validation_errors"),
            ("binary_sensor", "validation_problem"),
            ("sensor", "last_change"),
            ("button", "reload"),
        )
    }
    assert all(ids.values()), ids
    return entry, ids, reload_service


def _write(hass: HomeAssistant, name: str, text: str) -> Path:
    path = Path(hass.config.config_dir) / "custom_sentences" / "en" / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    return path


async def _reload(hass: HomeAssistant, admin) -> None:
    await hass.services.async_call(
        DOMAIN, "reload", {}, blocking=True, context=Context(user_id=admin.id)
    )
    await hass.async_block_till_done()


async def test_registry_metadata_and_clean_start(hass: HomeAssistant, setup) -> None:
    entry, ids, _ = setup
    registry = er.async_get(hass)
    count = registry.async_get(ids["sentence_count"])
    errors = registry.async_get(ids["validation_errors"])
    problem = registry.async_get(ids["validation_problem"])
    assert (count.translation_key, errors.translation_key, problem.translation_key) == (
        "sentence_count", "validation_errors", "validation_problem",
    )
    assert count.entity_category is None
    assert errors.entity_category is EntityCategory.DIAGNOSTIC
    assert problem.entity_category is None
    assert count.capabilities == {"state_class": SensorStateClass.MEASUREMENT}
    assert errors.capabilities == {"state_class": SensorStateClass.MEASUREMENT}
    # Existing unique IDs are unchanged.
    assert count.unique_id == f"{entry.entry_id}_sentence_count"
    assert registry.async_get(ids["reload"]).unique_id == f"{entry.entry_id}_reload"
    assert hass.states.get(ids["sentence_count"]).state == "0"
    assert hass.states.get(ids["validation_errors"]).state == "0"
    problem_state = hass.states.get(ids["validation_problem"])
    assert problem_state.state == STATE_OFF
    assert problem_state.attributes["device_class"] == "problem"


async def test_hand_edited_files_raise_the_problem_until_fixed(
    hass: HomeAssistant, setup, hass_admin_user
) -> None:
    _, ids, reload_service = setup
    storage = hass.data[DOMAIN]["storage"]
    await storage.create({"language": "en", "intent": "SyntheticOk", "sentences": ["synthetic ok"]})
    await hass.async_block_till_done()
    assert hass.states.get(ids["sentence_count"]).state == "1"

    bad = _write(hass, "ha_sentence_manager_SyntheticBad.yaml",
                 "language: en\nintents:\n  SyntheticBad:\n    data:\n      - sentences:\n          - 'turn on (synthetic lamp'\n          - '  '\n")
    await _reload(hass, hass_admin_user)
    reload_service.assert_awaited_once()
    errors = hass.states.get(ids["validation_errors"])
    assert errors.state == "2"
    assert errors.attributes["invalid_sentence_template"] == 1
    assert errors.attributes["blank_sentence"] == 1
    assert hass.states.get(ids["validation_problem"]).state == STATE_ON
    assert hass.states.get(ids["sentence_count"]).state == "2"
    assert "synthetic" not in json.dumps(dict(errors.attributes)).lower()

    broken = _write(hass, "ha_sentence_manager_SyntheticBroken.yaml", "intents: [unclosed\n")
    await _reload(hass, hass_admin_user)
    assert hass.states.get(ids["validation_errors"]).state == "3"
    assert hass.states.get(ids["validation_errors"]).attributes["unreadable_file"] == 1
    # As before 5.4, the count is unavailable while a managed file is unreadable.
    assert hass.states.get(ids["sentence_count"]).state == STATE_UNAVAILABLE

    bad.unlink()
    broken.unlink()
    await hass.services.async_call(
        "button", "press", {"entity_id": ids["reload"]}, blocking=True,
        context=Context(user_id=hass_admin_user.id),
    )
    await hass.async_block_till_done()
    assert hass.states.get(ids["validation_errors"]).state == "0"
    assert hass.states.get(ids["validation_problem"]).state == STATE_OFF
    assert hass.states.get(ids["sentence_count"]).state == "1"


async def test_restricted_household_read_hides_validation_entities(hass: HomeAssistant, setup) -> None:
    entry, ids, _ = setup
    hass.config_entries.async_update_entry(entry, options={CONF_ALLOW_HOUSEHOLD_READ: False})
    await hass.async_block_till_done()
    for key in ("sentence_count", "validation_errors", "validation_problem", "last_change"):
        assert hass.states.get(ids[key]).state == STATE_UNAVAILABLE, key
    hass.config_entries.async_update_entry(entry, options={})
    await hass.async_block_till_done()
    assert hass.states.get(ids["validation_problem"]).state == STATE_OFF
    assert hass.states.get(ids["validation_errors"]).state == "0"


async def test_diagnostics_hold_counts_only(hass: HomeAssistant, setup, hass_admin_user) -> None:
    entry, _, _ = setup
    storage = hass.data[DOMAIN]["storage"]
    await storage.create({"language": "en", "intent": "SyntheticPrivateIntent", "sentences": [PRIVATE]})
    _write(hass, "ha_sentence_manager_SyntheticBad.yaml",
           "intents:\n  SyntheticBad:\n    data:\n      - sentences: ['" + PRIVATE + " (']\n")
    hass.config_entries.async_update_entry(
        entry, options={CONF_ALLOW_HOUSEHOLD_READ: False, "household_read_users": [hass_admin_user.id]}
    )
    await hass.async_block_till_done()
    result = await diagnostics.async_get_config_entry_diagnostics(hass, entry)
    text = json.dumps(result)
    for secret in (PRIVATE, "SyntheticPrivateIntent", "SyntheticBad", hass_admin_user.id,
                   hass.config.config_dir, "custom_sentences", '"en"'):
        assert secret not in text, secret
    assert result["options"] == {"allow_household_read": False, "household_read_users": 1}
    assert result["validation"]["entries"] == 2
    assert result["validation"]["errors"] == 1
    assert result["validation"]["languages"] == 1


def test_icons_and_translations_cover_every_entity() -> None:
    icons = json.loads((COMPONENT / "icons.json").read_text(encoding="utf-8"))
    expected = {
        "binary_sensor": {"validation_problem"},
        "button": {"reload"},
        "sensor": {"sentence_count", "validation_errors", "last_change"},
    }
    assert {platform: set(keys) for platform, keys in icons["entity"].items()} == expected
    assert set(icons["services"]) == {"reload", "create_sentence", "update_sentence", "delete_sentence", "list_sentences"}
    for language in ("en", "pl"):
        names = json.loads((COMPONENT / "translations" / f"{language}.json").read_text(encoding="utf-8"))["entity"]
        assert {platform: set(keys) for platform, keys in names.items()} == expected, language
