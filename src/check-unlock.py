#!/usr/bin/env python3
"""Regression for #59 C-4 / GS-040 / GS-025: progress unlocks, the new-player guide (mail first), and old saves keeping every tab open."""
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
            pg.wait_for_function("!!(window.__gs && window.__haltGameSaves)")
            pg.evaluate("""([key, tut]) => { const S = JSON.parse(JSON.stringify(__gs.state()));
              S.highest = { stage: 1, step: 0 }; S.stage = 1; S.step = 1; S.party = ['roro']; S.owned = { roro: { star: 1, shards: 0 } }; S.gold = 0; S.mail = { items: [], seeded: false };
              for (const s in S.gear) S.gear[s].lv = 0; S.train.atk = 0;
              if (tut === null) delete S.tutorial; else S.tutorial = tut;
              window.__haltGameSaves(); localStorage.setItem(key, JSON.stringify(S)); }""", [KEY, tutorial])
            pg.reload()
            pg.wait_for_function("window.__gs")
            pg.wait_for_timeout(300)

        state = """() => ({ tut: __gs.state().tutorial, tab: __gs.state().tab,
          locked: [...new Set([...document.querySelectorAll('button[data-tab].locked')].map(b => b.dataset.tab))],
          summon: !document.getElementById('btn-summon').hidden, dungeon: !document.getElementById('btn-dungeon').classList.contains('locked'), guide: document.getElementById('tutor').hidden ? '' : document.getElementById('tutor-text').textContent })"""

        boot(None)
        r = pg.evaluate(state)
        check(r["tut"] == -1 and r["locked"] == [] and r["summon"] and r["guide"] == "", "old save: every tab open, no guide", r)

        boot(0)
        r = pg.evaluate(state)
        check(sorted(r["locked"]) == ["skill", "train"] and r["summon"] and not r["dungeon"], "new player: party, shop and summon open; train, skill, dungeon locked", r)
        pg.evaluate("__gs.tab('train')")
        check(pg.evaluate("__gs.state().tab") == "battle", "locked tab does not open")
        pg.evaluate("document.getElementById('btn-dungeon').click()")
        check(pg.locator("#dungeon-overlay").is_hidden(), "locked daily dungeon does not open")
        pg.locator("#btn-shop").click()
        check(pg.evaluate("__gs.state().tab") == "shop", "mobile shop shortcut opens the shop from the start")
        pg.evaluate("__gs.tab('battle')")

        # GS-040: a new player clears steps 1-3 by clicking only what the guide points at.
        guide = lambda: pg.evaluate(state)["guide"]
        def follow(sel: str, want: str) -> None:
            pg.wait_for_timeout(250)
            g = guide()
            check(want in g, "guide says " + want, g)
            pg.click(sel)
        follow("#btn-mail", "우편함")
        follow("#mail-claim-all", "모두 받기")
        pg.wait_for_timeout(800)
        follow("#mail-close", "닫기")
        follow("#nav [data-tab=enhance]", "강화 탭")
        pg.wait_for_timeout(250)
        bub = pg.locator("#tutor-bubble").bounding_box()
        cost = pg.locator("#enh-cost").bounding_box()
        check(bub and cost and (bub["y"] + bub["height"] <= cost["y"] or bub["y"] >= cost["y"] + cost["height"]), "bubble does not cover the cost line", [bub, cost])
        follow("#btn-enh", "강화를 눌러")
        pg.wait_for_function("Object.values(__gs.state().gear).some(g => g.lv >= 1)", timeout=5000)
        pg.click("#enh-actions button")
        pg.evaluate("__gs.tab('battle')")
        pg.wait_for_function("!document.getElementById('tutor').hidden", timeout=5000)
        r = pg.evaluate(state)
        check(r["tut"] == 2 and "1-5" in r["guide"], "mail and enhance steps done by following the guide", r)

        pg.evaluate("__gs.state().highest = { stage: 1, step: 5 }; __gs.tab('battle')")
        r = pg.evaluate(state)
        check("train" not in r["locked"] and r["tut"] == 3, "1-5 opens training", r)
        pg.evaluate("__gs.state().highest = { stage: 5, step: 0 }; __gs.tab('battle')")
        r = pg.evaluate(state)
        check(r["dungeon"] and r["locked"] == ["skill"], "stage 5 opens the daily dungeon", r)

        # #190: with the guide still on, the boss challenge button stays visible and pressable.
        pg.evaluate("__gs.state().stage = 5; __gs.state().step = 19; __gs.state().pendingStage = true; __gs.state().tutorial = 6; __gs.tab('battle')")
        for w in (360, 390, 430):
            pg.set_viewport_size({"width": w, "height": 844})
            pg.wait_for_timeout(700)
            hit = pg.evaluate("""() => { const b = document.getElementById('btn-boss-challenge'), r = b.getBoundingClientRect();
              const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return [!b.hidden && !!h && (h === b || b.contains(h)), __gs.state().tutorial, h && h.id]; }""")
            check(hit[0] and hit[1] == 6, f"{w}px: boss challenge button is not covered by the guide", hit)
        pg.set_viewport_size({"width": 390, "height": 844})
        pg.click("#btn-boss-challenge")
        check(not pg.evaluate("__gs.state().pendingStage"), "boss challenge works while the guide is on")
        pg.evaluate("__gs.state().pendingStage = false; __gs.state().farmBoss = false; __gs.tab('battle')")

        pg.wait_for_function("!document.getElementById('tutor').hidden", timeout=5000)
        pg.click("#tutor-skip")
        r = pg.evaluate(state)
        check(r["guide"] == "" and r["locked"] == ["skill"], "skipping ends the guide; later tabs stay locked", r)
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
