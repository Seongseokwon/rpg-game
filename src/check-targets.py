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
  if (kind === 'basic') fireBasic(p); else fireSkill(p);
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
        for hid in ["miri", "noel", "tani", "saebyeol", "hwasan", "toto", "danbi", "gureum", "iseul", "hari"]:
            r = fire(hid, "skill", xs=cluster_x, star=10)
            check(1 <= len(r["hit"]) <= 3, f"{hid} skill hits at most 3", r["hit"])

        meteor = pg.evaluate("""() => {
          S.party = ['roro', 'miri']; S.owned.miri = {star:10,shards:0};
          resetPartyCombat();
          for (const p of battle.party) p.atkCd = p.skillCd = 99;
          battle.phase = 'fight';
          battle.parts = []; battle.hitstop = 0;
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
