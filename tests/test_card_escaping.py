"""Regression tests for dynamic values interpolated into card HTML."""

from __future__ import annotations

import json
import unittest
from pathlib import Path


CARD_PATH = (
    Path(__file__).resolve().parents[1]
    / "custom_components"
    / "ha_sentence_manager"
    / "www"
    / "ha-sentence-manager.js"
)
INIT_PATH = (
    Path(__file__).resolve().parents[1]
    / "custom_components"
    / "ha_sentence_manager"
    / "__init__.py"
)
ROOT = Path(__file__).resolve().parents[1]


class CardEscapingTests(unittest.TestCase):
    def test_ha_sentence_values_are_escaped_before_html_interpolation(self) -> None:
        source = CARD_PATH.read_text(encoding="utf-8")

        self.assertIn("${_esc(haData._sourceFile)}", source)
        self.assertIn("${_esc(cat)}", source)
        self.assertIn('data-intent-body="${_esc(name)}"', source)

    def test_export_and_language_config_are_escaped_before_inner_html(self) -> None:
        source = CARD_PATH.read_text(encoding="utf-8")

        self.assertIn("${_esc(this.exportAsYaml())}", source)
        self.assertIn("const lang = this.config.language || 'pl';", source)

    def test_frontend_stat_and_declared_floor_match_used_apis(self) -> None:
        frontend_source = (ROOT / "custom_components/ha_sentence_manager/frontend.py").read_text(encoding="utf-8")
        hacs = json.loads((ROOT / "hacs.json").read_text(encoding="utf-8"))

        self.assertIn(
            "if not await hass.async_add_executor_job(card.is_file):",
            frontend_source,
        )
        self.assertEqual(hacs["homeassistant"], "2025.2.0")

    def test_card_does_not_install_cross_card_injectors(self) -> None:
        source = CARD_PATH.read_text(encoding="utf-8")

        self.assertIn("const _esc = (s) => _escBase(_asText(s));", source)
        # 5.4: the editor is Home Assistant's ha-form; config values reach it
        # as data, never as HTML.
        editor = source[source.index("class HASentenceManagerEditor"):]
        self.assertIn("form.data = this._formData();", editor)
        self.assertEqual(editor.count("innerHTML"), 1)
        self.assertIn("this.shadowRoot.innerHTML = '<style>:host{display:block}</style>';", editor)
        for marker in ("SPLIT_TAGS", "deepFindAll", "injectAll", "__haToolsSplitDonateInjector", "window._haToolsEsc"):
            with self.subTest(marker=marker):
                self.assertNotIn(marker, source)

    def test_reload_service_is_admin_only(self) -> None:
        init_source = INIT_PATH.read_text(encoding="utf-8")
        services_source = (INIT_PATH.parent / "services.py").read_text(encoding="utf-8")

        # Every service, including reload, runs the admin check before its work.
        self.assertIn("async_register_services(hass)", init_source)
        self.assertNotIn('hass.services.async_register(DOMAIN, "reload"', init_source)
        for handler in ("_handle_reload", "_handle_create", "_handle_update",
                        "_handle_delete", "_handle_list"):
            with self.subTest(handler=handler):
                start = services_source.index(f"async def {handler}(call: ServiceCall)")
                body = services_source[start:services_source.index("\n\n", start)]
                self.assertIn("await _async_require_admin(hass, call)", body.splitlines()[1])
        self.assertIn("raise Unauthorized(context=call.context)", services_source)


    def test_polish_texts_use_the_menu_names_of_polish_home_assistant(self) -> None:
        card = CARD_PATH.read_text(encoding="utf-8")
        self.assertIn("dodaj w menu Ustawienia → Urządzenia oraz usługi → Dodaj integrację → HA Sentence Manager.", card)
        self.assertNotRegex(card, r"Napraw(y|ach)\b|Urządzenia i usługi")


if __name__ == "__main__":
    unittest.main()
