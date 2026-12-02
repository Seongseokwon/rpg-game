#!/usr/bin/env python3
"""GS-064 (#149): long-running soak test. The 06 audit doc §4 asks for a `?test` run that checks memory and that
the loop survives.

    python3 src/soak.py              # 2 minutes, the default so it can run anywhere
    python3 src/soak.py 30           # the 30 minutes the audit doc asks for
    SOAK_MIN=30 python3 src/soak.py  # same, by environment

Deliberately NOT a `check-*.py`: `scripts/check.mjs` runs every `CHECKS` entry on every push, and half an hour of
wall clock does not belong there.

The audit doc says "4배속에 상당하는 상태" (the equivalent of 4x speed). There is no speed multiplier in the game
-- `80-input-loop.js` says speed selection waits on an entitlement, and the loop takes its dt from
requestAnimationFrame, which will not run faster than the display. So instead of inventing one, this drives the
state churn a long session would produce: stage jumps, boss fights, enhancement, summons, chest claims, offline
settlements and gear salvage, over and over, while the real loop runs at its real rate.

What it asserts, every cycle:
- the loop is still running and still responding (frame counter advancing, `__gs.updateBusy()` answering)
- the JS heap is not growing without bound (Chrome's performance.memory, when the browser exposes it)
- the per-frame battle arrays (floats, parts, loots, mobs) are not growing monotonically -- addFloat, spawnLoot
  and addPart all push, so these are the real leak candidates
- the save-bounded collections stay inside their limits (bag <= GEAR_BAG_MAX, gear mail <= GEAR_MAIL_MAX,
  chest <= CHEST_MAX) so a long session cannot grow a save past the 64 KB upload limit
- no page errors and no console errors
"""
from __future__ import annotations

import os
import sys
import time

from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import game_url

CYCLE_SEC = 10          # one churn cycle; the sampled numbers are compared across cycles
HEAP_GROWTH_MAX = 2.5   # end-of-run heap over the settled baseline
ARRAY_MAX = 4000        # any per-frame battle array above this is a leak, not a busy frame

# One cycle of the state churn a long session produces. Everything here is a documented __gs test hook.
CHURN = """(cycle) => {
  const s = __gs.state();
  const stages = [1, 5, 10, 20, 21, 40, 41];
  __gs.go(stages[cycle % stages.length], 1 + (cycle * 3) % 18);
  __gs.wealth(1e8, 1e6, 1e5);
  for (let i = 0; i < 3; i++) __gs.playEnhance(['great', 'success', 'fail', 'drop', 'break'][(cycle + i) % 5]);
  if (cycle % 2 === 0) { __gs.pull(10); for (const d of document.querySelectorAll('dialog[open]')) d.close(); }
  __gs.addChestTime(4 * 31 * 60000);
  __gs.claimChest();
  __gs.away(3 * 3600 * 1000);
  __gs.claimOffline();
  // Fill the bag past GEAR_BAG_MAX worth of drops and only clear it now and then, so the bag and the gear-mail
  // overflow (GS-008) are both under real pressure rather than staying empty.
  for (let i = 0; i < 80; i++) { const d = __gs.rollKillDrop('elite', s.stage, false); if (d) __gs.storeGear(d); }
  if (cycle % 4 === 3) __gs.salvageUpTo(2);
  if (cycle % 3 === 0) { __gs.reseedMail(); __gs.claimAllMail(); }
  return true;
}"""

# Everything sampled each cycle. `frames` proves the loop is alive; the arrays and heap prove it is not leaking.
SAMPLE = """() => {
  const s = __gs.state();
  const gearMail = (s.mail?.items || []).filter(m => m.id && m.id.startsWith('gear-')).length;
  return {
    frames: window.__soakFrames,
    busy: __gs.updateBusy(),
    heap: performance.memory ? performance.memory.usedJSHeapSize : 0,
    floats: battle.floats.length, parts: battle.parts.length, loots: battle.loots.length, mobs: battle.mobs.length,
    bag: s.bag.length, gearMail, chest: s.chestStored, mail: (s.mail?.items || []).length,
    stage: s.stage, step: s.step, level: s.level,
  };
}"""

COUNT_FRAMES = """() => { window.__soakFrames = 0;
  const tick = () => { window.__soakFrames++; requestAnimationFrame(tick); }; requestAnimationFrame(tick); }"""


def main() -> int:
    arg = sys.argv[1] if len(sys.argv) > 1 else os.environ.get("SOAK_MIN", "2")
    minutes = float(arg)
    cycles = max(1, round(minutes * 60 / CYCLE_SEC))
    fails: list[str] = []

    def check(ok: bool, name: str, info="") -> None:
        print(("PASS " if ok else "FAIL ") + name, info)
        if not ok:
            fails.append(name)

    print(f"soak: {minutes:g} min, {cycles} cycles of {CYCLE_SEC} s")
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path(), headless=True,
                                    args=["--js-flags=--expose-gc", "--enable-precise-memory-info"])
        pg = browser.new_page(viewport={"width": 390, "height": 844})
        errs: list[str] = []
        pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
        pg.on("console", lambda m: errs.append("console: " + m.text) if m.type == "error" else None)
        pg.goto(game_url("device") + "?test")
        pg.wait_for_function("window.__gs", timeout=20000)
        pg.evaluate("""() => { const s = __gs.state(); s.tutorial = -1;
          for (const id of ['miri', 'tani', 'haneul']) __gs.grant(id, 3, 0); }""")
        pg.evaluate(COUNT_FRAMES)
        pg.wait_for_timeout(3000)

        limits = pg.evaluate("() => ({ bag: GEAR_BAG_MAX, gearMail: GEAR_MAIL_MAX, chest: CHEST_MAX })")
        base = pg.evaluate(SAMPLE)
        peak = {k: base[k] for k in ("floats", "parts", "loots", "mobs")}
        started = time.monotonic()
        last = base
        for cycle in range(cycles):
            pg.evaluate(CHURN, cycle)
            pg.wait_for_timeout(CYCLE_SEC * 1000)
            now = pg.evaluate(SAMPLE)
            if now["frames"] <= last["frames"]:
                check(False, f"cycle {cycle + 1}: the loop stopped running", now)
                break
            for k in peak:
                peak[k] = max(peak[k], now[k])
            over = {k: now[k] for k, cap in limits.items() if now[k] > cap}
            if over:
                check(False, f"cycle {cycle + 1}: a save-bounded collection passed its limit", (over, limits))
                break
            last = now
            if (cycle + 1) % 6 == 0 or cycle + 1 == cycles:
                mb = now["heap"] / 1048576
                print(f"  cycle {cycle + 1}/{cycles}  {time.monotonic() - started:.0f}s  "
                      f"heap {mb:.1f} MB  arrays {peak}  stage {now['stage']}-{now['step']}  lv {now['level']}")

        # Settle, collect, then measure the heap: a frame's own garbage is not a leak.
        pg.evaluate("() => { __gs.go(1, 1); }")
        pg.wait_for_timeout(3000)
        pg.evaluate("() => { if (window.gc) window.gc(); }")
        pg.wait_for_timeout(1000)
        end = pg.evaluate(SAMPLE)

        check(end["frames"] > last["frames"], "the loop is still running after the whole soak",
              f"{end['frames']} frames")
        check(end["busy"] is False or end["busy"] is True, "the loop still answers updateBusy()", end["busy"])
        if base["heap"] and end["heap"]:
            grew = end["heap"] / base["heap"]
            check(grew <= HEAP_GROWTH_MAX,
                  f"the JS heap stayed within {HEAP_GROWTH_MAX}x of the baseline",
                  f"{base['heap'] / 1048576:.1f} -> {end['heap'] / 1048576:.1f} MB ({grew:.2f}x)")
        else:
            print("SKIP heap growth: this browser does not expose performance.memory")
        check(all(v <= ARRAY_MAX for v in peak.values()),
              f"the per-frame battle arrays stayed under {ARRAY_MAX}", peak)
        check(all(end[k] <= cap for k, cap in limits.items()),
              "bag, gear mail and chest ended inside their save limits",
              {k: (end[k], cap) for k, cap in limits.items()})
        check(not errs, "no page or console errors", errs[:5])
        browser.close()

    print("---")
    print("ALL PASS" if not fails else f"{len(fails)} FAIL: {fails}")
    return 1 if fails else 0


if __name__ == "__main__":
    raise SystemExit(main())
