#!/usr/bin/env python3
"""Acceptance checks for the HUD summon screen (issue #11) on the device Vite build:
party tab has no gacha box, HUD button opens a full-phone summon screen that fits 390x844,
only the standard banner pulls, showcase art loads, costs, daily free summon (Asia/Seoul)
with HUD badge, odds dialog with live pity, back/close/Escape return to the previous screen,
a quick double tap on a pull button does not close the result it opens (#262).
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import game_url

ROOT = Path(__file__).resolve().parent.parent
CHROME = chrome_path()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", help="game index.html URL (default: build and serve the device build)")
    url = ap.parse_args().url or game_url("device")
    fails: list[str] = []

    def check(ok: bool, name: str, info: object = "") -> None:
        print(("PASS " if ok else "FAIL ") + name, info)
        if not ok:
            fails.append(name)

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, headless=True)
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
        pg = ctx.new_page()
        errs: list[str] = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
        pg.goto(url + "?test")
        pg.wait_for_function("window.__gs")
        pg.wait_for_timeout(400)
        js = pg.evaluate

        def ok_result() -> None:
            pg.wait_for_timeout(450)   # OK ignores taps in the first 0.4 s after the result opens (#262)
            pg.click("#gacha-ok")

        # party tab keeps party/roster/skins only
        js("__gs.tab('party')")
        r = js("({ box: !!document.getElementById('gacha-box'), pull: !!document.querySelector('#pane-party #btn-pull1'), roster: !!document.getElementById('roster-list'), skins: !!document.getElementById('skin-panel') })")
        check(r == {"box": False, "pull": False, "roster": True, "skins": True}, "party tab has no gacha box", r)

        # open from HUD, returns to previous tab
        js("__gs.state().gachaFreeDay = ''; __gs.tab('enhance')")
        pg.wait_for_timeout(150)
        check(js("!document.getElementById('summon-badge').hidden"), "HUD badge shows while free summon is unused")
        pg.click("#btn-summon")
        r = js("""(() => { const ov=document.getElementById('summon-overlay'), ph=document.getElementById('phone').getBoundingClientRect(), o=ov.getBoundingClientRect();
          const nav=document.getElementById('nav').getBoundingClientRect(); const hit=document.elementFromPoint(nav.left+nav.width/2, nav.top+nav.height/2);
          return { open: !ov.hidden, covers: Math.abs(o.top-ph.top)<2 && Math.abs(o.bottom-ph.bottom)<2, navCovered: !!hit && ov.contains(hit),
                   expanded: document.getElementById('btn-summon').getAttribute('aria-expanded') }; })()""")
        check(r == {"open": True, "covers": True, "navCovered": True, "expanded": "true"}, "HUD button opens full-phone summon screen over the nav", r)

        # everything fits at 390x844
        r = js("""(() => { const ov=document.getElementById('summon-overlay').getBoundingClientRect(); const ids=['summon-tabs','summon-showcase','btn-gacha-odds','btn-pull-free','btn-pull1','btn-pull10'];
          const out={}; for (const id of ids) { const b=document.getElementById(id).getBoundingClientRect(); out[id]=b.top>=ov.top-1 && b.bottom<=ov.bottom+1 && b.height>0; }
          out.showcaseH=Math.round(document.getElementById('summon-showcase').getBoundingClientRect().height); return out; })()""")
        check(all(v for k, v in r.items() if k != "showcaseH") and r["showcaseH"] >= 150, "tabs, showcase, odds, free/1/10 all fit on screen", r)

        # showcase: background image visible and loaded
        pg.wait_for_function("document.querySelector('.summon-bg')?.naturalWidth > 0")
        r = js("""(() => {
          const bg = document.querySelector('#summon-showcase .summon-bg');
          if (!bg) return { found: false, loaded: false, visible: false };
          const rect = bg.getBoundingClientRect();
          return { found: true, loaded: bg.complete && bg.naturalWidth > 0, visible: rect.width > 0 && rect.height > 0 };
        })()""")
        check(r.get("found"), "summon background image found", r)
        check(r.get("loaded"), "summon background loaded", r)
        check(r.get("visible"), "summon background visible", r)

        # only standard banner is active
        r = js("[...document.querySelectorAll('#summon-tabs button')].map(b => [b.textContent.trim(), b.disabled, b.getAttribute('aria-selected')])")
        check(len(r) == 2, "summon screen has exactly 2 tabs", {"found": len(r), "tabs": r})
        check(r[0][0] == "동료 소환" and r[0][1] is False and r[0][2] == "true", "first tab '동료 소환' is active", r[0])
        check(r[1][0].startswith("픽업 동료 소환") and r[1][1] and "준비 중" in r[1][0], "second tab '픽업 동료 소환 준비 중' is disabled", r[1])

        # costs and result dialog
        js("__gs.state().star = 5000")
        pg.click("#btn-pull1")
        r = js("({ star: __gs.state().star, open: document.getElementById('gacha-result').open, cards: document.querySelectorAll('#gacha-cards .rcard').length })")
        check(r == {"star": 4900, "open": True, "cards": 1}, "1x summon costs 100 and shows #gacha-result", r)
        ok_result()
        # #262: a quick double tap on 10x must not close the result through OK, which opens where the button was
        box = pg.locator("#btn-pull10").bounding_box()
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        pg.mouse.click(x, y)
        pg.mouse.click(x, y)
        r = js("({ star: __gs.state().star, open: document.getElementById('gacha-result').open, cards: document.querySelectorAll('#gacha-cards .rcard').length })")
        check(r == {"star": 3900, "open": True, "cards": 10}, "10x summon costs 1,000 and a double tap keeps the result open", r)
        pg.click("#gacha-ok")
        check(js("document.getElementById('gacha-result').open"), "OK right after the result opens is ignored")
        ok_result()
        check(not js("document.getElementById('gacha-result').open"), "OK closes the result a moment later")
        js("__gs.state().star = 50")
        pg.click("#btn-pull1")
        check(js("document.getElementById('toast').textContent") == "별 구슬이 부족합니다" and js("__gs.state().star") == 50, "short on stars is blocked with a toast")

        # free summon: once per Seoul day, no stars, pity counts
        js("__gs.state().star = 0; __gs.state().gachaPity = 5")
        pg.click("#btn-pull-free")
        r = js("({ star: __gs.state().star, day: __gs.state().gachaFreeDay, today: __gs.seoulDay(), open: document.getElementById('gacha-result').open, pity: __gs.state().gachaPity })")
        check(r["star"] == 0 and r["day"] == r["today"] and r["open"] and r["pity"] in (0, 6), "free summon spends no stars, stores Seoul day, counts pity", r)
        ok_result()
        r = js("({ btn: document.getElementById('btn-pull-free').disabled, text: document.getElementById('btn-pull-free').textContent, badge: document.getElementById('summon-badge').hidden })")
        check(r["btn"] and "내일" in r["text"] and r["badge"], "free summon used: button off, badge hidden", r)
        before = js("Object.values(__gs.state().owned).reduce((t,o)=>t+o.shards,0) + Object.keys(__gs.state().owned).length")
        js("__gs.pullFree()")
        after = js("Object.values(__gs.state().owned).reduce((t,o)=>t+o.shards,0) + Object.keys(__gs.state().owned).length")
        check(before == after, "second free summon the same day does nothing", (before, after))
        r = js("[__gs.seoulDay(Date.UTC(2026,10,23,14,59)), __gs.seoulDay(Date.UTC(2026,10,23,15,0))]")
        check(r == ["2026-11-23", "2026-11-24"], "free summon day rolls over at Seoul midnight", r)

        # odds dialog shows live pity
        js("__gs.state().gachaPity = 17")
        pg.click("#btn-gacha-odds")
        r = js("({ open: document.getElementById('gacha-odds').open, pity: document.getElementById('odds-pity').textContent, body: document.getElementById('gacha-odds-body').innerText })")
        check(r["open"] and "17/50" in r["pity"] and "58%" in r["body"] and "50회" in r["body"], "odds dialog opens with current pity", r["pity"])
        pg.click("#gacha-odds-ok")

        # back, close, Escape; result closes first
        pg.click("#summon-back")
        check(js("document.getElementById('summon-overlay').hidden && __gs.state().tab") == "enhance", "back returns to the previous tab")
        pg.click("#btn-summon")
        pg.click("#summon-close")
        check(js("document.getElementById('summon-overlay').hidden"), "close button closes summon")
        pg.click("#btn-summon")
        pg.keyboard.press("Escape")
        check(js("document.getElementById('summon-overlay').hidden"), "Escape closes summon")
        js("__gs.openSummon(); __gs.state().star=1000; __gs.pull(1)")
        js("__gs.closeSummon()")
        r = js("({ result: document.getElementById('gacha-result').open, summon: !document.getElementById('summon-overlay').hidden })")
        check(r == {"result": False, "summon": True}, "closing with a result open closes the result first", r)
        js("__gs.closeSummon()")

        # Christmas skin sprite switch
        js("__gs.state().owned.saebyeol = { star: 1, shards: 0 }; __gs.state().party = ['roro', 'saebyeol']; __gs.state().skins = { 'saebyeol-xmas': true }; __gs.state().skinEq = { 'saebyeol': 'saebyeol-xmas' }")
        js("__gs.go(1, 1, 1); __gs.tab('battle')")
        pg.wait_for_timeout(500)
        r = js("(() => { const sprKey = __gs.spriteKeyFor('saebyeol'); return sprKey === 'saebyeolXmas'; })()")
        check(r, "equipping saebyeol-xmas changes battle sprite", r)

        check(not errs, "no page/console errors", errs)
        browser.close()

    print("---")
    print("all summon checks passed" if not fails else f"{len(fails)} failed: {fails}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
