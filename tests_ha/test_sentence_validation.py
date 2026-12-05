"""Unloadable sentence templates are rejected before anything is written.

Home Assistant loads every file in ``custom_sentences/<lang>/`` together, so
one blank or unbalanced template stops every Assist request in that language.
"""

from __future__ import annotations

from pathlib import Path
from unittest.mock import AsyncMock

import pytest
import yaml
from homeassistant.core import Context, HomeAssistant
from homeassistant.exceptions import ServiceValidationError
from homeassistant.helpers import intent
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry, async_capture_events

from custom_components.ha_sentence_manager.const import DOMAIN, EVENT_SENTENCES_CHANGED

BLANK = ["   ", "\t"]
UNBALANCED = ["turn on (qa lamp", "turn on [qa", "{", "qa lamp )"]


def _sentence_dir(hass: HomeAssistant) -> Path:
    return Path(hass.config.config_dir) / "custom_sentences"


def _files(hass: HomeAssistant) -> dict[str, bytes]:
    """Sentence YAML files Assist loads (dot-prefixed ID sidecars excluded)."""
    root = _sentence_dir(hass)
    if not root.exists():
        return {}
    return {
        str(p.relative_to(root)): p.read_bytes()
        for p in root.rglob("*.yaml")
        if p.is_file() and not p.name.startswith(".")
    }


async def _setup_entry(hass: HomeAssistant, tmp_path) -> None:
    hass.config.config_dir = str(tmp_path)
    assert await async_setup_component(hass, "homeassistant", {})
    entry = MockConfigEntry(domain=DOMAIN, unique_id=DOMAIN, title="HA Sentence Manager")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()


@pytest.fixture
async def setup(hass: HomeAssistant, tmp_path):
    await _setup_entry(hass, tmp_path)
    reload_service = AsyncMock()
    hass.services.async_register("conversation", "reload", reload_service)
    return reload_service


async def _create(hass, sentences, **extra):
    return await hass.services.async_call(
        DOMAIN, "create_sentence",
        {"language": "en", "intent": "HassTurnOn", "sentences": sentences, **extra},
        blocking=True, return_response=True,
    )


@pytest.mark.parametrize("sentences", [[text] for text in BLANK + UNBALANCED] + [["turn on qa", "  "]])
async def test_service_create_rejects_unloadable_templates(hass, setup, sentences):
    reload_service = setup
    events = async_capture_events(hass, EVENT_SENTENCES_CHANGED)
    with pytest.raises(ServiceValidationError) as err:
        await _create(hass, sentences)
    blank = not all(text.strip() for text in sentences)
    assert err.value.translation_domain == DOMAIN
    assert err.value.translation_key == ("blank_sentence" if blank else "invalid_sentence_template")
    if not blank:
        assert err.value.translation_placeholders == {"sentence": sentences[0].strip()}
    assert not _sentence_dir(hass).exists()
    assert reload_service.await_count == 0
    assert events == []


async def test_service_create_still_saves_valid_templates(hass, setup):
    sentences = ["turn on [the] (qa|test) lamp", "set {name} to {brightness}%"]
    created = await _create(hass, sentences)
    saved = yaml.safe_load((_sentence_dir(hass) / "en" / "ha_sentence_manager_HassTurnOn.yaml").read_text())
    assert saved["intents"]["HassTurnOn"]["data"] == [{"sentences": sentences, "slots": {}}]
    assert created["id"].startswith("en:HassTurnOn:v2_")


async def test_service_update_rejects_unloadable_templates_and_keeps_file(hass, setup):
    sentence_id = (await _create(hass, ["turn on qa"]))["id"]
    before = _files(hass)
    for sentences, key in ((["  "], "blank_sentence"), (["turn on qa", ""], "blank_sentence"),
                           (["turn on (qa"], "invalid_sentence_template")):
        with pytest.raises(ServiceValidationError) as err:
            await hass.services.async_call(
                DOMAIN, "update_sentence", {"sentence_id": sentence_id, "sentences": sentences},
                blocking=True,
            )
        assert err.value.translation_key == key
        assert _files(hass) == before


async def test_translations_cover_template_errors():
    import json

    component = Path(__file__).resolve().parents[1] / "custom_components" / DOMAIN
    for language in ("en", "pl"):
        strings = json.loads((component / "translations" / f"{language}.json").read_text())
        assert strings["exceptions"]["blank_sentence"]["message"]
        assert "{sentence}" in strings["exceptions"]["invalid_sentence_template"]["message"]


@pytest.mark.parametrize("sentences", [["  "], ["turn on (qa lamp"], ["turn on [qa"], ["{"]])
async def test_websocket_create_rejects_unloadable_templates(hass, setup, hass_ws_client, sentences):
    client = await hass_ws_client(hass)
    await client.send_json({
        "id": 1, "type": "ha_sentence_manager/create",
        "language": "en", "intent": "HassTurnOn", "sentences": sentences,
    })
    result = await client.receive_json()
    assert not result["success"]
    assert result["error"]["code"] == "invalid_payload"
    assert result["error"]["translation_key"] in {"blank_sentence", "invalid_sentence_template"}
    assert result["error"]["translation_domain"] == DOMAIN
    assert _files(hass) == {}


async def test_websocket_update_rejects_unloadable_templates(hass, setup, hass_ws_client):
    client = await hass_ws_client(hass)
    await client.send_json({
        "id": 1, "type": "ha_sentence_manager/create",
        "language": "en", "intent": "HassTurnOn", "sentences": ["turn on qa"],
    })
    sentence_id = (await client.receive_json())["result"]["id"]
    await client.send_json({"id": 2, "type": "ha_sentence_manager/list", "language": "en"})
    revision = (await client.receive_json())["result"][0]["revision"]
    before = _files(hass)
    for msg_id, sentences in ((3, ["  "]), (4, ["turn on (qa lamp"])):
        await client.send_json({
            "id": msg_id, "type": "ha_sentence_manager/update", "sentence_id": sentence_id,
            "revision": revision, "patch": {"sentences": sentences},
        })
        result = await client.receive_json()
        assert not result["success"]
        assert result["error"]["code"] == "invalid_payload"
        assert result["error"]["translation_key"] in {"blank_sentence", "invalid_sentence_template"}
        assert _files(hass) == before


class _PingHandler(intent.IntentHandler):
    intent_type = "QaPing"

    async def async_handle(self, intent_obj):
        response = intent_obj.create_response()
        response.async_set_speech("pong")
        return response


async def test_assist_keeps_working_after_a_rejected_create(hass, tmp_path):
    pytest.importorskip("hassil")
    pytest.importorskip("home_assistant_intents")
    from homeassistant.components import conversation

    # conversation.reload re-reads configuration.yaml.
    (tmp_path / "configuration.yaml").write_text("", encoding="utf-8")
    await _setup_entry(hass, tmp_path)
    intent.async_register(hass, _PingHandler())
    await hass.services.async_call(
        DOMAIN, "create_sentence",
        {"language": "en", "intent": "QaPing", "sentences": ["qa ping"]},
        blocking=True, return_response=True,
    )

    async def ask() -> str:
        result = await conversation.async_converse(hass, "qa ping", None, Context(), language="en")
        return result.response.speech["plain"]["speech"]

    assert await ask() == "pong"
    for template in ("   ", "turn on (qa lamp"):
        with pytest.raises(ServiceValidationError):
            await hass.services.async_call(
                DOMAIN, "create_sentence",
                {"language": "en", "intent": "QaPing", "sentences": [template]},
                blocking=True, return_response=True,
            )
    await hass.services.async_call("conversation", "reload", {}, blocking=True)
    assert await ask() == "pong"
