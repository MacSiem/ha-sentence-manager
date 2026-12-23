"""Pure-python tests for storage.py (SentenceStorage) logic.

``storage.py`` imports ``homeassistant.core`` at module scope (only used
for a type hint) and ``yaml`` (a real, importable stdlib-adjacent
dependency already vendored by Home Assistant / present in this
environment). A minimal ``homeassistant.core`` stub is inserted into
``sys.modules`` before the module is exec'd so the real ``homeassistant``
package is never required.

Exercised behavior:
  * ``_parse_id`` / ``_normalize`` / ``_aligned_ids`` — pure id + shape
    helpers used by every CRUD path.
  * ``_path_for`` / ``_meta_path_for`` — the documented filename
    convention: ``custom_sentences/<lang>/ha_sentence_manager_<intent>.yaml``
    and its dot-prefixed ``.meta.yaml`` sidecar.
  * ``_create_sync`` — end-to-end write against a real temp directory
    (no event loop / hass needed, it only touches the filesystem),
    verifying the on-disk YAML shape and the sidecar id list.
"""

from __future__ import annotations

import datetime
import importlib.util
import concurrent.futures
import threading
import os
import sys
import tempfile
import traceback
import types
import unittest
from pathlib import Path
from unittest import mock

import yaml


def _stub_homeassistant() -> None:
    if "homeassistant.core" in sys.modules:
        return
    ha = types.ModuleType("homeassistant")
    ha_core = types.ModuleType("homeassistant.core")
    ha_core.HomeAssistant = type("HomeAssistant", (), {})
    ha.core = ha_core
    sys.modules["homeassistant"] = ha
    sys.modules["homeassistant.core"] = ha_core


_stub_homeassistant()

COMPONENT_DIR = (
    Path(__file__).resolve().parents[1]
    / "custom_components"
    / "ha_sentence_manager"
)

# storage.py does ``from .const import (...)`` — needs a real parent
# package for the relative import to resolve.
_PKG = "_ha_sentence_manager_test_pkg"
if _PKG not in sys.modules:
    pkg_module = types.ModuleType(_PKG)
    pkg_module.__path__ = [str(COMPONENT_DIR)]
    sys.modules[_PKG] = pkg_module

    const_spec = importlib.util.spec_from_file_location(
        f"{_PKG}.const", COMPONENT_DIR / "const.py"
    )
    assert const_spec and const_spec.loader
    const_module = importlib.util.module_from_spec(const_spec)
    sys.modules[f"{_PKG}.const"] = const_module
    const_spec.loader.exec_module(const_module)

spec = importlib.util.spec_from_file_location(f"{_PKG}.storage", COMPONENT_DIR / "storage.py")
assert spec and spec.loader
storage_module = importlib.util.module_from_spec(spec)
storage_module.__package__ = _PKG
sys.modules[f"{_PKG}.storage"] = storage_module
spec.loader.exec_module(storage_module)

SentenceStorage = storage_module.SentenceStorage
CUSTOM_SENTENCES_DIR_NAME = sys.modules[f"{_PKG}.const"].CUSTOM_SENTENCES_DIR_NAME
FILE_PREFIX = sys.modules[f"{_PKG}.const"].FILE_PREFIX


class _FakeConfig:
    """Duck-types ``hass.config.path(name)`` without needing homeassistant."""

    def __init__(self, base: str) -> None:
        self._base = base

    def path(self, name: str) -> str:
        return os.path.join(self._base, name)


class _FakeHass:
    def __init__(self, base: str) -> None:
        self.data = {}
        self.config = _FakeConfig(base)


class ParseIdTests(unittest.TestCase):
    def test_valid_three_part_id_splits_cleanly(self) -> None:
        parsed = SentenceStorage._parse_id("en:HassTurnOn:ab12cd34")
        self.assertEqual(parsed, ("en", "HassTurnOn", "ab12cd34"))

    def test_wrong_part_count_returns_none(self) -> None:
        self.assertIsNone(SentenceStorage._parse_id("en:HassTurnOn"))
        self.assertIsNone(SentenceStorage._parse_id("en:HassTurnOn:ab12:extra"))

    def test_empty_part_returns_none(self) -> None:
        self.assertIsNone(SentenceStorage._parse_id("en::ab12cd34"))

    def test_non_string_returns_none(self) -> None:
        self.assertIsNone(SentenceStorage._parse_id(None))  # type: ignore[arg-type]

    def test_path_traversal_parts_return_none(self) -> None:
        for sentence_id in (
            "..:HassTurnOn:ab12cd34",
            "../en:HassTurnOn:ab12cd34",
            "en:../../configuration:ab12cd34",
            "en:Hass/TurnOn:ab12cd34",
            r"en:Hass\TurnOn:ab12cd34",
        ):
            with self.subTest(sentence_id=sentence_id):
                self.assertIsNone(SentenceStorage._parse_id(sentence_id))


class NormalizeTests(unittest.TestCase):
    def test_valid_entry_normalizes_all_fields(self) -> None:
        result = SentenceStorage._normalize(
            "en:HassTurnOn:ab12cd34",
            "en",
            "HassTurnOn",
            {"sentences": ["turn on {name}"], "slots": {"name": "light"}, "response": "OK"},
        )
        self.assertEqual(
            result,
            {
                "id": "en:HassTurnOn:ab12cd34",
                "language": "en",
                "intent": "HassTurnOn",
                "sentences": ["turn on {name}"],
                "slots": {"name": "light"},
                "response": "OK",
            },
        )

    def test_missing_sentences_returns_none(self) -> None:
        self.assertIsNone(
            SentenceStorage._normalize("en:X:1", "en", "X", {"slots": {}})
        )

    def test_empty_sentences_list_returns_none(self) -> None:
        self.assertIsNone(
            SentenceStorage._normalize("en:X:1", "en", "X", {"sentences": []})
        )

    def test_non_dict_entry_returns_none(self) -> None:
        self.assertIsNone(SentenceStorage._normalize("en:X:1", "en", "X", "not a dict"))  # type: ignore[arg-type]

    def test_bad_slots_and_response_fall_back_to_defaults(self) -> None:
        result = SentenceStorage._normalize(
            "en:X:1",
            "en",
            "X",
            {"sentences": ["hi"], "slots": "not-a-dict", "response": 123},
        )
        assert result is not None
        self.assertEqual(result["slots"], {})
        self.assertEqual(result["response"], "")


class SlotValueTests(unittest.TestCase):
    """Numbers, lists and maps of a hand-edited file survive list and update."""

    SLOTS = {"level": 50, "on": True, "domain": ["light", "switch"], "deep": {"a": [1, {"b": None}]}, "name": "Lamp"}

    def test_original_types_are_listed_next_to_the_text(self) -> None:
        row = SentenceStorage._normalize("en:X:1", "en", "X", {"sentences": ["hi"], "slots": self.SLOTS})
        self.assertEqual(row["slots"]["level"], "50")
        self.assertEqual(row["slot_values"], self.SLOTS)
        plain = SentenceStorage._normalize("en:X:1", "en", "X", {"sentences": ["hi"], "slots": {"name": "Lamp"}})
        self.assertNotIn("slot_values", plain)

    def test_an_alias_loop_is_listed_as_text(self) -> None:
        loop: list = []
        loop.append(loop)
        row = SentenceStorage._normalize("en:X:1", "en", "X", {"sentences": ["hi"], "slots": {"a": loop}})
        self.assertNotIn("slot_values", row)

    def test_create_keeps_types_and_update_keeps_untouched_ones(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            storage = SentenceStorage(_FakeHass(folder))
            storage._create_sync("en", "X", ["hi"], self.SLOTS, "", "en:X:v2_1")
            row = storage._list_all_sync("en")[0]
            self.assertEqual(row["slot_values"], self.SLOTS)
            # The card's editor sends every slot back as the text it showed.
            patch = {"slots": {**row["slots"], "level": "60"}}
            self.assertTrue(storage._update_sync("en", "X", row["id"], patch, row["revision"], True))
            row = storage._list_all_sync("en")[0]
            self.assertEqual(row["slot_values"], {**self.SLOTS, "level": "60"})

    def test_an_action_saves_exactly_what_it_was_given(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            storage = SentenceStorage(_FakeHass(folder))
            storage._create_sync("en", "X", ["hi"], {"level": 50}, "", "en:X:v2_1")
            row = storage._list_all_sync("en")[0]
            storage._update_sync("en", "X", row["id"], {"slots": {"level": "50"}}, row["revision"])
            row = storage._list_all_sync("en")[0]
            self.assertEqual(row["slots"], {"level": "50"})
            self.assertNotIn("slot_values", row)

    def test_the_card_keeps_values_a_browser_cannot_hold(self) -> None:
        saved = {"float": 1.0, "day": datetime.date(2026, 12, 23), "days": [datetime.date(2026, 12, 23)], "on": True, "big": 1e16}
        with tempfile.TemporaryDirectory() as folder:
            storage = SentenceStorage(_FakeHass(folder))
            path = Path(folder) / "custom_sentences" / "en" / "ha_sentence_manager_X.yaml"
            path.parent.mkdir(parents=True)
            path.write_text(yaml.safe_dump({"language": "en", "intents": {"X": {"data": [{"sentences": ["hi"], "slots": saved}]}}}))
            row = storage._list_all_sync("en")[0]
            sent = {**row["slot_values"], "float": 1, "on": 1}
            storage._update_sync("en", "X", row["id"], {"slots": sent}, row["revision"], True)
            slots = yaml.safe_load(path.read_text())["intents"]["X"]["data"][0]["slots"]
            self.assertEqual(slots, saved)
            self.assertIs(type(slots["float"]), float)
            self.assertIs(type(slots["on"]), int, "1 is not True")

    def test_large_floats_of_a_browser_stay_numbers_and_nothing_is_rounded(self) -> None:
        plain = storage_module.plain_slot_value
        for sent in (10**16, -(10**16), 250000000000000000000, 9223372036854776000):
            value = plain(sent, from_card=True)
            self.assertIs(type(value), float)
            self.assertEqual(value, float(sent))
            self.assertEqual(plain(sent), str(sent), "an action saves such a whole number as text")
        self.assertEqual(plain([{"a": 10**16}], from_card=True), [{"a": 1e16}])
        self.assertEqual(plain(12345678901234567890, from_card=True), "12345678901234567890")
        self.assertEqual(plain(10**400, from_card=True), str(10**400))
        self.assertIs(type(plain(2**53 - 1, from_card=True)), int)

    def test_the_depth_limit_is_the_same_for_reading_and_writing(self) -> None:
        value: object = "x"
        for _ in range(storage_module.MAX_SLOT_DEPTH):
            value = [value]
        storage_module.plain_slot_value(value)
        with tempfile.TemporaryDirectory() as folder:
            storage = SentenceStorage(_FakeHass(folder))
            storage._create_sync("en", "X", ["hi"], {"a": value}, "", "en:X:v2_1")
            row = storage._list_all_sync("en")[0]
            self.assertEqual(row["slot_values"], {"a": value})
            self.assertTrue(storage._update_sync("en", "X", row["id"], {"slots": {"a": value}}, row["revision"]))
            row = storage._list_all_sync("en")[0]
            with self.assertRaises(ValueError):
                storage._update_sync("en", "X", row["id"], {"slots": {"a": [value]}}, row["revision"])


class BrokenFileLogTests(unittest.TestCase):
    """A broken file is in the log once per version, not on every read."""

    def test_one_warning_per_version(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            hass = _FakeHass(folder)
            path = Path(folder) / "custom_sentences" / "en" / "ha_sentence_manager_X.yaml"
            path.parent.mkdir(parents=True)

            def warnings(content: str | None, reads: int = 5) -> int:
                if content is not None:
                    path.write_text(content, encoding="utf-8")
                with mock.patch.object(storage_module._LOGGER, "warning") as warning:
                    for _ in range(reads):
                        # A new instance is what a reload of the entry makes.
                        SentenceStorage(hass)._list_all_sync(None)
                return warning.call_count

            for broken in ("intents: [", "just text", "intents: [1]\nlanguage: en\n"):
                with self.subTest(broken=broken):
                    self.assertEqual(warnings(broken), 1)
                    self.assertEqual(warnings(None), 0)
                    self.assertEqual(warnings(broken + "\n# edited"), 1)
                    self.assertEqual(warnings("language: en\nintents: {}\n"), 0)
                    self.assertEqual(warnings(broken), 1)

    def test_the_log_names_the_place_and_never_the_content(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "custom_sentences" / "en" / "ha_sentence_manager_X.yaml"
            path.parent.mkdir(parents=True)
            head = b"language: en\nintents:\n"
            for broken, place in (
                (b'  X: "secret 4711\n', "ScannerError at line 4, column 1"),
                (b"  X: [secret 4711, }\n", "ParserError at line 3, column 20"),
                (b"  X: *secret4711\n", "ComposerError at line 3, column 6"),
                (b"  X: !secret4711 a\n", "ConstructorError at line 3, column 6"),
                ("  X: é secret 4711 \x07\n".encode(), "ReaderError at line 3, column 20"),
                (b"  X: \xc3\xa9 secret 4711 \xff\n", "ReaderError at line 3, column 20"),
            ):
                with self.subTest(broken=broken):
                    path.write_bytes(head + broken)
                    storage = SentenceStorage(_FakeHass(folder))
                    with self.assertLogs(storage_module._LOGGER, "WARNING") as logs:
                        storage._list_all_sync(None)
                    text = "\n".join(logs.output)
                    self.assertIn(f"{path}: {place}", text)
                    self.assertNotIn("4711", text)
                    with self.assertRaises(ValueError) as caught:
                        storage._list_all_sync(None, True)
                    self.assertNotIn("4711", "".join(traceback.format_exception(caught.exception)))


class AlignedIdsTests(unittest.TestCase):
    def setUp(self) -> None:
        self.storage = SentenceStorage(_FakeHass(""))  # pure helpers need no filesystem access

    def test_pads_missing_ids_and_flags_dirty(self) -> None:
        aligned, dirty = self.storage._aligned_ids(
            "en", "HassTurnOn", data=[{}, {}, {}], existing=["en:HassTurnOn:aaaaaaaa"]
        )
        self.assertEqual(len(aligned), 3)
        self.assertEqual(aligned[0], "en:HassTurnOn:aaaaaaaa")
        self.assertTrue(aligned[1])
        self.assertTrue(aligned[2])
        self.assertNotEqual(aligned[1], aligned[2])
        self.assertTrue(dirty)

    def test_trims_extra_ids_and_flags_dirty(self) -> None:
        aligned, dirty = self.storage._aligned_ids(
            "en",
            "HassTurnOn",
            data=[{}],
            existing=["en:HassTurnOn:aaaaaaaa", "en:HassTurnOn:bbbbbbbb"],
        )
        self.assertEqual(aligned, ["en:HassTurnOn:aaaaaaaa"])
        self.assertTrue(dirty)

    def test_matching_lengths_with_all_ids_present_is_not_dirty(self) -> None:
        aligned, dirty = self.storage._aligned_ids(
            "en", "HassTurnOn", data=[{}, {}], existing=["en:X:a", "en:X:b"]
        )
        self.assertEqual(aligned, ["en:X:a", "en:X:b"])
        self.assertFalse(dirty)

    def test_falsy_existing_entry_is_regenerated(self) -> None:
        aligned, dirty = self.storage._aligned_ids(
            "en", "HassTurnOn", data=[{}], existing=[""]
        )
        self.assertTrue(aligned[0])
        self.assertTrue(dirty)


class PathNamingConventionTests(unittest.TestCase):
    """The documented custom_sentences/<lang>/ha_sentence_manager_<intent>.yaml layout."""

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.storage = SentenceStorage(hass=_FakeHass(self._tmp.name))

    def test_path_for_uses_prefix_and_lang_subdir(self) -> None:
        path = self.storage._path_for("en", "HassTurnOn")
        expected = os.path.realpath(
            os.path.join(
                self._tmp.name,
                CUSTOM_SENTENCES_DIR_NAME,
                "en",
                f"{FILE_PREFIX}HassTurnOn.yaml",
            )
        )
        self.assertEqual(path, expected)

    def test_meta_path_for_is_dot_prefixed_sidecar(self) -> None:
        path = self.storage._meta_path_for("pl", "HassLightSet")
        expected = os.path.realpath(
            os.path.join(
                self._tmp.name,
                CUSTOM_SENTENCES_DIR_NAME,
                "pl",
                f".{FILE_PREFIX}HassLightSet.meta.yaml",
            )
        )
        self.assertEqual(path, expected)

    def test_path_for_rejects_unsafe_language_or_intent(self) -> None:
        unsafe_pairs = (
            ("../..", "HassTurnOn"),
            ("en/us", "HassTurnOn"),
            (r"en\us", "HassTurnOn"),
            ("en", "../../configuration"),
            ("en", "Hass/TurnOn"),
            ("en", r"Hass\TurnOn"),
        )

        for language, intent in unsafe_pairs:
            with self.subTest(language=language, intent=intent):
                with self.assertRaises(ValueError):
                    self.storage._path_for(language, intent)

    def test_root_symlink_rejects_reads_and_writes_without_touching_target(self) -> None:
        outside = Path(self._tmp.name) / "outside"
        outside.mkdir()
        sentinel = outside / "foreign.yaml"
        sentinel.write_text("keep: unchanged\n", encoding="utf-8")
        root = Path(self._tmp.name) / CUSTOM_SENTENCES_DIR_NAME
        root.symlink_to(outside, target_is_directory=True)

        with self.assertRaises(ValueError):
            self.storage._list_all_sync(None)
        with self.assertRaises(ValueError):
            self.storage._create_sync(
                "en", "HassTurnOn", ["turn on"], {}, "", "en:HassTurnOn:12345678"
            )
        self.assertEqual(sentinel.read_text(encoding="utf-8"), "keep: unchanged\n")
        self.assertEqual(list(outside.iterdir()), [sentinel])

    def test_path_for_rejects_language_symlink_outside_root(self) -> None:
        root = os.path.join(self._tmp.name, CUSTOM_SENTENCES_DIR_NAME)
        outside = os.path.join(self._tmp.name, "outside")
        os.makedirs(root)
        os.makedirs(outside)
        os.symlink(outside, os.path.join(root, "en"))

        with self.assertRaises(ValueError):
            self.storage._path_for("en", "HassTurnOn")


class CreateSyncWritesExpectedFilesTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.storage = SentenceStorage(hass=_FakeHass(self._tmp.name))

    def test_create_sync_writes_yaml_and_sidecar_with_matching_id(self) -> None:
        self.storage._create_sync(
            "en",
            "HassTurnOn",
            ["turn on {name}"],
            {"name": "light"},
            "",
            "en:HassTurnOn:deadbeef",
        )

        main_path = self.storage._path_for("en", "HassTurnOn")
        meta_path = self.storage._meta_path_for("en", "HassTurnOn")
        self.assertTrue(os.path.isfile(main_path))
        self.assertTrue(os.path.isfile(meta_path))

        loaded = self.storage._safe_load(main_path)
        assert loaded is not None
        self.assertEqual(loaded["language"], "en")
        entries = loaded["intents"]["HassTurnOn"]["data"]
        self.assertEqual(len(entries), 1)
        self.assertEqual(entries[0]["sentences"], ["turn on {name}"])
        # No extra keys should be written into the entry itself (schema
        # compatible with HA's intent_script loader) — no "id" key here.
        self.assertNotIn("id", entries[0])
        self.assertNotIn("response", entries[0])  # empty response omitted

        meta_loaded = self.storage._safe_load(meta_path)
        assert meta_loaded is not None
        self.assertEqual(meta_loaded["ids"], ["en:HassTurnOn:deadbeef"])

    def test_create_sync_appends_to_existing_intent_block(self) -> None:
        self.storage._create_sync(
            "en", "HassTurnOn", ["first"], {}, "", "en:HassTurnOn:11111111"
        )
        self.storage._create_sync(
            "en", "HassTurnOn", ["second"], {}, "", "en:HassTurnOn:22222222"
        )

        main_path = self.storage._path_for("en", "HassTurnOn")
        loaded = self.storage._safe_load(main_path)
        assert loaded is not None
        entries = loaded["intents"]["HassTurnOn"]["data"]
        self.assertEqual([e["sentences"][0] for e in entries], ["first", "second"])

        meta_path = self.storage._meta_path_for("en", "HassTurnOn")
        meta_loaded = self.storage._safe_load(meta_path)
        assert meta_loaded is not None
        self.assertEqual(
            meta_loaded["ids"], ["en:HassTurnOn:11111111", "en:HassTurnOn:22222222"]
        )


class AtomicWriteTests(unittest.TestCase):
    def test_failed_yaml_dump_leaves_previous_sentence_file_intact(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            storage = SentenceStorage(hass=_FakeHass(root))
            path = storage._path_for("en", "HassTurnOn")
            os.makedirs(os.path.dirname(path), exist_ok=True)
            Path(path).write_text("language: en\nintents: {}\n", encoding="utf-8")

            def interrupt(_data, handle, **_kwargs):
                handle.write("partial YAML")
                raise OSError("write interrupted")

            with mock.patch.object(storage_module.yaml, "safe_dump", side_effect=interrupt):
                with self.assertRaisesRegex(OSError, "write interrupted"):
                    storage._dump(path, {"language": "en", "intents": {}})

            self.assertEqual("language: en\nintents: {}\n", Path(path).read_text(encoding="utf-8"))
            self.assertEqual([Path(path).name], [p.name for p in Path(path).parent.iterdir()])

    def test_manual_yaml_edit_after_list_rejects_stale_card_update(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            storage = SentenceStorage(hass=_FakeHass(root))
            sentence_id = "en:HassTurnOn:deadbeef"
            storage._create_sync("en", "HassTurnOn", ["turn on"], {}, "", sentence_id)
            listed = storage._list_all_sync("en")
            revision = listed[0]["revision"]
            path = storage._path_for("en", "HassTurnOn")
            manual = storage._safe_load(path)
            manual["intents"]["HassTurnOn"]["data"][0]["sentences"] = ["turn on manually"]
            Path(path).write_text(storage_module.yaml.safe_dump(manual), encoding="utf-8")

            with self.assertRaises(storage_module.SentenceConflictError):
                storage._update_sync("en", "HassTurnOn", sentence_id, {"sentences": ["turn on by card"]}, revision)

            self.assertEqual(["turn on manually"], storage._safe_load(path)["intents"]["HassTurnOn"]["data"][0]["sentences"])

    def test_manual_yaml_edit_after_list_rejects_stale_card_delete(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            storage = SentenceStorage(hass=_FakeHass(root))
            sentence_id = "en:HassTurnOn:deadbeef"
            storage._create_sync("en", "HassTurnOn", ["turn on"], {}, "", sentence_id)
            revision = storage._list_all_sync("en")[0]["revision"]
            path = storage._path_for("en", "HassTurnOn")
            manual = storage._safe_load(path)
            manual["intents"]["HassTurnOn"]["data"][0]["sentences"] = ["turn on manually"]
            Path(path).write_text(storage_module.yaml.safe_dump(manual), encoding="utf-8")

            with self.assertRaises(storage_module.SentenceConflictError):
                storage._delete_sync("en", "HassTurnOn", sentence_id, revision)

            self.assertTrue(Path(path).exists())
            self.assertEqual(["turn on manually"], storage._safe_load(path)["intents"]["HassTurnOn"]["data"][0]["sentences"])



class ConcurrentSaveTests(unittest.TestCase):
    def _coordinate_reads(self, storage, path):
        """Force both unguarded writers to observe the same original bytes."""
        read_gate = threading.Barrier(2)
        replace_gate = threading.Barrier(2)
        load = storage._load_with_revision
        revision = storage._file_revision

        def pause(gate):
            try:
                gate.wait(timeout=0.2)
            except threading.BrokenBarrierError:
                # A serialized writer legitimately cannot reach the gate yet.
                pass

        def coordinated_load(file):
            result = load(file)
            if file == path:
                pause(read_gate)
            return result

        def coordinated_revision(file):
            result = revision(file)
            if file == path:
                pause(replace_gate)
            return result

        return mock.patch.object(storage, "_load_with_revision", coordinated_load), mock.patch.object(storage, "_file_revision", coordinated_revision)

    def test_only_one_same_revision_update_can_commit(self):
        with tempfile.TemporaryDirectory() as root:
            storage = SentenceStorage(_FakeHass(root))
            sid = "en:QAStatus:12345678"
            storage._create_sync("en", "QAStatus", ["qa phrase"], {}, "initial", sid)
            revision = storage._list_all_sync("en")[0]["revision"]
            path = storage._path_for("en", "QAStatus")

            def writer(label):
                try:
                    storage._update_sync("en", "QAStatus", sid, {"response": label}, revision)
                    return "saved", label
                except storage_module.SentenceConflictError:
                    return "conflict", label

            load, revision_patch = self._coordinate_reads(storage, path)
            with load, revision_patch, concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                results = list(pool.map(writer, ["first", "second"]))
            self.assertEqual(1, sum(status == "saved" for status, _ in results), results)
            self.assertEqual(1, sum(status == "conflict" for status, _ in results), results)
            winner = next(label for status, label in results if status == "saved")
            self.assertEqual(winner, storage._list_all_sync("en")[0]["response"])

    def test_concurrent_creates_preserve_both_sentences_and_ids(self):
        with tempfile.TemporaryDirectory() as root:
            storage = SentenceStorage(_FakeHass(root))
            path = storage._path_for("en", "QAStatus")

            def writer(index):
                sid = f"en:QAStatus:{index:08d}"
                storage._create_sync("en", "QAStatus", [f"qa phrase {index}"], {}, "", sid)
                return sid

            load, revision_patch = self._coordinate_reads(storage, path)
            with load, revision_patch, concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
                ids = list(pool.map(writer, [1, 2]))
            rows = storage._list_all_sync("en")
            self.assertEqual(set(ids), {row["id"] for row in rows})
            self.assertEqual({"qa phrase 1", "qa phrase 2"}, {row["sentences"][0] for row in rows})

class CompleteCountSourceTests(unittest.TestCase):
    def test_strict_reader_distinguishes_empty_from_corrupt_managed_yaml(self) -> None:
        with tempfile.TemporaryDirectory() as root:
            storage = SentenceStorage(_FakeHass(root))
            self.assertEqual([], storage._list_all_sync(None, require_complete=True))
            path = Path(storage._path_for("en", "QAStatus"))
            path.parent.mkdir(parents=True)
            path.write_text("invalid: [", encoding="utf-8")
            self.assertEqual([], storage._list_all_sync(None))
            with self.assertRaisesRegex(ValueError, "Could not read managed sentences"):
                storage._list_all_sync(None, require_complete=True)


class SentenceTemplateValidationTests(unittest.TestCase):
    """One unloadable template breaks every Assist request in its language."""

    INVALID = ["   ", "", "turn on (qa lamp", "turn on [qa", "{", "qa )", "()"]

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self._tmp.cleanup)
        self.storage = SentenceStorage(hass=_FakeHass(self._tmp.name))

    def _files(self) -> list[str]:
        return sorted(str(p.relative_to(self._tmp.name)) for p in Path(self._tmp.name).rglob("*") if p.is_file())

    def test_blank_and_unbalanced_templates_are_rejected_before_any_write(self) -> None:
        for text in self.INVALID:
            with self.subTest(text=text):
                with self.assertRaises(storage_module.InvalidSentenceError) as err:
                    self.storage._create_sync("en", "HassTurnOn", [text], {}, "", "en:HassTurnOn:v2_aaaaaaaa")
                expected = "blank_sentence" if not text.strip() else "invalid_sentence_template"
                self.assertEqual(expected, err.exception.translation_key)
                self.assertIsInstance(err.exception, ValueError)
                self.assertEqual([], self._files())

    def test_valid_sibling_does_not_admit_an_invalid_template(self) -> None:
        with self.assertRaises(storage_module.InvalidSentenceError):
            self.storage._create_sync("en", "HassTurnOn", ["turn on {name}", "  "], {}, "", "en:HassTurnOn:v2_aaaaaaaa")
        self.assertEqual([], self._files())

    def test_valid_templates_still_save(self) -> None:
        sentences = ["turn on [the] (qa|test) lamp", "set {name} to {brightness}%", "a \\( b"]
        self.storage._create_sync("en", "HassTurnOn", sentences, {}, "", "en:HassTurnOn:v2_aaaaaaaa")
        row, = self.storage._list_all_sync("en")
        self.assertEqual(sentences, row["sentences"])

    def test_update_rejects_blank_or_unbalanced_and_keeps_the_file(self) -> None:
        sid = "en:HassTurnOn:v2_aaaaaaaa"
        self.storage._create_sync("en", "HassTurnOn", ["turn on qa"], {}, "", sid)
        path = Path(self.storage._path_for("en", "HassTurnOn"))
        before = path.read_bytes()
        revision = self.storage._list_all_sync("en")[0]["revision"]
        for sentences in (["  "], ["turn on qa", " "], ["turn on (qa"], ["{"]):
            with self.subTest(sentences=sentences):
                with self.assertRaises(storage_module.InvalidSentenceError):
                    self.storage._update_sync("en", "HassTurnOn", sid, {"sentences": sentences}, revision)
                self.assertEqual(before, path.read_bytes())

    def test_error_message_names_the_template_without_unbounded_text(self) -> None:
        err = storage_module.InvalidSentenceError("invalid_sentence_template", "x" * 200)
        self.assertLessEqual(len(err.placeholders["sentence"]), 80)
        self.assertEqual({}, storage_module.InvalidSentenceError("blank_sentence").placeholders)

    def test_fallback_check_matches_hassil_on_reported_cases(self) -> None:
        with mock.patch.object(storage_module, "_hassil_parse_sentence", None):
            for text in self.INVALID[2:]:
                with self.subTest(text=text), self.assertRaises(storage_module.InvalidSentenceError):
                    storage_module.validate_sentence_templates([text])
            self.assertEqual(["turn on [the] (qa|test) {name}"],
                             storage_module.validate_sentence_templates(["turn on [the] (qa|test) {name}"]))


class UnreadableValueTests(unittest.TestCase):
    """PyYAML reports some bad values with plain Python errors, not a YAML error."""

    BAD = ["when: 2026-13-45", "when: 2026-12-23 25:61:00", "deep: " + "[" * 3000 + "]" * 3000]

    def test_one_unreadable_file_does_not_hide_the_others(self) -> None:
        for text in self.BAD:
            with self.subTest(text=text[:30]), tempfile.TemporaryDirectory() as folder:
                storage = SentenceStorage(hass=_FakeHass(folder))
                storage._create_sync("en", "HassTurnOn", ["turn on qa"], {}, "", "en:HassTurnOn:v2_aaaaaaaa")
                bad = Path(storage._path_for("en", "HassTurnOff"))
                bad.write_text(text, encoding="utf-8")
                with self.assertLogs(storage_module._LOGGER, "WARNING") as log:
                    rows = storage._list_all_sync("en")
                self.assertEqual([["turn on qa"]], [row["sentences"] for row in rows])
                self.assertIn("Failed to load", log.output[0])
                self.assertNotIn(text[:15], log.output[0])
                with self.assertRaises(storage_module.SentenceConflictError):
                    storage._create_sync("en", "HassTurnOff", ["turn off qa"], {}, "", "en:HassTurnOff:v2_bbbbbbbb")
                self.assertEqual(text, bad.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
