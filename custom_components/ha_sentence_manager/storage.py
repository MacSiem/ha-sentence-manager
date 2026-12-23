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
the event loop is never blocked. Reads are defensive: missing
directories, missing files and corrupt YAML degrade to "empty" rather
than raising.
"""

from __future__ import annotations

import contextlib
import glob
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
import uuid
from urllib.parse import quote, unquote
from collections.abc import Callable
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


class SentenceConflictError(RuntimeError):
    """The YAML file changed since the card last read it."""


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


# Everything PyYAML raises for a file it cannot turn into data: also an impossible date
# (2026-13-45), which is a plain ValueError, and nesting beyond the recursion limit.
_UNREADABLE = (yaml.YAMLError, ValueError, OverflowError, RecursionError, OSError)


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
            raise ValueError("slot value is nested too deeply")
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
        language = str(payload["language"]).strip()
        intent = str(payload["intent"]).strip()
        sentences = list(payload["sentences"])
        slots = dict(payload.get("slots") or {})
        response = str(payload.get("response") or "")
        if not language or not intent or not sentences:
            raise ValueError("language, intent, and non-empty sentences are required")

        sentence_id = f"{quote(language, safe='')}:{quote(intent, safe='')}:v2_{uuid.uuid4().hex[:8]}"
        await self.hass.async_add_executor_job(
            self._create_sync,
            language,
            intent,
            sentences,
            slots,
            response,
            sentence_id,
        )
        self._notify("create", sentence_id, context)
        return sentence_id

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
        """Remove an entry; drop the file (and sidecar) if it ends up empty."""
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
            raise ValueError("custom_sentences root must not be a symlink")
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
            raise ValueError(f"invalid {label}")
        return value

    def _lang_dir(self, language: str) -> str:
        root = self._root()
        safe_language = self._validate_path_component(language, "language")
        language_dir = os.path.realpath(os.path.join(root, safe_language))
        if os.path.commonpath((root, language_dir)) != root:
            raise ValueError("language path escapes custom_sentences")
        return language_dir

    def _path_for(self, language: str, intent: str) -> str:
        root = self._root()
        safe_intent = self._validate_path_component(intent, "intent")
        path = os.path.realpath(
            os.path.join(self._lang_dir(language), f"{FILE_PREFIX}{safe_intent}.yaml")
        )
        if os.path.commonpath((root, path)) != root:
            raise ValueError("sentence path escapes custom_sentences")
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
            raise ValueError("metadata path escapes custom_sentences")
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

    def _load_with_revision(
        self, path: str, *, require_complete: bool = False
    ) -> tuple[dict[str, Any] | None, str | None]:
        """Parse the same bytes whose digest is sent to the card."""
        raw = None
        try:
            with open(path, "rb") as handle:
                raw = handle.read()
            loaded = yaml.safe_load(raw)
        except FileNotFoundError:
            self._reported.pop(path, None)
            return None, None
        except _UNREADABLE as err:
            if require_complete:
                # The YAML error quotes the file, so it is not chained.
                raise ValueError("Could not read managed sentences") from None
            version = hashlib.sha256(raw).hexdigest() if raw is not None else f"unreadable: {err}"
            self._warn_once(path, version, "Failed to load %s: %s", path, _load_error_text(raw, err))
            return None, None
        revision = hashlib.sha256(raw).hexdigest()
        if not isinstance(loaded, dict):
            if require_complete:
                raise ValueError("Invalid managed sentence file")
            self._warn_once(path, revision, "Unexpected top-level YAML shape in %s", path)
            return None, None
        if self._reported.get(path) != revision:
            self._reported.pop(path, None)
        return loaded, revision

    def _safe_load(self, path: str) -> dict[str, Any] | None:
        """Load a YAML file, returning ``None`` on missing/corrupt files."""
        return self._load_with_revision(path)[0]

    def _dump(self, path: str, data: dict[str, Any], expected_revision: str | None | object = _ANY_REVISION) -> None:
        """Atomically rewrite a YAML file with the supplied data."""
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
                yaml.safe_dump(
                    data, handle, default_flow_style=False,
                    sort_keys=False, allow_unicode=True,
                )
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

    def _load_meta(self, meta_path: str) -> list[str]:
        """Return the ``ids`` list from a sidecar; empty list when absent."""
        loaded = self._safe_load(meta_path)
        if not loaded:
            return []
        ids = loaded.get("ids") or []
        if not isinstance(ids, list):
            return []
        return [str(x) for x in ids]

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
        return [hashlib.sha256(yaml.safe_dump(entry, sort_keys=True, allow_unicode=True).encode()).hexdigest()
                for entry in data]

    def _ids_for(self, language: str, intent: str, data: list[Any], meta_path: str) -> tuple[list[str], bool]:
        """Recover the matching snapshot; retain IDs when unchanged rows move."""
        meta = self._safe_load(meta_path) or {}
        fingerprints = self._fingerprints(data)
        candidates = [meta]
        if isinstance(meta.get("previous"), dict):
            candidates.append(meta["previous"])
        current_counts = Counter(fingerprints)
        def score(snapshot):
            saved = snapshot.get("fingerprints")
            return sum((current_counts & Counter(saved)).values()) if isinstance(saved, list) else -1
        snapshot = max(candidates, key=score)
        existing = snapshot.get("ids")
        existing = existing if isinstance(existing, list) else []
        saved = snapshot.get("fingerprints")
        if not isinstance(saved, list):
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

    @_serialized_io
    def _list_all_sync(
        self, language: str | None, require_complete: bool = False
    ) -> list[dict[str, Any]]:
        root = self._root()
        if not os.path.isdir(root):
            return []
        if language is not None:
            languages = [language] if os.path.isdir(self._lang_dir(language)) else []
        else:
            languages = sorted(
                name
                for name in os.listdir(root)
                if os.path.isdir(os.path.join(root, name))
            )
        out: list[dict[str, Any]] = []
        for lang in languages:
            try:
                pattern = os.path.join(self._lang_dir(lang), f"{FILE_PREFIX}*.yaml")
            except ValueError:
                continue
            for path in sorted(glob.glob(pattern)):
                if os.path.commonpath((root, os.path.realpath(path))) != root:
                    self._warn_once(path, "outside", "Skipping sentence path outside custom_sentences")
                    continue
                loaded, revision = self._load_with_revision(path, require_complete=require_complete)
                if not loaded:
                    continue
                intents = loaded.get("intents") or {}
                if not isinstance(intents, dict):
                    if require_complete:
                        raise ValueError("Invalid managed sentence intents")
                    self._warn_once(path, revision, "Malformed intents block in %s", path)
                    continue
                for intent, block in intents.items():
                    if not isinstance(block, dict):
                        if require_complete:
                            raise ValueError("Invalid managed sentence entries")
                        continue
                    data = (block or {}).get("data") or []
                    if not isinstance(data, list):
                        if require_complete:
                            raise ValueError("Invalid managed sentence entries")
                        continue
                    meta_path = self._meta_path_for(lang, str(intent))
                    aligned, dirty = self._ids_for(lang, str(intent), data, meta_path)
                    if dirty:
                        # Persist newly-generated ids so subsequent reads are stable.
                        self._dump_meta(meta_path, {"ids": aligned, "fingerprints": self._fingerprints(data)})
                    for idx, entry in enumerate(data):
                        normalized = self._normalize(
                            aligned[idx], lang, str(intent), entry
                        )
                        if normalized is not None:
                            normalized["revision"] = revision
                            out.append(normalized)
        return out

    @_serialized_io
    def _validation_summary_sync(self) -> dict[str, Any]:
        kinds: Counter[str] = Counter(
            unreadable_file=0, invalid_structure=0, blank_sentence=0, invalid_sentence_template=0
        )
        entries = 0
        languages: set[str] = set()
        root = self._root()
        names = sorted(os.listdir(root)) if os.path.isdir(root) else []
        for lang in names:
            if not os.path.isdir(os.path.join(root, lang)):
                continue
            try:
                pattern = os.path.join(self._lang_dir(lang), f"{FILE_PREFIX}*.yaml")
            except ValueError:
                continue
            for path in sorted(glob.glob(pattern)):
                if os.path.commonpath((root, os.path.realpath(path))) != root:
                    continue
                try:
                    with open(path, "rb") as handle:
                        loaded = yaml.safe_load(handle.read())
                except FileNotFoundError:
                    continue
                except _UNREADABLE:
                    kinds["unreadable_file"] += 1
                    languages.add(lang)
                    continue
                languages.add(lang)
                intents = loaded.get("intents") if isinstance(loaded, dict) else None
                if not isinstance(intents, dict):
                    kinds["invalid_structure"] += 1
                    continue
                for block in intents.values():
                    data = block.get("data") if isinstance(block, dict) else None
                    if not isinstance(data, list):
                        kinds["invalid_structure"] += 1
                        continue
                    for entry in data:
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
        if not loaded:
            return None
        block = (loaded.get("intents") or {}).get(intent) or {}
        data = block.get("data") or []
        if not isinstance(data, list):
            return None
        meta_path = self._meta_path_for(language, intent)
        aligned, dirty = self._ids_for(language, intent, data, meta_path)
        if dirty:
            self._dump_meta(meta_path, {"ids": aligned, "fingerprints": self._fingerprints(data)})
        for idx, entry in enumerate(data):
            if aligned[idx] != sentence_id:
                continue
            normalized = self._normalize(sentence_id, language, intent, entry)
            if normalized is not None:
                normalized["revision"] = revision
                return normalized
        return None

    # ---------------------------------------------------------------- create / update / delete

    @_serialized_io
    def _create_sync(
        self,
        language: str,
        intent: str,
        sentences: list[str],
        slots: dict[str, Any],
        response: str,
        sentence_id: str,
    ) -> None:
        sentences = validate_sentence_templates(sentences)
        path = self._path_for(language, intent)
        loaded, revision = self._load_with_revision(path)
        loaded = loaded or {"language": language, "intents": {}}
        loaded.setdefault("language", language)
        intents = loaded.setdefault("intents", {})
        block = intents.setdefault(intent, {"data": []})
        data = block.setdefault("data", [])
        meta_path = self._meta_path_for(language, intent)
        ids, _ = self._ids_for(language, intent, data, meta_path)
        previous_fingerprints = self._fingerprints(data)
        entry: dict[str, Any] = {
            "sentences": [str(s) for s in sentences],
            "slots": plain_slots(slots),
        }
        if response:
            entry["response"] = response
        data.append(entry)
        self._prepare_metadata(meta_path, ids + [sentence_id], data, ids, previous_fingerprints)
        self._dump(path, loaded, expected_revision=revision)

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
        if revision != expected_revision:
            raise SentenceConflictError("sentence YAML changed since preview; reload before editing")
        block = (loaded.get("intents") or {}).get(intent) or {}
        data = block.get("data") or []
        if not isinstance(data, list):
            return False
        meta_path = self._meta_path_for(language, intent)
        aligned, dirty = self._ids_for(language, intent, data, meta_path)
        previous_fingerprints = self._fingerprints(data)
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
            self._prepare_metadata(meta_path, aligned, data, aligned, previous_fingerprints)
            self._dump(path, loaded, expected_revision=revision)
            return True
        if dirty:
            self._dump_meta(meta_path, aligned)
        return False

    @_serialized_io
    def _delete_sync(
        self, language: str, intent: str, sentence_id: str, expected_revision: str
    ) -> bool:
        path = self._path_for(language, intent)
        loaded, revision = self._load_with_revision(path)
        if not loaded:
            return False
        if revision != expected_revision:
            raise SentenceConflictError("sentence YAML changed since preview; reload before deleting")
        intents = loaded.get("intents") or {}
        block = intents.get(intent) or {}
        data = block.get("data") or []
        if not isinstance(data, list):
            return False
        meta_path = self._meta_path_for(language, intent)
        aligned, _ = self._ids_for(language, intent, data, meta_path)

        new_data: list[Any] = []
        new_ids: list[str] = []
        removed = False
        for idx, entry in enumerate(data):
            if aligned[idx] == sentence_id:
                removed = True
                continue
            new_data.append(entry)
            new_ids.append(aligned[idx])
        if not removed:
            return False

        self._prepare_metadata(meta_path, new_ids, new_data, aligned, self._fingerprints(data))

        if new_data:
            block["data"] = new_data
            intents[intent] = block
            loaded["intents"] = intents
            self._dump(path, loaded, expected_revision=revision)
            return True

        # Last entry for this intent removed.
        intents.pop(intent, None)
        if intents:
            loaded["intents"] = intents
            self._dump(path, loaded, expected_revision=revision)
        else:
            if self._file_revision(path) != revision:
                raise SentenceConflictError("sentence YAML changed during delete; reload before retrying")
            os.remove(path)
        self._remove_if_exists(meta_path)
        return True
