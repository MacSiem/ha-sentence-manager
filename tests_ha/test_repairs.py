"""5.4.2 repairs: shown only while the user has to act, with the cause and
what to do in words, counts only, and removed once the problem is gone."""

from __future__ import annotations

import json
import os
from pathlib import Path
import re
from unittest.mock import AsyncMock

import pytest
from homeassistant.core import Context, HomeAssistant
from homeassistant.helpers import issue_registry as ir
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_sentence_manager.config_flow import CONF_ALLOW_HOUSEHOLD_READ
from custom_components.ha_sentence_manager.const import DOMAIN
from custom_components.ha_sentence_manager.issues import ISSUE_FOLDER, ISSUE_VALIDATION

COMPONENT = Path(__file__).resolve().parents[1] / "custom_components" / DOMAIN
PRIVATE = "Synthetic private phrase"


@pytest.fixture
async def setup(hass: HomeAssistant, tmp_path):
    hass.config.config_dir = str(tmp_path)
    assert await async_setup_component(hass, "homeassistant", {})
    entry = MockConfigEntry(domain=DOMAIN, unique_id=DOMAIN, title="HA Sentence Manager")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    hass.services.async_register("conversation", "reload", AsyncMock())
    return entry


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


def _issue(hass: HomeAssistant, issue_id: str):
    return ir.async_get(hass).async_get_issue(DOMAIN, issue_id)


async def test_no_repair_while_everything_loads(hass: HomeAssistant, setup) -> None:
    storage = hass.data[DOMAIN]["storage"]
    await storage.create({"language": "en", "intent": "SyntheticOk", "sentences": ["synthetic ok"]})
    await hass.async_block_till_done()
    assert _issue(hass, ISSUE_VALIDATION) is None
    assert _issue(hass, ISSUE_FOLDER) is None


async def test_validation_repair_counts_only_and_clears_itself(
    hass: HomeAssistant, setup, hass_admin_user
) -> None:
    bad = _write(hass, "ha_sentence_manager_SyntheticBad.yaml",
                 "intents:\n  SyntheticBad:\n    data:\n      - sentences:\n          - '" + PRIVATE + " ('\n          - '  '\n")
    broken = _write(hass, "ha_sentence_manager_SyntheticBroken.yaml", "intents: [unclosed\n")
    await _reload(hass, hass_admin_user)
    issue = _issue(hass, ISSUE_VALIDATION)
    assert issue is not None
    assert issue.severity is ir.IssueSeverity.ERROR
    assert issue.is_fixable is False
    assert issue.translation_key == ISSUE_VALIDATION
    assert issue.translation_placeholders == {
        "errors": "3", "languages": "1", "unreadable_file": "1",
        "invalid_structure": "0", "blank_sentence": "1", "invalid_sentence_template": "1",
    }
    text = json.dumps(issue.translation_placeholders)
    for secret in (PRIVATE, "SyntheticBad", "custom_sentences", hass.config.config_dir):
        assert secret not in text, secret

    bad.unlink()
    broken.unlink()
    await _reload(hass, hass_admin_user)
    assert _issue(hass, ISSUE_VALIDATION) is None


async def test_validation_repair_ignores_the_household_read_policy(
    hass: HomeAssistant, setup, hass_admin_user
) -> None:
    """The repair is for administrators; hiding data from the household must
    not hide a problem that stops Assist."""
    hass.config_entries.async_update_entry(setup, options={CONF_ALLOW_HOUSEHOLD_READ: False})
    await hass.async_block_till_done()
    _write(hass, "ha_sentence_manager_SyntheticBroken.yaml", "intents: [unclosed\n")
    await _reload(hass, hass_admin_user)
    assert _issue(hass, ISSUE_VALIDATION) is not None


async def test_symlinked_folder_raises_the_folder_repair_until_fixed(
    hass: HomeAssistant, setup, hass_admin_user, tmp_path
) -> None:
    elsewhere = tmp_path / "elsewhere"
    elsewhere.mkdir()
    folder = Path(hass.config.config_dir) / "custom_sentences"
    os.symlink(elsewhere, folder)
    await _reload(hass, hass_admin_user)
    issue = _issue(hass, ISSUE_FOLDER)
    assert issue is not None and issue.translation_key == ISSUE_FOLDER
    assert issue.severity is ir.IssueSeverity.ERROR

    folder.unlink()
    folder.mkdir()
    await _reload(hass, hass_admin_user)
    assert _issue(hass, ISSUE_FOLDER) is None


async def test_unload_removes_the_repairs(hass: HomeAssistant, setup, hass_admin_user) -> None:
    _write(hass, "ha_sentence_manager_SyntheticBroken.yaml", "intents: [unclosed\n")
    await _reload(hass, hass_admin_user)
    assert _issue(hass, ISSUE_VALIDATION) is not None
    assert await hass.config_entries.async_unload(setup.entry_id)
    await hass.async_block_till_done()
    assert _issue(hass, ISSUE_VALIDATION) is None


@pytest.mark.parametrize("language", ["en", "pl"])
def test_every_repair_explains_the_cause_and_what_to_do(language: str) -> None:
    data = json.loads((COMPONENT / "translations" / f"{language}.json").read_text(encoding="utf-8"))
    issues = data["issues"]
    assert set(issues) == {ISSUE_VALIDATION, ISSUE_FOLDER}
    marker = "What to do:" if language == "en" else "Co zrobić:"
    for key, issue in issues.items():
        assert issue["title"].strip(), key
        cause, _, action = issue["description"].partition(marker)
        assert len(cause.strip()) > 80 and len(action.strip()) > 60, key
        assert "Reload sentences" in action or "Przeładuj zdania" in action, key
    placeholders = set(re.findall(r"\{(\w+)\}", issues[ISSUE_VALIDATION]["description"]))
    assert placeholders == {"errors", "languages", "unreadable_file", "invalid_structure",
                            "blank_sentence", "invalid_sentence_template"}
    assert not re.findall(r"\{(\w+)\}", issues[ISSUE_FOLDER]["description"])
    # Service errors the user can act on say what to do next.
    for key in ("sentence_not_found", "sentence_conflict", "blank_sentence", "invalid_sentence_template"):
        assert len(re.split(r"(?<=[.!?])\s", data["exceptions"][key]["message"].strip())) >= 2, key
