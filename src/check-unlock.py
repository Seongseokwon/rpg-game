#!/usr/bin/env python3
"""Regression for #59 C-4: tabs open with progress, the new-player guide, and old saves keeping every tab open."""
from __future__ import annotations

import sys

from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import game_url

KEY = "goddess-spring-v03"


def main() -> int:
    url = game_url("device") + "?test"
    fails: list[str] = []

    def check(ok: bool, name: str, info: object = "") -> None:
        print(("PASS " if ok else "FAIL ") + name, info)
        if not ok:
            fails.append(name)

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path(), headless=True)
        pg = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True).new_page()
        errs: list[str] = []
        pg.on("pageerror", lambda e: errs.append(str(e)))

        def boot(tutorial):
            # Reload from a stored stage-1 save; tutorial None = a save written before this change.
            pg.goto(url)
            pg.wait_for_function("window.__gs")
            pg.evaluate("""([key, tut]) => { const S = JSON.parse(JSON.stringify(__gs.state()));
              S.highest = { stage: 1, step: 0 }; S.stage = 1; S.step = 1; S.party = ['roro']; S.owned = { roro: { star: 1, shards: 0 } };
              for (const s in S.gear) S.gear[s].lv = 0; S.train.atk = 0;
              if (tut === null) delete S.tutorial; else S.tutorial = tut;
              window.__haltGameSaves(); localStorage.setItem(key, JSON.stringify(S)); }""", [KEY, tutorial])
            pg.reload()
            pg.wait_for_function("window.__gs")
            pg.wait_for_timeout(300)

        state = """() => ({ tut: __gs.state().tutorial, tab: __gs.state().tab,
          locked: [...new Set([...document.querySelectorAll('button[data-tab].locked')].map(b => b.dataset.tab))],
          summon: !document.getElementById('btn-summon').hidden, guide: document.getElementById('tutor').hidden ? '' : document.getElementById('tutor-text').textContent })"""

        boot(None)
        r = pg.evaluate(state)
        check(r["tut"] == -1 and r["locked"] == [] and r["summon"] and r["guide"] == "", "old save: every tab open, no guide", r)

        boot(0)
        r = pg.evaluate(state)
        check(sorted(r["locked"]) == ["party", "shop", "skill", "train"] and not r["summon"], "new player: only battle and enhance open", r)
        pg.evaluate("__gs.tab('train')")
        check(pg.evaluate("__gs.state().tab") == "battle", "locked tab does not open")
        pg.locator("#btn-shop").click(force=True)
        check(pg.evaluate("__gs.state().tab") == "battle" and pg.locator("#btn-shop").get_attribute("aria-disabled") == "true",
              "mobile shop shortcut respects the stage unlock")
        check(r["guide"] == "강화 탭을 눌러 보세요.", "guide points at the enhance tab", r["guide"])

        pg.evaluate("__gs.tab('enhance'); __gs.state().gear.weapon.lv = 1; __gs.tab('battle')")
        pg.wait_for_timeout(200)
        r = pg.evaluate(state)
        check(r["tut"] == 1 and "1-5" in r["guide"], "enhancing moves the guide on", r)

        pg.evaluate("__gs.state().highest = { stage: 1, step: 5 }; __gs.tab('battle')")
        r = pg.evaluate(state)
        check("train" not in r["locked"] and r["tut"] == 2, "1-5 opens training", r)
        pg.evaluate("__gs.state().highest = { stage: 3, step: 0 }; __gs.tab('battle')")
        r = pg.evaluate(state)
        check("party" not in r["locked"] and r["summon"] and "shop" in r["locked"], "stage 3 opens party and summon", r)

        pg.click("#tutor-skip")
        r = pg.evaluate(state)
        check(r["guide"] == "" and sorted(r["locked"]) == ["shop", "skill"], "skipping ends the guide; later tabs stay locked", r)
        pg.wait_for_timeout(300)
        check(pg.evaluate(f"JSON.parse(localStorage.getItem('{KEY}')).tutorial") == 8, "guide end is saved")

        check(not errs, "no page errors", errs)
        browser.close()

    if fails:
        print(len(fails), "unlock checks failed")
        return 1
    print("all unlock checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
