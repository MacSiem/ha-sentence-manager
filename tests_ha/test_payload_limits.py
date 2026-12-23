"""Sentence entries have upper bounds that no normal entry reaches.

Create and update (card WebSocket commands and services) reject an oversized
entry with a readable message and write nothing; a large but normal entry is
saved as before.
"""

from __future__ import annotations

import logging
from pathlib import Path
import re
from unittest.mock import AsyncMock

import pytest
import voluptuous as vol
from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_sentence_manager.const import DOMAIN
from custom_components.ha_sentence_manager.storage import MAX_SLOT_DEPTH
from custom_components.ha_sentence_manager.websocket_api import (
    MAX_RESPONSE_LENGTH,
    MAX_SENTENCE_LENGTH,
    MAX_SENTENCES,
    MAX_SLOT_NAME_LENGTH,
    MAX_SLOT_VALUE_LENGTH,
    MAX_SLOTS,
)

# A long entry a real user could write: a few dozen alternatives with long
# templates, several slots and a long response.
NORMAL = {
    "sentences": [f"(turn|switch) on [the] lamp number {i} in (the|our) living room" for i in range(50)]
    + ["x" * 480],
    "slots": {f"slot_{i}": f"value {i}" for i in range(5)},
    "response": "Done. " * 200,
}

OVERSIZED = [
    ({"sentences": ["turn on qa"] * (MAX_SENTENCES + 1)}, f"at most {MAX_SENTENCES} sentences"),
    ({"sentences": ["a" * (MAX_SENTENCE_LENGTH + 1)]}, f"at most {MAX_SENTENCE_LENGTH} characters"),
    ({"slots": {f"s{i}": "v" for i in range(MAX_SLOTS + 1)}}, f"at most {MAX_SLOTS} slots"),
    ({"slots": {"s" * (MAX_SLOT_NAME_LENGTH + 1): "v"}}, f"at most {MAX_SLOT_NAME_LENGTH} characters"),
    ({"slots": {"area": "v" * (MAX_SLOT_VALUE_LENGTH + 1)}}, f"at most {MAX_SLOT_VALUE_LENGTH} characters"),
    ({"response": "r" * (MAX_RESPONSE_LENGTH + 1)}, f"at most {MAX_RESPONSE_LENGTH} characters"),
]


def _files(hass: HomeAssistant) -> dict[str, bytes]:
    root = Path(hass.config.config_dir) / "custom_sentences"
    if not root.exists():
        return {}
    # Without the ID files: a read in the background may rewrite those at any time.
    return {str(p.relative_to(root)): p.read_bytes() for p in root.rglob("[!.]*.yaml") if p.is_file()}


@pytest.fixture
async def setup(hass: HomeAssistant, tmp_path):
    hass.config.config_dir = str(tmp_path)
    assert await async_setup_component(hass, "homeassistant", {})
    entry = MockConfigEntry(domain=DOMAIN, unique_id=DOMAIN, title="HA Sentence Manager")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    hass.services.async_register("conversation", "reload", AsyncMock())


async def _ws(client, msg_id: int, **payload):
    await client.send_json({"id": msg_id, **payload})
    return await client.receive_json()


async def test_websocket_create_and_update_accept_a_large_normal_entry(hass, setup, hass_ws_client):
    client = await hass_ws_client(hass)
    created = await _ws(client, 1, type="ha_sentence_manager/create", language="en",
                        intent="HassTurnOn", **NORMAL)
    assert created["success"], created
    listed = (await _ws(client, 2, type="ha_sentence_manager/list", language="en"))["result"]
    assert listed[0]["sentences"] == NORMAL["sentences"]
    updated = await _ws(client, 3, type="ha_sentence_manager/update", sentence_id=created["result"]["id"],
                        revision=listed[0]["revision"],
                        patch={**NORMAL, "sentences": NORMAL["sentences"][::-1], "response": None})
    assert updated["success"] and updated["result"] == {"ok": True}, updated


@pytest.mark.parametrize(("oversized", "message"), OVERSIZED)
async def test_websocket_create_rejects_an_oversized_entry(hass, setup, hass_ws_client, oversized, message):
    client = await hass_ws_client(hass)
    payload = {"sentences": ["turn on qa"], **oversized}
    result = await _ws(client, 1, type="ha_sentence_manager/create", language="en",
                       intent="HassTurnOn", **payload)
    assert not result["success"]
    assert result["error"]["code"] == "invalid_format"
    assert message in result["error"]["message"], result["error"]["message"]
    assert _files(hass) == {}


@pytest.mark.parametrize(("oversized", "message"), OVERSIZED)
async def test_websocket_update_rejects_an_oversized_patch(hass, setup, hass_ws_client, oversized, message):
    client = await hass_ws_client(hass)
    created = await _ws(client, 1, type="ha_sentence_manager/create", language="en",
                        intent="HassTurnOn", sentences=["turn on qa"])
    revision = (await _ws(client, 2, type="ha_sentence_manager/list", language="en"))["result"][0]["revision"]
    before = _files(hass)
    result = await _ws(client, 3, type="ha_sentence_manager/update", sentence_id=created["result"]["id"],
                       revision=revision, patch=oversized)
    assert not result["success"]
    assert result["error"]["code"] == "invalid_format"
    assert message in result["error"]["message"], result["error"]["message"]
    assert _files(hass) == before


@pytest.mark.parametrize(("oversized", "message"), OVERSIZED)
async def test_services_reject_an_oversized_entry(hass, setup, oversized, message):
    with pytest.raises(vol.Invalid, match=message):
        await hass.services.async_call(
            DOMAIN, "create_sentence",
            {"language": "en", "intent": "HassTurnOn", "sentences": ["turn on qa"], **oversized},
            blocking=True, return_response=True,
        )
    assert _files(hass) == {}
    created = await hass.services.async_call(
        DOMAIN, "create_sentence",
        {"language": "en", "intent": "HassTurnOn", "sentences": ["turn on qa"]},
        blocking=True, return_response=True,
    )
    before = _files(hass)
    with pytest.raises(vol.Invalid, match=message):
        await hass.services.async_call(
            DOMAIN, "update_sentence", {"sentence_id": created["id"], **oversized},
            blocking=True, return_response=True,
        )
    assert _files(hass) == before


async def test_typed_slot_values_round_trip_over_the_websocket(hass, setup, hass_ws_client):
    """Numbers, lists and maps in slots come back as they were sent; depth and size are limited."""
    client = await hass_ws_client(hass)
    entry = {"type": "ha_sentence_manager/create", "language": "en", "intent": "HassTurnOn", "sentences": ["turn on qa"]}
    slots = {"level": 50, "domain": ["light", "switch"], "deep": {"a": [1, {"b: c": None}]}, "name": "Lamp: #1 💡"}
    reply = await _ws(client, 1, **entry, slots=slots)
    assert reply["success"], reply
    rows = (await _ws(client, 2, type="ha_sentence_manager/list"))["result"]
    assert rows[-1]["slot_values"] == slots
    assert rows[-1]["slots"]["level"] == "50"

    deep = "x"
    for _ in range(12):
        deep = [deep]
    for msg_id, bad in ((3, {"a": deep}), (4, {"a": ["v" * MAX_SLOT_VALUE_LENGTH]})):
        reply = await _ws(client, msg_id, **entry, slots=bad)
        assert not reply["success"]


async def test_the_card_explains_the_refusal_with_the_real_limits(hass, setup, hass_ws_client):
    """The code Home Assistant sends for a refused entry has its own text in the card."""
    client = await hass_ws_client(hass)
    reply = await _ws(client, 1, type="ha_sentence_manager/create", language="en", intent="HassTurnOn",
                      sentences=["a" * (MAX_SENTENCE_LENGTH + 1)])
    card = Path(__file__).parents[1] / "custom_components/ha_sentence_manager/www/ha-sentence-manager.js"
    reasons = card.read_text(encoding="utf-8").split("_importFailureReason(code) {")[1].split("};")[0]
    texts = re.search(rf"{reply['error']['code']}: \['(.+)',\s*'(.+)'\]", reasons)
    assert texts, reply["error"]["code"]
    limits = [MAX_SENTENCES, MAX_SENTENCE_LENGTH, MAX_SLOTS, MAX_SLOT_NAME_LENGTH, MAX_SLOT_VALUE_LENGTH, MAX_RESPONSE_LENGTH]
    for text in texts.groups():
        assert [int(number) for number in re.findall(r"\d+", text)] == limits


async def test_card_edits_keep_types_and_the_action_saves_what_it_gets(hass, setup, hass_ws_client):
    client = await hass_ws_client(hass)

    async def row():
        nonlocal msg_id
        msg_id += 1
        return (await _ws(client, msg_id, type="ha_sentence_manager/list"))["result"][0]

    msg_id = 1
    # A browser writes 1e16 as a whole number.
    reply = await _ws(client, 1, type="ha_sentence_manager/create", language="en", intent="HassTurnOn",
                      sentences=["turn on qa"], slots={"level": 50, "large": 10**16})
    assert reply["success"], reply
    saved = await row()
    assert saved["slot_values"] == {"level": 50, "large": 1e16}

    msg_id += 1
    reply = await _ws(client, msg_id, type="ha_sentence_manager/update", sentence_id=saved["id"],
                      revision=saved["revision"], patch={"slots": {"level": "50", "large": 10**16}})
    assert reply["result"] == {"ok": True}, reply
    assert (await row())["slot_values"] == {"level": 50, "large": 1e16}

    await hass.services.async_call(
        DOMAIN, "update_sentence", {"sentence_id": saved["id"], "slots": {"level": "50"}}, blocking=True,
    )
    after = await row()
    assert after["slots"] == {"level": "50"}
    assert "slot_values" not in after


async def test_slots_as_deep_as_the_limit_are_saved_and_read_back(hass, setup, hass_ws_client):
    client = await hass_ws_client(hass)
    deep = "x"
    for _ in range(MAX_SLOT_DEPTH):
        deep = [deep]
    entry = {"type": "ha_sentence_manager/create", "language": "en", "intent": "HassTurnOn", "sentences": ["turn on qa"]}
    reply = await _ws(client, 1, **entry, slots={"a": deep})
    assert reply["success"], reply
    row, = (await _ws(client, 2, type="ha_sentence_manager/list"))["result"]
    assert row["slot_values"] == {"a": deep}
    reply = await _ws(client, 3, **entry, slots={"a": [deep]})
    assert reply["error"]["code"] == "invalid_format"


async def test_a_refused_entry_is_not_quoted_in_the_log(hass, setup, hass_ws_client, caplog):
    client = await hass_ws_client(hass)
    created = await _ws(client, 1, type="ha_sentence_manager/create", language="en", intent="HassTurnOn",
                        sentences=["turn on qa"])
    revision = (await _ws(client, 2, type="ha_sentence_manager/list"))["result"][0]["revision"]
    private = "private 4711 " * 200
    replies = [
        await _ws(client, 3, type="ha_sentence_manager/create", language="en", intent="HassTurnOn", sentences=[private]),
        await _ws(client, 4, type="ha_sentence_manager/create", language="en", intent="HassTurnOn", sentences=private),
        await _ws(client, 5, type="ha_sentence_manager/update", sentence_id=created["result"]["id"], revision=revision,
                  patch={"sentences": ["ok"], "slots": {"a": private}}),
        await _ws(client, 6, type="ha_sentence_manager/update", sentence_id=created["result"]["id"], revision=revision,
                  patch=private),
    ]
    assert [reply["error"]["code"] for reply in replies] == ["invalid_format"] * 4
    # Home Assistant prints every message at debug level; that is off by default.
    logged = [record.getMessage() for record in caplog.records if record.levelno > logging.DEBUG]
    assert "4711" not in "\n".join(logged)
    assert "4711" not in str(replies)
