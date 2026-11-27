#!/usr/bin/env python3
"""Acceptance checks for daily boss dungeons (issue #16) on the device Vite build:
tickets and Seoul-midnight refill, unlocks, boss HP formula, win/timeout/give-up, sweep,
shard rewards (no Roro, unowned banked, ~10% legend), campaign state untouched, campaign boss still works.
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


def seoul(day: str, hhmm: str = "12:00") -> str:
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
        pg = browser.new_page(viewport={"width": 390, "height": 844})
        errs: list[str] = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
        pg.clock.set_fixed_time(seoul("2026-11-23"))
        pg.goto(url + "?test")
        pg.wait_for_function("window.__gs")
        pg.wait_for_timeout(300)
        js = pg.evaluate
        js("(() => { const s=__gs.state(); s.stage=7; s.step=6; s.wave=2; s.farmBoss=false; s.pendingStage=false; s.clearedStage={}; })()")
        CAMP = "(() => { const s=__gs.state(); return [s.stage, s.step, s.wave, s.farmBoss, s.pendingStage]; })()"
        camp0 = js(CAMP)
        W = "(() => { const s=__gs.state(); return { gold:s.gold, stone:s.stone }; })()"

        def wait_boss():
            pg.wait_for_function("battle.dungeon && battle.mobs.some(m => m.boss && m.hp > 0)", timeout=10000)

        def wait_done():
            pg.wait_for_function("!battle.dungeon", timeout=15000)

        # A dungeon started from a different tab needs to bring the player back to the field.
        js("__gs.tab('enhance'); __gs.openMission()")
        pg.click("#btn-dungeon")
        r = js("({ open: !document.getElementById('dungeon-overlay').hidden, cards: document.querySelectorAll('.dg-card').length, tickets: [...document.querySelectorAll('.dg-ticket')].map(e=>e.textContent) })")
        check(r == {"open": True, "cards": 3, "tickets": ["입장권 2/2"] * 3}, "dungeon screen: 3 cards with 2 tickets each", r)

        # unlocks
        r = js("[...document.querySelectorAll('.dg-card[data-card=gold] .dg-diff')].map(b => [b.textContent, b.disabled])")
        check([d for _, d in r] == [False, True, True, True] and "스테이지 10 클리어" in r[1][0] and "스테이지 40 클리어" in r[3][0], "only 초급 open at start; locks show conditions", r)
        js("__gs.state().clearedStage = {10:true}; renderDungeon()")
        r1 = js("[...document.querySelectorAll('.dg-card[data-card=gold] .dg-diff')].map(b => b.disabled)")
        js("__gs.state().clearedStage = {10:true, 20:true}; renderDungeon()")
        r2 = js("[...document.querySelectorAll('.dg-card[data-card=gold] .dg-diff')].map(b => b.disabled)")
        check(r1 == [False, False, True, True] and r2 == [False, False, False, True], "중급 after stage 10, 고급 after 20, 최상급 stays locked", (r1, r2))
        check(js("canEnterDungeon('gold','master',false)") == "아직 잠긴 난이도입니다", "locked difficulty cannot be entered")

        # win easy gold
        w0 = js(W)
        pg.click(".dg-card[data-card=gold] .dg-go")
        check(js("S.dungeon.tickets.gold") == 1 and js("document.getElementById('dungeon-overlay').hidden && S.tab === 'battle'")
              and pg.locator("#field-wrap").is_visible(), "challenge spends a ticket and switches to the field")
        wait_boss()
        r = js("(() => { const b = battle.mobs.find(m => m.boss); return { hp: b.maxhp, expect: mobHp('kingslime', false, 'stage', 5, 20), timer: battle.bossTimer, camp: [S.stage, S.step, S.wave, S.farmBoss, S.pendingStage] }; })()")
        check(r["hp"] == r["expect"] and r["timer"] == 45 and r["camp"] == camp0, "easy boss HP = mobHp('kingslime',false,'stage',5,20), 45 s, campaign untouched", r)
        check(js("canEnterDungeon('stone','easy',false)") == "던전 전투 중입니다", "cannot start another dungeon during a dungeon fight")
        js("__gs.openDungeon()")
        r = js("({ busy: !!document.querySelector('.dg-busy'), go: [...document.querySelectorAll('.dg-go')].every(b => b.disabled) })")
        check(r == {"busy": True, "go": True}, "dungeon screen shows busy state and disables 도전 mid-fight", r)
        js("__gs.closeDungeon(true)")
        js("(() => { const s=__gs.state(); s.farmBoss=true; tryBoss(); })()")
        check(js("__gs.state().step") == 6, "campaign boss challenge is inert during a dungeon")
        js("__gs.state().farmBoss=false")
        js("__gs.winDungeon()")
        wait_done()
        r = js("({ gold: __gs.state().gold, cleared: S.dungeon.cleared.gold, res: document.getElementById('dungeon-result').open, camp: [S.stage, S.step, S.wave, S.farmBoss, S.pendingStage] })")
        check(r["gold"] - w0["gold"] == 8000 and r["cleared"] == ["easy"] and r["res"] and r["camp"] == camp0, "win pays gold 8,000, records clear, campaign restored", r)
        js("document.getElementById('dungeon-result').close()")

        # timeout: no reward, ticket kept spent
        w0 = js(W)
        js("startDungeon('stone','easy')")
        wait_boss()
        js("battle.bossTicking = true; battle.bossTimer = 0.01; battle.mobs.forEach(m => m.arrived = true)")
        wait_done()
        r = js("({ stone: __gs.state().stone, t: S.dungeon.tickets.stone, cleared: S.dungeon.cleared.stone, title: document.getElementById('dungeon-result-title').textContent })")
        check(r["stone"] == w0["stone"] and r["t"] == 1 and r["cleared"] == [] and r["title"] == "던전 실패", "time out: defeat, no reward, ticket not refunded", r)
        js("document.getElementById('dungeon-result').close()")

        # sweep
        check(js("sweepDungeon('stone','easy')") is None, "uncleared difficulty cannot be swept")
        w0 = js(W)
        r = js("sweepDungeon('gold','easy')")
        check(r == {"gold": 8000} and js(W)["gold"] - w0["gold"] == 8000 and js("S.dungeon.tickets.gold") == 0, "sweep pays the same reward and uses a ticket", r)
        js("document.getElementById('dungeon-result').close()")
        check(js("sweepDungeon('gold','easy')") is None and js("canEnterDungeon('gold','easy',false)") == "오늘 입장권을 모두 썼습니다", "no tickets: sweep and challenge blocked")

        # give up asks twice
        js("startDungeon('shard','easy')")
        wait_boss()
        pg.click("#dungeon-giveup")
        armed = js("({ text: document.getElementById('dungeon-giveup').textContent, still: !!battle.dungeon })")
        pg.click("#dungeon-giveup")
        wait_done()
        check(armed == {"text": "한 번 더 누르면 포기", "still": True} and js("S.dungeon.tickets.shard") == 1, "give up needs a second tap and keeps the ticket spent", armed)
        js("document.getElementById('dungeon-result').close()")
        check(js(CAMP) == camp0, "campaign stage/step/wave unchanged after all dungeon runs", js(CAMP))

        # shard rewards
        r = js("""(() => { const out = { rares:new Set(), roro:0, n:new Set() }; for (let i=0;i<300;i++) { const x = rollDungeonReward('shard', diffDef('easy')); for (const s of x.shards) { out.rares.add(s.rare); out.n.add(s.n); if (s.id==='roro') out.roro++; } }
          return { rares:[...out.rares], n:[...out.n], roro:out.roro }; })()""")
        check(r == {"rares": [1], "n": [2], "roro": 0}, "easy shard dungeon gives 2 common shards, never Roro", r)
        rate = js("(() => { let k=0; const N=20000; for (let i=0;i<N;i++) if (rollDungeonReward('shard', diffDef('master')).shards.some(s=>s.rare===4)) k++; return k/N; })()")
        check(0.09 < rate < 0.11, "master legend shard ~10%", rate)
        r = js("""(() => { const s=__gs.state(); delete s.owned.chani; s.party = s.party.filter(x=>x!=='chani'); s.shardBank = {};
          grantDungeonReward({ shards:[{ id:'chani', n:2, rare:1 }] }); const banked = { owned: !!s.owned.chani, bank: s.shardBank.chani };
          __gs.pullForced(['chani']); document.getElementById('gacha-result').close();
          return { banked, joined: s.owned.chani, bankAfter: s.shardBank.chani }; })()""")
        check(r == {"banked": {"owned": False, "bank": 2}, "joined": {"star": 1, "shards": 2}, "bankAfter": None}, "unowned companion's shards are banked, not joined; they move in on join", r)

        # Seoul-midnight refill and rollback
        pg.clock.set_fixed_time(seoul("2026-11-24", "00:00"))
        r = js("(() => { ensureDungeon(); return { t: S.dungeon.tickets, cleared: S.dungeon.cleared.gold }; })()")
        check(r == {"t": {"gold": 2, "stone": 2, "shard": 2}, "cleared": ["easy"]}, "Seoul midnight refills 2 tickets each, clears kept", r)
        js("S.dungeon.tickets.gold = 0")
        pg.clock.set_fixed_time(seoul("2026-11-23", "20:00"))
        check(js("(() => { ensureDungeon(); return S.dungeon.tickets.gold; })()") == 0, "rolled-back clock does not refill tickets")

        # campaign boss challenge still works
        pg.clock.set_fixed_time(seoul("2026-11-24", "09:00"))
        js("(() => { const s=__gs.state(); s.farmBoss=true; s.step=9; tryBoss(); })()")
        check(js("__gs.state().step") == 10, "campaign boss challenge still works outside dungeons")
        check(not errs, "no page/console errors", errs)
        browser.close()

    print("---")
    print("all dungeon checks passed" if not fails else f"{len(fails)} failed: {fails}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
