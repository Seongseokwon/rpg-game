#!/usr/bin/env python3
"""UI refresh cost (GS-048) on the device Vite build.

The UI refreshes about 15 times a second during battle. Writes of unchanged text, flags and markup used to cost about
500 DOM mutations a second on the battle tab. Each tab must now stay under 100 a second while the battle runs.
"""
from __future__ import annotations

import sys

from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import game_url

LIMIT = 100
TABS = ("battle", "enhance", "train", "party", "skill", "shop", "dungeon")
MEASURE = """() => new Promise(res => {
  const by = {}; let n = 0;
  const obs = new MutationObserver(list => { for (const m of list) { n++; const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
    const k = ((el && (el.id || (el.closest('[id]') || {}).id)) || '?') + ':' + m.type + (m.attributeName ? '.' + m.attributeName : ''); by[k] = (by[k] || 0) + 1; } });
  obs.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
  setTimeout(() => { obs.disconnect(); res({ perSec: n / 3, top: Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 5) }); }, 3000);
})"""


def main() -> int:
    fails = []
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path(), headless=True)
        pg = browser.new_page(viewport={"width": 390, "height": 844})
        errs: list[str] = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(game_url("device") + "?test")
        pg.wait_for_function("window.__gs")
        # Every tab open, enough currency that buttons are live, three companions fighting.
        pg.evaluate("""() => { const s = __gs.state(); s.tutorial = -1; __gs.wealth(1e8, 1e6, 1e5);
          for (const id of ['miri', 'tani', 'haneul']) s.owned[id] = s.owned[id] || { star: 1, shards: 0 };
          s.party = ['roro', 'miri', 'tani', 'haneul']; __gs.go(5, 3); }""")
        pg.wait_for_timeout(1500)
        for tab in TABS:
            pg.evaluate(f"__gs.tab('{tab}')")
            pg.wait_for_timeout(700)
            r = pg.evaluate(MEASURE)
            ok = r["perSec"] < LIMIT
            print(("PASS " if ok else "FAIL ") + f"{tab}: {r['perSec']:.0f} DOM mutations/s (limit {LIMIT})", "" if ok else r["top"])
            if not ok:
                fails.append(tab)
        if errs:
            print("FAIL page errors", errs)
            fails.append("errors")
        browser.close()
    if fails:
        print(f"FAIL render rate: {', '.join(fails)}")
        return 1
    print("PASS render rate: every tab refreshes under the mutation budget")
    return 0


if __name__ == "__main__":
    sys.exit(main())
