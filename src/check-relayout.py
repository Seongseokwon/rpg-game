#!/usr/bin/env python3
"""Regression: ally feet stay on groundY after the field resizes.

Shows or hides the boss-challenge bar and switches tabs at 390x844 and
1100x800. The device Vite build is copied and a temporary __unitPos probe is
injected for the check only; it is not part of the game source.
"""
from __future__ import annotations

import argparse
import os
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import dist, game_url

ROOT = Path(__file__).resolve().parent.parent
CHROME = chrome_path()
TOL_PX = 2.0

PROBE = """
  unitPos() {
    resizeCanvas();
    const w = world();
    const vw = battle.viewW, vh = battle.viewH;
    const dpr = (canvas() && vw) ? (canvas().width / vw) : 2;
    const party = (battle.party||[]).map(p => {
      const lay = (partyLayout().find(s => s.id===p.id) || {});
      const feetCss = (p.y + w.yOff) * w.sx / dpr;
      const t = (p.groundT != null ? p.groundT : lay.groundT) || 0;
      const expectedCss = vh * (0.62 + t * 0.22);
      return {id:p.id, x:p.x, y:p.y, layoutY:lay.y, groundT:t, scale:p.scale,
        feetCss, expectedCss, dyCss: feetCss - expectedCss};
    });
    return {viewW:vw, viewH:vh, yOff:w.yOff, sx:w.sx, compact: !!(document.getElementById('field-wrap')&&document.getElementById('field-wrap').classList.contains('compact')),
      bossActionHidden: !!(document.getElementById('boss-action')&&document.getElementById('boss-action').hidden), party};
  },
  layout: partyLayout,"""


def inject_probe(src: Path, dest: Path) -> None:
    """Copy the device build to dest and add the probe to the (unminified) game chunk."""
    shutil.copytree(src, dest)
    needle = "layout: partyLayout,"
    hits = [f for f in (dest / "assets").glob("*.js") if needle in f.read_text(encoding="utf-8")]
    if len(hits) != 1:
        raise SystemExit("could not inject unitPos probe: layout: partyLayout, not found once in the device build")
    hits[0].write_text(hits[0].read_text(encoding="utf-8").replace(needle, PROBE, 1), encoding="utf-8")


def worst_dy(snap: dict) -> float:
    party = snap.get("party") or []
    if not party:
        return 999.0
    return max(abs(p.get("dyCss") or 0) for p in party)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dist", type=Path, help="device Vite build folder (default: build it)")
    args = ap.parse_args()
    source = (args.dist or dist("device")).resolve()

    fails: list[str] = []

    def check(ok: bool, name: str, info: object = "") -> None:
        print(("PASS " if ok else "FAIL ") + name, info)
        if not ok:
            fails.append(name)

    with tempfile.TemporaryDirectory() as td:
        probed = Path(td) / "dist"
        inject_probe(source, probed)
        url = game_url(directory=probed)

        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME, headless=True)

            def open_page(width: int, height: int):
                ctx = browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=1 if width >= 860 else 2)
                pg = ctx.new_page()
                errs: list[str] = []
                pg.on("pageerror", lambda e: errs.append(str(e)))
                pg.goto(url + "?test", wait_until="domcontentloaded")
                pg.wait_for_function("window.__gs")
                pg.wait_for_timeout(400)
                pg.evaluate(
                    """() => {
                      __gs.grant('danbi', 1, 0);
                      __gs.grant('tani', 1, 0);
                      __gs.grant('haneul', 1, 0);
                      __gs.setNames(true);
                      __gs.tab('battle');
                      __gs.farmStage();
                    }"""
                )
                pg.wait_for_timeout(400)
                return pg, errs

            def snap(pg):
                pg.evaluate("() => { resizeCanvas && 0; }")
                # wait a couple of frames so draw() can resize + relayout
                pg.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
                return pg.evaluate("() => __gs.unitPos()")

            def assert_ground(pg, name: str, errs: list[str]) -> dict:
                s = snap(pg)
                dy = worst_dy(s)
                check(not errs, name + " no page errors", errs)
                check(len(s.get("party") or []) == 4, name + " party of 4", [p.get("id") for p in (s.get("party") or [])])
                check(dy <= TOL_PX, name + " feet within 2px of groundY",
                      {"maxDyCss": round(dy, 3), "view": [s.get("viewW"), s.get("viewH")],
                       "compact": s.get("compact"), "barHidden": s.get("bossActionHidden"),
                       "party": s.get("party")})
                return s

            # --- 390x844 ---
            pg, errs = open_page(390, 844)
            s0 = assert_ground(pg, "390 bar shown (farmStage)", errs)
            # hide the bar
            pg.evaluate("() => { const S=__gs.state(); S.pendingStage=false; S.farmBoss=false; __gs.tab('battle'); }")
            pg.wait_for_timeout(300)
            assert_ground(pg, "390 bar hidden", errs)
            # show again
            pg.evaluate("() => { const S=__gs.state(); S.pendingStage=true; S.step=19; __gs.tab('battle'); }")
            pg.wait_for_timeout(300)
            assert_ground(pg, "390 bar shown again", errs)
            pg.evaluate("() => __gs.tab('train')")
            pg.wait_for_timeout(300)
            assert_ground(pg, "390 train tab compact", errs)
            # #59 C-1: every non-battle tab shows the same pinned battle view; only the pane scrolls
            views = pg.evaluate("""() => ['enhance','train','party','skill','shop'].map(t => {
              __gs.tab(t); const m = document.getElementById('game-main'), f = document.getElementById('field-wrap').getBoundingClientRect();
              return { t, scroll: m.scrollTop, top: Math.round(f.top), h: Math.round(f.height) }; })""")
            check(all(v["scroll"] == 0 for v in views) and len({(v["top"], v["h"]) for v in views}) == 1 and views[0]["h"] > 100,
                  "390 battle view pinned and same size on every tab", views)
            pg.evaluate("__gs.tab('enhance')")
            forge = pg.evaluate("""() => {
              const portrait = document.querySelector('#enh-char img');
              const center = portrait.getBoundingClientRect();
              const slots = [...document.querySelectorAll('#enh-grid .gslot')].map(slot => {
                const rect = slot.getBoundingClientRect();
                return [slot.dataset.slot, rect.width, rect.height, rect.right <= center.left, rect.left >= center.right];
              });
              return { slots, portrait: portrait.naturalWidth > 0 && center.width > 0 && center.height > 0 };
            }""")
            check(forge["portrait"]
                  and [name for name, _, _, left, _ in forge["slots"] if left] == ["helm", "armor", "gloves"]
                  and [name for name, _, _, _, right in forge["slots"] if right] == ["cape", "weapon", "boots"]
                  and all(w >= 44 and h >= 44 for _, w, h, _, _ in forge["slots"]),
                  "390 forge slots flank the silhouette with 44px touch targets", forge)
            pg.locator('.gslot[data-slot="armor"]').click()
            check(pg.locator('.gslot[data-slot="armor"]').get_attribute("aria-pressed") == "true"
                  and "갑옷" in pg.locator("#enh-item-name").inner_text(),
                  "390 forge selection updates item details")
            pg.evaluate("() => __gs.tab('battle')")
            pg.wait_for_timeout(300)
            assert_ground(pg, "390 back to battle", errs)
            pg.context.close()

            # --- wide 1100x800, where #phone:has(#boss-action) shrinks the field ---
            pg, errs = open_page(1100, 800)
            s1 = assert_ground(pg, "wide bar shown (farmStage)", errs)
            check(s1.get("bossActionHidden") is False, "wide boss-action visible", s1.get("bossActionHidden"))
            # field should actually have shrunk vs a hidden-bar size
            pg.evaluate("() => { const S=__gs.state(); S.pendingStage=false; S.farmBoss=false; __gs.tab('battle'); }")
            pg.wait_for_timeout(300)
            s2 = assert_ground(pg, "wide bar hidden", errs)
            check((s2.get("viewH") or 0) > (s1.get("viewH") or 0), "wide field grows when bar hides",
                  {"barOn": s1.get("viewH"), "barOff": s2.get("viewH")})
            pg.evaluate("() => { const S=__gs.state(); S.pendingStage=true; S.step=19; __gs.tab('battle'); }")
            pg.wait_for_timeout(300)
            assert_ground(pg, "wide bar shown again", errs)
            pg.evaluate("() => __gs.tab('train')")
            pg.wait_for_timeout(300)
            assert_ground(pg, "wide train tab compact", errs)
            pg.evaluate("() => __gs.tab('battle')")
            pg.wait_for_timeout(300)
            assert_ground(pg, "wide back to battle", errs)
            # skill cooldown text used to sit under the label and collapse when ready, shaking the panel by 13px
            pg.context.close()
            # a fresh roro-only game: with one skill its countdown text is often empty, which is when the row shrank
            pg = browser.new_context(viewport={"width": 1280, "height": 800}).new_page()
            pg.goto(url + "?test")
            pg.wait_for_function("window.__gs")
            pg.wait_for_timeout(800)
            ys = pg.evaluate("""() => new Promise(res => { const ys = new Set(); let n = 0;
              const tick = () => { ys.add(Math.round(document.getElementById('panel').getBoundingClientRect().y));
                if (performance.now() - t0 < 6000) requestAnimationFrame(tick); else res([...ys]); }; const t0 = performance.now(); tick(); })""")
            check(len(ys) == 1, "1280 panel holds still while skills cool down", ys)
            pg.context.close()
            browser.close()

    if fails:
        print(len(fails), "relayout checks failed")
        return 1
    print("all relayout checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
