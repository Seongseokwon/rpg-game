#!/usr/bin/env python3
"""Acceptance checks for the wishing-well rework (issue #10) on the device Vite build:
grades per element, odds and soft/hard pity, 10-pull guarantee, duplicate shards,
grade stat multipliers, common shard table, pity/odds UI and old-save migration.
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
GRADES = {
    "빛": ["iseul", "danbi haram", "toto", "saebyeol"],
    "불": ["bulssi", "miri hwasan", "tani", "noel"],
    "얼음": ["chani", "seori sujeong", "bingha", "nunhwa"],
    "번개": ["eunbit", "byeorak gureum", "hari", "haneul"],
}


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

        def page(init: str | None = None):
            ctx = browser.new_context(viewport={"width": 390, "height": 844})
            if init:
                ctx.add_init_script(init)
            pg = ctx.new_page()
            errs: list[str] = []
            pg.on("pageerror", lambda e: errs.append(str(e)))
            pg.on("console", lambda m: m.type == "error" and errs.append(m.text))
            pg.goto(url + "?test")
            pg.wait_for_function("window.__gs")
            return pg, errs

        pg, errs = page()

        # grades per element
        expect = {hid: g + 1 for el, row in GRADES.items() for g, ids in enumerate(row) for hid in ids.split()}
        got = pg.evaluate("Object.fromEntries(Object.entries(HEROES).filter(([k])=>k!=='roro').map(([k,h])=>[k,h.rare]))")
        check(got == expect, "20 companions have the issue's grades", {k: (got.get(k), v) for k, v in expect.items() if got.get(k) != v})

        # odds
        o = pg.evaluate("[0, 39, 40, 41, 48, 49].map(p => __gs.gachaOdds(p))")
        base = o[0]
        check([round(base[k], 6) for k in "1234"] == [58, 30, 10, 2], "base odds 58:30:10:2", base)
        check(o[1]["4"] == 2 and abs(o[2]["4"] - 12) < 1e-9 and abs(o[3]["4"] - 22) < 1e-9 and abs(o[4]["4"] - 92) < 1e-9 and o[5]["4"] == 100,
              "legend 2% to roll 40, 12% at 41, 22% at 42, 92% at 49, 100% at 50", [x["4"] for x in o])
        r = o[2]
        check(abs(r["1"] / r["3"] - 5.8) < 1e-9 and abs(r["2"] / r["3"] - 3.0) < 1e-9 and abs(sum(r.values()) - 100) < 1e-9,
              "soft pity keeps 58:30:10 for the rest", r)

        # empirical distribution with real RNG before soft pity
        dist = pg.evaluate("""() => { const s=__gs.state(), c={1:0,2:0,3:0,4:0}; const N=40000;
          for (let i=0;i<N;i++) { s.gachaPity=0; c[rollGachaUnit().rare]++; } s.gachaPity=0;
          return Object.fromEntries(Object.entries(c).map(([k,v])=>[k, 100*v/N])); }""")
        check(abs(dist["1"] - 58) < 1.2 and abs(dist["2"] - 30) < 1.2 and abs(dist["3"] - 10) < 0.8 and abs(dist["4"] - 2) < 0.4,
              "40k rolls near 58:30:10:2", dist)

        # hard pity and reset
        r = pg.evaluate("""() => { const s=__gs.state(); s.gachaPity=49; const real=Math.random; Math.random=()=>0.999;
          const u = rollGachaUnit(); Math.random=real; return { rare:u.rare, pity:s.gachaPity }; }""")
        check(r == {"rare": 4, "pity": 0}, "roll 50 is a legend and resets pity", r)
        r = pg.evaluate("""() => { const s=__gs.state(); s.gachaPity=3; const real=Math.random; Math.random=()=>0.5;
          const u = rollGachaUnit(); Math.random=real; return { rare:u.rare, pity:s.gachaPity }; }""")
        check(r["rare"] < 4 and r["pity"] == 4, "non-legend roll adds 1 to pity", r)

        # 10-pull guarantee: force all commons
        r = pg.evaluate("""() => { const s=__gs.state(); s.gachaPity=0; s.star=100000; const real=Math.random; Math.random=()=>0.99;  // r=99 lands in common (legend, hero, rare are checked first)
          const got = __gs.pull(10); Math.random=real; document.getElementById('gacha-result').close();
          return { rares: got.map(g=>g.rare), pity: s.gachaPity }; }""")
        check(r["rares"][:9] == [1] * 9 and r["rares"][9] == 3 and r["pity"] == 10, "10-pull without hero+ turns last card into hero, pity untouched", r)
        r = pg.evaluate("""() => { const s=__gs.state(); s.gachaPity=0; let k=0; const seq=[0.99,0.99,0.05]; /* 0.05 -> hero */ const real=Math.random;
          Math.random=()=>{ const v = seq[k%3]; k++; return v; };
          const got = __gs.pull(10); Math.random=real; document.getElementById('gacha-result').close(); return got.map(g=>g.rare); }""")
        check(3 in r[:9] and r[9] == 1, "10-pull with a hero already is left alone (last card not replaced)", r)

        # pity UI
        pg.evaluate("__gs.state().gachaPity=12; __gs.openSummon()")
        pg.wait_for_timeout(150)
        txt = pg.evaluate("document.getElementById('gacha-pity').textContent")
        check(txt.startswith("전설 천장 12/50"), "pity counter shown", txt)
        pg.evaluate("__gs.state().gachaPity=0; __gs.state().star=1000; __gs.pull(1); document.getElementById('gacha-result').close()")
        txt2 = pg.evaluate("document.getElementById('gacha-pity').textContent")
        check(txt2 != txt, "pity counter changes after a pull", [txt, txt2])
        pg.evaluate("__gs.state().gachaPity=44; __gs.closeSummon(); __gs.openSummon()")
        pg.wait_for_timeout(150)
        check("높아지는" in pg.evaluate("document.getElementById('gacha-pity').textContent"), "soft pity hint shown")

        # odds dialog without pulling
        star0 = pg.evaluate("__gs.state().star")
        pg.click("#btn-gacha-odds")
        odds_txt = pg.evaluate("document.getElementById('gacha-odds').open && document.getElementById('gacha-odds-body').innerText")
        check(bool(odds_txt) and all(x in odds_txt for x in ["58%", "30%", "10%", "2%", "12%", "92%", "50회"]) and pg.evaluate("__gs.state().star") == star0,
              "odds table opens without pulling and shows code numbers", (odds_txt or "")[:120])
        pg.click("#gacha-odds-ok")

        # duplicate shards and result text
        r = pg.evaluate("""() => { const s=__gs.state(); for (const id of ['saebyeol','toto','danbi','iseul']) delete s.owned[id];
          const out = {}; for (const [id, rare] of [['saebyeol',4],['toto',3],['danbi',2],['iseul',1]]) {
            __gs.pullForced([id]); document.getElementById('gacha-result').close();
            const before = s.owned[id].shards; __gs.pullForced([id]);
            out[rare] = { shards: s.owned[id].shards - before, text: document.querySelector('#gacha-cards .res').textContent };
            document.getElementById('gacha-result').close(); }
          return out; }""")
        check({k: v["shards"] for k, v in r.items()} == {"4": 3, "3": 2, "2": 1, "1": 1}, "duplicate shards 1/1/2/3", r)
        check(r["4"]["text"] == "+조각 x3", "result card shows real shard count", r["4"]["text"])
        check(pg.evaluate("__gs.state().owned.saebyeol.star") == 1, "new companion joins at 1 star")

        # grade stats (same element, same star, all in party so same synergy)
        r = pg.evaluate("""() => { const s=__gs.state(); s.party=['roro','saebyeol','danbi','iseul'];
          for (const id of ['saebyeol','danbi','iseul','toto']) s.owned[id]={star:1,shards:0};
          const a = id => __gs.heroStats(id); const leg=a('saebyeol'), rar=a('danbi'), com=a('iseul');
          s.party=['roro','toto','danbi','iseul']; const hero=a('toto'), rar2=a('danbi');
          return { leg: leg.atk/rar.atk, legHp: leg.hp/rar.hp, com: com.atk/rar.atk, hero: hero.atk/rar2.atk,
                   roroGrade: HEROES.roro.rare }; }""")
        check(abs(r["leg"] - 1.35) < 1e-9 and abs(r["legHp"] - 1.35) < 1e-9 and abs(r["com"] - 0.85) < 1e-9 and abs(r["hero"] - 1.15) < 1e-9,
              "grade stat x0.85/1.00/1.15/1.35", r)
        r = pg.evaluate("""() => { const s=__gs.state(); const p=__gs.power(); const st=__gs.heroStats('roro'); return st.atk; }""")
        check(r > 0, "roro stats unaffected by grade table (no NaN)", r)

        # shard tables
        r = pg.evaluate("SHARD_NEED")
        check(r["1"] == {"1": 5, "2": 8, "3": 13, "4": 20, "5": 30, "6": 40, "7": 52, "8": 64, "9": 80}
              and r["2"]["1"] == 4 and r["3"]["9"] == 50 and r["4"]["9"] == 40, "common shard table added, others unchanged", r["1"])

        # visuals: common card is styled, legend reveal differs from rare
        r = pg.evaluate("""() => { __gs.pullForced(['iseul','danbi','haneul']);
          const cards=[...document.querySelectorAll('#gacha-cards .rcard')];
          const face = c => getComputedStyle(c.querySelector('.face')).borderColor;
          const anim = c => getComputedStyle(c.querySelector('.flip')).animationName;
          const out = { commonBorder: face(cards[0]), defaultBorder: 'rgb(203, 180, 138)', anims: cards.map(anim) };
          document.getElementById('gacha-result').close(); return out; }""")
        check(r["commonBorder"] != r["defaultBorder"], "common card has its own color", r["commonBorder"])
        check(r["anims"][2] == "cardflip-legend" and r["anims"][1] == "cardflip", "legend reveal differs from rare", r["anims"])
        themes = pg.evaluate("""async () => {
          const got = [1, 2, 3, 4].map(rare => {
            const id = Object.keys(HEROES).find(id => id !== 'roro' && HEROES[id].rare === rare);
            return {id, name: HEROES[id].name, rare, isNew: true, star: 1};
          });
          showGachaResult(got);
          const cards = [...document.querySelectorAll('#gacha-cards .rcard')];
          const applied = cards.map((card, i) => {
            const key = `grade-g${i + 1}-`;
            return getComputedStyle(card.querySelector('.face'), '::after').borderImageSource.includes(ART[key + 'frame-card']) &&
              getComputedStyle(card.querySelector('.art')).backgroundImage.includes(ART[key + 'card-bg']) &&
              getComputedStyle(card.querySelector('.rb')).backgroundImage.includes(ART[key + 'badge']);
          });
          const loaded = await Promise.all([1, 2, 3, 4].flatMap(g => ['frame-card', 'card-bg', 'badge']
            .map(name => fetch(ART[`grade-g${g}-${name}`]).then(r => r.ok))));
          document.getElementById('gacha-result').close();
          const oldSkin = S.skinEq.saebyeol;
          S.skinEq.saebyeol = 'saebyeol-xmas';
          showGachaResult([{id: 'saebyeol', name: HEROES.saebyeol.name, rare: 4, isNew: false, shard: 10, star: 1}]);
          await loadArt('saebyeol');
          const portrait = document.querySelector('#gacha-cards .art img');
          const basePortrait = portrait.dataset.art === 'saebyeol' && portrait.src === imgs.saebyeol.src;
          S.skinEq.saebyeol = oldSkin;
          document.getElementById('gacha-result').close();
          return {applied, loaded, basePortrait};
        }""")
        check(all(themes["applied"]) and all(themes["loaded"]), "each summon rarity loads its matching frame, background and badge", themes)
        check(themes["basePortrait"], "summon results show the base companion even when a skin is equipped", themes)
        check(not errs, "no page/console errors", errs)
        pg.context.close()

        # old save keeps companions and pity
        old = {"ver": 4, "gold": 1000, "party": ["roro", "hwasan"], "owned": {"roro": {"star": 1, "shards": 0}, "hwasan": {"star": 3, "shards": 7}},
               "gachaPity": 21, "train": {"atk": 0, "hp": 0, "crit": 0, "cdmg": 0, "aspd": 0}}
        pg, errs = page(f"if(!sessionStorage.s){{localStorage.setItem('{SAVE_KEY}', {json.dumps(json.dumps(old))}); sessionStorage.s=1;}}")
        r = pg.evaluate("(() => { const s=__gs.state(); return { party: s.party, hwasan: s.owned.hwasan, pity: s.gachaPity }; })()")
        check(r == {"party": ["roro", "hwasan"], "hwasan": {"star": 3, "shards": 7}, "pity": 21}, "old save keeps party, owned and pity", r)
        check(pg.evaluate("HEROES.hwasan.rare") == 2, "downgraded companion reads new grade from HEROES")
        check(not errs, "no errors loading old save", errs)
        browser.close()

    print("---")
    print("all gacha checks passed" if not fails else f"{len(fails)} failed: {fails}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
