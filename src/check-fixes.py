#!/usr/bin/env python3
"""Regression checks on the device Vite build for:
corrupt saves are backed up (not overwritten), no dev wealth without ?test,
skill level raises skill damage and caps at 10, broken gear grants no stats, uncaught errors stop saving only when the state is broken (#103, #241).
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
SAVE_KEY = "goddess-spring-v03"
CHROME = chrome_path()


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

        def page(query: str = "", init: str | None = None):
            ctx = browser.new_context(viewport={"width": 390, "height": 844})
            if init:
                ctx.add_init_script(init)
            pg = ctx.new_page()
            errs: list[str] = []
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.goto(url + query)
            # The debug API exists before initial art finishes loading and game startup sets up the HUD.
            pg.wait_for_function("window.__gs && typeof window.__haltGameSaves === 'function'")
            return pg, errs

        # fresh game without ?test starts poor
        pg, errs = page()
        check(pg.evaluate("__gs.state().gold") == 0, "no dev wealth without ?test", pg.evaluate("__gs.state().gold"))
        # #67: test tools (re-seeding mail paid real currency) exist only in ?test pages
        tools = ['#btn-test-wealth', '#btn-reset-party', '#btn-reseed-mail']
        pg.locator('#btn-settings').click()
        check(all(pg.locator(tool).is_hidden() for tool in tools), "test tools hidden without ?test")
        mails = pg.evaluate("__gs.reseedMail(); __gs.state().mail.items.filter(m => !m.claimed).length")
        pg.evaluate("__gs.claimAllMail(); __gs.reseedMail()")
        check(pg.evaluate("__gs.state().mail.items.filter(m => !m.claimed).length") == 0 and mails == pg.evaluate("MAIL_SEED.length"), "mail cannot be re-seeded without ?test", mails)
        pg.context.close()
        pg, errs = page("?test")
        pg.locator('#btn-settings').click()
        check(all(pg.locator(tool).is_visible() for tool in tools), "test tools shown with ?test")
        pg.context.close()

        # corrupt save is backed up and survives autosave
        bad = '{"gold":123456,"level":50,BROKEN'
        pg, errs = page(init=f"if(!sessionStorage.s){{localStorage.setItem('{SAVE_KEY}', {bad!r}); sessionStorage.s=1;}}")
        pg.wait_for_timeout(5600)
        backups = pg.evaluate(f"Object.keys(localStorage).filter(k => k.startsWith('{SAVE_KEY}-corrupt-')).map(k => localStorage.getItem(k))")
        check(backups == [bad], "corrupt save kept in a backup key", backups)
        check(pg.evaluate("document.getElementById('toast').textContent").startswith("저장 데이터를 읽지 못해"), "corrupt save toast shown")
        check(not errs, "no page errors on corrupt save", errs)
        pg.context.close()

        # only the newest 3 corrupt backups are kept (GS-010)
        old = "".join(f"localStorage.setItem('{SAVE_KEY}-corrupt-{t}', 'old{t}');" for t in (1, 2, 3, 10))
        pg, errs = page(init=f"if(!sessionStorage.s){{{old} localStorage.setItem('{SAVE_KEY}', {bad!r}); sessionStorage.s=1;}}")
        pg.wait_for_timeout(1500)
        backups = pg.evaluate(f"Object.keys(localStorage).filter(k => k.startsWith('{SAVE_KEY}-corrupt-')).map(k => localStorage.getItem(k)).sort()")
        check(backups == sorted([bad, "old10", "old3"]), "corrupt backups capped at newest 3", backups)
        check(not errs, "no page errors on backup prune", errs)
        pg.context.close()

        pg, errs = page("?test")
        # skill level raises damage multiplier and caps at 10
        r = pg.evaluate("""() => {
          const s = __gs.state(); s.skillLv = {};
          const m1 = __gs.skillMul('roro');
          s.skillLv['roro-sig'] = 10;
          const m10 = __gs.skillMul('roro');
          s.skillLv = {};
          return { m1, m10 };
        }""")
        check(abs(r["m10"] / r["m1"] - 1.9) < 1e-9, "skill Lv10 = +90% skill damage", r)
        pg.evaluate("__gs.tab('skill'); __gs.openSkill('roro-sig')")
        pg.wait_for_timeout(200)
        for _ in range(15):
            if not pg.evaluate("""() => { const b = document.getElementById('sheet-up'); if (b.disabled) return false; b.click(); return true; }"""):
                break
        check(pg.evaluate("__gs.state().skillLv['roro-sig']") == 10, "skill level stops at 10", pg.evaluate("__gs.state().skillLv['roro-sig']"))
        gold0 = pg.evaluate("__gs.state().gold")
        pg.evaluate("__gs.state().job = 2; __gs.openSkill('roro-ult')")
        pg.wait_for_timeout(200)
        check(pg.evaluate("document.getElementById('sheet-up').disabled"), "uncast ultimate cannot be levelled")
        check(pg.evaluate("__gs.state().gold") == gold0, "no gold spent on uncast skill")

        # broken gear gives no stat
        r = pg.evaluate("""() => { const s = __gs.state(); s.gear.weapon.lv = 22;
          const ok = __gs.heroStats('roro').atk; s.gear.weapon.broken = true;
          const br = __gs.heroStats('roro').atk; s.gear.weapon.lv = 0; const base = __gs.heroStats('roro').atk;
          s.gear.weapon.broken = false; return { ok, br, base }; }""")
        check(r["br"] < r["ok"] and abs(r["br"] - r["base"]) < 1e-9, "broken weapon grants no attack", r)

        # #6 enhance pane for broken gear hides chance and cost
        r = pg.evaluate("""() => { const s = __gs.state(); s.selSlot = 'weapon'; s.gear.weapon.lv = 11; s.gear.weapon.broken = true;
          __gs.tab('enhance'); const t = id => document.getElementById(id).textContent;
          const out = { title: t('enh-title'), chance: t('enh-chance'), cost: t('enh-cost') };
          s.gear.weapon.broken = false; s.gear.weapon.lv = 0; __gs.tab('battle'); return out; }""")
        check("파손" in r["title"] and "성공 확률" not in r["chance"] and "골드" not in r["cost"], "#6 broken gear pane shows no chance/cost", r)

        # #7 Korean particles follow the final consonant
        r = pg.evaluate("[josa('미리','이','가'), josa('노을','이','가'), josa('갑옷','을','를'), josa('투구','을','를')]")
        check(r == ["미리가", "노을이", "갑옷을", "투구를"], "#7 josa picks 이/가 and 을/를", r)
        pg.evaluate("__gs.pullForced(['miri'])")
        summary = pg.evaluate("document.getElementById('gacha-summary').textContent")
        check("미리가 새로 합류" in summary, "#7 gacha summary particle", summary)

        # #8 full party health list is visible above the nav without scrolling (390x844)
        pg.evaluate("__gs.grant('tani',1,0); __gs.grant('haneul',1,0); __gs.tab('battle')")
        pg.wait_for_timeout(300)
        r = pg.evaluate("""() => { const m = document.getElementById('game-main'); m.scrollTop = 0;
          const l = document.getElementById('battle-party-list').getBoundingClientRect();
          return { rows: document.querySelectorAll('#battle-party-list li').length, listBottom: l.bottom,
                   mainBottom: m.getBoundingClientRect().bottom, navTop: document.getElementById('nav').getBoundingClientRect().top }; }""")
        check(r["rows"] == 4 and r["listBottom"] <= min(r["mainBottom"], r["navTop"]), "#8 4-member party health visible above nav", r)
        check(not errs, "no page errors", errs)
        pg.context.close()

        # phase-1: back-row melee wave reaches the front enemy column (ENGAGE_X = 318)
        pg, errs = page("?test")
        # roadmap stage 1: slots follow role - melee/defense in front, ranged/support in the back row
        pg.evaluate("__gs.state().party = ['roro']; __gs.grant('tani',1,0)")
        xs = pg.evaluate("Object.fromEntries(__gs.layout().map(u => [u.id, u.x]))")
        check(xs.get("tani") == 200, "first melee companion takes the front slot", xs)
        pg.evaluate("__gs.state().party = ['roro']; __gs.grant('iseul',1,0); __gs.grant('danbi',1,0); __gs.grant('tani',1,0)")
        xs = pg.evaluate("Object.fromEntries(__gs.layout().map(u => [u.id, u.x]))")
        check(xs.get("tani") == 200 and xs.get("iseul") in (88, 122) and xs.get("danbi") in (88, 122),
              "ranged and support stand in the back row behind a melee", xs)
        # all-melee party: the overflow melee stands at back-left (x=88) and its wave must still land
        pg.evaluate("__gs.state().party = ['roro']; __gs.grant('tani',1,0); __gs.grant('toto',1,0); __gs.grant('byeorak',1,0)")
        lay = pg.evaluate("__gs.layout().map(u => [u.id, u.x])")
        back_x = min(x for _, x in lay)
        ends = []
        for _ in range(60):
            ends += [w["end"] for w in pg.evaluate("__gs.waves()") if abs(w["from"] - (back_x + 22)) < 1]
            pg.wait_for_timeout(250)
        check(back_x == 88 and ends and min(ends) >= 318, "back-row melee wave reaches enemies", {"layout": lay, "ends": sorted(set(round(e) for e in ends))[:5]})

        # Roro alone (range 365) vs a lone back-row monster parked at x=384: it must walk into reach, not stall the wave
        r = pg.evaluate("""async () => { const s = __gs.state(); s.party = ['roro']; resetPartyCombat(); spawnWave();
          const m = battle.mobs[0]; battle.mobs = [m]; m.hp = m.maxhp = 1e12; m.homeX = 384; m.x = 384; m.arrived = true;
          await new Promise(res => setTimeout(res, 2500));
          return { x: Math.round(m.x), hit: m.hp < m.maxhp, reach: atkRangeOf('roro') }; }""")
        check(r["x"] <= r["reach"] and r["hit"], "lone back-row monster walks into Roro's reach and gets hit", r)

        # phase-1: job and branch effects reach combat stats
        r = pg.evaluate("""() => { const s = __gs.state(); const j0 = s.job, b0 = s.branch;
          s.job = 0; s.branch = null; const sk0 = __gs.heroStats('roro').sk, def0 = __gs.heroStats('roro').def;
          s.job = 1; const sk1 = __gs.heroStats('roro').sk;
          s.job = 2; s.branch = 'guard'; const defG = __gs.heroStats('roro').def;
          s.job = j0; s.branch = b0; return { sk0, sk1, def0, defG }; }""")
        check(abs(r["sk1"] - r["sk0"] - 0.15) < 1e-9 and abs(r["defG"] / r["def0"] - 1.2) < 1e-9, "job 1 +15% skill, guard +20% def", r)
        check(not errs, "no page errors (phase-1)", errs)

        # phase-2: stages 21-40 open, 40 is the wall; atk training flattens past 150
        r = pg.evaluate("""() => { const s = __gs.state(); const at = (st) => { __gs.go(st, stageStepCount(st)); advanceStep(); return [s.stage, s.step]; };
          return { from20: at(20), from40: at(40), c150: trainCost('atk', 150), c200: trainCost('atk', 200) }; }""")
        check(r["from20"] == [21, 1] and r["from40"] == [40, 19], "stage 20 advances to 21, stage 40 holds", r)
        check(r["c150"] == 2044827 and r["c200"] == 3362988, "atk training cost flattens after 150", r)

        # The first five stages each load a location, and the new encounters use the regular campaign lifecycle.
        pg, errs = page("?test")
        pg.wait_for_function("imgs.bg && battle.mobs.length > 0")
        pg.evaluate("""() => Promise.all([
          'forest-bridge', 'forest-mushrooms', 'forest-stones', 'forest-gate',
          'forest-acorn-imp', 'forest-creek-beetle', 'forest-leaf-spirit',
          'forest-boss-stump', 'forest-boss-thorn', 'forest-deep', 'forest-roots',
          'forest-clearing', 'forest-slime-elite', 'forest-mushroom-elite', 'forest-wolf-elite',
          'forest-boss-slime', 'forest-boss-mushroom', 'forest-boss-wolf', 'bgMine',
          'mine-bat', 'mine-goblin', 'mine-golem', 'mine-goblin-elite', 'mine-golem-elite',
          'mine-boss-golem', 'mine-king',
          'forest-king-sanctuary', 'forest-king-ground',
        ].map(key => loadArt(key)))""")
        forest = pg.evaluate("""() => {
          const waves = (stage, step, wave) => {
            __gs.go(stage, step, wave);
            spawnWave();
            return battle.mobs.map(m => m.type);
          };
          const opening = [1, 2, 3].map(wave => waves(1, 1, wave));
          const lineups = [2, 3, 4, 5].map(stage => waves(stage, 1, 1));
          const backgrounds = [1, 2, 3, 4, 5].map(stage => {
            __gs.go(stage, 1);
            return [currentBgImg()?.src, document.getElementById('st-region').textContent];
          });
          const bosses = [2, 4].map(stage => {
            waves(stage, stageMidBossStep(stage), 3);
            renderUI();
            const mob = battle.mobs.find(m => m.boss);
            return {
              type: mob.type, label: document.getElementById('boss-name').textContent, kind: mob.kind,
              loaded: !!imgs[mob.type], hp: mob.maxhp, expectedHp: bossHpAt(stage, stageMidBossStep(stage)), time: battle.bossTimer,
            };
          });
          waves(2, stageStepCount(2), 3);
          const stageBossType = battle.mobs.find(m => m.boss)?.type;
          __gs.go(1, stageStepCount(1));
          advanceStep();
          tickStageClear(STAGE_CLEAR_DARK);
          return {
            opening, lineups, backgrounds, bosses, stageBossType,
            loaded: ['forest-acorn-imp', 'forest-creek-beetle', 'forest-leaf-spirit'].every(type => !!imgs[type]),
            next: [S.stage, S.step, currentBgImg() === imgs['forest-bridge']],
          };
        }""")
        check(forest["opening"][0] == ["slime", "slime"] and "mushroom" in forest["opening"][1]
              and "forest-acorn-imp" in forest["opening"][2],
              "stage 1 introduces mushrooms and the acorn imp in successive waves", forest["opening"])
        check(forest["loaded"] and "forest-creek-beetle" in forest["lineups"][0]
              and "forest-leaf-spirit" in forest["lineups"][1],
              "all three new monsters load and appear in the opening stages", forest["lineups"])
        bg_urls = [img for img, _ in forest["backgrounds"]]
        check(all(bg_urls) and len(set(bg_urls)) == 5
              and len(set(name for _, name in forest["backgrounds"])) == 5
              and forest["next"] == [2, 1, True],
              "stages 1–5 show distinct backgrounds and locations, including after a stage clear")
        check([(b["type"], b["label"]) for b in forest["bosses"]]
              == [("forest-boss-stump", "이끼 그루터기"), ("forest-boss-thorn", "가시 파수꾼")]
              and all(b["loaded"] and b["kind"] == "mini" and b["hp"] == b["expectedHp"] and b["time"] == 30
                      for b in forest["bosses"]) and forest["stageBossType"] == "slime",
              "new minibosses appear with existing HP and timers and leave the stage boss alone", forest["bosses"])
        check(not errs, "no page errors in the early forest", errs)

        late_forest = pg.evaluate("""() => {
          const backgrounds = [
            [6, 'forest-deep'], [10, 'forest-deep'], [11, 'forest-roots'],
            [17, 'forest-roots'], [18, 'forest-clearing'], [20, 'forest-clearing'], [21, 'bgMine'],
          ].map(([stage, key]) => {
            __gs.go(stage, 1);
            return !!imgs[key] && currentBgImg() === imgs[key];
          });
          __gs.go(10, stageStepCount(10));
          battle.bgx = 300;
          advanceStep();
          renderUI();
          const overlay = document.getElementById('stage-clear');
          const heading = document.getElementById('st-name');
          const label = document.getElementById('stage-clear-label');
          const clear = [S.stage, heading.textContent, currentBgImg() === imgs['forest-deep'], !overlay.hidden && !label.hidden];
          updateBattle(STAGE_CLEAR_DARK);
          const dark = [currentBgImg() === imgs['forest-roots'], heading.textContent, label.hidden, overlay.style.getPropertyValue('--stage-dark')];
          updateBattle(STAGE_CLEAR_END);
          const transition = [S.stage, battle.bgx, document.getElementById('st-region').textContent, overlay.hidden, battle.mobs.length];
          const bosses = [[7, 5], [8, 5], [15, 8], [20, 8], [20, 15], [21, 10]].map(([stage, step]) => {
            __gs.go(stage, step, 3);
            spawnWave();
            renderUI();
            const boss = battle.mobs.find(m => m.boss);
            return [boss.type, mobArtKey(boss), boss.maxhp === bossHpAt(stage, step)];
          });
          __gs.go(18, 1);
          const elites = ['slime', 'mushroom', 'wolf'].map(type => mobArtKey({type, elite: true}));
          const missingKey = 'forest-slime-elite';
          const original = imgs[missingKey];
          delete imgs[missingKey];
          const fallback = mobArtKey({type: 'slime', elite: true});
          imgs[missingKey] = original;
          battle.dungeon = {};
          const dungeon = [currentBgImg() === imgs.bg, mobArtKey({type: 'kingslime', boss: true})];
          battle.dungeon = null;
          return {backgrounds, clear, dark, transition, bosses, elites, fallback, dungeon};
        }""")
        check(all(late_forest["backgrounds"]) and late_forest["transition"] == [11, 0, "뿌리 숲길", True, 0],
              "late forest backgrounds switch at the campaign boundaries", late_forest["transition"])
        check(late_forest["clear"] == [11, "10스테이지", True, True]
              and late_forest["dark"] == [True, "11스테이지", True, "1"],
              "CLEAR keeps the previous background and switches the stage under a fully dark overlay", late_forest)
        check(late_forest["bosses"] == [
            ["slime", "forest-boss-slime", True], ["mushroom", "forest-boss-mushroom", True],
            ["wolf", "forest-boss-wolf", True], ["wolf", "forest-boss-wolf", True],
            ["kingslime", "kingslime", True], ["wolf", "mine-boss-golem", True],
        ], "forest bosses use their art with the existing combat types and HP", late_forest["bosses"])
        check(late_forest["elites"] == ["forest-slime-elite", "forest-mushroom-elite", "forest-wolf-elite"]
              and late_forest["fallback"] == "slime" and late_forest["dungeon"] == [True, "kingslime"],
              "forest elites use their sprites and missing art falls back; dungeon art still resolves", late_forest)
        mine_art = pg.evaluate("""() => {
          S.stage = 25;
          const types = ['slime', 'mushroom', 'wolf'];
          const normal = types.map(type => mobArtKey({type}));
          const elite = types.map(type => mobArtKey({type, elite: true}));
          const boss = mobArtKey({type: 'wolf', boss: true});
          S.stage = 40;
          const king = mobArtKey({type: 'kingslime', boss: true});
          return {normal, elite, boss, king};
        }""")
        check(mine_art == {"normal": ["mine-bat", "mine-goblin", "mine-golem"],
                           "elite": ["mine-bat", "mine-goblin-elite", "mine-golem-elite"],
                           "boss": "mine-boss-golem", "king": "mine-king"},
              "mine sprites load and appear for their campaign types", mine_art)
        regions = pg.evaluate("""() => {
          const keys = ['mine-bat', 'mine-goblin', 'mine-goblin-elite', 'mine-boss-golem', 'mine-king',
                        'sky-cloudslime', 'sky-boss-wingwolf', 'sky-king'];
          const previous = keys.map(key => [key, ART[key], imgs[key]]);
          for (const key of keys) { ART[key] = ART.slime; imgs[key] = imgs.slime; }
          S.stage = 25;
          const bat = mobArtKey({type: 'slime'});
          const elite = mobArtKey({type: 'mushroom', elite: true});
          delete imgs['mine-goblin-elite'];
          const eliteFallback = mobArtKey({type: 'mushroom', elite: true});
          delete imgs['mine-goblin'];
          const forestFallback = mobArtKey({type: 'mushroom', elite: true});
          const boss = mobArtKey({type: 'wolf', boss: true});
          battle.bossActive = true;
          battle.mobs = [{type: 'wolf', boss: true, name: '중간 보스', hp: 10, maxhp: 10}];
          renderBattleStatus();
          const bossName = document.getElementById('boss-name').textContent;
          S.stage = 40;
          const king = mobArtKey({type: 'kingslime', boss: true});
          battle.mobs = [{type: 'kingslime', boss: true, name: '왕슬라임', hp: 10, maxhp: 10}];
          renderBattleStatus();
          const kingName = document.getElementById('boss-name').textContent;
          battle.dungeon = {};
          const dungeon = mobArtKey({type: 'kingslime', boss: true});
          battle.dungeon = null;
          S.stage = 41;
          const sky = [mobArtKey({type: 'slime'}), mobArtKey({type: 'wolf', boss: true})];
          S.stage = 60;
          const skyKing = mobArtKey({type: 'kingslime', boss: true});
          const early = mobArtKey({type: 'forest-boss-stump', boss: true});
          for (const [key, art, image] of previous) {
            if (art === undefined) delete ART[key]; else ART[key] = art;
            if (image === undefined) delete imgs[key]; else imgs[key] = image;
          }
          return {bat, elite, eliteFallback, forestFallback, boss, bossName, king, kingName, dungeon, sky, skyKing, early};
        }""")
        check(regions == {"bat": "mine-bat", "elite": "mine-goblin-elite", "eliteFallback": "mine-goblin",
                          "forestFallback": "mushroom", "boss": "mine-boss-golem", "bossName": "큰 골렘",
                          "king": "mine-king", "kingName": "바위왕",
                          "dungeon": "kingslime", "sky": ["sky-cloudslime", "sky-boss-wingwolf"],
                          "skyKing": "sky-king", "early": "forest-boss-stump"},
              "regional art and elite fallbacks resolve without changing combat types", regions)
        check(not errs, "no page errors in the late forest", errs)
        finale = pg.evaluate("""() => {
          const backdrop = key => currentBgImg() === imgs[key];
          __gs.go(20, stageMidBossStep(20), 3);
          const mid = backdrop('forest-clearing');
          __gs.go(20, stageStepCount(20), 2);
          const preceding = backdrop('forest-clearing');
          __gs.go(20, stageStepCount(20), 3);
          const critical = initialArtKeys();
          spawnWave();
          const boss = battle.mobs.find(mob => mob.boss);
          const count = battle.mobs.length, loot = battle.loots.length;
          const hit = damage => hitMob(boss, damage, false);
          const effects = () => battle.parts.filter(p => p.typ === 'king-split');
          hit(Math.ceil(boss.maxhp * 0.36));
          const coatedHp = boss.hp;
          hit(100);
          const first = effects().length === 1 && boss.splitPhase === 1 && boss.hp === coatedHp - 20;
          boss.x = 338;
          S.party = ['roro']; syncPartyCombat();
          fireSkill(battle.party[0]);
          const unpaired = !!activeBossBarrier(boss);
          S.owned.iseul = {star:1, shards:0}; S.party.push('iseul'); syncPartyCombat();
          fireSkill(battle.party[0]);
          const paired = !activeBossBarrier(boss);
          battle.parts = battle.parts.filter(p => p.typ !== 'king-split');
          hit(Math.ceil(boss.maxhp * 0.35));
          const second = effects().length === 1 && boss.splitPhase === 2 && !!activeBossBarrier(boss);
          battle.time += boss.pattern.seconds;
          const expired = !activeBossBarrier(boss);
          const presentationOnly = battle.mobs.length === count && battle.loots.length === loot;
          const stage = backdrop(FOREST_KING_BACKDROP);
          const ground = imgs[FOREST_KING_GROUND];
          const probe = document.createElement('canvas').getContext('2d');
          probe.drawImage(ground, 0, 0, 1, 1, 0, 0, 1, 1);
          const transparent = probe.getImageData(0, 0, 1, 1).data[3] === 0;
          battle.dungeon = {};
          const dungeon = backdrop('bg');
          battle.dungeon = null;
          const savedBackdrop = imgs[FOREST_KING_BACKDROP];
          delete imgs[FOREST_KING_BACKDROP];
          const fallback = backdrop('forest-clearing');
          imgs[FOREST_KING_BACKDROP] = savedBackdrop;
          advanceStep();
          const clear = S.stage === 21 && backdrop(FOREST_KING_BACKDROP) && effects().length === 0;
          updateBattle(STAGE_CLEAR_DARK);
          return {mid, preceding, stage, transparent, first, unpaired, paired, second, expired, presentationOnly, dungeon, fallback, clear,
            mine: backdrop('bgMine'), loadedOnResume: critical.includes(FOREST_KING_BACKDROP)
              && critical.includes(FOREST_KING_GROUND) && critical.length <= 10};
        }""")
        check(all(finale.values()), "forest finale preloads two layers and creates shields that matching skills break", finale)
        pg.emulate_media(reduced_motion="reduce")
        reduced = pg.evaluate("""() => {
          __gs.go(20, stageStepCount(20), 3);
          spawnWave();
          const boss = battle.mobs.find(m => m.boss);
          hitMob(boss, Math.ceil(boss.maxhp * 0.4), false);
          const reducedSplit = battle.parts.find(p => p.typ === 'king-split')?.reduced === true;
          advanceStep();
          const clear = !document.getElementById('stage-clear').hidden && currentBgImg() === imgs[FOREST_KING_BACKDROP];
          updateBattle(STAGE_CLEAR_HOLD);
          return [reducedSplit, clear, S.stage, currentBgImg() === imgs.bgMine, document.getElementById('stage-clear').hidden];
        }""")
        check(reduced == [True, True, 21, True, True], "reduced motion softens the split and shows CLEAR without a fade", reduced)
        pg.context.close()

        # #103/#241: an uncaught error keeps saving while the state still passes the save check; when the state is
        # broken, saving stops and a banner with a reload button stays up. ?test pages also show the error.
        for query in ("", "?test"):
            pg, errs = page(query)
            pg.wait_for_function("!!localStorage.getItem('%s')" % SAVE_KEY, timeout=10000)   # the first autosave
            pg.evaluate("setTimeout(() => { throw new Error('boom-103'); })")
            pg.wait_for_function("document.getElementById('toast').classList.contains('show')")
            toast_text = pg.evaluate("document.getElementById('toast').textContent")
            check(toast_text == "일시적인 문제가 생겼습니다. 진행은 계속 저장됩니다.", f"error notice shown{query}", toast_text)
            log = pg.evaluate("document.getElementById('error-log')?.textContent || ''")
            check(("boom-103" in log) == (query == "?test"), f"error text on screen only in ?test{query}", log[:80])
            check(pg.evaluate("document.getElementById('save-halt').hidden"), f"a sound state shows no halt banner{query}")
            pg.evaluate("__gs.state().gold = 987654321")
            pg.wait_for_timeout(5600)   # past the 5 s autosave
            kept = pg.evaluate("JSON.parse(localStorage.getItem('%s') || '{}').gold ?? null" % SAVE_KEY)
            check(isinstance(kept, (int, float)) and kept >= 987654321, f"saving goes on after an error with a sound state{query}", kept)
            # A broken state (a negative currency fails validGameData): saving stops and the banner stays up.
            pg.evaluate("__gs.state().gold = 123; __gs.save(); __gs.state().gold = -5; setTimeout(() => { throw new Error('boom-241'); })")
            pg.wait_for_function("!document.getElementById('save-halt').hidden")
            pg.evaluate("__gs.state().gold = 555")
            pg.wait_for_timeout(5600)
            after = pg.evaluate("JSON.parse(localStorage.getItem('%s') || '{}').gold ?? null" % SAVE_KEY)
            check(after is not None and 123 <= after < 555, f"saving stops after an error with a broken state{query}", after)
            check(not pg.evaluate("document.getElementById('save-halt').hidden"), f"halt banner stays up{query}")
            check(pg.locator("#save-halt-reload").is_visible(), f"halt banner offers a reload button{query}")
            pg.context.close()
        # #194: a brand-new game opens with three skippable cards once; old saves and ?test never get them.
        pg, errs = page()
        intro = "!document.getElementById('intro').hidden"
        check(pg.evaluate(intro) and pg.evaluate("getComputedStyle(document.getElementById('tutor')).display") == "none",
              "first run shows the opening and holds the guide back")
        texts = [pg.evaluate("document.getElementById('intro-text').textContent")]
        pg.locator("#intro-next").click(); texts.append(pg.evaluate("document.getElementById('intro-text').textContent"))
        check(len(set(texts)) == 2 and "여신의 샘" in texts[0], "the next button steps through the cards", texts)
        pg.locator("#intro-skip").click()
        check(not pg.evaluate(intro) and pg.evaluate("__gs.state().introSeen") is True, "skip closes the opening and remembers it")
        pg.wait_for_timeout(300); pg.evaluate("__gs.save()"); pg.reload(); pg.wait_for_function("window.__gs && typeof window.__haltGameSaves === 'function'")
        check(not pg.evaluate(intro), "the opening does not come back after a reload")
        pg.locator("#btn-settings").click(); pg.locator("#opt-intro").click()
        check(pg.evaluate(intro), "settings can replay the opening")
        pg.wait_for_timeout(2500 * 3 + 400)
        check(not pg.evaluate(intro) and not errs, "the opening advances by itself and closes after the last card", errs)
        pg.context.close()
        v5 = (Path(__file__).resolve().parent.parent / 'tests' / 'fixtures' / 'save' / 'v5.json').read_text(encoding='utf-8')
        pg, errs = page(init=f"if(!sessionStorage.s){{localStorage.setItem('{SAVE_KEY}', {v5!r}); sessionStorage.s=1;}}")
        pg.wait_for_timeout(300)
        check(not pg.evaluate(intro), "an existing save does not get the opening")
        pg.context.close()
        pg, errs = page("?test")
        pg.evaluate("S.tutorial = -1; S.clearedStage = {}; __gs.go(20, stageStepCount(20)); advanceStep(); updateBattle(STAGE_CLEAR_END)")
        check(not pg.evaluate(intro), "?test never shows the opening")
        pg.wait_for_timeout(3700)
        card = pg.evaluate("document.getElementById('mine-story').hidden ? '' : document.getElementById('mine-story').textContent")
        check("챕터 2" in card and not errs, "the forest king's first clear is followed by the chapter 2 card", [card, errs])
        pg.context.close()

        # #198: a stage clear shows what it paid and where next without stopping combat; chapter bosses look bigger;
        # a job change says what changed.
        pg, errs = page("?test")
        r = pg.evaluate("""() => {
          S.tutorial = -1; S.clearedStage = {}; __gs.go(4, stageStepCount(4));
          const g = S.gold; advanceStep();
          const label = document.getElementById('stage-clear-label').textContent, chapter0 = document.getElementById('stage-clear').classList.contains('chapter');
          updateBattle(STAGE_CLEAR_END);
          const card = document.getElementById('mine-story');
          const out = { label, chapter0, paid: S.gold - g, shown: !card.hidden, title: card.textContent, paused: !!battle.stageClear };
          __gs.go(20, stageStepCount(20)); advanceStep();
          out.chapter = [document.getElementById('stage-clear').classList.contains('chapter'), document.getElementById('stage-clear-label').textContent];
          updateBattle(STAGE_CLEAR_END);
          out.chapterCard = card.textContent;
          __gs.go(40, 20); S.clearedStage[40] = false; advanceStep();
          out.end = [!document.getElementById('stage-clear').hidden, document.getElementById('stage-clear').classList.contains('chapter'), S.stage];
          updateBattle(STAGE_CLEAR_END);
          out.endCard = card.textContent;
          return out; }""")
        check(r["label"] == "CLEAR" and not r["chapter0"] and r["shown"] and not r["paused"] and "4스테이지 클리어" in r["title"]
              and f"골드 +{r['paid']:,}" in r["title"] and "다음: 5스테이지" in r["title"] and "첫 클리어" in r["title"],
              "stage clear result card lists the reward and the next stage while combat resumes", r)
        check(r["chapter"] == [True, "CHAPTER CLEAR"] and "20스테이지 클리어" in r["chapterCard"] and "다음: 21스테이지" in r["chapterCard"],
              "chapter boss 20 gets the chapter clear", r["chapter"])
        check(r["end"] == [True, True, 40] and "40스테이지 클리어" in r["endCard"] and "준비 중" in r["endCard"],
              "chapter boss 40 (open end) also gets the chapter clear", r)
        pg.evaluate("S.highest = { stage: 21, step: 1 }; S.gold = 99999; S.job = 0; __gs.tab('skill')")
        pg.locator("[data-job='1']").click()
        done = pg.evaluate("document.getElementById('job-done').hidden ? '' : document.getElementById('job-done').textContent")
        check("1차 전직 완료" in done and "스킬 피해가 15%" in done, "first job change says what changed", done)
        pg.locator("[data-branch='guard']").click()
        done = pg.evaluate("document.getElementById('job-done').textContent")
        check("샘의 수호자" in done and "방어 +20%" in done and not errs, "second job change names the branch effect", [done, errs])
        pg.context.close()

        # #193: recommended power next to the party's own, a notice on a normal-step wipe, a one-time growth hint.
        pg, errs = page("?test")
        toast = "document.getElementById('toast').textContent"
        pg.evaluate("S.tutorial = -1; for (const s in S.gear) S.gear[s].lv = 1; S.train.atk = 0; __gs.go(1, 4)")
        pg.wait_for_timeout(200)
        label = pg.evaluate("document.getElementById('stage-power').textContent")
        check(label.startswith("권장 전투력 ") and " · 내 " in label, "stage header shows recommended and own power", label)
        pg.evaluate("battle.phase = 'fight'; battle.party.forEach(p => { p.down = 1; p.hp = 0; })")
        pg.wait_for_function("document.getElementById('toast').classList.contains('show')", timeout=3000)
        check(pg.evaluate(toast).startswith("파티가 쓰러졌습니다") and pg.evaluate("S.wave") == 1, "a normal-step wipe is announced", pg.evaluate(toast))
        pg.evaluate("__gs.go(40, 19)")
        pg.wait_for_timeout(200)
        check(pg.evaluate("document.getElementById('stage-power').classList.contains('low')") and "강화, 훈련, 동료" in pg.evaluate(toast),
              "far under the recommended power shows the low mark and the growth hint", pg.evaluate(toast))
        pg.evaluate("document.getElementById('toast').textContent = ''; __gs.go(41, 1)")
        pg.wait_for_timeout(200)
        check("강화, 훈련, 동료" not in pg.evaluate(toast), "the growth hint shows only once")
        check(not errs, "no page errors in the power guide", errs)
        pg.context.close()
        pg, errs = page("?test")
        pg.evaluate("setTimeout(() => { Promise.reject(new Error('boom-rejected')); })")
        pg.wait_for_function("!!document.getElementById('error-log')")
        check("boom-rejected" in pg.evaluate("document.getElementById('error-log').textContent"), "unhandled rejections are caught too")
        pg.context.close()
        browser.close()

    print("---")
    print("all fix checks passed" if not fails else f"{len(fails)} failed: {fails}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
