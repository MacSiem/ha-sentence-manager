"""Repairs shown only when the user has to act.

Two lasting problems stop Sentence Manager or Assist without the user
noticing, and neither fixes itself:

* ``validation_problem``: a saved sentence file or template Assist cannot
  load. One such error stops every custom sentence in its language.
* ``sentences_folder_unreadable``: the ``custom_sentences`` folder is a
  symlink (refused for safety) or cannot be read, so nothing can be counted
  or checked.

Both carry counts only, never phrases, intents or file paths, and are removed
as soon as the next check passes. Short-lived failures of a single action
(an edit conflict, an invalid template in a form) are reported where they
happen and do not create a repair.
"""

from __future__ import annotations

from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers import issue_registry as ir

from .const import DOMAIN

ISSUE_VALIDATION = "validation_problem"
ISSUE_FOLDER = "sentences_folder_unreadable"
_KINDS = ("unreadable_file", "invalid_structure", "blank_sentence", "invalid_sentence_template")


def async_update_validation_issue(hass: HomeAssistant, summary: dict[str, Any]) -> None:
    """Create, refresh or remove the repair for sentences Assist cannot load."""
    errors = int(summary.get("errors") or 0)
    if errors <= 0:
        ir.async_delete_issue(hass, DOMAIN, ISSUE_VALIDATION)
        return
    kinds = summary.get("kinds") or {}
    placeholders = {"errors": str(errors), "languages": str(int(summary.get("languages") or 0))}
    placeholders.update({kind: str(int(kinds.get(kind) or 0)) for kind in _KINDS})
    ir.async_create_issue(
        hass,
        DOMAIN,
        ISSUE_VALIDATION,
        is_fixable=False,
        is_persistent=False,
        severity=ir.IssueSeverity.ERROR,
        translation_key=ISSUE_VALIDATION,
        translation_placeholders=placeholders,
    )


def async_update_folder_issue(hass: HomeAssistant, unreadable: bool) -> None:
    """Create or remove the repair for an unreadable custom_sentences folder."""
    if not unreadable:
        ir.async_delete_issue(hass, DOMAIN, ISSUE_FOLDER)
        return
    ir.async_create_issue(
        hass,
        DOMAIN,
        ISSUE_FOLDER,
        is_fixable=False,
        is_persistent=False,
        severity=ir.IssueSeverity.ERROR,
        translation_key=ISSUE_FOLDER,
    )


def async_clear_issues(hass: HomeAssistant) -> None:
    """Remove both repairs, for example when the integration is unloaded."""
    for issue_id in (ISSUE_VALIDATION, ISSUE_FOLDER):
        ir.async_delete_issue(hass, DOMAIN, issue_id)
