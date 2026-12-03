#!/usr/bin/env python3
"""Acceptance checks for daily/weekly missions and attendance (issue #15) on the device Vite build.
Dates are driven with Playwright's clock (Asia/Seoul midnight = 15:00 UTC the day before).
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


def seoul(day: str, hhmm: str = "12:00") -> str:
    """Seoul local time as an ISO instant with +09:00 offset."""
    return f"{day}T{hhmm}:00+09:00"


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
        ctx = browser.new_context(viewport={"width": 390, "height": 844})
        pg = ctx.new_page()
        errs: list[str] = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
        pg.clock.set_fixed_time(seoul("2026-11-23"))   # Monday
        pg.goto(url + "?test")
        pg.wait_for_function("window.__gs")
        pg.wait_for_timeout(300)
        js = pg.evaluate
        # Kill and step events are injected below. Keep live combat rewards out of the balance assertions.
        js("updateBattle = () => {}")
        js("(() => { const s=__gs.state(); s.pendingOffline=null; document.getElementById('offline-modal').open && document.getElementById('offline-modal').close(); })()")
        M = "(() => { ensureMissions(); return JSON.parse(JSON.stringify({ m: __gs.state().mission, a: __gs.state().attend })); })()"
        W = "(() => { const s=__gs.state(); return { gold:s.gold, stone:s.stone, star:s.star, protect:s.protect, restore:s.restore }; })()"

        def daily(tid):
            return js(M)["m"]["daily"]["tasks"][tid]

        def weekly(tid):
            return js(M)["m"]["weekly"]["tasks"][tid]

        # entry
        check(not js("document.getElementById('mission-badge').hidden"), "HUD mission badge shows (attendance available)")
        pg.click("#btn-mission")
        r = js("({ open: !document.getElementById('mission-overlay').hidden, tabs: [...document.querySelectorAll('#mission-tabs button')].map(b=>b.textContent) })")
        check(r == {"open": True, "tabs": ["일일", "주간", "출석"]}, "mission screen opens with 일일/주간/출석", r)

        # kills
        js("for (let i=0;i<99;i++) onKill({x:0,y:0})")
        check(daily("kill") == {"p": 99, "c": False} and not js("claimMission('daily','kill')"), "99/100 kills cannot be claimed")
        js("onKill({x:0,y:0}); onKill({x:0,y:0})")
        w0 = js(W)
        check(daily("kill")["p"] == 100 and js(W) == w0, "progress caps at 100 and pays nothing until claimed")
        check(js("claimMission('daily','kill')") and js(W)["gold"] - w0["gold"] == 5000 and js(M)["m"]["daily"]["points"] == 20, "claim kill: gold 5,000 and 20 points")
        check(not js("claimMission('daily','kill')"), "a mission cannot be claimed twice")

        # enhance: forced (test) rolls don't count, real ones do
        js("__gs.playEnhance('success'); __gs.closeEnhanceFx()")
        e0 = daily("enhance")["p"]
        js("(() => { const s=__gs.state(); s.selSlot='helm'; s.gear.helm.lv=0; s.gear.helm.broken=false; doEnhance(); __gs.closeEnhanceFx(); })()")
        check(e0 == 0 and daily("enhance")["p"] == 1, "enhance counts real rolls only", (e0, daily("enhance")))

        # train x10
        js("trainMult = 10; __gs.buyTrain('atk'); trainMult = 1")
        check(daily("train")["p"] == 10 and weekly("train")["p"] == 10, "training x10 counts 10", daily("train"))

        # summons: pull(10) counts 10, pullForced none, free 1
        js("__gs.state().star = 5000; __gs.pull(10); document.getElementById('gacha-result').close(); __gs.pullForced(['miri']); document.getElementById('gacha-result').close()")
        check(weekly("summon")["p"] == 10 and daily("summon")["p"] == 1, "10x summon counts 10 (daily capped at 1), pullForced not counted", weekly("summon"))
        js("__gs.state().gachaFreeDay=''; __gs.pullFree(); document.getElementById('gacha-result').close()")
        check(weekly("summon")["p"] == 11, "free summon counts 1", weekly("summon"))

        # steps and mail
        js("for (let i=0;i<10;i++) payStepClear()")
        check(daily("step")["p"] == 10, "step clears counted", daily("step"))
        js("__gs.claimAllMail(); __gs.closeMail()")
        check(daily("mail")["p"] == 1, "claiming mail counts once", daily("mail"))

        # offline and chest do not count
        before = (daily("kill")["p"], weekly("kill")["p"], weekly("step")["p"])
        js("__gs.away(3*3600*1000); __gs.claimOffline(); __gs.addChestTime(3*3600*1000); __gs.claimChest()")
        check((daily("kill")["p"], weekly("kill")["p"], weekly("step")["p"]) == before, "offline settlement and idle chest add no mission progress", before)

        # claim the rest and the three daily chests
        for t in ["enhance", "train", "summon", "step", "mail"]:
            if t == "enhance":
                js("(() => { for (let i=0;i<4;i++) { doEnhance(); __gs.closeEnhanceFx(); } })()")
            js(f"claimMission('daily','{t}')")
        check(js(M)["m"]["daily"]["points"] == 120, "all six daily missions give 120 points", js(M)["m"]["daily"]["points"])
        w0 = js(W)
        got = [js(f"claimMissionChest('daily',{pt})") for pt in (50, 100, 120)]
        w1 = js(W)
        again = [js(f"claimMissionChest('daily',{pt})") for pt in (50, 100, 120)]
        d = {k: w1[k] - w0[k] for k in w0}
        check(got == [True] * 3 and again == [False] * 3 and d["star"] == 130 and d["protect"] == 1 and d["gold"] == 10000 and d["stone"] == 30,
              "daily chests 50/100/120 pay once each", d)

        # weekly chest 130
        js("(() => { for (const t of ['kill','enhance','train','summon','step']) missionAdd(t, 2000); })()")
        for t in ["kill", "enhance", "train", "summon", "step"]:
            js(f"claimMission('weekly','{t}')")
        check(js(M)["m"]["weekly"]["points"] == 110, "weekly points before attendance", js(M)["m"]["weekly"]["points"])

        # attendance day 1
        js("missionTab='attend'; renderMission()")
        w0 = js(W)
        pg.click("#btn-attend")
        r = js(M)["a"]
        check(r["streak"] == 1 and js(W)["star"] - w0["star"] == 80 and r["monthDays"] == ["2026-11-23"], "day 1 attendance: 80 stars", r)
        check(not js("attendToday()") and js(W)["star"] - w0["star"] == 80, "second attendance the same day is refused")
        check(weekly("attend")["p"] == 1, "weekly attendance task counts days", weekly("attend"))

        # badge off when nothing to claim
        js("claimMissionChest('weekly',50); claimMissionChest('weekly',100); renderUI()")   # 110 weekly points had these open
        # #228: a dungeon never entered also lights the badge, until the first entry.
        check(js("dungeonCue() === !document.getElementById('mission-badge').hidden"), "with nothing to claim the badge only shows the new dungeon")
        js("ensureDungeon().best.gold = 1; renderUI()")
        check(js("document.getElementById('mission-badge').hidden"), "badge hidden when nothing is claimable")

        # next days: streak, day 3 gold, daily reset, weekly kept
        pg.clock.set_fixed_time(seoul("2026-11-24", "00:00"))
        js("renderUI()")
        r = js(M)
        check(r["m"]["dayKey"] == "2026-11-24" and r["m"]["daily"]["points"] == 0 and r["m"]["weekly"]["points"] == 110,
              "Seoul midnight resets daily, keeps weekly", (r["m"]["dayKey"], r["m"]["daily"]["points"], r["m"]["weekly"]["points"]))
        check(not js("document.getElementById('mission-badge').hidden"), "badge back on the new day (attendance)")
        js("attendToday()")
        pg.clock.set_fixed_time(seoul("2026-11-25"))
        w0 = js(W)
        js("attendToday()")
        r = js(M)["a"]
        d = {k: js(W)[k] - w0[k] for k in w0}
        check(r["streak"] == 3 and d["star"] == 100 and d["gold"] == 5000, "day 3: 100 stars + 5,000 gold", (r["streak"], d))

        # clock rollback: no reset, no attendance
        pg.clock.set_fixed_time(seoul("2026-11-24", "13:00"))
        js("missionAdd('kill', 5)")
        r = js(M)
        check(r["m"]["dayKey"] == "2026-11-25" and not js("canAttend()") and not js("attendToday()") and r["a"]["streak"] == 3,
              "rolled-back clock: daily not reset, attendance refused", (r["m"]["dayKey"], r["a"]["streak"]))
        pg.clock.set_fixed_time(seoul("2026-11-25", "18:00"))

        # 7-day cycle: days 4..7 then day 8 restarts at 1
        stars = []
        for day in ["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"]:
            pg.clock.set_fixed_time(seoul(day))
            w0 = js(W)
            js("attendToday()")
            w1 = js(W)
            stars.append((w1["star"] - w0["star"], w1["protect"] - w0["protect"], w1["stone"] - w0["stone"]))
        check(stars == [(100, 0, 0), (120, 0, 20), (150, 0, 0), (200, 1, 0)] and js(M)["a"]["streak"] == 7, "days 4–7 rewards match the table", stars)

        # weekly attend: 5+ days -> claim, chest 130 -> restore
        w0 = js(W)
        claimed = js("claimMission('weekly','attend')") and js("claimMissionChest('weekly',130)")
        d = {k: js(W)[k] - w0[k] for k in w0}
        check(claimed and d["restore"] == 1 and d["star"] == 200 and d["stone"] == 50, "weekly attend + 130 chest", d)

        # monthly 7-day chest, Monday resets weekly
        w0 = js(W)
        check(js("claimMonthChest(7)") and not js("claimMonthChest(7)") and not js("claimMonthChest(14)"), "month 7-day chest once; 14 locked")
        d = {k: js(W)[k] - w0[k] for k in w0}
        check(d["gold"] == 30000 and d["star"] == 100, "month 7-day chest: gold 30,000 + 100 stars", d)
        pg.clock.set_fixed_time(seoul("2026-11-30"))   # Monday
        r = js(M)
        check(r["m"]["weekKey"] == "2026-11-30" and r["m"]["weekly"]["points"] == 0 and r["a"]["monthDays"].__len__() == 7, "Monday 00:00 resets weekly, month count kept", r["m"]["weekKey"])
        js("attendToday()")
        check(js(M)["a"]["streak"] == 1, "day after day 7 starts a new cycle at 1")

        # missed day resets streak
        pg.clock.set_fixed_time(seoul("2026-12-02"))
        r = js(M)["a"]
        check(r["monthKey"] == "2026-12" and r["monthDays"] == [] and r["monthChests"] == [], "1st of the month resets month count and chests", r["monthKey"])
        js("attendToday()")
        check(js(M)["a"]["streak"] == 1, "missing a day restarts the streak at 1")

        # safe-line voucher
        r = js("""(() => { const s=__gs.state(); s.safeTicket=1; s.gear.boots.broken=true; s.gear.boots.lv=22; s.selSlot='boots';
          const st=s.stone, g=s.gold; buy('safeline'); return { ticket:s.safeTicket, stone:s.stone-st, gold:s.gold-g, broken:s.gear.boots.broken }; })()""")
        check(r == {"ticket": 0, "stone": 0, "gold": 0, "broken": False}, "monthly safe-line voucher pays for a safe-line repair", r)

        # close returns
        pg.click("#mission-back")
        check(js("document.getElementById('mission-overlay').hidden"), "back closes the mission screen")
        check(not errs, "no page/console errors", errs)
        ctx.close()

        # old save without mission fields
        ctx = browser.new_context(viewport={"width": 390, "height": 844})
        old = {"ver": 4, "party": ["roro", "tani"], "owned": {"roro": {"star": 1, "shards": 0}, "tani": {"star": 1, "shards": 0}},
               "train": {"atk": 0, "hp": 0, "crit": 0, "cdmg": 0, "aspd": 0}}
        ctx.add_init_script(f"if(!sessionStorage.s){{const d={json.dumps(old)}; d.lastSeen=Date.now(); localStorage.setItem('{SAVE_KEY}', JSON.stringify(d)); sessionStorage.s=1;}}")
        pg = ctx.new_page()
        errs2: list[str] = []
        pg.on("pageerror", lambda e: errs2.append(str(e)))
        pg.goto(url + "?test")
        pg.wait_for_function("window.__gs")
        r = pg.evaluate("(() => { ensureMissions(); const s=__gs.state(); return { party: s.party, daily: Object.keys(s.mission.daily.tasks).length }; })()")
        check(r == {"party": ["roro", "tani"], "daily": 6} and not errs2, "old save gets mission state, party kept", (r, errs2))
        browser.close()

    print("---")
    print("all mission checks passed" if not fails else f"{len(fails)} failed: {fails}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
