"""Every state of a sentence file against every operation (5.4.3).

A file that cannot be read is left out of the list and counted by the repair.
No operation changes it or its ID file, the reason names the file, and nothing
of its content reaches the log. Synthetic data only.
"""

from __future__ import annotations

import asyncio
import logging
import os
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
import yaml
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers import issue_registry as ir
from homeassistant.setup import async_setup_component
from pytest_homeassistant_custom_component.common import MockConfigEntry

from custom_components.ha_sentence_manager import diagnostics
from custom_components.ha_sentence_manager.const import DOMAIN
from custom_components.ha_sentence_manager.issues import ISSUE_VALIDATION

SECRET = "SECRET4711"
FILE = "custom_sentences/en/ha_sentence_manager_Bad.yaml"
HEAD = "language: en\nintents:\n  Bad:\n    data:\n"


def slot(value: str) -> bytes:
    return f"{HEAD}    - sentences: [{SECRET}]\n      slots:\n        a: {value}\n".encode()


def deep(depth: int) -> bytes:
    return slot("[" * depth + SECRET + "]" * depth)


# Content, or None for a missing file; and what the log says about it.
UNREADABLE = {
    "bad yaml": (f'intents: "{SECRET}\n'.encode(), "ScannerError at line"),
    "bool": (slot(f"!!bool {SECRET}"), "KeyError at line 7, column 12"),
    "empty int": (slot('!!int ""'), "at line 7, column 12"),
    "float": (slot(f"!!float {SECRET}"), "ValueError at line 7, column 12"),
    "timestamp": (slot(f"!!timestamp {SECRET}"), "AttributeError at line 7, column 12"),
    "impossible date": (slot("2026-13-45"), "ValueError at line 7, column 12"),
    "impossible zone": (slot("2001-01-01 00:00:00 +99:00"), "ValueError at line 7, column 12"),
    "bad sentence": (f"{HEAD}    - sentences: [!!bool {SECRET}]\n".encode(), "KeyError at line 5, column 19"),
    "list key": (f"intents:\n  ? [{SECRET}]\n  : data: []\n".encode(), "ConstructorError at line 2"),
    "nested 1000": (deep(1000), "RecursionError"),
    "not utf-8": (HEAD.encode() + f"    - sentences: [{SECRET} ".encode() + b"\xff]\n", "ReaderError at line 5"),
    "no permission": (None, "PermissionError"),
    "lone surrogate": (f'{HEAD}    - sentences: ["{SECRET} \\ud800"]\n'.encode(), "UnicodeEncodeError in entry 1"),
    "text": (SECRET.encode(), "not a mapping"),
    "list": (f"- {SECRET}\n".encode(), "not a mapping"),
    "intents list": (f"intents: [{SECRET}]\n".encode(), "intents is not a mapping"),
    "intent list": (f"intents:\n  Bad: [{SECRET}]\n".encode(), "no list of entries"),
    "intent text": (f"intents:\n  Bad: {SECRET}\n".encode(), "no list of entries"),
    "data mapping": (f"intents:\n  Bad:\n    data: {{sentences: [{SECRET}]}}\n".encode(), "no list of entries"),
}


def folder(hass) -> Path:
    return Path(hass.config.config_dir) / "custom_sentences" / "en"


def both(hass) -> list[bytes]:
    names = ("ha_sentence_manager_Bad.yaml", ".ha_sentence_manager_Bad.meta.yaml")
    return [(folder(hass) / name).read_bytes() for name in names]


@pytest.fixture
async def setup(hass, tmp_path, hass_ws_client):
    hass.config.config_dir = str(tmp_path)
    assert await async_setup_component(hass, "homeassistant", {})
    entry = MockConfigEntry(domain=DOMAIN, unique_id=DOMAIN)
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    hass.services.async_register("conversation", "reload", AsyncMock())
    client = await hass_ws_client(hass)

    async def ws(command: str, **data):
        await client.send_json_auto_id({"type": f"{DOMAIN}/{command}", **data})
        reply = await client.receive_json()
        return reply["result"] if reply["success"] else reply["error"]

    async def action(name: str, *, answer: bool = True, **data):
        return await hass.services.async_call(DOMAIN, name, data, blocking=True, return_response=answer)

    ids = {}
    for intent in ("Good", "Bad"):
        ids[intent] = (await ws("create", language="en", intent=intent, sentences=[f"{intent} one"]))["id"]
    return entry, ws, action, ids


async def check_private_log(caplog, place: str | None) -> None:
    records = [r for r in caplog.records if r.levelno > logging.DEBUG]
    text = "\n".join(r.getMessage() for r in records)
    assert SECRET not in text
    assert not [r for r in records if r.exc_info], text
    if place:
        lines = [line for line in text.splitlines() if "Failed to load" in line]
        assert len(lines) == 1, "reported once, not on every read"
        assert "ha_sentence_manager_Bad.yaml" in lines[0] and place in lines[0]


@pytest.mark.parametrize("state", UNREADABLE)
async def test_an_unreadable_file_is_named_and_never_changed(hass, setup, caplog, state):
    entry, ws, action, ids = setup
    content, place = UNREADABLE[state]
    path = folder(hass) / "ha_sentence_manager_Bad.yaml"
    good = path.read_bytes()
    revision = next(row["revision"] for row in await ws("list") if row["intent"] == "Bad")
    if content is None:
        if os.geteuid() == 0:
            pytest.skip("root reads every file")
        content = good
        path.chmod(0)
    else:
        path.write_bytes(content)
    meta = folder(hass) / ".ha_sentence_manager_Bad.meta.yaml"
    before = meta.read_bytes()
    caplog.clear()

    # List: the other file stays, over the WebSocket and as an action.
    assert [row["id"] for row in await ws("list")] == [ids["Good"]]
    assert [row["id"] for row in (await action("list_sentences"))["sentences"]] == [ids["Good"]]

    # Every change is refused for the real reason.
    entry_data = {"language": "en", "intent": "Bad", "sentences": ["Bad two"]}
    target = {"sentence_id": ids["Bad"]}
    for command, data in (
        ("create", entry_data),
        ("update", {**target, "patch": {"response": "x"}, "revision": revision}),
        ("delete", {**target, "revision": revision}),
    ):
        error = await ws(command, **data)
        assert error["code"] == "file_unreadable", (command, error)
        assert error["translation_key"] == "sentence_file_unreadable"
        assert error["translation_placeholders"] == {"file": FILE}
        assert SECRET not in str(error)
    for name, data in (
        ("create_sentence", entry_data),
        ("update_sentence", {**target, "response": "x"}),
        ("update_sentence", {**target, "response": "x", "revision": revision}),
        ("delete_sentence", target),
    ):
        with pytest.raises(HomeAssistantError) as err:
            await action(name, **data)
        assert err.value.translation_key == "sentence_file_unreadable", name
        assert err.value.translation_placeholders == {"file": FILE}
        assert err.value.__suppress_context__ and err.value.__cause__ is None

    # Reload, entities, repair and diagnostics.
    await action("reload", answer=False)
    await hass.async_block_till_done()
    registry = er.async_get(hass)
    states = {
        entity.unique_id.removeprefix(f"{entry.entry_id}_"): hass.states.get(entity.entity_id).state
        for entity in registry.entities.values() if entity.platform == DOMAIN
    }
    assert states["validation_problem"] == "on"
    assert states["validation_errors"] == "1"
    assert states["sentence_count"] == "unavailable"
    assert ir.async_get(hass).async_get_issue(DOMAIN, ISSUE_VALIDATION)
    report = await diagnostics.async_get_config_entry_diagnostics(hass, entry)
    assert report["validation"]["errors"] == 1
    assert report["last_update_success"] is True

    path.chmod(0o600)
    assert both(hass) == [content, before]
    await check_private_log(caplog, place)
    # Correcting the file brings the entry back with its ID.
    path.write_bytes(good)
    assert [row["id"] for row in await ws("list")] == [ids["Bad"], ids["Good"]]


READABLE = {
    "missing": (None, 0),
    "empty": (b"", 0),
    "comment": (b"# nothing yet\n", 0),
    "no intents": (b"language: en\n", 0),
    "null intents": (b"language: en\nintents:\n", 0),
    "null intent": (b"intents:\n  Bad:\n", 0),
    "null data": (b"intents:\n  Bad:\n    data:\n", 0),
    "healthy": (slot("b"), 1),
    "alias loop": (slot("&x [*x]"), 1),
    "date": (slot("2026-12-23"), 1),
    "entry of a wrong kind": (HEAD.encode() + b"    - just text\n    - {slots: {a: b}}\n", 0),
    "other intent of a wrong kind": (b"intents:\n  Bad:\n    data: []\n  Other: [1]\n", 0),
    "nested 60": (deep(60), 1),
}


@pytest.mark.parametrize("state", READABLE)
async def test_a_readable_file_takes_every_change_and_keeps_its_content(hass, setup, caplog, state):
    entry, ws, action, ids = setup
    content, rows = READABLE[state]
    path = folder(hass) / "ha_sentence_manager_Bad.yaml"
    path.unlink() if content is None else path.write_bytes(content)
    caplog.clear()

    async def listed():
        return [row for row in await ws("list") if row["intent"] == "Bad"]

    before = await listed()
    assert len(before) == rows
    created = await ws("create", language="en", intent="Bad", sentences=["Bad two"])
    after = await listed()
    assert [row["id"] for row in after] == [*(row["id"] for row in before), created["id"]]
    assert await ws("update", sentence_id=created["id"], revision=after[-1]["revision"], patch={"response": "x"}) == {"ok": True}
    await action("update_sentence", sentence_id=created["id"], slots={"a": "c"})
    row = (await listed())[-1]
    assert (row["response"], row["slots"]) == ("x", {"a": "c"})
    assert await ws("delete", sentence_id=created["id"], revision=row["revision"]) == {"ok": True, "undo": True}
    last = await listed()
    assert [{**r, "revision": 0} for r in last] == [{**r, "revision": 0} for r in before]
    if state.startswith("entry of"):
        assert "just text" in path.read_text()
    if state.startswith("other intent"):
        assert "Other" in path.read_text()
    assert (await diagnostics.async_get_config_entry_diagnostics(hass, entry))["validation"] is not None
    await check_private_log(caplog, None)


@pytest.mark.parametrize("depth", [*range(60, 400, 20), 400, 600, 1000])
async def test_deep_nesting_is_either_handled_or_refused_as_a_whole(hass, setup, caplog, depth):
    """Where Python's limit falls depends on the version, the outcome does not."""
    _, ws, _, ids = setup
    path = folder(hass) / "ha_sentence_manager_Bad.yaml"
    path.write_bytes(deep(depth))
    rows = await ws("list")
    assert ids["Good"] in [row["id"] for row in rows]
    listed = [row["id"] for row in rows if row["intent"] == "Bad"]
    before = both(hass)
    created = await ws("create", language="en", intent="Bad", sentences=["Bad two"])
    if "id" in created:
        assert [row["id"] for row in await ws("list") if row["intent"] == "Bad"] == [*listed, created["id"]]
    else:
        assert created["code"] == "file_unreadable"
        assert both(hass) == before
    await check_private_log(caplog, None)


@pytest.mark.parametrize("meta", [
    b"ids: [", b"\xff", b"- 1", b"ids: 5\nfingerprints: 7\nprevious: 3\n", b"ids: [[a], {b: c}, null]\n",
    b"ids: [1]\nfingerprints: [[x], {y: z}]\n", b"ids: &a [*a]\nfingerprints: &b [*b]\n",
    b"ids: " + b"[" * 1000 + b"]" * 1000,
])
async def test_a_damaged_id_file_gets_new_ids_and_stops_nothing(hass, setup, caplog, meta):
    _, ws, _, ids = setup
    (folder(hass) / ".ha_sentence_manager_Bad.meta.yaml").write_bytes(meta)
    first, second = [await ws("list") for _ in range(2)]
    assert [row["intent"] for row in first] == ["Bad", "Good"]
    assert first == second
    assert first[1]["id"] == ids["Good"]
    assert all(isinstance(row["id"], str) and row["id"].count(":") == 2 for row in first)


async def test_an_unusable_intent_name_hides_only_itself(hass, setup):
    _, ws, _, ids = setup
    path = folder(hass) / "ha_sentence_manager_Bad.yaml"
    path.write_text(path.read_text() + "  A/B:\n    data:\n    - sentences: [other]\n")
    assert sorted(row["id"] for row in await ws("list")) == sorted(ids.values())


async def test_an_intent_written_as_a_number_is_changed_in_place(hass, setup):
    _, ws, _, _ = setup
    path = folder(hass) / "ha_sentence_manager_123.yaml"
    path.write_text("intents:\n  123:\n    data:\n    - sentences: [one]\n")
    await ws("create", language="en", intent="123", sentences=["two"])
    rows = [row for row in await ws("list") if row["intent"] == "123"]
    assert [row["sentences"] for row in rows] == [["one"], ["two"]]
    assert await ws("delete", sentence_id=rows[0]["id"], revision=rows[0]["revision"]) == {"ok": True, "undo": True}
    assert path.read_text().count("123") == 1


async def test_a_language_folder_that_cannot_be_read_is_counted(hass, setup):
    if os.geteuid() == 0:
        pytest.skip("root reads every folder")
    entry, ws, _, _ = setup
    folder(hass).chmod(0)
    try:
        assert await ws("list") == []
        error = await ws("create", language="en", intent="Good", sentences=["x"])
        assert error["code"] == "create_failed", error
        report = await diagnostics.async_get_config_entry_diagnostics(hass, entry)
        assert report["validation"]["kinds"]["unreadable_file"] == 1
    finally:
        folder(hass).chmod(0o700)


@pytest.mark.parametrize("intent", ["x" * 300, "A/B", ".."])
async def test_an_impossible_intent_name_is_not_called_an_unreadable_file(hass, setup, intent):
    _, ws, _, _ = setup
    error = await ws("create", language="en", intent=intent, sentences=["x"])
    assert error["code"] == ("create_failed" if len(intent) > 200 else "invalid_payload")


async def test_a_linked_folder_is_a_folder_problem(hass, setup, tmp_path):
    _, ws, action, _ = setup
    root = tmp_path / "custom_sentences"
    root.rename(tmp_path / "elsewhere")
    root.symlink_to(tmp_path / "elsewhere")
    assert (await ws("list"))["code"] == "list_failed"
    assert (await ws("create", language="en", intent="Good", sentences=["x"]))["code"] == "create_failed"
    with pytest.raises(HomeAssistantError) as err:
        await action("create_sentence", language="en", intent="Good", sentences=["x"])
    assert err.value.translation_key == "sentence_files_failed"


async def test_a_text_that_cannot_be_sent_is_refused(hass, setup):
    _, ws, action, ids = setup
    await ws("list")
    before = both(hass)
    with pytest.raises(HomeAssistantError) as err:
        await action("create_sentence", language="en", intent="Bad", sentences=["a \ud800"])
    assert err.value.translation_key == "invalid_sentence"
    with pytest.raises(HomeAssistantError):
        await action("update_sentence", sentence_id=ids["Bad"], response="\ud800")
    assert both(hass) == before


FAILURES = {
    "create": {"language": "en", "intent": "Bad", "sentences": ["x"]},
    "update": {"sentence_id": "en:Bad:1", "patch": {}, "revision": "r"},
    "delete": {"sentence_id": "en:Bad:1", "revision": "r"},
}


@pytest.mark.parametrize("command", ["list", *FAILURES])
@pytest.mark.parametrize("kind", [KeyError, RecursionError, ValueError, OSError])
async def test_an_unexpected_error_is_logged_without_its_text(hass, setup, caplog, command, kind):
    _, ws, action, _ = setup
    storage = hass.data[DOMAIN]["storage"]
    name = {"list": "list_all", "create": "create_or_restore"}.get(command, command)
    with patch.object(storage, name, side_effect=kind(SECRET)):
        error = await ws(command, **FAILURES.get(command, {}))
        expected = "invalid_payload" if kind is ValueError else f"{command}_failed"
        assert error["code"] == ("list_failed" if command == "list" else expected)
        data = {k: v for k, v in FAILURES.get(command, {}).items() if k != "patch"}
        with pytest.raises(HomeAssistantError) as err:
            await action(f"{command}_sentence" + ("s" if command == "list" else ""), **data, **({"response": "x"} if command == "update" else {}))
    assert SECRET not in str(error) + str(err.value) + str(err.value.translation_placeholders)
    assert err.value.__suppress_context__
    await check_private_log(caplog, None)


@pytest.mark.parametrize("command", FAILURES)
async def test_a_conflict_is_reported_as_a_conflict(hass, setup, caplog, command):
    from custom_components.ha_sentence_manager.storage import SentenceConflictError

    _, ws, _, _ = setup
    name = {"create": "create_or_restore"}.get(command, command)
    with patch.object(hass.data[DOMAIN]["storage"], name, side_effect=SentenceConflictError("x")):
        assert (await ws(command, **FAILURES[command]))["code"] == "conflict"
    assert not [r for r in caplog.records if r.levelno >= logging.ERROR]


async def test_a_file_changed_during_a_create_is_a_conflict(hass, setup):
    """Another program rewrites the file between the read and the replace."""
    _, ws, _, _ = setup
    path = folder(hass) / "ha_sentence_manager_Bad.yaml"
    storage = hass.data[DOMAIN]["storage"]
    original = storage._prepare_metadata

    def edited(*args):
        original(*args)
        path.write_text(path.read_text() + "# outside edit\n")

    with patch.object(storage, "_prepare_metadata", side_effect=edited):
        assert (await ws("create", language="en", intent="Bad", sentences=["x"]))["code"] == "conflict"
    assert path.read_text().endswith("# outside edit\n")


async def test_a_failed_reload_after_a_saved_change_says_so(hass, setup, caplog):
    _, ws, action, _ = setup
    hass.services.async_register("conversation", "reload", AsyncMock(side_effect=ValueError(SECRET)))
    with pytest.raises(HomeAssistantError) as err:
        await action("create_sentence", language="en", intent="Bad", sentences=["Bad two"])
    assert err.value.translation_key == "reload_failed"
    assert (await ws("reload"))["code"] == "reload_failed"
    await check_private_log(caplog, None)


def test_every_reason_is_translated():
    import json

    for language in ("en", "pl"):
        texts = json.loads((Path(diagnostics.__file__).parent / "translations" / f"{language}.json").read_text())["exceptions"]
        assert "{file}" in texts["sentence_file_unreadable"]["message"]
        assert texts["sentence_files_failed"]["message"] and texts["reload_failed"]["message"]


HAND_WRITTEN = """language: en
lists:
  colour:
    values: [red, blue]
expansion_rules:
  please: "[please]"
intents:
  Bad:
    data:
    - sentences: ["paint it {colour}"]
      slots: {level: 5, day: 2026-01-02}
      response: painted
      requires_context: {area: {slot: true}}
      excludes_context: {domain: light}
"""


async def undo(ws, row, **data):
    fields = {key: row[key] for key in ("language", "intent", "sentences", "slots", "response")}
    return await ws("create", **{**fields, "undo_of": row["id"], **data})


async def test_deleting_the_last_entry_keeps_the_rest_of_a_hand_written_file(hass, setup):
    _, ws, _, _ = setup
    path = folder(hass) / "ha_sentence_manager_Bad.yaml"
    path.write_text(HAND_WRITTEN)
    before = yaml.safe_load(HAND_WRITTEN)
    row = next(row for row in await ws("list") if row["intent"] == "Bad")
    assert await ws("delete", sentence_id=row["id"], revision=row["revision"]) == {"ok": True, "undo": True}
    assert yaml.safe_load(path.read_text()) == {**before, "intents": {}}
    assert not [row for row in await ws("list") if row["intent"] == "Bad"]
    assert (await hass.data[DOMAIN]["storage"].validation_summary())["errors"] == 0
    reply = await undo(ws, row)
    assert reply["restored"] is True and reply["id"] != row["id"]
    assert yaml.safe_load(path.read_text()) == before


async def test_undo_restores_the_whole_entry_next_to_the_others(hass, setup):
    _, ws, _, _ = setup
    path = folder(hass) / "ha_sentence_manager_Bad.yaml"
    path.write_text(HAND_WRITTEN + "    - sentences: [other]\n      requires_context: {a: b}\n")
    before = yaml.safe_load(path.read_text())["intents"]["Bad"]["data"]
    row = next(row for row in await ws("list") if row["intent"] == "Bad")
    await ws("delete", sentence_id=row["id"], revision=row["revision"])
    assert (await undo(ws, row))["restored"] is True
    assert yaml.safe_load(path.read_text())["intents"]["Bad"]["data"] == [before[1], before[0]]
    # The kept entry is used once: a second Undo saves only what it was given.
    assert (await undo(ws, row))["restored"] is False


async def test_keys_next_to_the_entries_of_an_intent_stay(hass, setup):
    _, ws, _, _ = setup
    path = folder(hass) / "ha_sentence_manager_Bad.yaml"
    path.write_text("language: en\nintents:\n  Bad:\n    note: mine\n    data:\n    - sentences: [one]\n")
    row = next(row for row in await ws("list") if row["intent"] == "Bad")
    await ws("delete", sentence_id=row["id"], revision=row["revision"])
    assert yaml.safe_load(path.read_text())["intents"] == {"Bad": {"note": "mine", "data": []}}


async def test_the_last_entry_of_a_file_without_other_content_removes_the_file(hass, setup):
    _, ws, _, ids = setup
    row = next(row for row in await ws("list") if row["intent"] == "Bad")
    await ws("delete", sentence_id=ids["Bad"], revision=row["revision"])
    assert not list(folder(hass).glob("*Bad*")) + list(folder(hass).glob(".*Bad*"))


async def test_undo_with_an_unknown_id_or_another_intent_says_so(hass, setup):
    _, ws, _, ids = setup
    row = next(row for row in await ws("list") if row["intent"] == "Bad")
    await ws("delete", sentence_id=ids["Bad"], revision=row["revision"])
    reply = await undo(ws, {**row, "id": "en:Bad:v2_00000000"})
    assert reply["restored"] is False
    reply = await undo(ws, {**row, "intent": "Good"})
    assert reply["restored"] is False
    assert (await ws("create", language="en", intent="New", sentences=["x"])).keys() == {"id"}
    assert (await undo(ws, row, response=5))["code"] == "invalid_format"
    # A refused or unrelated request does not use up the kept entry.
    assert (await undo(ws, row))["restored"] is True


async def test_undo_with_other_content_saves_what_was_given(hass, setup):
    _, ws, _, _ = setup
    path = folder(hass) / "ha_sentence_manager_Bad.yaml"
    path.write_text(HAND_WRITTEN)
    row = next(row for row in await ws("list") if row["intent"] == "Bad")
    await ws("delete", sentence_id=row["id"], revision=row["revision"])
    for other in ({"sentences": ["something else"]}, {"response": "other"}, {"slots": {"level": 6}}):
        assert (await undo(ws, row, **other))["restored"] is False
    saved = yaml.safe_load(path.read_text())["intents"]["Bad"]["data"]
    assert saved[0]["sentences"] == ["something else"] and saved[1]["response"] == "other" and saved[2]["slots"] == {"level": 6}
    assert not any("requires_context" in entry for entry in saved)
    # The card sends the slots with their types.
    assert (await undo(ws, row, slots=row["slot_values"]))["restored"] is True


async def test_two_undo_requests_at_once_restore_the_entry_once(hass, setup):
    storage = hass.data[DOMAIN]["storage"]
    (folder(hass) / "ha_sentence_manager_Bad.yaml").write_text(HAND_WRITTEN)
    row = next(row for row in await storage.list_all() if row["intent"] == "Bad")
    await storage.delete(row["id"], row["revision"])
    payload = {**{key: row[key] for key in ("language", "intent", "sentences", "slots", "response")}, "undo_of": row["id"]}
    replies = await asyncio.gather(*(storage.create_or_restore(payload) for _ in range(2)))
    assert sorted(restored for _, restored in replies) == [False, True]


async def test_only_the_last_deleted_entries_are_kept(hass, setup):
    _, ws, _, _ = setup
    storage = hass.data[DOMAIN]["storage"]
    for number in range(25):
        created = await ws("create", language="en", intent="Many", sentences=[f"n {number}"])
        row = next(row for row in await ws("list") if row["id"] == created["id"])
        await ws("delete", sentence_id=row["id"], revision=row["revision"])
    assert len(storage._deleted) == 20
    assert (await undo(ws, row))["restored"] is True
