"""README paths use the names Home Assistant shows."""

from __future__ import annotations

import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class ReadmeMenuNameTests(unittest.TestCase):
    def test_add_integration_button_name(self) -> None:
        readme = (ROOT / "README.md").read_text(encoding="utf-8")
        self.assertIn("**Settings → Devices & services → Add integration → HA Sentence Manager.**", readme)
        self.assertNotIn("Add Integration", readme)


if __name__ == "__main__":
    unittest.main()
