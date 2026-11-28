#!/usr/bin/env python3
"""GS-001 / GS-003 on the device Vite build: a failed save is shown and still reaches the cloud stage,
and a second tab of the same browser waits until the first one closes."""
from __future__ import annotations

import sys

from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import game_url

SAVE_KEY = "goddess-spring-v03"
# Device builds have no cloud; a stub records the stage calls. setItem on the save key throws while __failSave is set.
INIT = """(() => {
  window.__staged = 0;
  window.__saveWrites = 0;
  window.__cloudStage = () => { window.__staged++; };
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    if (window.__failSave && k === '%s') throw new DOMException('full', 'QuotaExceededError');
    if (k === '%s') window.__saveWrites++;
    return set.call(this, k, v);
  };
})()""" % (SAVE_KEY, SAVE_KEY)


def main() -> int:
    url = game_url("device") + "?test"
    fails: list[str] = []

    def check(ok: bool, name: str, info: object = "") -> None:
        print(("PASS " if ok else "FAIL ") + name, info)
        if not ok:
            fails.append(name)

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path(), headless=True)
        ctx = browser.new_context(viewport={"width": 390, "height": 844})
        ctx.add_init_script(INIT)
        errs: list[str] = []
        first = ctx.new_page()
        first.on("pageerror", lambda e: errs.append(str(e)))
        first.goto(url)
        first.wait_for_function("window.__gs")

        # GS-001
        check(first.locator("#save-warn").is_hidden(), "no warning while saving works")
        before = first.evaluate("window.__staged")
        first.evaluate("window.__failSave = true; save()")
        check(first.locator("#save-warn").is_visible(), "warning shows when the save throws")
        check(first.evaluate("window.__staged") > before, "cloud stage still runs when the local save throws")
        first.evaluate("window.__failSave = false; save()")
        check(first.locator("#save-warn").is_hidden(), "warning clears once saving works again")

        # GS-003
        second = ctx.new_page()
        second.on("pageerror", lambda e: errs.append(str(e)))
        second.goto(url)
        second.wait_for_selector("#tab-lock")
        second.wait_for_timeout(1500)
        check(second.evaluate("!window.__gs"), "second tab does not start the game")
        first.evaluate("__gs.state().probe = 'first'; save()")
        second.wait_for_timeout(5500)   # one 5 s autosave interval
        check(second.evaluate("window.__saveWrites") == 0, "second tab never writes the save")
        first.close()
        second.wait_for_function("window.__gs", timeout=10000)
        check(second.locator("#tab-lock").count() == 0, "second tab starts after the first closes")
        check(second.evaluate("__gs.state().probe") == "first", "second tab loads the save the first left")
        check(not errs, "no page errors", errs)
        browser.close()
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
