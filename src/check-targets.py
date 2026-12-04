#!/usr/bin/env python3
"""#95 attack targets on the device Vite build: basic waves hit only their own target, Roro's skill hits the
nearest 3 every 5 s, archers hit 1/2/3 random enemies by star, mages hit up to 3 for 60% each, every skill
stops at 3 targets; a new game starts at level 1.

Each case runs inside one page.evaluate call, so the game loop cannot step in between: it places enemies,
fires the attack and then plays every projectile it launched to the end.
"""
from __future__ import annotations

import argparse
import math
import sys

from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import game_url

# Places `n` sturdy enemies at the given x positions (one row unless ys given), puts `party` in the
# battle, fires `kind` ('basic' or 'skill') from `hid`, then plays every projectile it launched to the end.
# Returns the enemies that took damage (by index) and the damage of every bolt or arrow launched.
HARNESS = """([hid, kind, xs, ys, party, star]) => {
  S.party = party; S.owned[hid] = { star, shards: 0 };
  resetPartyCombat();
  const tpl = battle.mobs[0];
  battle.mobs = xs.map((x, i) => Object.assign({}, tpl, { x, y: ys ? ys[i] : groundY(0.58), hp: 1e12, maxhp: 1e12,
    _id: 900000 + i, dead: undefined, arrived: true, boss: false, mot: null }));
  battle.parts = [];
  const p = battle.party.find(q => q.id === hid);
  if (kind === 'basic') fireBasic(p); else fireSkill(p, kind === 'skill' ? undefined : kind);
  const aimed = battle.parts.filter(pr => pr.typ === 'mbolt' || pr.typ === 'arrow');
  for (const pr of battle.parts) {
    if (pr.typ === 'slashwave' || pr.typ === 'shock') applyWaveHits(pr, pr.x - 40, pr.x + pr.vx * pr.life + 40);
    else if (pr.typ === 'mbolt' || pr.typ === 'arrow') applyShot(pr);
    else if (pr.typ === 'meteor') impactMeteor(pr);
  }
  const hit = battle.mobs.map((m, i) => m.hp < 1e12 ? i : -1).filter(i => i >= 0);
  const atk = heroCombatStats(hid).atk;
  const r = { hit, atk, bolts: aimed.map(pr => ({ ratio: pr.dmg / atk, crit: pr.crit })) };
  battle.mobs = []; battle.parts = [];
  return r;
}"""

ROW5 = [300, 330, 345, 360, 380]

HIT_FEEDBACK = """(kind) => {
  const previous = { ...battle };
  try {
    resetPartyCombat();
    for (const hero of battle.party) hero.atkCd = hero.skillCd = 99;
    Object.assign(battle, {phase:'fight', bossActive:false, parts:[], floats:[]});
    const y = groundY(0.58);
    battle.mobs = [300, 330].map(x => Object.assign(
      makeMob({type:'slime', hp:1000, maxhp:1000, homeX:x, y, atkCd:99}), {x, arrived:true}));
    const [target, neighbor] = battle.mobs;
    if (kind === 'meteor') {
      impactMeteor({shots:[{target, dmg:25, crit:true}], hits:1, x:target.x, groundT:0.58, radius:70, reduced:false});
    } else {
      hitMob(target, 25, true);
    }
    const pose = mob => {
      const { ox, flash } = mobPose(mob);
      return {offset:ox, flash:!!flash};
    };
    const targetPose = pose(target), neighborPose = pose(neighbor);
    const field = canvas(), ctx = field.getContext('2d'), fill = ctx.fillRect;
    let frameOrigin = null;
    try {
      ctx.fillRect = function (x, y, w, h) {
        if (x === 0 && y === 0 && w === field.width && h === field.height && frameOrigin === null) {
          const transform = this.getTransform();
          frameOrigin = [transform.e, transform.f];
        }
        return fill.call(this, x, y, w, h);
      };
      draw();
    } finally { delete ctx.fillRect; }
    const timeBefore = battle.time;
    updateBattle(0.01);
    return {
      targetPose, neighborPose, frameOrigin,
      elapsed: battle.time - timeBefore,
      position: battle.mobs.map(m => m.x),
      hp: battle.mobs.map(m => m.hp),
    };
  } finally { Object.assign(battle, previous); }
}"""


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
        browser = p.chromium.launch(executable_path=chrome_path(), headless=True)
        pg = browser.new_context(viewport={"width": 390, "height": 844}).new_page()
        errs: list[str] = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(url)
        pg.wait_for_function("window.__gs")
        check(pg.evaluate("__gs.state().level") == 1, "a new game starts at level 1", pg.evaluate("__gs.state().level"))
        pg.wait_for_function("battle.mobs.length > 0", timeout=15000)

        for kind in ["critical", "meteor"]:
            hit = pg.evaluate(HIT_FEEDBACK, kind)
            check(hit["targetPose"]["offset"] > 0 and hit["targetPose"]["flash"] and
                  hit["neighborPose"] == {"offset": 0, "flash": False} and hit["hp"] == [975, 1000],
                  f"{kind} hit only moves and brightens the damaged sprite", hit)
            check(hit["frameOrigin"] is not None and all(abs(v) <= 12 for v in hit["frameOrigin"]) and abs(hit["elapsed"] - 0.01) < 1e-9 and hit["position"] == [300, 330],
                  f"{kind} hit keeps the battle running and combat coordinates intact", hit)
        pg.emulate_media(reduced_motion="reduce")
        hit = pg.evaluate(HIT_FEEDBACK, "critical")
        check(hit["targetPose"]["offset"] == 0 and hit["frameOrigin"] == [0, 0] and hit["hp"] == [975, 1000],
              "reduced motion removes the hit displacement while the attack still lands", hit)
        pg.emulate_media(reduced_motion="no-preference")

        def fire(hid, kind, xs=ROW5, ys=None, party=None, star=1):
            party = party or (["roro"] if hid == "roro" else ["roro", hid])
            return pg.evaluate(HARNESS, [hid, kind, xs, ys, party, star])

        # Roro and warriors: a basic wave passes through a row of enemies but hits only its target.
        for hid in ["roro", "tani", "hwasan", "toto"]:
            r = fire(hid, "basic")
            check(len(r["hit"]) == 1, f"{hid} basic attack hits one enemy of five in a row", r["hit"])

        # Roro's skill: the nearest 3, on a 5 s cooldown.
        r = fire("roro", "skill")
        check(r["hit"] == [0, 1, 2], "Roro's skill hits the 3 nearest of five", r["hit"])
        check(pg.evaluate("skillDef('roro').cd") == 5, "Roro's skill cooldown is 5 s", pg.evaluate("skillDef('roro').cd"))
        r = fire("roro", "skill", xs=[300, 330])
        check(r["hit"] == [0, 1], "Roro's skill hits both when only two are near", r["hit"])

        for skill in ["job-light", "job-elem", "roro-ult"]:
            r = fire("roro", skill, xs=[360, 330, 300, 380, 350])
            check(r["hit"] == [1, 2, 4], f"{skill} hits the nearest 3 enemies", r["hit"])

        unlocks = pg.evaluate("""() => {
          const learned = id => skillList().find(s => s.id === id).learned;
          const toastText = () => document.getElementById('toast').textContent;
          const previous = { level:S.level, exp:S.exp, job:S.job, branch:S.branch, gold:S.gold, pendingOffline:S.pendingOffline, lastSeen:S.lastSeen };
          Object.assign(S, {level:19, exp:0, job:2, branch:'elem'});
          const before20 = learned('job-elem');
          addExp(expToNext(19));
          const at20 = learned('job-elem') && !learned('job-light') && toastText().includes('원소 연쇄');
          Object.assign(S, {job:1, branch:null, gold:8000});
          const beforeJob = learned('job-guard');
          doJob(2, 'guard');
          const afterJob = learned('job-guard') && !learned('job-elem') && toastText().includes('샘의 가호');
          Object.assign(S, {level:39, exp:0, job:0, branch:null});
          const before40 = learned('roro-ult');
          S.pendingOffline = {gold:0, stone:0, star:0, exp:expToNext(39)};
          claimOffline();
          const at40 = learned('roro-ult') && toastText().includes('여신의 일격');
          const upgradeable = skillList().filter(s => s.kind !== 'party' && s.upgradable).map(s => s.id);
          Object.assign(S, previous);
          save();
          return {before20, at20, beforeJob, afterJob, before40, at40, upgradeable};
        }""")
        check(unlocks == {"before20": False, "at20": True, "beforeJob": False, "afterJob": True,
                          "before40": False, "at40": True, "upgradeable": ["roro-sig"]},
              "Roro's level and job unlocks, toast, and upgrade eligibility", unlocks)

        cadence = pg.evaluate("""() => {
          const previous = { level:S.level, job:S.job, branch:S.branch, auto:S.auto, party:S.party };
          Object.assign(S, { level:40, job:2, branch:'guard', auto:false, party:['roro', 'toto'] });
          resetPartyCombat();
          const [roro, ally] = battle.party;
          for (const p of battle.party) { p.atkCd = 99; p.skillCd = 2; }
          battle.phase = 'fight'; battle.bossActive = false;
          battle.parts = [];
          const mob = makeMob({ hp:1e9, maxhp:1e9, homeX:330, y:groundY(0.58), atkCd:99, boss:false });
          mob.x = 330; mob.arrived = true; battle.mobs = [mob];

          updateBattle(0.01);
          const manual = !roro.mot;
          S.auto = true;
          updateBattle(0.01);
          const guardCast = roro.mot?.skillId === 'job-guard' && roro.roroSkillCd['job-guard'] === 9;
          updateBattle(MOTION_TUNING.melee.ant + 0.01);
          const duration = battle.defenseBuffUntil - battle.time;

          const incoming = () => {
            const hp = ally.hp;
            mob.mot = {t:0.22, fired:false, tgt:ally, rawD:500};
            updateBattle(0.001);
            return hp - ally.hp;
          };
          const protectedHit = incoming();
          battle.time = battle.defenseBuffUntil;
          const plainHit = incoming();
          mob.mot = null;
          const def = playerStats().def;
          const expected = [Math.floor(500 * 100 / (100 + def * 1.2)), Math.floor(500 * 100 / (100 + def))];

          updateBattle(MOTION_TUNING.melee.rel + MOTION_TUNING.melee.rec + 0.01);
          const ultCast = roro.mot?.skillId === 'roro-ult' && roro.roroSkillCd['roro-ult'] === 14;
          const guardRemaining = roro.roroSkillCd['job-guard'];
          const signatureIndependent = roro.skillCd > 0 && roro.skillCd < 2;
          resetPartyCombat(true);
          const next = battle.party[0];
          const carriesAcrossSteps = next.roroSkillCd['job-guard'] === guardRemaining
            && next.roroSkillCd['roro-ult'] === 14 && next.skillCd === roro.skillCd;
          Object.assign(S, previous);
          resetPartyCombat();
          beginAdvance(0.25);
          return {manual, guardCast, duration, expected, protectedHit, plainHit, ultCast,
            guardRemaining, signatureIndependent, carriesAcrossSteps};
        }""")
        check(cadence["manual"] and cadence["guardCast"] and cadence["ultCast"] and
              0 < cadence["guardRemaining"] < 9 and cadence["signatureIndependent"] and cadence["carriesAcrossSteps"],
              "Roro auto casts on independent timers that survive a step transition", cadence)
        check(abs(cadence["duration"] - 5) < 1e-9 and
              [cadence["protectedHit"], cadence["plainHit"]] == cadence["expected"],
              "Fountain's Blessing raises allied defense by 20% for 5 seconds", cadence)

        # Archers: basic targets 1 / 2 / 3 by star, picked at random without repeats.
        for star, want in [(1, 1), (4, 1), (5, 2), (7, 2), (8, 3), (10, 3)]:
            r = fire("seori", "basic", star=star)
            check(len(r["hit"]) == want and len(r["bolts"]) == want, f"archer basic at {star} stars hits {want}", r["hit"])
        seen = set()
        for _ in range(30):
            seen.update(fire("seori", "basic", star=8)["hit"])
        check(len(seen) >= 4, "archer multi-target picks are random across the enemies in range", sorted(seen))
        for hid in ["seori", "haneul"]:
            r = fire(hid, "skill", star=10)
            check(1 <= len(r["hit"]) <= 3 and len(r["hit"]) == min(3, len(ROW5)), f"{hid} skill hits 3 of five", r["hit"])

        # Mages: up to 3 around the target, each for 60% of a single hit, no extra splash.
        cluster_x, cluster_y = [330, 340, 350, 345, 335], None
        for hid in ["gureum", "miri"]:
            r = fire(hid, "basic", xs=cluster_x, ys=cluster_y)
            plain = [b["ratio"] for b in r["bolts"] if not b["crit"]]
            # damage is floored after the 0.9-1.1 spread, so the low end is floor(atk x 0.54) / atk
            lo = math.floor(r["atk"] * 0.6 * 0.9) / r["atk"] - 1e-9
            ok = len(r["hit"]) == 3 and len(r["bolts"]) == 3 and all(lo <= x <= 0.6 * 1.1 + 1e-9 for x in plain)
            check(ok, f"{hid} basic attack hits 3 of a cluster of five for 60% each", r)
        r = fire("gureum", "basic", xs=[300, 600])
        check(len(r["hit"]) == 1, "mage basic attack hits only the enemies that are there", r["hit"])

        # Every skill stops at 3 targets, at any star.
        for hid in ["miri", "noel", "tani", "saebyeol", "hwasan", "toto", "iseul", "hari"]:
            r = fire(hid, "skill", xs=cluster_x, star=10)
            check(1 <= len(r["hit"]) <= 3, f"{hid} skill hits at most 3", r["hit"])

        # #76 roles: supports heal or buff instead of attacking; monsters go for a living guard first.
        roles = pg.evaluate("""() => {
          S.party = ['roro', 'danbi', 'gureum', 'toto'];
          for (const id of ['danbi', 'gureum', 'toto']) S.owned[id] = { star: 1, shards: 0 };
          resetPartyCombat();
          const [roro, danbi, gureum, toto] = battle.party;
          const full = castSkill('danbi');                       // nobody hurt: the heal waits
          roro.hp = Math.round(roro.maxhp * 0.2); toto.hp = Math.round(toto.maxhp * 0.5);
          const before = roro.hp;
          fireSkill(danbi);
          const healed = roro.hp - before, want = Math.round(roro.maxhp * SUPPORT_HEAL.base);
          battle.buff = null;
          const rnd = Math.random; Math.random = () => 0.5;   // no damage spread
          const plain = dmgToMob(1000, false, false, 'roro');
          fireSkill(gureum);
          const buffed = battle.buff && battle.buff.pct;
          const hitBuffed = dmgToMob(1000, false, false, 'roro');
          Math.random = rnd;
          battle.buff = null;
          const tpl = battle.mobs[0];
          const mob = Object.assign({}, tpl, { x: 300, homeX: 300, hp: 1e12, maxhp: 1e12, arrived: true, mot: null, atkCd: 0, atk: 1, boss: false });
          battle.mobs = [mob];
          for (const p of battle.party) { p.hp = p.maxhp; p.atkCd = p.skillCd = 99; }
          battle.phase = 'fight';
          let onGuard = 0;
          for (let i = 0; i < 200; i++) { mob.mot = null; mob.atkCd = 0; updateBattle(0.001); if (mob.mot && mob.mot.tgt === toto) onGuard++; }
          battle.mobs = [];
          return { full, healed, want, buffed, ratio: hitBuffed / plain, onGuard };
        }""")
        check(roles["full"] is False, "a heal is held while nobody is hurt", roles)
        check(roles["healed"] == roles["want"], "the heal goes to the lowest HP ratio ally for 25% of max HP", roles)
        check(abs((roles["buffed"] or 0) - 0.15) < 1e-9 and abs(roles["ratio"] - 1.15) < 0.01,
              "the attack buff raises damage by 15%", roles)
        check(120 <= roles["onGuard"] <= 180, "monsters attack the guard about 70% + 30%/4 of the time", roles)

        meteor = pg.evaluate("""() => {
          S.party = ['roro', 'miri']; S.owned.miri = {star:10,shards:0};
          resetPartyCombat();
          for (const p of battle.party) p.atkCd = p.skillCd = 99;
          battle.phase = 'fight';
          battle.parts = [];
          const enemy = makeMob({hp:1e9,maxhp:1e9,homeX:330,y:groundY(0.58),groundT:0.58,
            atkCd:99,boss:false,scale:1});
          enemy.x = 330; enemy.arrived = true;
          battle.mobs = [enemy];
          fireSkill(battle.party[1]);
          const drop = battle.parts.find(p => p.typ === 'meteor');
          updateBattle(METEOR_DROP - 0.01);
          const before = enemy.hp;
          updateBattle(0.02);
          const after = enemy.hp;
          const blast = battle.parts.find(p => p.typ === 'meteor-impact');
          impactMeteor(drop);
          const once = enemy.hp === after;
          fireSkill(battle.party[1]);
          beginAdvance(0.25);
          return {
            before, applied: before - after === drop.shots[0].dmg * drop.hits,
            blast: !!blast, once, cleared: !battle.parts.some(p => p.typ === 'meteor'),
          };
        }""")
        check(meteor == {"before": 1e9, "applied": True, "blast": True, "once": True, "cleared": True},
              "meteor deals damage once on collision and a pending cast is cleared between waves", meteor)

        # Skill tab text follows the new rules.
        txt = pg.evaluate("Object.fromEntries(skillList().map(s => [s.id, [s.cd, s.target]]))")
        check(txt["roro-sig"] == [5, "가까운 적 3명"], "skill tab: Roro's skill 5 s, nearest 3", txt["roro-sig"])
        check(txt["haneul-spear"][1] == "무작위 최대 3명", "skill tab: archer skill hits up to 3 at random", txt["haneul-spear"])
        pg.evaluate("delete S.owned.miri; S.party = ['roro']; S.tutorial = -1; __gs.tab('skill')")
        pg.locator('[data-skid="miri-rain"]').click()
        check(pg.locator('#sheet-name').inner_text() == '메테오' and pg.locator('#sheet-preview').is_visible(),
              "meteor preview opens in the skill tab before recruiting Miri")

        check(not errs, "no page errors", errs)
        browser.close()

    print(f"\n{len(fails)} failed" if fails else "\nall passed")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
