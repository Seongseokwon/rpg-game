#!/usr/bin/env python3
"""Acceptance checks for idle rewards (issue #14) on the device Vite build:
offline formula and cap, pay-on-claim (survives reload), one-time ad double, clock rollback,
boss steps never farmed, idle chest (30 min/charge, max 4, no overlap with offline), old saves.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import game_url

ROOT = Path(__file__).resolve().parent.parent
SAVE_KEY = "goddess-spring-v03"
CHROME = chrome_path()
H = 3600 * 1000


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

        def page(query="?test", init=None, ctx=None):
            ctx = ctx or browser.new_context(viewport={"width": 390, "height": 844})
            if init:
                ctx.add_init_script(init)
            pg = ctx.new_page()
            errs: list[str] = []
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
            pg.goto(url + query)
            pg.wait_for_function("window.__gs")
            pg.wait_for_timeout(300)
            return pg, errs

        pg, errs = page()
        js = pg.evaluate
        js("(() => { const s=__gs.state(); s.stage=10; s.step=5; s.wave=1; s.farmBoss=false; s.pendingStage=false; })()")
        wealth = "(() => { const s=__gs.state(); return { gold:s.gold, stone:s.stone, star:s.star, exp:s.exp, level:s.level }; })()"

        # under 2 minutes: nothing
        w0 = js(wealth)
        r = js(f"__gs.away(90*1000)")
        check(r is None and not js("document.getElementById('offline-modal').open") and js(wealth) == w0, "under 2 minutes: no popup, no change", r)

        # 3 hours at stage 10: 110,000 gold/h, 15 stars/h, not paid yet
        r = js(f"__gs.away(3*{H})")
        check(abs(r["hours"] - 3) < 0.01 and (r["stage"], r["step"]) == (10, 4), "3h away farms 10-4 for 3h", r)
        exp = js("__gs.idleReward(3, 10, 4)")
        check(r["gold"] == 330000 and exp["gold"] == 330000 and r["stone"] == 300 and r["star"] == 45 and r["exp"] == 5400,
              "3h formula: gold 330,000 (110k/h), stone 300, star 45, exp 5,400", r)
        check(js("document.getElementById('offline-modal').open") and js(wealth) == w0, "popup shown, nothing paid before claim")
        body = js("document.getElementById('offline-body').innerText")
        check("10-4" in body and "330,000" in body.replace("33만", "330,000") or "33만" in body, "popup shows step and totals", body[:80])

        # reload: same pending, still unpaid, no extra time added
        pg.reload(); pg.wait_for_function("window.__gs"); pg.wait_for_timeout(300)
        r2 = js("__gs.state().pendingOffline")
        check(r2 == r and js("document.getElementById('offline-modal').open") and js(wealth)["gold"] == w0["gold"], "after reload the same pending reward is shown, unpaid", r2 and r2["gold"])

        # Esc closes without paying
        pg.keyboard.press("Escape")
        check(js("__gs.state().pendingOffline") is not None and js(wealth)["gold"] == w0["gold"], "closing the popup keeps the pending reward")

        # double once in ?test, paid on claim
        js("__gs.doubleOffline(); __gs.doubleOffline()")
        r3 = js("__gs.state().pendingOffline")
        check(r3["doubled"] and r3["gold"] == 660000 and r3["star"] == 90 and js("document.getElementById('offline-double').hidden"), "2x applies once and hides the button", r3)
        before = js(wealth)
        js("__gs.claimOffline()")
        after = js(wealth)
        check(after["gold"] - before["gold"] == 660000 and after["star"] - before["star"] == 90 and after["stone"] - before["stone"] == 600,
              "claim pays doubled reward", {k: after[k] - before[k] for k in ("gold", "stone", "star")})
        r = js("(() => { const s=__gs.state(); return { pending: s.pendingOffline, ago: Date.now() - s.lastSeen }; })()")
        check(r["pending"] is None and 0 <= r["ago"] < 2000, "claim clears pending and sets lastSeen to now", r)

        # cap at 8h
        r = js(f"__gs.away(9*{H})")
        check(abs(r["hours"] - 8) < 1e-9 and r["gold"] == 880000 and r["star"] == 120, "9h away pays the 8h cap", r)
        js("__gs.claimOffline()")

        # clock rolled back
        r = js(f"""(() => {{ const s=__gs.state(); const future = Date.now() + {H}; s.lastSeen = future; s.pendingOffline = null;
          const g = s.gold; __gs.away; grantOffline(); __gs.save();
          return {{ pending: s.pendingOffline, lastSeenKept: s.lastSeen === future, gold: s.gold === g }}; }})()""")
        check(r == {"pending": None, "lastSeenKept": True, "gold": True}, "clock rollback: no reward and lastSeen untouched", r)
        js("__gs.state().lastSeen = Date.now()")

        # boss steps never farmed
        r = js("""(() => { const s=__gs.state(); const out=[];
          for (const [st, sp, fb, ps] of [[3,6,false,false],[4,1,false,false],[5,4,true,false],[6,9,false,true]]) {
            s.stage=st; s.step=sp; s.farmBoss=fb; s.pendingStage=ps; const f=farmStepForOffline(s); out.push([f.stage, f.step, isBossStep(f.stage, f.step)]); }
          s.stage=10; s.step=5; s.farmBoss=false; s.pendingStage=false; return out; })()""")
        check(all(not x[2] for x in r), "offline farm step is never a boss step", r)

        # idle chest
        icons = js("""(() => {
          const s = __gs.state(), icon = document.querySelector('#idle-chest .chest-ico');
          const stages = Array.from({length: 5}, (_, n) => {
            s.chestStored = n;
            renderChest();
            return icon.style.backgroundImage.includes('chest-idle-' + n + '-');
          });
          const key = 'chest-idle-4', art = imgs[key];
          delete imgs[key];
          renderChest();
          const fallback = !icon.style.backgroundImage && !icon.classList.contains('has-art');
          imgs[key] = art;
          return stages.every(Boolean) && fallback;
        })()""")
        check(icons, "idle chest shows five distinct icons and falls back to CSS when art is unavailable")
        js("__gs.state().chestStored=0; __gs.state().chestAccMs=0")
        js("__gs.addChestTime(29*60000)")
        c1 = js("__gs.state().chestStored")
        js("__gs.addChestTime(60000)")
        c2 = js("__gs.state().chestStored")
        js(f"__gs.addChestTime(3*{H})")
        c3 = js("({ n: __gs.state().chestStored, acc: __gs.state().chestAccMs, label: document.getElementById('idle-chest-n').textContent })")
        check(c1 == 0 and c2 == 1 and c3 == {"n": 4, "acc": 0, "label": "가득"}, "chest: 1 charge per 30 min, max 4, shows 가득", (c1, c2, c3))
        before = js(wealth)
        pg.click("#idle-chest")
        after = js(wealth)
        # #202: claiming by hand pays the bonus, which is what makes an hour of watching beat an hour away.
        plain = js("__gs.idleReward(2, 10, 4)")
        bonus = js("__gs.chestReward(4, 10, 4)")
        got = {"gold": after["gold"] - before["gold"], "star": after["star"] - before["star"]}
        check(got["gold"] == bonus["gold"] and got["star"] == bonus["star"] and js("__gs.state().chestStored") == 0,
              "tapping the chest pays 4 x 30 min with the claim bonus and empties it", got)
        check(bonus["gold"] > plain["gold"] and bonus["star"] > 4 * 7,
              "the claim bonus is more than the plain idle rate", {"plain": plain["gold"], "bonus": bonus["gold"], "star": bonus["star"]})
        r = js(f"(() => {{ const s=__gs.state(); s.chestAccMs=0; s.chestStored=0; __gs.tickChest(); __gs.tickChest(Date.now() + 3*{H}); return s.chestAccMs; }})()")
        check(0 < r <= 65000 + 2000, "a 3h gap between ticks adds at most 65 s to the chest (offline pays that time)", r)  # +2 s: the live 1 s ticker
        check(not errs, "no page/console errors", errs)
        pg.context.close()

        # GS-027: new offline gold grows at half the rate after stage 20.
        pg, errs = page()
        js = pg.evaluate
        js("Object.assign(__gs.state(), { stage: 40, step: 5, farmBoss: false, pendingStage: false })")
        r = js(f"__gs.away(9*{H})")
        check((r['stage'], r['step'], r['hours'], r['gold'], r['stone'], r['star'], r['exp'])
              == (40, 4, 8, 2640000, 3200, 120, 38400), "late absence scales only gold", r)
        js("__gs.claimOffline()")
        delta = js("""() => {
          const s = __gs.state(), gold = s.gold;
          s.chestStored = 1; __gs.claimChest();
          return s.gold - gold;
        }""")
        # GS-027 halves offline gold past stage 20; the chest keeps the original linear rate (plus the #202 bonus).
        want = js("__gs.chestReward(1, 40, 4).gold")
        knee = js("offlineGoldFor(0.5, 40)")
        check(delta == want and delta > knee, "late chest still pays the original linear gold rate, not the knee curve",
              {"paid": delta, "chestReward": want, "knee": knee})

        # An unclaimed reward already settled by an older client survives loading and claiming.
        js("__gs.state().pendingOffline = idleReward(8, 40, 4); __gs.save()")
        pg.reload(); pg.wait_for_function("document.getElementById('offline-modal').open")
        delta = js("""() => {
          const s = __gs.state(), gold = s.gold;
          __gs.claimOffline();
          return s.gold - gold;
        }""")
        check(delta == 3520000 and not errs, "older pending offline gold is paid at its saved amount", (delta, errs))
        pg.context.close()

        # ad slot outside ?test
        pg, errs = page("")
        js = pg.evaluate
        js(f"__gs.away(3*{H})")
        check(js("document.getElementById('offline-modal').open && document.getElementById('offline-double').hidden"),
              "#199: without ?test the offline popup has no 2x ad button")
        js("__gs.doubleOffline()")
        check(js("document.getElementById('toast').textContent") == "광고 준비 중입니다" and not js("__gs.state().pendingOffline.doubled"),
              "without ?test the 2x path only says the ad is not ready")
        pg.context.close()

        # GS-004: a hidden desktop tab keeps its timers (throttled to ~1/min); 10 min hidden settles 10 min on return
        ctx = browser.new_context(viewport={"width": 390, "height": 844})
        ctx.add_init_script("Object.defineProperty(Document.prototype, 'hidden', { get: () => !!window.__hidden, configurable: true })")
        pg = ctx.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.clock.install()
        pg.goto(url + "?test")
        pg.wait_for_function("!document.getElementById('app-version').hidden")   # set after the timers start
        js = pg.evaluate
        js("(() => { const s=__gs.state(); s.pendingOffline=null; s.lastSeen=Date.now(); s.chestStored=0; s.chestAccMs=0; document.getElementById('offline-modal').close(); })()")
        flip = "v => { window.__hidden = v; document.dispatchEvent(new Event('visibilitychange')); }"
        js(f"({flip})(true)")
        js("save()")   # the save on hide (cloud runtime) or the first autosave after hiding
        hid_at = js("Date.now()")
        while js("Date.now()") - hid_at < 600_000:   # fast_forward occasionally skips a step, so loop on page time
            pg.clock.fast_forward(60_000)   # timers of a hidden tab are throttled to about once a minute
            js("save(false)")               # the autosave keeps running while hidden
        js(f"({flip})(false)")
        r = js("(() => { const s=__gs.state(); return { hours: s.pendingOffline && s.pendingOffline.hours, chest: s.chestAccMs + s.chestStored * CHEST_FILL_MS, now: Date.now() }; })()")
        away_h = (r["now"] - hid_at) / 3_600_000
        check(r["hours"] is not None and away_h >= 10 / 60 and abs(r["hours"] - away_h) < 0.001, "~10 min hidden: the whole hidden time is paid on return", (r, away_h))
        check(r["chest"] < 5_000, "hidden time does not also fill the idle chest", r)
        check(not errs, "no errors in the hidden-tab check", errs)
        ctx.close()

        # GS-005: after a server contact, network off + device clock 8h ahead pays nothing beyond real time
        pg, errs = page()
        js = pg.evaluate
        js("(() => { const s=__gs.state(); s.stage=10; s.step=5; s.pendingOffline=null; s.lastSeen=Date.now(); document.getElementById('offline-modal').close(); })()")
        server = "t => { window.__clockOffset = t - Date.now(); window.__serverClock = { at: t, perf: performance.now() }; window.__onServerClock(); }"
        js(f"({server})(Date.now())")   # what cloud-runtime's syncClock does on a server response
        day0 = js("seoulDay()")
        pg.context.set_offline(True)
        js(f"(() => {{ window.__realNow = Date.now.bind(Date); Date.now = () => __realNow() + 8*{H}; document.dispatchEvent(new Event('visibilitychange')); save(); }})()")
        r = js("(() => { const s=__gs.state(); return { pending: s.pendingOffline, ahead: s.lastSeen - __realNow(), day: seoulDay() }; })()")
        check(r["pending"] is None and r["ahead"] < 1000 and r["day"] == day0, "offline, clock +8h: no reward, lastSeen and day stay on real time", r)
        pg.context.set_offline(False)
        js(f"({server})(__realNow())")   # back online: the server tells the real time
        check(js("__gs.state().pendingOffline") is None, "reconnecting settles only the real (few seconds) elapsed time")
        # A real absence the monotonic clock missed (phone asleep) is paid in full once the server answers.
        js(f"(() => {{ Date.now = __realNow; const s=__gs.state(); s.lastSeen = Date.now() - 3*{H}; window.__clockOffset = 0;"
           f" window.__serverClock = {{ at: s.lastSeen, perf: performance.now() }}; grantOffline(); }})()")
        check(js("__gs.state().pendingOffline") is None, "sleeping phone: waits for the server instead of underpaying")
        js(f"({server})(Date.now())")
        r = js("__gs.state().pendingOffline")
        check(r is not None and abs(r["hours"] - 3) < 0.01, "sleeping phone: server time pays the full 3h", r and r["hours"])
        errs = [e for e in errs if "ERR_INTERNET_DISCONNECTED" not in e]   # the update check while offline
        check(not errs, "no errors in the offline clock check", errs)
        pg.context.close()

        # old save without new fields keeps party; recent lastSeen -> no popup
        old = {"ver": 4, "gold": 500, "party": ["roro", "miri"], "owned": {"roro": {"star": 1, "shards": 0}, "miri": {"star": 2, "shards": 1}},
               "train": {"atk": 0, "hp": 0, "crit": 0, "cdmg": 0, "aspd": 0}}
        init = f"if(!sessionStorage.s){{const d={json.dumps(old)}; d.lastSeen=Date.now()-30000; localStorage.setItem('{SAVE_KEY}', JSON.stringify(d)); sessionStorage.s=1;}}"
        pg, errs = page(init=init)
        r = pg.evaluate("(() => { const s=__gs.state(); return { party: s.party, cap: s.offlineCapHours, chest: [s.chestAccMs, s.chestStored], pending: s.pendingOffline, open: document.getElementById('offline-modal').open }; })()")
        check(r == {"party": ["roro", "miri"], "cap": 8, "chest": [0, 0], "pending": None, "open": False}, "old save loads with defaults, party kept, no popup", r)
        check(not errs, "no errors on old save", errs)
        browser.close()

    print("---")
    print("all idle checks passed" if not fails else f"{len(fails)} failed: {fails}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
