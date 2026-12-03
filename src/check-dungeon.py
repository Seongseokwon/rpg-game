#!/usr/bin/env python3
"""Acceptance checks for daily boss dungeons (issue #16) on the device Vite build:
tickets and Seoul-midnight refill, gold/stone levels 1-100 and shard tiers, old-save level migration, boss HP formula, win/timeout/give-up, sweep,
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
        # Three daily dungeons with tickets, then the two strategy cards (tower, guardian trials; #236) with none.
        check(r == {"open": True, "cards": 5, "tickets": ["입장권 2/2"] * 3}, "dungeon screen: 3 daily cards with 2 tickets each, then 2 strategy cards", r)

        # gold/stone: levels; only level 1 open at start
        r = js("(() => { const c = document.querySelector('.dg-card[data-card=gold]'); return { lv: c.querySelector('.dg-lv').textContent, steps: [...c.querySelectorAll('.dg-step')].map(b => b.disabled), tiers: c.querySelectorAll('.dg-diff').length }; })()")
        check(r == {"lv": "1단계첫 도전", "steps": [True, True, True, True], "tiers": 0}, "gold dungeon starts at level 1 with no other level open", r)
        check(js("canEnterDungeon('gold',2,false)") == "아직 잠긴 난이도입니다" and js("canEnterDungeon('gold',101,false)") == "아직 잠긴 난이도입니다", "an unopened level cannot be entered")
        r = js("[1, 8, 25, 100].map(n => { const d = dungeonDef('gold', n); return [d.ref, d.time, dungeonLevelReward('gold', n), dungeonLevelReward('stone', n)]; })")
        check(r == [[1, 45, 8000, 40], [5, 45, 13100, 54], [15, 45, 25500, 88], [60, 60, 80000, 240]], "level n fights the stage 0.6n boss; rewards rise from 8,000 to 80,000 gold", r)
        # shard: tiers by campaign stage, as before
        r = js("[...document.querySelectorAll('.dg-card[data-card=shard] .dg-diff')].map(b => [b.textContent, b.disabled])")
        check([d for _, d in r] == [False, True, True, True] and "스테이지 10 클리어" in r[1][0] and "스테이지 40 클리어" in r[3][0], "shard: only 초급 open at start; locks show conditions", r)
        js("__gs.state().clearedStage = {10:true}; renderDungeon()")
        r1 = js("[...document.querySelectorAll('.dg-card[data-card=shard] .dg-diff')].map(b => b.disabled)")
        js("__gs.state().clearedStage = {10:true, 20:true}; renderDungeon()")
        r2 = js("[...document.querySelectorAll('.dg-card[data-card=shard] .dg-diff')].map(b => b.disabled)")
        check(r1 == [False, False, True, True] and r2 == [False, False, False, True], "shard 중급 after stage 10, 고급 after 20, 최상급 stays locked", (r1, r2))
        check(js("canEnterDungeon('shard','master',false)") == "아직 잠긴 난이도입니다", "locked tier cannot be entered")

        # win easy gold
        w0 = js(W)
        pg.click(".dg-card[data-card=gold] .dg-go")
        check(js("S.dungeon.tickets.gold") == 1 and js("document.getElementById('dungeon-overlay').hidden && S.tab === 'battle'")
              and pg.locator("#field-wrap").is_visible(), "challenge spends a ticket and switches to the field")
        wait_boss()
        r = js("(() => { const b = battle.mobs.find(m => m.boss); return { hp: b.maxhp, expect: mobHp('kingslime', false, 'stage', 1, 20), timer: battle.bossTimer, camp: [S.stage, S.step, S.wave, S.farmBoss, S.pendingStage] }; })()")
        check(r["hp"] == r["expect"] and r["timer"] == 45 and r["camp"] == camp0, "level 1 boss HP = mobHp('kingslime',false,'stage',1,20), 45 s, campaign untouched", r)
        check(js("canEnterDungeon('stone',1,false)") == "던전 전투 중입니다", "cannot start another dungeon during a dungeon fight")
        js("__gs.openDungeon()")
        r = js("({ busy: !!document.querySelector('.dg-busy'), go: [...document.querySelectorAll('.dg-go')].every(b => b.disabled) })")
        check(r == {"busy": True, "go": True}, "dungeon screen shows busy state and disables 도전 mid-fight", r)
        js("__gs.closeDungeon(true)")
        js("(() => { const s=__gs.state(); s.farmBoss=true; tryBoss(); })()")
        check(js("__gs.state().step") == 6, "campaign boss challenge is inert during a dungeon")
        js("__gs.state().farmBoss=false")
        js("__gs.winDungeon()")
        wait_done()
        r = js("({ gold: __gs.state().gold, best: S.dungeon.best.gold, res: document.getElementById('dungeon-result').open, body: document.getElementById('dungeon-result-body').textContent, camp: [S.stage, S.step, S.wave, S.farmBoss, S.pendingStage] })")
        check(8000 <= r["gold"] - w0["gold"] < 9000 and r["best"] == 1 and r["res"] and "다음 2단계가 열렸습니다" in r["body"] and r["camp"] == camp0, "win pays gold 8,000, opens level 2, campaign restored", r)
        js("document.getElementById('dungeon-result').close()")
        js("__gs.openDungeon()")
        r = js("(() => { const c = document.querySelector('.dg-card[data-card=gold]'); return { lv: c.querySelector('.dg-lv').textContent, steps: [...c.querySelectorAll('.dg-step')].map(b => b.disabled) }; })()")
        pg.click(".dg-card[data-card=gold] .dg-step[data-step='-1']")
        lv1 = js("document.querySelector('.dg-card[data-card=gold] .dg-lv b').textContent")
        check(r == {"lv": "2단계최고 1단계 클리어", "steps": [True, False, True, True]} and lv1 == "1단계", "after the clear the card picks level 2 and can step back to 1", (r, lv1))
        js("__gs.closeDungeon(true)")

        # timeout: no reward, ticket kept spent
        w0 = js(W)
        js("startDungeon('stone',1)")
        wait_boss()
        js("battle.bossTicking = true; battle.bossTimer = 0.01; battle.mobs.forEach(m => m.arrived = true)")
        wait_done()
        r = js("({ stone: __gs.state().stone, t: S.dungeon.tickets.stone, best: S.dungeon.best.stone, title: document.getElementById('dungeon-result-title').textContent })")
        check(r["stone"] == w0["stone"] and r["t"] == 1 and r["best"] == 0 and r["title"] == "던전 실패", "time out: defeat, no reward, ticket not refunded", r)
        js("document.getElementById('dungeon-result').close()")

        # sweep
        check(js("sweepDungeon('stone',1)") is None, "uncleared level cannot be swept")
        w0 = js(W)
        r = js("sweepDungeon('gold',1)")
        check(r == {"gold": 8000} and js(W)["gold"] - w0["gold"] == 8000 and js("S.dungeon.tickets.gold") == 0, "sweep pays the same reward and uses a ticket", r)
        js("document.getElementById('dungeon-result').close()")
        check(js("sweepDungeon('gold',1)") is None and js("canEnterDungeon('gold',1,false)") == "오늘 입장권을 모두 썼습니다", "no tickets: sweep and challenge blocked")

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
        r = js("rollDungeonReward('shard', diffDef('master')).shards.map(s => [s.rare, s.n])")
        check(r == [[3, 3], [4, 2]], "master shard dungeon gives 3 hero and 2 legend shards (GS-026)", r)
        r = js("""(() => { const s=__gs.state(); delete s.owned.chani; s.party = s.party.filter(x=>x!=='chani'); s.shardBank = {};
          grantDungeonReward({ shards:[{ id:'chani', n:2, rare:1 }] }); const banked = { owned: !!s.owned.chani, bank: s.shardBank.chani };
          __gs.pullForced(['chani']); document.getElementById('gacha-result').close();
          return { banked, joined: s.owned.chani, bankAfter: s.shardBank.chani }; })()""")
        check(r == {"banked": {"owned": False, "bank": 2}, "joined": {"star": 1, "shards": 2}, "bankAfter": None}, "unowned companion's shards are banked, not joined; they move in on join", r)

        # Seoul-midnight refill and rollback
        pg.clock.set_fixed_time(seoul("2026-11-24", "00:00"))
        r = js("(() => { ensureDungeon(); return { t: S.dungeon.tickets, best: S.dungeon.best.gold }; })()")
        check(r == {"t": {"gold": 2, "stone": 2, "shard": 2}, "best": 1}, "Seoul midnight refills 2 tickets each, clears kept", r)
        js("S.dungeon.tickets.gold = 0")
        pg.clock.set_fixed_time(seoul("2026-11-23", "20:00"))
        check(js("(() => { ensureDungeon(); return S.dungeon.tickets.gold; })()") == 0, "rolled-back clock does not refill tickets")

        # saves from before the levels: old tier clears become levels, the old list stays
        r = js("""(() => { const keep = S.dungeon; S.dungeon = { dayKey: keep.dayKey, tickets: keep.tickets, cleared: { gold:['easy','master'], stone:['normal'], shard:['hard'] } };
          ensureDungeon(); const out = { best: S.dungeon.best, cleared: S.dungeon.cleared }; S.dungeon = keep; return out; })()""")
        check(r == {"best": {"gold": 75, "stone": 25}, "cleared": {"gold": ["easy", "master"], "stone": ["normal"], "shard": ["hard"]}},
              "old save: 초급/중급/고급/최상급 clears map to levels 8/25/42/75 (same boss stage), old lists kept", r)

        # campaign boss challenge still works
        pg.clock.set_fixed_time(seoul("2026-11-24", "09:00"))
        js("(() => { const s=__gs.state(); s.farmBoss=true; s.step=stageMidBossStep(s.stage)-1; tryBoss(); })()")
        check(js("__gs.state().step === stageMidBossStep(S.stage)"), "campaign boss challenge still works outside dungeons")

        # One extra shard ticket per Seoul day, for max-enhanced weapons and after the free tickets.
        js("""(() => {
          S.gear.weapon.lv = SHARD_TICKET_WEAPON_LV - 1;
          S.stone = SHARD_TICKET_PRICE - 1;
          S.clearedStage[40] = true;
          ensureDungeon().cleared.shard.push('master');
          dungeonSel.shard = 'master';
          __gs.openDungeon();
        })()""")
        buy = pg.locator("[data-buy-shard-ticket]")
        why = pg.locator(".dg-extra .dg-desc")
        check(buy.is_disabled() and "무기를 +25" in why.inner_text(), "extra shard ticket requires weapon +25")
        js("S.gear.weapon.lv = SHARD_TICKET_WEAPON_LV; renderDungeon()")
        check(buy.is_disabled() and "무료 입장권" in why.inner_text(), "extra shard ticket waits for free tickets")
        js("""(() => {
          for (let i = 0; i < DUNGEON_TICKETS; i++) {
            sweepDungeon('shard', 'master');
            document.getElementById('dungeon-result').close();
          }
        })()""")
        check(buy.is_disabled() and "샘빛돌이 부족" in why.inner_text(), "extra shard ticket requires enough stones")
        js("S.stone = 2 * SHARD_TICKET_PRICE; renderDungeon()")
        check(buy.is_enabled() and "8,000" in buy.inner_text(), "shard dungeon offers one extra ticket for 8,000 stones")
        before = js("({ gold: S.gold, star: S.star })")
        buy.click()
        r = js("""(() => {
          const saved = JSON.parse(localStorage.getItem(SAVE_KEY));
          return { stone: saved.stone, ticket: saved.dungeon.tickets.shard, day: saved.dungeon.shardTicketDay };
        })()""")
        check(r == {"stone": 8000, "ticket": 1, "day": "2026-11-24"}, "charge, ticket, and date persist in one save", r)
        extra = js("""(() => {
          const r = sweepDungeon('shard', 'master');
          document.getElementById('dungeon-result').close();
          return { rewards: r.shards.map(s => [s.rare, s.n]), gold: S.gold, star: S.star, stone: S.stone };
        })()""")
        check(extra == {**before, "rewards": [[3, 3], [4, 2]], "stone": 8000}, "paid ticket sweeps normally and pays shards only", extra)
        check(buy.is_disabled() and not js("buyShardTicket()"), "no second purchase after spending the paid ticket")

        pg.reload()
        pg.wait_for_function("window.__gs")
        check(js("ensureDungeon().tickets.shard") == 0 and not js("buyShardTicket()"), "same-day cap survives reload")
        pg.clock.set_fixed_time(seoul("2026-11-25", "00:00"))
        check(js("ensureDungeon().tickets.shard") == 2 and not js("buyShardTicket()"), "next Seoul day refills free tickets before another purchase")
        js("S.dungeon.tickets.shard = 0")
        check(js("buyShardTicket()"), "next Seoul day allows an extra ticket after free tickets")
        js("S.dungeon.tickets.shard = 0")
        pg.clock.set_fixed_time(seoul("2026-11-24", "20:00"))
        check(not js("buyShardTicket()"), "clock rollback does not allow a second extra ticket")

        check(not errs, "no page/console errors", errs)
        browser.close()

    print("---")
    print("all dungeon checks passed" if not fails else f"{len(fails)} failed: {fails}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
