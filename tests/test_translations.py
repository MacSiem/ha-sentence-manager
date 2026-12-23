"""Curly brackets in translations are placeholders for Home Assistant's formatter.

A placeholder nobody fills shows a raw formatter error in the UI and adds an
error to the log, so text sections must have none and the others exactly the
ones the code supplies.
"""

import json
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1] / "custom_components" / "ha_sentence_manager"
LANGUAGES = ("en", "pl")
SUPPLIED = {
    "exceptions.sentence_not_found.message": {"sentence_id"},
    "exceptions.sentence_file_unreadable.message": {"file"},
    "exceptions.invalid_sentence.message": {"error"},
    "exceptions.invalid_sentence_template.message": {"sentence"},
    "issues.validation_problem.description": {
        "errors", "languages", "unreadable_file", "invalid_structure",
        "blank_sentence", "invalid_sentence_template",
    },
}


def _texts(node, path=""):
    if isinstance(node, dict):
        for key, value in node.items():
            yield from _texts(value, f"{path}.{key}" if path else key)
    else:
        yield path, node


class SlotDescriptionTests(unittest.TestCase):
    def test_create_sentence_names_every_kind_of_slot_value(self) -> None:
        for language, words in {"en": ("text", "number", "list"), "pl": ("tekst", "liczba", "lista")}.items():
            data = json.loads((ROOT / "translations" / f"{language}.json").read_text("utf-8"))
            text = data["services"]["create_sentence"]["fields"]["slots"]["description"]
            for word in words:
                self.assertIn(word, text)


class TranslationPlaceholderTests(unittest.TestCase):
    def setUp(self) -> None:
        self.texts = {
            language: dict(_texts(json.loads((ROOT / "translations" / f"{language}.json").read_text("utf-8"))))
            for language in LANGUAGES
        }

    def test_only_supplied_placeholders(self) -> None:
        for language, texts in self.texts.items():
            for path, text in texts.items():
                with self.subTest(language=language, path=path):
                    names = set(re.findall(r"\{([^{}]*)\}", text))
                    self.assertEqual(names, SUPPLIED.get(path, set()))
                    rest = re.sub(r"\{\w+\}", "", text)
                    # A lone bracket, a tag or a quoted bracket breaks the formatter as well.
                    self.assertNotRegex(rest, r"[{}<>]|'\{")

    def test_languages_have_the_same_texts(self) -> None:
        self.assertEqual(set(self.texts["en"]), set(self.texts["pl"]))

    def test_supplied_placeholders_are_in_the_code(self) -> None:
        code = "\n".join(path.read_text("utf-8") for path in ROOT.glob("*.py"))
        for names in SUPPLIED.values():
            for name in names:
                self.assertIn(f'"{name}"', code + "".join(f'"{n}"' for n in re.findall(r"(\w+)=0", code)))


if __name__ == "__main__":
    unittest.main()
