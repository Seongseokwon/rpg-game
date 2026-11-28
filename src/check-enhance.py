#!/usr/bin/env python3
"""Enhancement odds and plus-ticket checks (#31) on the device Vite build.
100k simulated rolls per target level must match the odds table; +1 always succeeds;
plus ticket lowers odds by 10%, is spent per attempt, adds 50% of the step gain.
GS-020: break beats drop at +21~+25. GS-021: a break leaves the slot broken (survives reload) until the player
picks restore (same level, extra kept), safe line (+20, extra lost) or give up (+1, extra lost).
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
        check(all(base[t]["o"]["x"] > base[t]["o"]["d"] for t in range(21, 26)), "GS-020: break > drop at +21~+25",
              [(t, base[t]["o"]["d"], base[t]["o"]["x"]) for t in range(21, 26)])
        check(abs(base[1]["o"]["g"] - 7.5) < 1e-9 and abs(base[25]["o"]["g"] - 0.5) < 1e-9, "great success halved (+1 7.5%, +25 0.5%)")

        # plus extra on success, kept on fail, held while broken
        r = pg.evaluate("""() => { const s = __gs.state(); const g = s.gear.weapon; s.selSlot = 'weapon';
          Object.assign(g, { lv: 9, broken: false, pity: 0, extra: 0 }); s.plusTicket = 3;
          const base0 = __gs.heroStats('roro').atk;
          __gs.setPlus(true); __gs.playEnhance('success'); __gs.skipEnhance(); __gs.closeEnhanceFx();
          const afterSuccess = { lv: g.lv, extra: g.extra, tickets: s.plusTicket };
          const realRandom = Math.random; Math.random = () => 0.999999;  // a real roll that lands on fail-keep
          __gs.playEnhance(); __gs.skipEnhance(); __gs.closeEnhanceFx(); Math.random = realRandom;
          const afterFail = { lv: g.lv, extra: g.extra, tickets: s.plusTicket };
          g.lv = 22; __gs.setPlus(true); s.useProtect = false; __gs.playEnhance('break'); __gs.skipEnhance(); __gs.closeEnhanceFx();
          const afterBreak = { lv: g.lv, extra: g.extra > 0, broken: g.broken, tickets: s.plusTicket, plusOn: __gs.usingPlus() };
          return { base0, afterSuccess, afterFail, afterBreak }; }""")
        check(r["afterSuccess"]["lv"] == 10 and abs(r["afterSuccess"]["extra"] - 0.5 * (135 - 120)) < 1e-9 and r["afterSuccess"]["tickets"] == 2,
              "plus success: +1 level, +50% of step gain, 1 ticket spent", r["afterSuccess"])
        check(r["afterFail"]["lv"] == 10 and r["afterFail"]["extra"] == r["afterSuccess"]["extra"] and r["afterFail"]["tickets"] == 1,
              "plus fail: ticket spent, extra kept", r["afterFail"])
        check(r["afterBreak"] == {"lv": 22, "extra": True, "broken": True, "tickets": 0, "plusOn": False},
              "break leaves gear broken at its level with extra held; toggle turns off at 0 tickets", r["afterBreak"])

        # GS-021: the broken slot survives a reload and offers three choices on the enhance tab
        pg.evaluate("__gs.save()")
        pg.reload()
        pg.wait_for_function("window.__gs")
        r = pg.evaluate("""() => { const s = __gs.state(); s.selSlot = 'weapon'; __gs.tab('enhance');
          const box = document.getElementById('enh-broken');
          return { broken: s.gear.weapon.broken, lv: s.gear.weapon.lv, shown: box.offsetParent !== null,
                   buttons: [...box.querySelectorAll('button')].map(b => b.textContent), enh: document.getElementById('btn-enh').disabled }; }""")
        check(r["broken"] and r["lv"] == 22 and r["shown"] and len(r["buttons"]) == 3 and r["enh"], "broken slot survives reload with 3 choices", r)

        # the three recovery paths, each from a fresh break at +22 with extra
        paths = pg.evaluate("""() => { const s = __gs.state(); const g = s.gear.weapon; s.selSlot = 'weapon';
          const breakAt = () => { Object.assign(g, { lv: 22, broken: false, extra: 7, pity: 3 }); s.useProtect = false; __gs.setPlus(false);
            __gs.playEnhance('break'); __gs.skipEnhance(); };
          const pick = i => { const bs = document.querySelectorAll('#enh-actions button'); const n = bs.length; bs[i].click();
            return { n, lv: g.lv, extra: g.extra, broken: g.broken, open: document.getElementById('enh-overlay').className !== '' }; };
          const out = {};
          breakAt(); s.restore = 2; const st0 = s.stone; out.restore = { ...pick(0), stones: s.restore, spent: st0 - s.stone };
          breakAt(); s.restore = 0; const st1 = s.stone, g1 = s.gold; out.restoreBuy = { ...pick(0), spent: [st1 - s.stone, g1 - s.gold] };
          breakAt(); s.safeTicket = 1; out.safeTicket = { ...pick(1), tickets: s.safeTicket };
          breakAt(); const st2 = s.stone, g2 = s.gold; out.safeline = { ...pick(1), spent: [st2 - s.stone, g2 - s.gold] };
          breakAt(); out.giveup = pick(2);
          s.restore = 0; s.safeTicket = 0; const keep = [s.stone, s.gold]; s.stone = 0; s.gold = 0; breakAt();
          out.poor = [...document.querySelectorAll('#enh-actions button')].map(b => b.disabled); s.stone = keep[0]; s.gold = keep[1]; pick(2);
          return out; }""")
        check(paths["restore"] == {"n": 3, "lv": 22, "extra": 7, "broken": False, "open": False, "stones": 1, "spent": 0},
              "restore stone: back to +22, extra kept, 1 stone used", paths["restore"])
        check(paths["restoreBuy"]["lv"] == 22 and not paths["restoreBuy"]["broken"] and paths["restoreBuy"]["spent"] == [150, 5000],
              "no stone: restore buys one for 150 stone + 5,000 gold", paths["restoreBuy"])
        check(paths["safeTicket"]["lv"] == 20 and paths["safeTicket"]["extra"] == 0 and not paths["safeTicket"]["broken"] and paths["safeTicket"]["tickets"] == 0,
              "safe-line voucher: +20, extra lost, voucher used", paths["safeTicket"])
        check(paths["safeline"]["lv"] == 20 and paths["safeline"]["spent"] == [40, 1000], "safe line: +20 for 40 stone + 1,000 gold", paths["safeline"])
        check({k: paths["giveup"][k] for k in ("lv", "extra", "broken", "open")} == {"lv": 1, "extra": 0, "broken": False, "open": False},
              "give up: +1, extra lost", paths["giveup"])
        check(paths["poor"] == [True, True, False], "broke and no items: only give up is enabled", paths["poor"])

        # Toggle the actual controls and compare their preview to a deterministic real attempt.
        pg.set_viewport_size({"width": 360, "height": 640})
        pg.evaluate("""() => {
          const s = __gs.state(); s.selSlot = 'weapon'; s.useProtect = true;
          Object.assign(s.gear.weapon, { lv: 0, broken: false, pity: 0, extra: 0 });
          s.protect = 1; s.plusTicket = 0;
          __gs.setPlus(false); __gs.tab('enhance');
        }""")
        protect = pg.get_by_role("switch", name="보호 주문서")
        ticket = pg.get_by_role("switch", name="강화 플러스권")
        chance = pg.locator('#enh-chance')
        check(protect.is_disabled() and not protect.is_checked() and "+21" in pg.locator('#enh-protect-note').inner_text()
              and ticket.is_disabled() and chance.inner_text().startswith("성공 확률 100%"),
              "low-level protection and empty tickets are unavailable")
        pg.evaluate("__gs.state().plusTicket = 2; renderEnhance()")
        ticket.click()
        check(ticket.is_checked() and chance.inner_text().startswith("성공 확률 90%")
              and "공격력" in chance.inner_text() and "보유 2장" in pg.locator('#plus-n').inner_text(),
              "ticket shows the adjusted chance, extra stat and balance")
        ticket.click()
        pg.evaluate("__gs.state().gear.weapon.lv = 20; renderEnhance()")
        check(protect.is_checked() and "하락·파손 방지" in chance.inner_text(), "protection applies to the +21 attempt")
        protect.click()
        check("파손 12%" in chance.inner_text() and pg.locator('#enh-risk').is_visible(), "switching off protection shows the risk")
        protect.click()
        pg.evaluate("""() => {
          const random = Math.random; Math.random = () => 0.999999;
          try { __gs.playEnhance(); __gs.skipEnhance(); __gs.closeEnhanceFx(); }
          finally { Math.random = random; }
        }""")
        check(protect.is_disabled() and not protect.is_checked() and "보유 0장" in pg.locator('#protect-n').inner_text()
              and pg.evaluate("S.gear.weapon.lv === 20 && !S.gear.weapon.broken"),
              "protected attempt prevents breakage and consumes one scroll")

        # old save without extra loads with 0 bonus
        r = pg.evaluate("""() => { const s = __gs.state(); delete s.gear.helm.extra; s.gear.helm.lv = 5; s.gear.helm.broken = false;
          return gearStat('helm') === slotStat('helm', 5); }""")
        check(r, "gear without extra field = plain stat")
        # restore stones are always on sale; safe-line recovery only shows with broken gear (hidden must actually hide)
        r = pg.evaluate("""() => { const s = __gs.state(); for (const k of SLOTS) s.gear[k].broken = false; __gs.tab('shop'); renderUI();
          const shown = () => ['restore', 'safeline'].map(k => document.querySelector('[data-buy="' + k + '"]').closest('.shop-item').offsetParent !== null);
          const none = shown(); s.gear.boots.broken = true; renderUI(); const legacy = shown(); s.gear.boots.broken = false; renderUI();
          return { none, legacy, plus: document.querySelector('[data-buy="plus"]').offsetParent !== null }; }""")
        check(r == {"none": [True, False], "legacy": [True, True], "plus": True}, "restore always on sale, safe line only with broken gear", r)
        check(not errs, "no page errors", errs)
        browser.close()

    print("---")
    print("all enhance checks passed" if not fails else f"{len(fails)} failed: {fails}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
