"""Shared browser setting for the Playwright checks (src/check-*.py).

CHROME=<path>       use that browser binary
CHROME=playwright   use Playwright's own Chromium (`playwright install chromium`)
unset               use an installed Google Chrome for this OS, else Playwright's Chromium
"""
from __future__ import annotations

import os
from pathlib import Path

_INSTALLED_CHROME = (
    "/usr/bin/google-chrome-stable",
    "/usr/bin/google-chrome",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
)


def chrome_path() -> str | None:
    """Return executable_path for chromium.launch(); None means Playwright's bundled Chromium."""
    env = os.environ.get("CHROME", "").strip()
    if env.lower() == "playwright":
        return None
    if env:
        return env
    for cand in _INSTALLED_CHROME:
        if Path(cand).exists():
            return cand
    return None


def save_ver() -> int:
    """SAVE_VER from src/rules.js, so the checks follow a save format change instead of pinning a number."""
    import re
    rules = (Path(__file__).resolve().parent / "rules.js").read_text(encoding="utf-8")
    return int(re.search(r"^const SAVE_VER = (\d+);", rules, re.M).group(1))
