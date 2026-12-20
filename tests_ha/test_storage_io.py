"""Event-loop and atomic-write guarantees of the managed sentence files."""

from __future__ import annotations

import ast
from pathlib import Path
from unittest.mock import patch

import pytest

from custom_components.ha_sentence_manager.const import CUSTOM_SENTENCES_DIR_NAME, DOMAIN
from custom_components.ha_sentence_manager.storage import SentenceStorage

PACKAGE = Path(__file__).resolve().parents[1] / "custom_components" / DOMAIN
BLOCKING_NAMES = {"open", "glob", "listdir", "scandir", "walk", "isfile", "isdir", "islink", "realpath", "stat", "makedirs", "remove", "replace", "unlink", "read_bytes", "read_text", "write_text", "write_bytes", "exists", "is_file", "is_dir"}


def _async_function_blocking_calls(path: Path) -> list[str]:
    found = []
    tree = ast.parse(path.read_text(encoding="utf-8"))
    for func in ast.walk(tree):
        if not isinstance(func, ast.AsyncFunctionDef):
            continue
        for node in ast.walk(func):
            if not isinstance(node, ast.Call):
                continue
            target = node.func
            name = target.attr if isinstance(target, ast.Attribute) else getattr(target, "id", "")
            # `await hass.async_add_executor_job(card.is_file)` passes a reference, not a call.
            if name in BLOCKING_NAMES and name != "replace" or (
                name == "replace" and isinstance(target, ast.Attribute)
                and isinstance(target.value, ast.Name) and target.value.id == "os"
            ):
                found.append(f"{path.name}:{node.lineno} {name}")
    return found


def test_no_file_system_call_runs_directly_inside_an_async_function():
    blocking = []
    for path in sorted(PACKAGE.glob("*.py")):
        blocking += _async_function_blocking_calls(path)
    assert blocking == []


@pytest.fixture
def storage(hass, tmp_path):
    hass.config.config_dir = str(tmp_path)
    return SentenceStorage(hass)


async def test_every_storage_operation_is_handed_to_the_executor(hass, storage):
    jobs = []
    original = hass.async_add_executor_job

    def spy(func, *args):
        jobs.append(getattr(func, "__name__", str(func)))
        return original(func, *args)

    with patch.object(hass, "async_add_executor_job", side_effect=spy):
        sentence_id = await storage.create(
            {"language": "en", "intent": "HassTurnOn", "sentences": ["on"]}
        )
        row = await storage.get_one(sentence_id)
        await storage.list_all()
        await storage.validation_summary()
        assert await storage.update(sentence_id, {"response": "x"}, row["revision"])
        row = await storage.get_one(sentence_id)
        assert await storage.delete(sentence_id, row["revision"])
    assert len(jobs) == 7
    assert all(name.endswith("_sync") for name in jobs), jobs


async def test_failed_write_keeps_the_old_file_and_leaves_no_temporary_file(hass, storage, tmp_path):
    sentence_id = await storage.create(
        {"language": "en", "intent": "HassTurnOn", "sentences": ["on"]}
    )
    folder = tmp_path / CUSTOM_SENTENCES_DIR_NAME / "en"
    target = next(folder.glob("ha_sentence_manager_*.yaml"))
    before = target.read_bytes()
    row = await storage.get_one(sentence_id)
    with patch("yaml.safe_dump", side_effect=OSError("disk full")):
        with pytest.raises(OSError):
            await storage.update(sentence_id, {"response": "changed"}, row["revision"])
    assert target.read_bytes() == before
    assert [p.name for p in folder.iterdir() if p.name.endswith(".tmp")] == []


async def test_save_after_an_outside_edit_is_refused_not_overwritten(hass, storage, tmp_path):
    sentence_id = await storage.create(
        {"language": "en", "intent": "HassTurnOn", "sentences": ["on"]}
    )
    row = await storage.get_one(sentence_id)
    target = next((tmp_path / CUSTOM_SENTENCES_DIR_NAME / "en").glob("ha_sentence_manager_*.yaml"))
    original_dump = SentenceStorage._file_revision
    edited = {"done": False}

    def edit_then_revision(path):
        # Another process rewrites the file between the temp write and the replace.
        if not edited["done"] and str(path) == str(target):
            edited["done"] = True
            target.write_text(target.read_text() + "\n# outside edit\n")
        return original_dump(path)

    from custom_components.ha_sentence_manager.storage import SentenceConflictError

    with patch.object(SentenceStorage, "_file_revision", staticmethod(edit_then_revision)):
        with pytest.raises(SentenceConflictError):
            await storage.update(sentence_id, {"response": "mine"}, row["revision"])
    assert "# outside edit" in target.read_text()
    assert "mine" not in target.read_text()
