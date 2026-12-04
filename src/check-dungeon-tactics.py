#!/usr/bin/env python3
"""#228 P1: the first tactical choice in the daily dungeon, on the device Vite build.

- After stage 5 opens the dungeon, the mission button and its dungeon button carry a cue until the first entry.
- The stone dungeon boss has the forest stage-boss shield (#221) and the card names it with a lineup hint;
  the gold dungeon stays plain.
- The result shows the clear time and what happened to the shield, and compares a changed lineup with the last run.
- The result leads to the next level, another try, a sweep or the dungeon list, as tickets allow.
"""
from __future__ import annotations

import sys

from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import game_url

fails: list[str] = []


def check(ok: bool, name: str, info: object = "") -> None:
    print(("PASS " if ok else "FAIL ") + name, info)
    if not ok:
        fails.append(name)


def main() -> int:
    url = game_url("device")
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path(), headless=True)
        pg = browser.new_page(viewport={"width": 390, "height": 844})
        errs: list[str] = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
        pg.clock.set_fixed_time("2026-12-03T12:00:00+09:00")
        pg.goto(url + "?test")
        pg.wait_for_function("window.__gs")
        pg.wait_for_timeout(300)
        js = pg.evaluate

        # Before stage 5 there is no cue; arriving there shows it on both buttons.
        # tabOpen() opens every tab once the guide is over, so keep the guide running for the 'before' state.
        tutor = js("S.tutorial")
        js("S.highest = {stage: 4, step: 20}; S.stage = 4; delete S.dungeon; S.tutorial = 6; renderUI()")
        check(pg.locator("#mission-badge").is_hidden() or js("boardClaimable('daily') || boardClaimable('weekly') || attendClaimable()"),
              "no dungeon cue before the dungeon opens")
        check(not js("dungeonCue()"), "dungeonCue() is false before stage 5")
        js(f"S.tutorial = {tutor}; S.highest = {{stage: 5, step: 0}}; S.stage = 5; S.step = 1; S.wave = 1; renderUI()")
        check(js("dungeonCue()") and pg.locator("#mission-badge").is_visible(), "stage 5: the mission button shows a dot")
        label = js("document.getElementById('btn-mission').getAttribute('aria-label')")
        claim = js("boardClaimable('daily') || boardClaimable('weekly') || attendClaimable()")
        check(label == ("미션, 받을 보상 있음" if claim else "미션, 일일 던전 열림"), "its label says why the dot is there", [label, claim])
        js("__gs.openMission()")
        check(pg.locator("#dungeon-new").is_visible(), "the dungeon button in the mission screen says NEW")
        check(js("S.dungeon === undefined"), "checking the cue does not create S.dungeon")
        pg.click("#btn-dungeon")

        # Card hints: stone shows the shield and the lineup it wants; gold shows none.
        check(js("document.querySelector('.dg-card[data-card=stone] .dg-hint')") is None, "stone levels 1-2 have no shield yet")
        check(js("dungeonShield('stone', 1) === null && dungeonShield('stone', 2) === null"), "dungeonShield: none below level 3")
        check(js("dungeonShield('stone', 4).name") == "가시 보호막", "stone level 4: thorn shield (guard or support)")
        js("S.dungeon.best.stone = 2; renderDungeon()")
        stone_hint = js("document.querySelector('.dg-card[data-card=stone] .dg-hint')?.textContent")
        check(stone_hint == "보스 보호막: 이끼 보호막 · 추천: 같은 속성 동료 2명", "stone level 3: moss shield with an element hint", stone_hint)
        check(js("document.querySelector('.dg-card[data-card=gold] .dg-hint')") is None, "gold dungeon has no shield")
        check(js("dungeonShield('shard', 'easy')") is None, "shard dungeon has no shield")
        check(js("document.scrollingElement.scrollWidth <= innerWidth"), "no sideways scroll on the dungeon screen")

        # First run: two 빛 companions answer the moss shield.
        js("""(() => { for (const id of ['danbi', 'iseul', 'tani']) if (!S.owned[id]) S.owned[id] = {lv: 1, shards: 0};
          S.party = ['roro', 'danbi', 'tani']; })()""")
        js("window.__events = []; window.track = (name, detail) => __events.push([name, detail])")
        pg.click(".dg-card[data-card=stone] .dg-go")
        check(js("S.dungeon.entered === true"), "entering records S.dungeon.entered")
        pg.wait_for_function("battle.dungeon && battle.mobs.some(m => m.boss && m.hp > 0 && m.arrived)", timeout=15000)
        r = js("(() => { const b = battle.mobs.find(m => m.boss); return {name: b.pattern?.name, shield: battle.dungeon.shield}; })()")
        check(r == {"name": "이끼 보호막", "shield": True}, "the stone boss carries the shield", r)
        js("""(() => { const b = battle.mobs.find(m => m.boss);
          hitMob(b, Math.ceil(b.hp * 0.6), false); })()""")
        check(js("!!battle.dungeon.shieldUp && !!activeBossBarrier(battle.mobs.find(m => m.boss))"), "half HP raises the shield")
        check("이끼 보호막" in (js("bossBarrierHint(battle.mobs.find(m => m.boss))") or ""), "the battle banner names the shield")
        js("counterBossBarrier('danbi', {mul: 1.5})")
        check(js("battle.dungeon.shieldBroken === true"), "a 빛 attack skill with two 빛 companions breaks it")
        js("(() => { const b = battle.mobs.find(m => m.boss); battle.bossTimer = battle.dungeon.time - 12.5; hitMob(b, b.hp + 1, false); })()")
        pg.wait_for_function("!battle.dungeon && document.getElementById('dungeon-result').open", timeout=15000)
        body = js("document.getElementById('dungeon-result-body').textContent")
        check("클리어 시간 12.5초" in body and "보호막 파괴" in body, "result: clear time and the broken shield", body)
        ev = js("__events.filter(e => e[0] === 'dungeon_result')")
        check(ev == [["dungeon_result", {"kind": "stone", "diff": 3, "won": True, "shield": True, "broken": True, "sec": 13, "gaveUp": False}]],
              "dungeon_result records the outcome, the shield and the rounded time", ev)
        check("지난 도전" not in body, "no comparison on the first run", body)
        acts = js("[...document.querySelectorAll('#dungeon-result-actions button')].map(b => [b.dataset.act, b.textContent])")
        check(acts == [["next", "4단계 도전"], ["retry", "다시 도전"], ["sweep", "소탕"], ["list", "던전 목록"]],
              "result offers the next level, another try, a sweep and the list", acts)
        box = js("(() => { const r = document.querySelector('#dungeon-result .box').getBoundingClientRect(); return [r.left, r.right]; })()")
        check(box[0] >= 0 and box[1] <= 390, "the result fits a 390 px phone", box)

        # Second run of the same level with one seat changed: the result compares it with the first.
        js("S.party = ['roro', 'danbi', 'iseul']")
        pg.click("#dungeon-result-actions [data-act=retry]")
        check(js("battle.dungeon?.kind === 'stone' && battle.dungeon.diff === 3 && S.dungeon.tickets.stone === 0"),
              "다시 도전 starts the same level and spends the last ticket")
        pg.wait_for_function("battle.dungeon && battle.mobs.some(m => m.boss && m.hp > 0 && m.arrived)", timeout=15000)
        js("""(() => { const b = battle.mobs.find(m => m.boss); battle.bossTimer = battle.dungeon.time - 9.0;
          hitMob(b, Math.ceil(b.hp * 0.6), false); counterBossBarrier('iseul', {mul: 1.5}); hitMob(b, b.hp + 1, false); })()""")
        pg.wait_for_function("!battle.dungeon && document.getElementById('dungeon-result').open", timeout=15000)
        body = js("document.getElementById('dungeon-result-body').textContent")
        seat = js("'편성 1자리 변경(−' + HEROES.tani.name + ' +' + HEROES.iseul.name + ')'")
        check(seat in body, "result names the changed seat", [seat, body])
        check("지난 도전보다 3.5초 빠름" in body, "result compares the time with the last run", body)
        acts = js("[...document.querySelectorAll('#dungeon-result-actions button')].map(b => b.dataset.act)")
        check(acts == ["list"], "no tickets left: only the dungeon list is offered", acts)
        pg.click("#dungeon-result-actions [data-act=list]")
        check(js("!document.getElementById('dungeon-overlay').hidden"), "던전 목록 opens the dungeon screen")
        js("__gs.closeDungeon(true)")

        # A failed run without breaking the shield repeats the hint; the gold dungeon result has no shield line.
        js("S.dungeon.tickets.stone = 1")
        js("startDungeon('stone', 4)")
        pg.wait_for_function("battle.dungeon && battle.mobs.some(m => m.boss && m.hp > 0 && m.arrived)", timeout=15000)
        js("(() => { const b = battle.mobs.find(m => m.boss); hitMob(b, Math.ceil(b.hp * 0.6), false); battle.bossTicking = true; battle.bossTimer = 0.01; })()")
        pg.wait_for_function("!battle.dungeon && document.getElementById('dungeon-result').open", timeout=15000)
        body = js("document.getElementById('dungeon-result-body').textContent")
        check("보호막을 깨지 못함" in body and "추천: 방어형이나 지원형 동료" in body, "failed run: the shield stayed up and the hint repeats", body)
        js("document.getElementById('dungeon-result').close()")
        js("startDungeon('gold', 1)")
        pg.wait_for_function("battle.dungeon && battle.mobs.some(m => m.boss && m.hp > 0)", timeout=15000)
        check(js("battle.mobs.find(m => m.boss).pattern") is None, "the gold boss has no shield")
        js("__gs.winDungeon()")
        pg.wait_for_function("!battle.dungeon && document.getElementById('dungeon-result').open", timeout=15000)
        body = js("document.getElementById('dungeon-result-body').textContent")
        check("보호막" not in body, "gold result has no shield line", body)

        ev = js("__events.filter(e => e[0] === 'dungeon_result').map(e => [e[1].kind, e[1].diff, e[1].won, e[1].broken, e[1].sec])")
        check(ev[-2:] == [["stone", 4, False, False, None], ["gold", 1, True, False, None]], "a loss and a plain win are recorded too", ev)

        # PR #268 review: a player who entered and lost keeps the cue off after tickets refill the next day.
        js("delete S.dungeon; S.highest = {stage: 5, step: 0}; renderUI()")
        check(js("dungeonCue()"), "fresh dungeon state: cue on")
        js("startDungeon('gold', 1)")
        pg.wait_for_function("battle.dungeon && battle.mobs.some(m => m.boss && m.hp > 0)", timeout=15000)
        js("battle.bossTicking = true; battle.bossTimer = 0.01; battle.mobs.forEach(m => m.arrived = true)")
        pg.wait_for_function("!battle.dungeon && document.getElementById('dungeon-result').open", timeout=15000)
        js("document.getElementById('dungeon-result').close()")
        pg.clock.set_fixed_time("2026-12-04T09:00:00+09:00")
        r = js("(() => { const d = ensureDungeon(); renderUI(); return {tickets: d.tickets.gold, best: d.best.gold, cue: dungeonCue()}; })()")
        check(r == {"tickets": 2, "best": 0, "cue": False}, "lost, next day, tickets full: the cue stays off", r)
        js("S.dungeon.entered = undefined")
        check(js("dungeonCue()"), "a save from before the flag falls back to the old guess")

        check(not errs, "no page/console errors", errs)
        browser.close()

    print("---")
    print("all dungeon tactics checks passed" if not fails else f"{len(fails)} failed: {fails}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
