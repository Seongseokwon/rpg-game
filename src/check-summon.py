#!/usr/bin/env python3
"""Acceptance checks for the HUD summon screen (issue #11) on a packed file:// build:
party tab has no gacha box, HUD button opens a full-phone summon screen that fits 390x844,
only the standard banner pulls, showcase art loads, costs, daily free summon (Asia/Seoul)
with HUD badge, odds dialog with live pity, back/close/Escape return to the previous screen.
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
CHROME = os.environ.get("CHROME", "/usr/bin/google-chrome-stable")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--index", type=Path, default=ROOT / "index.html")
    url = ap.parse_args().index.resolve().as_uri()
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

        # showcase: 6 sprite images present, visible, fully inside container, no overlap
        r = js("""(() => {
          const imgs = document.querySelectorAll('#summon-showcase .showcase-sprite');
          if (imgs.length !== 6) return { count: imgs.length, loaded: false, visible: false, insideContainer: false, insideViewport: false, noOverlap: false };
          const loaded = [...imgs].every(i => i.complete && i.naturalWidth > 0);
          const visible = [...imgs].every(i => { const r=i.getBoundingClientRect(); return r.width>0 && r.height>0; });
          const container = document.getElementById('summon-showcase').getBoundingClientRect();
          const rects = [...imgs].map(i => i.getBoundingClientRect());
          const insideContainer = rects.every(r => r.left >= container.left-1 && r.right <= container.right+1 && r.top >= container.top-1 && r.bottom <= container.bottom+1);
          const vp = { left: 0, right: window.innerWidth, top: 0, bottom: window.innerHeight };
          const insideViewport = rects.every(r => r.left >= vp.left && r.right <= vp.right && r.top >= vp.top && r.bottom <= vp.bottom);
          const overlaps = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
          let noOverlap = true;
          for (let i=0; i<rects.length; i++) {
            for (let j=i+1; j<rects.length; j++) {
              if (overlaps(rects[i], rects[j])) { noOverlap = false; break; }
            }
          }
          return { count: 6, loaded, visible, insideContainer, insideViewport, noOverlap };
        })()""")
        check(r.get("count") == 6, "showcase has exactly 6 sprite images", r)
        check(r.get("loaded"), "all 6 sprites load", r)
        check(r.get("visible"), "all 6 sprites are visible", r)
        check(r.get("insideContainer"), "all sprites inside showcase container", r)
        check(r.get("insideViewport"), "all sprites inside viewport", r)
        check(r.get("noOverlap"), "sprites do not overlap", r)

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
        pg.click("#gacha-ok")
        pg.click("#btn-pull10")
        r = js("({ star: __gs.state().star, cards: document.querySelectorAll('#gacha-cards .rcard').length })")
        check(r == {"star": 3900, "cards": 10}, "10x summon costs 1,000", r)
        pg.click("#gacha-ok")
        js("__gs.state().star = 50")
        pg.click("#btn-pull1")
        check(js("document.getElementById('toast').textContent") == "별 구슬이 부족합니다" and js("__gs.state().star") == 50, "short on stars is blocked with a toast")

        # free summon: once per Seoul day, no stars, pity counts
        js("__gs.state().star = 0; __gs.state().gachaPity = 5")
        pg.click("#btn-pull-free")
        r = js("({ star: __gs.state().star, day: __gs.state().gachaFreeDay, today: __gs.seoulDay(), open: document.getElementById('gacha-result').open, pity: __gs.state().gachaPity })")
        check(r["star"] == 0 and r["day"] == r["today"] and r["open"] and r["pity"] in (0, 6), "free summon spends no stars, stores Seoul day, counts pity", r)
        pg.click("#gacha-ok")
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

        check(not errs, "no page/console errors", errs)
        browser.close()

    print("---")
    print("all summon checks passed" if not fails else f"{len(fails)} failed: {fails}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
