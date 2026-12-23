"""Filesystem-backed storage for HA Sentence Manager.

Persists user-defined HA Assist sentences to Home Assistant's official
``custom_sentences/<lang>/`` directory, one YAML file per ``(language,
intent)`` pair, named ``ha_sentence_manager_<intent>.yaml``.

To keep the main file 100% schema-compatible with HA's intent_script
sentence loader, no extra keys are ever written into the data entries themselves.
Stable per-entry IDs live in a sibling sidecar file with a dot prefix
(``.ha_sentence_manager_<intent>.meta.yaml``). HA reads YAML sidecars too,
but the current metadata keys are not used by its intent parser. The
sidecar stores IDs, row fingerprints and a pending before/after snapshot.
The main YAML replacement is the commit point; the next read recovers IDs
from the snapshot matching the current YAML. Missing metadata receives
fresh IDs; unchanged manually reordered rows retain their IDs.

All filesystem operations go through ``hass.async_add_executor_job`` so
the event loop is never blocked. Lists are defensive: a missing directory
or file is "empty", and a file that cannot be read is left out and named in
the log. A change to such a file is refused before anything is written.
"""

from __future__ import annotations

import contextlib
import json
from collections import Counter
from decimal import Decimal
from functools import wraps
import hashlib
import logging
import math
import os
import stat
import tempfile
import threading
import traceback
import uuid
from urllib.parse import quote, unquote
from collections.abc import Callable, Iterator
from typing import TYPE_CHECKING, Any

import yaml
import yaml.reader

from homeassistant.core import HomeAssistant

if TYPE_CHECKING:
    from homeassistant.core import Context

from .const import CUSTOM_SENTENCES_DIR_NAME, DOMAIN, FILE_PREFIX

try:  # Home Assistant's conversation integration (a dependency) ships hassil.
    from hassil.parse_expression import parse_sentence as _hassil_parse_sentence
except ImportError:  # pragma: no cover - pure-python unit tests without hassil
    _hassil_parse_sentence = None

_LOGGER = logging.getLogger(__name__)

_META_FILE_PREFIX = "."
_ANY_REVISION = object()
# Deleted entries kept in memory for Undo, which the card offers for 30 seconds.
_MAX_DELETED = 20


class SentenceConflictError(RuntimeError):
    """The YAML file changed since the card last read it."""


class SentenceFolderError(ValueError):
    """The ``custom_sentences`` folder or a path in it cannot be used."""


class InvalidEntryError(ValueError):
    """A refused entry; the message is a fixed text without the entry itself."""


class SentenceFileError(ValueError):
    """A sentence file exists but cannot be read, so it must not be changed.

    ``problem`` names the kind of error and the place, never the content.
    ``structure`` tells a readable file with a wrong layout from the others.
    """

    translation_key = "sentence_file_unreadable"

    def __init__(
        self, path: str, problem: str, version: str = "unreadable", *, structure: bool = False
    ) -> None:
        self.path = path
        self.problem = problem
        self.version = version
        self.structure = structure
        shown = "/".join(path.split(os.sep)[-3:])
        self.placeholders = {"file": shown}
        super().__init__(f"Could not read managed sentences: {shown} ({problem})")


def error_place(err: BaseException) -> str:
    """Return the kind of an error and the line of code, without its message.

    The message of an error may quote sentences, so it is not logged.
    """
    frames = traceback.extract_tb(err.__traceback__)
    if not frames:
        return type(err).__name__
    own = [frame for frame in frames if os.path.dirname(frame.filename) == os.path.dirname(__file__)]
    frame = (own or frames)[-1]
    return f"{type(err).__name__} at {os.path.basename(frame.filename)}:{frame.lineno} in {frame.name}"


class InvalidSentenceError(ValueError):
    """A sentence template that Assist could not load; nothing is written.

    ``translation_key`` names the entry in ``translations/*.json`` →
    ``exceptions``; ``placeholders`` fill it. The card maps the same key.
    """

    def __init__(self, translation_key: str, sentence: str = "", detail: str = "") -> None:
        self.translation_key = translation_key
        shown = sentence if len(sentence) <= 80 else sentence[:79] + "…"
        self.placeholders = {} if translation_key == "blank_sentence" else {"sentence": shown}
        if translation_key == "blank_sentence":
            message = "Sentences must not be empty or contain only spaces"
        else:
            message = (
                f'"{shown}" is not a valid Assist sentence template; check that every '
                "(, [, { and < has a matching ), ], } and >"
            )
        if detail:
            message = f"{message} ({detail})"
        super().__init__(message)


_TEMPLATE_PAIRS = {"(": ")", "[": "]", "{": "}", "<": ">"}


def _fallback_check_template(text: str) -> None:
    """Bracket check used only when hassil cannot be imported."""
    stack: list[tuple[str, int]] = []
    escaped = False
    for index, char in enumerate(text):
        if escaped:
            escaped = False
        elif char == "\\":
            escaped = True
        elif char in _TEMPLATE_PAIRS:
            stack.append((char, index))
        elif char in _TEMPLATE_PAIRS.values():
            if not stack or _TEMPLATE_PAIRS[stack[-1][0]] != char:
                raise ValueError(f"unexpected {char!r}")
            opener, start = stack.pop()
            if not text[start + 1 : index].strip():
                raise ValueError(f"empty {opener}{char}")
    if stack:
        raise ValueError(f"missing {_TEMPLATE_PAIRS[stack[-1][0]]!r}")


def validate_sentence_templates(sentences: Any) -> list[str]:
    """Return the sentences as strings or raise :class:`InvalidSentenceError`.

    Home Assistant loads every file in ``custom_sentences/<lang>/`` together;
    one blank or unparsable template stops all Assist requests in that
    language. Validation uses hassil's own parser, as the conversation agent
    does, so callers must run it before anything is written.
    """
    if not isinstance(sentences, (list, tuple)) or not sentences:
        raise InvalidSentenceError("blank_sentence")
    result = [str(sentence) for sentence in sentences]
    for text in result:
        if not text.strip():
            raise InvalidSentenceError("blank_sentence")
        try:
            if _hassil_parse_sentence is not None:
                _hassil_parse_sentence(text, keep_text=True)
            else:
                _fallback_check_template(text)
        except Exception as err:  # noqa: BLE001 - hassil raises several types
            raise InvalidSentenceError(
                "invalid_sentence_template", text.strip(), str(err) or type(err).__name__
            ) from err
    return result


MAX_SLOT_DEPTH = 8
_MAX_SAFE_INTEGER = 2**53 - 1


class _Loader(yaml.SafeLoader):
    """The safe loader; a value it cannot build also carries its place.

    PyYAML raises plain Python errors of many kinds for such values
    (``2026-13-45``, ``!!bool x``, ``!!int ""``).
    """

    def construct_object(self, node: Any, deep: bool = False) -> Any:
        try:
            return super().construct_object(node, deep)
        except (yaml.YAMLError, RecursionError):
            raise
        except Exception as err:
            if not hasattr(err, "problem_mark"):
                err.problem_mark = node.start_mark
            raise


def _check_text(value: Any) -> None:
    """Raise ``ValueError`` for text that cannot be sent as JSON (a lone surrogate)."""
    json.dumps(value, ensure_ascii=False, default=str).encode("utf-8")


def _is_card_float(value: int) -> bool:
    """True for a whole number written the way a browser writes a large float.

    JavaScript sends 1e16 as 10000000000000000. A whole number with more digits
    than a float holds is not one, so nothing is rounded.
    """
    return _MAX_SAFE_INTEGER < abs(value) < 10**21 and Decimal(repr(float(value))) == value


def plain_slot_value(value: Any, depth: int = 0, *, from_card: bool = False) -> Any:
    """Return a slot value with built-in JSON types only.

    Hand-edited files may hold numbers, booleans, lists or maps as slot values;
    they are kept as they are. Anything JSON cannot carry (a date, a number
    beyond 2^53) becomes its text. ``from_card`` reads the large floats of a
    browser as numbers. Raises ``ValueError`` when nested too deeply.
    """
    if isinstance(value, str):
        return str(value)
    if value is None or isinstance(value, bool):
        return value
    if isinstance(value, int):
        if from_card and _is_card_float(value):
            return float(value)
        return int(value) if abs(value) <= _MAX_SAFE_INTEGER else str(value)
    if isinstance(value, float):
        return float(value) if math.isfinite(value) else str(value)
    if isinstance(value, (list, tuple, dict)):
        if depth >= MAX_SLOT_DEPTH:
            raise InvalidEntryError("slot value is nested too deeply")
        if isinstance(value, dict):
            return {
                str(key): plain_slot_value(item, depth + 1, from_card=from_card)
                for key, item in value.items()
            }
        return [plain_slot_value(item, depth + 1, from_card=from_card) for item in value]
    return str(value)


def plain_slots(slots: dict[Any, Any]) -> dict[str, Any]:
    """Apply :func:`plain_slot_value` to each slot; the depth limit is per value."""
    return {str(name): plain_slot_value(value) for name, value in slots.items()}


def _same_slot_value(saved: Any, sent: Any) -> bool:
    """True when the card sent a saved value back unchanged, typed or as text."""
    if isinstance(sent, str) and str(saved) == sent:
        return True
    with contextlib.suppress(ValueError):
        # 1.0 comes back from a browser as 1; True is not 1.
        return isinstance(saved, bool) == isinstance(sent, bool) and plain_slot_value(saved) == sent
    return False


def _load_error_text(raw: bytes | None, err: Exception) -> str:
    """Describe a file that cannot be read by kind and place, never its content."""
    kind = type(err).__name__
    mark = getattr(err, "problem_mark", None) or getattr(err, "context_mark", None)
    if mark is not None:
        return f"{kind} at line {mark.line + 1}, column {mark.column + 1}"
    if isinstance(err, yaml.reader.ReaderError) and raw is not None:
        # The position counts bytes for undecodable input, else characters.
        before = (
            raw.decode("utf-8", "replace")[: err.position]
            if err.encoding == "unicode"
            else raw[: err.position].decode("utf-8", "replace")
        )
        line = before.count("\n") + 1
        return f"{kind} at line {line}, column {len(before) - before.rfind(chr(10))}"
    return kind


def _serialized_io(method):
    """Keep main YAML and IDs coherent across Home Assistant executor threads."""
    @wraps(method)
    def locked(self, *args, **kwargs):
        with self._io_lock:
            return method(self, *args, **kwargs)
    return locked


class SentenceStorage:
    """CRUD wrapper around ``custom_sentences/<lang>/ha_sentence_manager_*.yaml``."""

    def __init__(self, hass: HomeAssistant) -> None:
        """Bind the storage helper to a Home Assistant instance."""
        self.hass = hass
        # Called on the event loop after a successful create/update/delete with
        # ``(action, sentence_id, context)``; the integration fires its event.
        self.on_change: Callable[[str, str, Context | None], None] | None = None
        # Only synchronous executor work takes this lock, never the event loop.
        # Guard the whole read/check/write, including the parallel ID sidecar.
        # The domain bucket survives config-entry unload/reload. Old executor
        # jobs retain their storage instance, so its lock must survive as well.
        bucket = hass.data.setdefault(DOMAIN, {})
        self._io_lock = bucket.setdefault("_storage_io_lock", threading.RLock())
        # Path -> version of the broken file already reported in the log. Kept in
        # the domain bucket so that a reload of the entry does not report it again.
        self._reported: dict[str, str] = bucket.setdefault("_storage_reported", {})
        # ID -> deleted entry as it was in the file, with fields the card does not know.
        self._deleted: dict[str, dict[str, Any]] = {}

    # ---------------------------------------------------------------- public

    async def list_all(
        self, language: str | None = None, *, require_complete: bool = False
    ) -> list[dict[str, Any]]:
        """Return every persisted sentence as a flat list of normalized dicts.

        Each dict has shape::

            {
                "id": "en:HassTurnOn:ab12cd34",
                "language": "en",
                "intent": "HassTurnOn",
                "sentences": [str, ...],
                "slots": {str: str, ...},
                "response": str,  # may be empty
            }

        A hand-edited entry whose slots are not all text also has
        ``slot_values``: the same slots with their original types.

        If ``language`` is given, only that language's files are scanned.
        Missing directories yield an empty list rather than an error.
        """
        return await self.hass.async_add_executor_job(
            self._list_all_sync, language, require_complete
        )

    async def get_one(self, sentence_id: str) -> dict[str, Any] | None:
        """Return the normalized dict for a single sentence id, or ``None``."""
        parsed = self._parse_id(sentence_id)
        if parsed is None:
            return None
        lang, intent, _ = parsed
        return await self.hass.async_add_executor_job(
            self._get_one_sync, lang, intent, sentence_id
        )

    async def validation_summary(self) -> dict[str, Any]:
        """Check the managed files the way Assist loads them, without writing.

        Returns counts only (no sentence text, intents or paths)::

            {"entries": int, "errors": int, "languages": int,
             "kinds": {"unreadable_file": int, "invalid_structure": int,
                       "blank_sentence": int, "invalid_sentence_template": int}}

        ``entries`` counts the readable entries; ``errors`` is the sum of
        ``kinds``. One unreadable file or unloadable template stops every
        Assist request in its language, so any error is a problem.
        """
        return await self.hass.async_add_executor_job(self._validation_summary_sync)

    def _notify(self, action: str, sentence_id: str, context: Context | None) -> None:
        """Report a committed change to the integration (event + entities)."""
        if self.on_change is not None:
            self.on_change(action, sentence_id, context)

    async def create(
        self, payload: dict[str, Any], *, context: Context | None = None
    ) -> str:
        """Append a new sentence entry and return its generated id."""
        return (await self.create_or_restore(payload, context=context))[0]

    async def create_or_restore(
        self, payload: dict[str, Any], *, context: Context | None = None
    ) -> tuple[str, bool]:
        """Append an entry; return its id and whether a deleted one was restored.

        ``undo_of`` is the ID of an entry deleted a moment ago: that entry is
        saved again as it was in the file, with the fields added by hand. When
        the payload is not that entry, the payload itself is saved.
        """
        language = str(payload["language"]).strip()
        intent = str(payload["intent"]).strip()
        sentences = list(payload["sentences"])
        slots = dict(payload.get("slots") or {})
        response = str(payload.get("response") or "")
        undo_of = payload.get("undo_of")
        if not language or not intent or not sentences:
            raise InvalidEntryError("language, intent, and non-empty sentences are required")

        sentence_id = f"{quote(language, safe='')}:{quote(intent, safe='')}:v2_{uuid.uuid4().hex[:8]}"
        restored = await self.hass.async_add_executor_job(
            self._create_sync,
            language,
            intent,
            sentences,
            slots,
            response,
            sentence_id,
            undo_of,
        )
        self._notify("create", sentence_id, context)
        return sentence_id, restored

    def _kept_entry(
        self, undo_of: Any, language: str, intent: str, sentences: list[str], slots: dict[str, Any], response: str
    ) -> dict[str, Any] | None:
        """Return the deleted entry when the given fields are the ones it had."""
        entry = self._deleted.get(undo_of)
        if entry is None or self._parse_id(undo_of)[:2] != (language, intent):
            return None
        row = self._normalize(undo_of, language, intent, entry)
        same = (
            row is not None
            and row["sentences"] == [str(s) for s in sentences]
            and row["response"] == response
            # As text or with the types; JSON does not tell 1.0 from 1.
            and (row["slots"] == {str(k): str(v) for k, v in slots.items()} or row.get("slot_values") == slots)
        )
        return entry if same else None

    async def update(
        self,
        sentence_id: str,
        patch: dict[str, Any],
        revision: str,
        *,
        context: Context | None = None,
        keep_slot_types: bool = False,
    ) -> bool:
        """Apply ``patch`` (sentences / slots / response) to an existing entry.

        ``keep_slot_types`` is for the card, whose editor shows slots as text: a
        value that comes back unchanged keeps its saved type. Without it the
        patch is saved exactly as given.
        """
        if "language" in patch or "intent" in patch:
            _LOGGER.warning(
                "update: cannot change language/intent of %s in v5.0", sentence_id
            )
            return False
        parsed = self._parse_id(sentence_id)
        if parsed is None:
            return False
        lang, intent, _ = parsed
        changed = await self.hass.async_add_executor_job(
            self._update_sync, lang, intent, sentence_id, patch, revision, keep_slot_types
        )
        if changed:
            self._notify("update", sentence_id, context)
        return changed

    async def delete(
        self, sentence_id: str, revision: str, *, context: Context | None = None
    ) -> bool:
        """Remove an entry; drop the file (and sidecar) if nothing else is in it."""
        parsed = self._parse_id(sentence_id)
        if parsed is None:
            return False
        lang, intent, _ = parsed
        changed = await self.hass.async_add_executor_job(
            self._delete_sync, lang, intent, sentence_id, revision
        )
        if changed:
            self._notify("delete", sentence_id, context)
        return changed

    # ---------------------------------------------------------------- path helpers

    def _root(self) -> str:
        """Absolute path to the ``custom_sentences`` directory."""
        path = self.hass.config.path(CUSTOM_SENTENCES_DIR_NAME)
        if os.path.islink(path):
            raise SentenceFolderError("custom_sentences root must not be a symlink")
        return os.path.realpath(path)

    @staticmethod
    def _validate_path_component(value: str, label: str) -> str:
        """Return a safe single path component or reject traversal input."""
        if (
            not isinstance(value, str)
            or not value
            or ".." in value
            or "/" in value
            or "\\" in value
            or "\x00" in value
        ):
            raise InvalidEntryError(f"invalid {label}")
        return value

    def _lang_dir(self, language: str) -> str:
        root = self._root()
        safe_language = self._validate_path_component(language, "language")
        language_dir = os.path.realpath(os.path.join(root, safe_language))
        if os.path.commonpath((root, language_dir)) != root:
            raise SentenceFolderError("language path escapes custom_sentences")
        return language_dir

    def _path_for(self, language: str, intent: str) -> str:
        root = self._root()
        safe_intent = self._validate_path_component(intent, "intent")
        path = os.path.realpath(
            os.path.join(self._lang_dir(language), f"{FILE_PREFIX}{safe_intent}.yaml")
        )
        if os.path.commonpath((root, path)) != root:
            raise SentenceFolderError("sentence path escapes custom_sentences")
        return path

    def _meta_path_for(self, language: str, intent: str) -> str:
        root = self._root()
        safe_intent = self._validate_path_component(intent, "intent")
        path = os.path.realpath(
            os.path.join(
                self._lang_dir(language),
                f"{_META_FILE_PREFIX}{FILE_PREFIX}{safe_intent}.meta.yaml",
            )
        )
        if os.path.commonpath((root, path)) != root:
            raise SentenceFolderError("metadata path escapes custom_sentences")
        return path

    @staticmethod
    def _parse_id(sentence_id: str) -> tuple[str, str, str] | None:
        """Split an opaque id into (language, intent, short)."""
        if not isinstance(sentence_id, str):
            return None
        parts = sentence_id.split(":")
        if len(parts) != 3 or not all(parts):
            return None
        if parts[2].startswith("v2_"):
            parts[0] = unquote(parts[0])
            parts[1] = unquote(parts[1])
        try:
            SentenceStorage._validate_path_component(parts[0], "language")
            SentenceStorage._validate_path_component(parts[1], "intent")
        except ValueError:
            return None
        return parts[0], parts[1], parts[2]

    # ---------------------------------------------------------------- yaml helpers

    @staticmethod
    def _file_revision(path: str) -> str | None:
        try:
            with open(path, "rb") as handle:
                return hashlib.sha256(handle.read()).hexdigest()
        except FileNotFoundError:
            return None

    def _warn_once(self, path: str, version: str, message: str, *args: Any) -> None:
        """Log a broken file once per version; the file is read every few seconds."""
        if self._reported.get(path) != version:
            self._reported[path] = version
            _LOGGER.warning(message, *args)

    def _report(self, err: SentenceFileError) -> None:
        """Name a file that was left out in the log, once per version."""
        self._warn_once(err.path, err.version, "Failed to load %s: %s", err.path, err.problem)

    def _load_with_revision(self, path: str) -> tuple[dict[str, Any] | None, str | None]:
        """Parse the same bytes whose digest is sent to the card.

        Returns ``(None, None)`` for a missing file and an empty dict for an
        empty one. Raises :class:`SentenceFileError` for a file that exists but
        cannot be read, so that nothing overwrites it.
        """
        try:
            with open(path, "rb") as handle:
                raw = handle.read()
        except FileNotFoundError:
            self._reported.pop(path, None)
            return None, None
        except OSError as err:
            if not os.path.lexists(path):  # For example a name that is too long.
                raise
            kind = type(err).__name__
            raise SentenceFileError(path, kind, f"unreadable: {kind}") from None
        revision = hashlib.sha256(raw).hexdigest()
        try:
            loaded = yaml.load(raw, Loader=_Loader)  # noqa: S506 - a SafeLoader
        except Exception as err:  # noqa: BLE001 - PyYAML raises many kinds
            # The error quotes the file, so it is not chained.
            raise SentenceFileError(path, _load_error_text(raw, err), revision) from None
        if loaded is None:
            loaded = {}
        if not isinstance(loaded, dict):
            raise SentenceFileError(path, "the file is not a mapping", revision, structure=True)
        if self._reported.get(path) != revision:
            self._reported.pop(path, None)
        return loaded, revision

    def _safe_load(self, path: str) -> dict[str, Any] | None:
        """Load a YAML file, returning ``None`` on missing/corrupt files."""
        try:
            return self._load_with_revision(path)[0]
        except SentenceFileError as err:
            self._report(err)
            return None

    @staticmethod
    def _intents_of(path: str, loaded: dict[str, Any], revision: str | None) -> dict[Any, Any]:
        """Return the intents of a loaded file, or refuse a wrong layout."""
        intents = loaded.get("intents")
        if intents is None:
            return {}
        if not isinstance(intents, dict):
            raise SentenceFileError(path, "intents is not a mapping", revision or "", structure=True)
        return intents

    @staticmethod
    def _data_of(path: str, block: Any, revision: str | None) -> list[Any]:
        """Return the entries of one intent, or refuse a wrong layout."""
        data = block.get("data") if isinstance(block, dict) else block
        if data is None:
            return []
        if not isinstance(data, list) or not isinstance(block, dict):
            raise SentenceFileError(
                path, "an intent has no list of entries", revision or "", structure=True
            )
        return data

    @staticmethod
    def _key_of(intents: dict[Any, Any], intent: str) -> Any:
        """Return the key as written: a hand-edited ``123:`` is a number."""
        return next((key for key in intents if str(key) == intent), intent)

    def _managed_files(self, language: str | None = None) -> Iterator[tuple[str, str]]:
        """Yield ``(language, path)`` of every managed file.

        A language folder that cannot be listed is yielded itself, so that it
        counts as unreadable instead of as empty.
        """
        root = self._root()
        if not os.path.isdir(root):
            return
        if language is not None:
            languages = [language] if os.path.isdir(self._lang_dir(language)) else []
        else:
            languages = sorted(
                name for name in os.listdir(root) if os.path.isdir(os.path.join(root, name))
            )
        for lang in languages:
            try:
                folder = self._lang_dir(lang)
            except ValueError:
                continue
            try:
                names = sorted(os.listdir(folder))
            except FileNotFoundError:
                continue
            except OSError:
                yield lang, folder
                continue
            for name in names:
                if not name.startswith(FILE_PREFIX) or not name.endswith(".yaml"):
                    continue
                path = os.path.join(folder, name)
                if os.path.commonpath((root, os.path.realpath(path))) != root:
                    self._warn_once(path, "outside", "Skipping sentence path outside custom_sentences")
                    continue
                yield lang, path

    @staticmethod
    def _render(data: dict[str, Any], stream: Any = None) -> str | None:
        return yaml.safe_dump(
            data, stream, default_flow_style=False, sort_keys=False, allow_unicode=True,
        )

    def _dump(self, path: str, data: dict[str, Any] | str, expected_revision: str | None | object = _ANY_REVISION) -> None:
        """Atomically rewrite a YAML file with the supplied data or text."""
        directory = os.path.dirname(path)
        os.makedirs(directory, exist_ok=True)
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(
                mode="w", encoding="utf-8", dir=directory,
                prefix=f".{os.path.basename(path)}.", suffix=".tmp", delete=False,
            ) as handle:
                temporary = handle.name
                try:
                    os.fchmod(handle.fileno(), stat.S_IMODE(os.stat(path).st_mode))
                except FileNotFoundError:
                    pass
                if isinstance(data, str):
                    handle.write(data)
                else:
                    self._render(data, handle)
                handle.flush()
                os.fsync(handle.fileno())
            if expected_revision is not _ANY_REVISION and self._file_revision(path) != expected_revision:
                raise SentenceConflictError("sentence YAML changed during save; reload before retrying")
            os.replace(temporary, path)
            temporary = None
        finally:
            if temporary is not None:
                with contextlib.suppress(FileNotFoundError):
                    os.unlink(temporary)

    # ---------------------------------------------------------------- metadata helpers

    def _dump_meta(self, meta_path: str, ids: list[str] | dict[str, Any]) -> None:
        """Persist IDs or a recoverable before/after metadata snapshot."""
        if isinstance(ids, dict):
            self._dump(meta_path, ids)
            return
        if not ids:
            self._remove_if_exists(meta_path)
            return
        self._dump(meta_path, {"ids": ids})

    @staticmethod
    def _fingerprints(data: list[Any]) -> list[str]:
        """Identify unchanged entries without copying sentence text to metadata."""
        result = []
        for number, entry in enumerate(data, 1):
            try:
                text = yaml.safe_dump(entry, sort_keys=True, allow_unicode=True)
                result.append(hashlib.sha256(text.encode()).hexdigest())
            except Exception as err:
                err.entry_number = number
                raise
        return result

    @staticmethod
    def _entry_error(path: str, err: Exception, revision: str | None) -> SentenceFileError:
        """Name the entry that cannot be handled, for example one nested too deeply."""
        number = getattr(err, "entry_number", None)
        place = f" in entry {number}" if number else ""
        return SentenceFileError(path, f"{type(err).__name__}{place}", revision or "")

    def _ids_for(self, language: str, intent: str, data: list[Any], meta_path: str) -> tuple[list[str], bool]:
        """Recover the matching snapshot; retain IDs when unchanged rows move."""
        meta = self._safe_load(meta_path) or {}

        def texts(snapshot, key):
            # The ID file may have been edited by hand as well.
            values = snapshot.get(key)
            return [v if isinstance(v, str) else "" for v in values] if isinstance(values, list) else None

        fingerprints = self._fingerprints(data)
        candidates = [meta]
        if isinstance(meta.get("previous"), dict):
            candidates.append(meta["previous"])
        current_counts = Counter(fingerprints)
        def score(snapshot):
            saved = texts(snapshot, "fingerprints")
            return sum((current_counts & Counter(saved)).values()) if saved is not None else -1
        snapshot = max(candidates, key=score)
        existing = texts(snapshot, "ids") or []
        saved = texts(snapshot, "fingerprints")
        if saved is None:
            aligned, _ = self._aligned_ids(language, intent, data, existing)
        else:
            # Match unchanged rows first, then retain positional identity for
            # a hand-edited row only if that ID was not matched elsewhere.
            unused = list(range(min(len(saved), len(existing))))
            aligned = [""] * len(data)
            for index, fingerprint in enumerate(fingerprints):
                match = next((i for i in unused if saved[i] == fingerprint), None)
                if match is not None:
                    aligned[index] = existing[match]
                    unused.remove(match)
            for index in range(len(data)):
                if not aligned[index] and index in unused:
                    aligned[index] = existing[index]
                    unused.remove(index)
            aligned, _ = self._aligned_ids(language, intent, data, aligned)
        dirty = meta.get("ids") != aligned or meta.get("fingerprints") != fingerprints or "previous" in meta
        return aligned, dirty

    def _prepare_metadata(self, meta_path: str, ids: list[str], data: list[Any],
                          previous_ids: list[str], previous_fingerprints: list[str]) -> None:
        """Write both identities before YAML's atomic replace is the commit point.

        A process interruption before replace recovers the previous IDs; after
        replace it recovers the new IDs. No second metadata write is required
        for an acknowledged operation. Reads compact the matching snapshot.
        """
        self._dump_meta(meta_path, {"ids": ids, "fingerprints": self._fingerprints(data),
                                  "previous": {"ids": previous_ids, "fingerprints": previous_fingerprints}})

    def _commit(self, path: str, loaded: dict[str, Any], revision: str | None, meta_path: str,
                ids: list[str], data: list[Any], previous_ids: list[str],
                previous_fingerprints: list[str]) -> None:
        """Write the new IDs, then the file. Neither changes if it cannot be written as YAML."""
        try:
            text = self._render(loaded)
            self._fingerprints(data)
        except OSError:
            raise
        except Exception as err:  # noqa: BLE001 - a file nested too deeply
            raise self._entry_error(path, err, revision) from None
        self._prepare_metadata(meta_path, ids, data, previous_ids, previous_fingerprints)
        self._dump(path, text, expected_revision=revision)

    def _identify(self, language: str, intent: str, path: str, data: list[Any], revision: str | None
                  ) -> tuple[str, list[str], bool, list[str], list[dict[str, Any]]]:
        """Return the ID file, the IDs, whether they are new, the fingerprints and the rows.

        Lists and changes use the same reading, so a file that the list leaves
        out is not changed either.
        """
        meta_path = self._meta_path_for(language, intent)
        try:
            aligned, dirty = self._ids_for(language, intent, data, meta_path)
            fingerprints = self._fingerprints(data)
            rows = []
            for number, entry in enumerate(data, 1):
                try:
                    row = self._normalize(aligned[number - 1], language, intent, entry)
                    if row is None:
                        continue
                    _check_text(row)
                except Exception as err:
                    err.entry_number = number
                    raise
                rows.append({**row, "revision": revision})
            return meta_path, aligned, dirty, fingerprints, rows
        except OSError:
            raise
        except Exception as err:  # noqa: BLE001 - one entry must not stop the list
            raise self._entry_error(path, err, revision) from None

    @staticmethod
    def _remove_if_exists(path: str) -> None:
        try:
            os.remove(path)
        except FileNotFoundError:
            return
        except OSError as err:
            _LOGGER.warning("Failed to remove %s: %s", path, err)

    def _aligned_ids(
        self, language: str, intent: str, data: list[Any], existing: list[str]
    ) -> tuple[list[str], bool]:
        """Pad/trim the existing ids list to match ``data`` length.

        Returns the aligned list and a ``dirty`` flag indicating whether
        the sidecar should be rewritten.
        """
        aligned: list[str] = []
        dirty = False
        for idx in range(len(data)):
            if idx < len(existing) and existing[idx]:
                aligned.append(existing[idx])
            else:
                aligned.append(f"{quote(language, safe='')}:{quote(intent, safe='')}:v2_{uuid.uuid4().hex[:8]}")
                dirty = True
        if len(existing) != len(data):
            dirty = True
        return aligned, dirty

    @staticmethod
    def _normalize(
        sentence_id: str,
        language: str,
        intent: str,
        entry: dict[str, Any],
    ) -> dict[str, Any] | None:
        """Translate a YAML data entry into the WS API response shape."""
        if not isinstance(entry, dict):
            return None
        sentences = entry.get("sentences") or []
        if not isinstance(sentences, list) or not sentences:
            return None
        slots = entry.get("slots") or {}
        if not isinstance(slots, dict):
            slots = {}
        response = entry.get("response") or ""
        if not isinstance(response, str):
            response = ""
        result = {
            "id": sentence_id,
            "language": language,
            "intent": intent,
            "sentences": [str(s) for s in sentences],
            "slots": {str(k): str(v) for k, v in slots.items()},
            "response": response,
        }
        if any(not isinstance(v, str) for v in slots.values()):
            # Too deep for JSON (or an alias loop): only the text form is sent.
            with contextlib.suppress(ValueError):
                result["slot_values"] = plain_slots(slots)
        return result

    # ---------------------------------------------------------------- list / get

    def _rows_of(
        self, language: str, path: str, intent: str, block: Any, revision: str | None
    ) -> list[dict[str, Any]]:
        """Return the rows of one intent; :class:`SentenceFileError` if that fails."""
        data = self._data_of(path, block, revision)
        try:
            self._meta_path_for(language, intent)
        except ValueError:
            raise SentenceFileError(
                path, "an intent name cannot be used", revision or "", structure=True
            ) from None
        meta_path, aligned, dirty, fingerprints, rows = self._identify(
            language, intent, path, data, revision
        )
        if dirty:
            # Persist newly-generated ids so subsequent reads are stable.
            unwritable = f"{meta_path}#write"
            try:
                self._dump_meta(meta_path, {"ids": aligned, "fingerprints": fingerprints})
                self._reported.pop(unwritable, None)
            except OSError as err:
                kind = type(err).__name__
                self._warn_once(unwritable, kind, "Failed to save %s: %s", meta_path, kind)
        return rows

    @_serialized_io
    def _list_all_sync(
        self, language: str | None, require_complete: bool = False
    ) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        for lang, path in self._managed_files(language):
            try:
                loaded, revision = self._load_with_revision(path)
                intents = self._intents_of(path, loaded or {}, revision)
            except (SentenceFileError, OSError) as err:
                if isinstance(err, OSError):
                    err = SentenceFileError(path, type(err).__name__)
                if require_complete:
                    raise err from None
                self._report(err)
                continue
            for intent, block in intents.items():
                try:
                    out.extend(self._rows_of(lang, path, str(intent), block, revision))
                except SentenceFileError as err:
                    if require_complete:
                        raise
                    self._report(err)
        return out

    @_serialized_io
    def _validation_summary_sync(self) -> dict[str, Any]:
        kinds: Counter[str] = Counter(
            unreadable_file=0, invalid_structure=0, blank_sentence=0, invalid_sentence_template=0
        )
        entries = 0
        languages: set[str] = set()
        for lang, path in self._managed_files():
            try:
                loaded, _ = self._load_with_revision(path)
            except (SentenceFileError, OSError) as err:
                structure = isinstance(err, SentenceFileError) and err.structure
                kinds["invalid_structure" if structure else "unreadable_file"] += 1
                languages.add(lang)
                continue
            if loaded is None:
                continue
            languages.add(lang)
            # Assist skips a file without intents, but not one with ``intents:`` left empty.
            intents = loaded.get("intents", {})
            if not isinstance(intents, dict):
                kinds["invalid_structure"] += 1
                continue
            for intent, block in intents.items():
                data = block.get("data") if isinstance(block, dict) else None
                if not isinstance(data, list):
                    kinds["invalid_structure"] += 1
                    continue
                try:
                    self._fingerprints(data)
                    for entry in data:
                        _check_text(self._normalize("", lang, str(intent), entry))
                        sentences = entry.get("sentences") if isinstance(entry, dict) else None
                        if not isinstance(sentences, list) or not sentences:
                            kinds["invalid_structure"] += 1
                            continue
                        entries += 1
                        for sentence in sentences:
                            try:
                                validate_sentence_templates([sentence])
                            except InvalidSentenceError as err:
                                kinds[err.translation_key] += 1
                except Exception:  # noqa: BLE001 - the list leaves this intent out as well
                    kinds["unreadable_file"] += 1
        return {
            "entries": entries,
            "errors": sum(kinds.values()),
            "languages": len(languages),
            "kinds": dict(kinds),
        }

    @_serialized_io
    def _get_one_sync(
        self, language: str, intent: str, sentence_id: str
    ) -> dict[str, Any] | None:
        path = self._path_for(language, intent)
        loaded, revision = self._load_with_revision(path)
        intents = self._intents_of(path, loaded or {}, revision)
        block = intents.get(self._key_of(intents, intent))
        rows = self._rows_of(language, path, intent, block, revision)
        return next((row for row in rows if row["id"] == sentence_id), None)

    # ---------------------------------------------------------------- create / update / delete

    @staticmethod
    def _refuse_unusable_text(entry: dict[str, Any]) -> None:
        try:
            _check_text(entry)
        except ValueError:
            raise InvalidEntryError("the entry has a character that cannot be saved") from None

    @_serialized_io
    def _create_sync(
        self,
        language: str,
        intent: str,
        sentences: list[str],
        slots: dict[str, Any],
        response: str,
        sentence_id: str,
        undo_of: str | None = None,
    ) -> bool:
        kept = self._kept_entry(undo_of, language, intent, sentences, slots, response)
        sentences = validate_sentence_templates(sentences)
        path = self._path_for(language, intent)
        loaded, revision = self._load_with_revision(path)
        loaded = loaded or {"language": language}
        loaded.setdefault("language", language)
        intents = loaded["intents"] = self._intents_of(path, loaded, revision)
        key = self._key_of(intents, intent)
        data = self._data_of(path, intents.get(key), revision)
        block = intents[key] = intents.get(key) or {}
        block["data"] = data
        meta_path, ids, _, previous_fingerprints, _ = self._identify(
            language, intent, path, data, revision
        )
        entry: dict[str, Any] = {
            "sentences": [str(s) for s in sentences],
            "slots": plain_slots(slots),
        }
        if response:
            entry["response"] = response
        self._refuse_unusable_text(entry)
        data.append(entry if kept is None else kept)
        self._commit(path, loaded, revision, meta_path, ids + [sentence_id], data, ids, previous_fingerprints)
        if kept is not None:
            del self._deleted[undo_of]
        return kept is not None

    @_serialized_io
    def _update_sync(
        self,
        language: str,
        intent: str,
        sentence_id: str,
        patch: dict[str, Any],
        expected_revision: str,
        keep_slot_types: bool = False,
    ) -> bool:
        new_sentences = (
            validate_sentence_templates(patch["sentences"]) if "sentences" in patch else None
        )
        path = self._path_for(language, intent)
        loaded, revision = self._load_with_revision(path)
        if not loaded:
            return False
        intents = self._intents_of(path, loaded, revision)
        data = self._data_of(path, intents.get(self._key_of(intents, intent)), revision)
        meta_path, aligned, dirty, previous_fingerprints, _ = self._identify(
            language, intent, path, data, revision
        )
        if revision != expected_revision:
            raise SentenceConflictError("sentence YAML changed since preview; reload before editing")
        for idx, entry in enumerate(data):
            if not isinstance(entry, dict) or aligned[idx] != sentence_id:
                continue
            if new_sentences is not None:
                entry["sentences"] = new_sentences
            if "slots" in patch:
                slots = plain_slots(patch["slots"] or {})
                saved = entry.get("slots")
                if keep_slot_types and isinstance(saved, dict):
                    saved = {str(k): v for k, v in saved.items()}
                    slots = {
                        k: saved[k] if k in saved and _same_slot_value(saved[k], v) else v
                        for k, v in slots.items()
                    }
                entry["slots"] = slots
            if "response" in patch:
                response = patch["response"] or ""
                if response:
                    entry["response"] = str(response)
                else:
                    entry.pop("response", None)
            self._refuse_unusable_text({key: entry[key] for key in patch if key in entry})
            self._commit(path, loaded, revision, meta_path, aligned, data, aligned, previous_fingerprints)
            return True
        if dirty:
            self._dump_meta(meta_path, {"ids": aligned, "fingerprints": previous_fingerprints})
        return False

    @_serialized_io
    def _delete_sync(
        self, language: str, intent: str, sentence_id: str, expected_revision: str
    ) -> bool:
        path = self._path_for(language, intent)
        loaded, revision = self._load_with_revision(path)
        if not loaded:
            return False
        intents = self._intents_of(path, loaded, revision)
        key = self._key_of(intents, intent)
        data = self._data_of(path, intents.get(key), revision)
        meta_path, aligned, _, previous_fingerprints, _ = self._identify(
            language, intent, path, data, revision
        )
        if revision != expected_revision:
            raise SentenceConflictError("sentence YAML changed since preview; reload before deleting")

        new_data: list[Any] = []
        new_ids: list[str] = []
        removed = None
        for idx, entry in enumerate(data):
            if aligned[idx] == sentence_id:
                removed = entry
                continue
            new_data.append(entry)
            new_ids.append(aligned[idx])
        if removed is None:
            return False

        if new_data or set(intents[key]) - {"data"}:
            intents[key]["data"] = new_data
        else:
            # Last entry for this intent removed.
            intents.pop(key, None)
        # Lists, expansion rules and other keys written by hand stay in the file.
        if intents or set(loaded) - {"language", "intents"}:
            self._commit(path, loaded, revision, meta_path, new_ids, new_data, aligned, previous_fingerprints)
        else:
            self._prepare_metadata(meta_path, new_ids, new_data, aligned, previous_fingerprints)
            if self._file_revision(path) != revision:
                raise SentenceConflictError("sentence YAML changed during delete; reload before retrying")
            os.remove(path)
        if not new_data:
            self._remove_if_exists(meta_path)
        self._deleted[sentence_id] = removed
        while len(self._deleted) > _MAX_DELETED:
            del self._deleted[next(iter(self._deleted))]
        return True
