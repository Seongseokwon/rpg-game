#!/usr/bin/env python3
"""Enhancement odds and plus-ticket checks (#31) on the device Vite build.
100k simulated rolls per target level must match the odds table; +1 always succeeds;
plus ticket lowers odds by 10%, is spent per attempt, adds 50% of the step gain, and is wiped on break.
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
N = 100_000
TOL = 0.6  # percentage points; 100k rolls give sd <= 0.16pp


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", help="game index.html URL (default: build and serve the device build)")
    url = ap.parse_args().url or game_url("device")
    fails: list[str] = []

    def check(ok: bool, name: str, info: object = "") -> None:
        print(("PASS " if ok else "FAIL ") + name, info if not ok else "")
        if not ok:
            fails.append(name)

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, headless=True)
        pg = browser.new_page(viewport={"width": 390, "height": 844})
        errs: list[str] = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(url + "?test")
        pg.wait_for_function("window.__gs")

        sim = pg.evaluate(f"""() => {{
          const out = [];
          for (const plus of [false, true]) for (let t = 1; t <= 25; t++) {{
            const o = __gs.enhanceOdds(t, plus), n = {{great:0, success:0, fail:0, drop:0, break:0}};
            for (let i = 0; i < {N}; i++) n[__gs.rollOutcome(o)]++;
            out.push({{ t, plus, o, n }});
          }}
          return out;
        }}""")
        worst = 0.0
        for row in sim:
            o, n = row["o"], row["n"]
            check(abs(o["g"] + o["s"] + o["k"] + o["d"] + o["x"] - 100) < 1e-9, f"odds sum to 100 (+{row['t']}, plus={row['plus']})", o)
            for key, res in (("g", "great"), ("s", "success"), ("k", "fail"), ("d", "drop"), ("x", "break")):
                worst = max(worst, abs(100 * n[res] / N - o[key]))
        check(worst < TOL, f"{N:,} rolls per level match the table (worst gap {worst:.2f}pp)", worst)

        base = {r["t"]: r for r in sim if not r["plus"]}
        plus = {r["t"]: r for r in sim if r["plus"]}
        check(base[1]["n"]["fail"] + base[1]["n"]["drop"] + base[1]["n"]["break"] == 0, "+1 always succeeds")
        succ = [round(base[t]["o"]["g"] + base[t]["o"]["s"], 6) for t in range(1, 26)]
        check(succ == sorted(succ, reverse=True), "success odds never rise with level", succ)
        check(all(abs((plus[t]["o"]["g"] + plus[t]["o"]["s"]) - 0.9 * succ[t - 1]) < 1e-9 for t in range(1, 26)), "plus ticket = 90% of base success")
        check(abs(base[1]["o"]["g"] - 7.5) < 1e-9 and abs(base[25]["o"]["g"] - 0.5) < 1e-9, "great success halved (+1 7.5%, +25 0.5%)")

        # plus extra on success, kept on fail, wiped (with level -> +1) on break
        r = pg.evaluate("""() => { const s = __gs.state(); const g = s.gear.weapon; s.selSlot = 'weapon';
          Object.assign(g, { lv: 9, broken: false, pity: 0, extra: 0 }); s.plusTicket = 3;
          const base0 = __gs.heroStats('roro').atk;
          __gs.setPlus(true); __gs.playEnhance('success'); __gs.skipEnhance(); __gs.closeEnhanceFx();
          const afterSuccess = { lv: g.lv, extra: g.extra, tickets: s.plusTicket };
          const realRandom = Math.random; Math.random = () => 0.999999;  // a real roll that lands on fail-keep
          __gs.playEnhance(); __gs.skipEnhance(); __gs.closeEnhanceFx(); Math.random = realRandom;
          const afterFail = { lv: g.lv, extra: g.extra, tickets: s.plusTicket };
          g.lv = 22; __gs.setPlus(true); s.useProtect = false; __gs.playEnhance('break'); __gs.skipEnhance(); __gs.closeEnhanceFx();
          const afterBreak = { lv: g.lv, extra: g.extra, broken: g.broken, tickets: s.plusTicket, plusOn: __gs.usingPlus() };
          return { base0, afterSuccess, afterFail, afterBreak }; }""")
        check(r["afterSuccess"]["lv"] == 10 and abs(r["afterSuccess"]["extra"] - 0.5 * (135 - 120)) < 1e-9 and r["afterSuccess"]["tickets"] == 2,
              "plus success: +1 level, +50% of step gain, 1 ticket spent", r["afterSuccess"])
        check(r["afterFail"]["lv"] == 10 and r["afterFail"]["extra"] == r["afterSuccess"]["extra"] and r["afterFail"]["tickets"] == 1,
              "plus fail: ticket spent, extra kept", r["afterFail"])
        check(r["afterBreak"] == {"lv": 1, "extra": 0, "broken": False, "tickets": 0, "plusOn": False},
              "break resets to +1 and wipes extra; toggle turns off at 0 tickets", r["afterBreak"])

        # UI: toggle disabled at 0, shows reduced odds when on, default off
        r = pg.evaluate("""() => { const s = __gs.state(); s.selSlot = 'weapon'; Object.assign(s.gear.weapon, { lv: 0, extra: 0 });
          __gs.tab('enhance'); s.plusTicket = 0; __gs.setPlus(false);
          const box = document.getElementById('use-plus'); const off = { disabled: box.disabled, text: document.getElementById('enh-chance').textContent };
          s.plusTicket = 2; __gs.setPlus(true); const on = document.getElementById('enh-chance').textContent;
          __gs.setPlus(false); return { off, on, n: document.getElementById('plus-n').textContent }; }""")
        check(r["off"]["disabled"] and r["off"]["text"].startswith("성공 확률 100%"), "no tickets: toggle disabled, +1 shows 100%", r["off"])
        check(r["on"].startswith("성공 확률 90%") and "플러스권: 성공 시" in r["on"], "toggle on: 90% and extra stat shown", r["on"])

        # old save without extra loads with 0 bonus
        r = pg.evaluate("""() => { const s = __gs.state(); delete s.gear.helm.extra; s.gear.helm.lv = 5; s.gear.helm.broken = false;
          return gearStat('helm') === slotStat('helm', 5); }""")
        check(r, "gear without extra field = plain stat")
        # restore items only show when old broken gear exists (hidden must actually hide)
        r = pg.evaluate("""() => { const s = __gs.state(); for (const k of SLOTS) s.gear[k].broken = false; __gs.tab('shop'); renderUI();
          const shown = () => ['restore', 'safeline'].map(k => document.querySelector('[data-buy="' + k + '"]').closest('.shop-item').offsetParent !== null);
          const none = shown(); s.gear.boots.broken = true; renderUI(); const legacy = shown(); s.gear.boots.broken = false; renderUI();
          return { none, legacy, plus: document.querySelector('[data-buy="plus"]').offsetParent !== null }; }""")
        check(r == {"none": [False, False], "legacy": [True, True], "plus": True}, "restore/safe-line visible only with legacy broken gear", r)
        check(not errs, "no page errors", errs)
        browser.close()

    print("---")
    print("all enhance checks passed" if not fails else f"{len(fails)} failed: {fails}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
