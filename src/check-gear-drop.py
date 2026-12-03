#!/usr/bin/env python3
"""Gear drop checks (#33) on the device Vite build.
100k simulated rolls match the grade tables within 0.5pp and the drop rates; pity and the first king kill;
auto-equip keeps the slot's enhancement and changes power only by the item's base stat; a break keeps the item;
bag full salvages common/rare and mails hero/legend; old saves load with the starter piece on every slot;
the idle reward rolls gear once (stable across reload, not doubled); the bag dialog equips, locks and salvages.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import game_url

ROOT = Path(__file__).resolve().parent.parent
SAVE_KEY = "goddess-spring-v03"
CHROME = chrome_path()
N = 100_000
TOL = 0.5  # percentage points; 100k rolls give sd <= 0.16pp
H = 3600 * 1000


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", help="game index.html URL (default: build and serve the device build)")
    url = ap.parse_args().url or game_url("device")
    fails: list[str] = []

    def check(ok: bool, name: str, info: object = "") -> None:
        print(("PASS " if ok else "FAIL ") + name, info if not ok else "")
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
            pg.goto(url + "?test")
            pg.wait_for_function("window.__gs")
            pg.wait_for_timeout(300)
            return pg, errs

        pg, errs = page()
        js = pg.evaluate

        # --- grade tables: 100k rolls each match the shown percentages ---
        for table in ("field", "boss"):
            r = js(f"""() => {{ const c = [0,0,0,0,0]; for (let i = 0; i < {N}; i++) c[__gs.gearGradeFrom(__gs.GEAR_GRADE_ODDS.{table}, 1, Math.random())]++;
              return {{ got: c.slice(1).map(n => 100 * n / {N}), want: __gs.GEAR_GRADE_ODDS.{table} }}; }}""")
            worst = max(abs(a - b) for a, b in zip(r["got"], r["want"]))
            check(worst <= TOL, f"{table} grade distribution within {TOL}pp over {N:,} rolls", r)

        # --- drop rate per kill type and slot spread (pity off for a clean rate) ---
        r = js("""() => { const s = __gs.state(); const out = {}; const slots = {};
          for (const [kind, n] of [['normal', 400000], ['elite', 100000], ['mini', 20000], ['stage', 20000], ['king', 20000]]) {
            let hit = 0; for (let i = 0; i < n; i++) { s.gearDropPity = 0; const d = __gs.rollKillDrop(kind, 12, false); if (d) { hit++; slots[d.slot] = (slots[d.slot]||0) + 1; if (d.ilv !== 12) return { bad: d }; } }
            out[kind] = { got: 100 * hit / n, want: 100 * __gs.GEAR_DROP[kind], n }; }
          s.gearDropPity = 0; return { out, slots }; }""")
        check("bad" not in r, "item level is the stage number", r.get("bad"))
        for kind, v in r.get("out", {}).items():
            sd = 100 * ((v["want"] / 100) * (1 - v["want"] / 100) / v["n"]) ** 0.5
            check(abs(v["got"] - v["want"]) <= max(4 * sd, 0.05), f"{kind} drop rate ≈ {v['want']}%", v)
        counts = list(r.get("slots", {}).values())
        check(len(counts) == 6 and max(counts) / min(counts) < 1.15, "all six slots drop about equally", r.get("slots"))

        js("""() => Promise.all(Object.keys(ART).filter(key => /^weapon-g\d-q\d$/.test(key)).map(key => loadArt(key)))""")
        r = js("""() => { const s = __gs.state(), rng = Math.random, pity = s.gearDropPity;
          try {
            const roll = (slot, quality) => {
              s.gearDropPity = 0;
              const rolls = [(SLOTS.indexOf(slot) + 0.5) / SLOTS.length, 0, quality];
              Math.random = () => rolls.shift();
              return __gs.rollKillDrop('king', 12, true);
            };
            return { weapons: [0, 0.549, 0.55, 0.849, 0.85, 0.969, 0.97, 0.999].map(u => roll('weapon', u)),
              helm: roll('helm', 0.99),
              icons: WEAPON_QUALITIES.slice(1).flatMap((_, q) => GEAR_GRADES.slice(1).map((_, g) => {
                const im = imgs[gearItemArtKey({ slot: 'weapon', grade: g + 1, quality: q + 1 })];
                return im && im.naturalWidth === 160 && im.naturalHeight === 160 ? im.src : null;
              })) };
          } finally { Math.random = rng; s.gearDropPity = pity; } }""")
        check([it.get("quality") for it in r["weapons"]] == [1, 1, 2, 2, 3, 3, 4, 4]
              and all(it["slot"] == "weapon" and it["grade"] == 2 for it in r["weapons"])
              and r["helm"]["slot"] == "helm" and "quality" not in r["helm"], "weapon-only quality thresholds follow the declared odds", r)
        check(None not in r["icons"] and len(set(r["icons"])) == 16, "all 16 weapon icons load at 160px", r["icons"])

        pillars = js("""async () => {
          const keys = [1, 2, 3, 4].map(g => `grade-g${g}-pillar_8f`);
          await Promise.all([...keys, 'grade-g4-sparkle_6f'].map(key => loadArt(key)));
          const ctx = document.createElement('canvas').getContext('2d');
          const originalDraw = ctx.drawImage.bind(ctx), calls = [];
          ctx.drawImage = (...args) => { calls.push(args); originalDraw(...args); };
          const fill = ctx.fillRect.bind(ctx), fills = [];
          ctx.fillRect = (...args) => { fills.push(ctx.globalAlpha); fill(...args); };
          const item = {slot: 'helm', grade: 4, ilv: 1};
          const loot = {item, t: 0.5, delay: 0, hold: 1.2, cx: 100, cy: 100};
          drawGearLoot(ctx, loot, x => x, y => y, 2);
          const animated = calls.some(args => args[0] === imgs[keys[3]] && args[1] === 256);
          const sparkle = calls.some(args => args[0] === imgs['grade-g4-sparkle_6f']);
          const loadedAlpha = fills[0];
          calls.length = 0;
          loot.t = 1.3;
          drawGearLoot(ctx, loot, x => x, y => y, 2);
          const flight = !calls.some(args => args[0] === imgs[keys[3]]);
          const image = imgs[keys[3]];
          delete imgs[keys[3]];
          calls.length = 0; fills.length = 0;
          loot.t = 0.5;
          drawGearLoot(ctx, loot, x => x, y => y, 2);
          const fallback = fills[0] > loadedAlpha && !calls.some(args => args[0] === image);
          imgs[keys[3]] = image;
          let circleFills = 0;
          const fillShape = ctx.fill.bind(ctx);
          ctx.fill = (...args) => { circleFills++; fillShape(...args); };
          loot.item = {slot: 'helm', grade: 1, ilv: 1};
          drawGearLoot(ctx, loot, x => x, y => y, 2);
          const transparentIcon = circleFills === 0;
          return {loaded: keys.every(key => !!imgs[key]), animated, sparkle, flight, fallback, transparentIcon};
        }""")
        check(all(pillars.values()), "gear drop uses grade pillar frames, legendary sparkle and a loading fallback", pillars)
        pg.emulate_media(reduced_motion="reduce")
        reduced = js("""() => {
          const ctx = document.createElement('canvas').getContext('2d'), calls = [];
          const draw = ctx.drawImage.bind(ctx);
          ctx.drawImage = (...args) => { calls.push(args); draw(...args); };
          drawGearLoot(ctx, {item: {slot: 'helm', grade: 4, ilv: 1}, t: 0.8, delay: 0, hold: 1.2, cx: 100, cy: 100}, x => x, y => y, 2);
          return gearLootMotion.matches && calls.some(args => args[0] === imgs['grade-g4-pillar_8f'] && args[1] === 0)
            && calls.some(args => args[0] === imgs['grade-g4-sparkle_6f'] && args[1] === 192);
        }""")
        check(reduced, "reduced motion uses still pillar and sparkle frames")
        pg.emulate_media(reduced_motion="no-preference")

        r = js("""() => { const s = __gs.state(); let low = 0; for (let i = 0; i < 2000; i++) { s.gearDropPity = 0; const d = __gs.rollKillDrop('king', 20, true); if (!d || d.grade < 2) low++; } return low; }""")
        check(r == 0, "first king kill always drops rare or better", r)
        r = js("""() => { const s = __gs.state(); let low = 0, reset = 0; for (let i = 0; i < 2000; i++) { s.gearDropPity = __gs.GEAR_PITY; const d = __gs.rollKillDrop('mini', 5, false) || (s.gearDropPity = __gs.GEAR_PITY, null);
            if (d) { if (d.grade < 3) low++; if (s.gearDropPity === 0) reset++; } } s.gearDropPity = 0; return { low, reset }; }""")
        check(r["low"] == 0 and r["reset"] > 0, f"after {40} misses the next drop is hero or better and resets the pity", r)

        # --- auto-equip keeps the slot's enhancement; power moves by the item's base stat only ---
        r = js("""() => { const s = __gs.state(); s.bag = []; s.gearOpt = { autoEquip: true, autoSalvage: 0 };
          Object.assign(s.gear.weapon, { lv: 12, pity: 3, extra: 7, item: null });
          const before = gearStat('weapon'), p0 = __gs.power ? __gs.power() : combatPower();
          const a = __gs.storeGear({ slot: 'weapon', grade: 2, ilv: 10 });
          const mid = gearStat('weapon');
          const b = __gs.storeGear({ slot: 'weapon', grade: 1, ilv: 10 });          // worse: goes to the bag
          const c = __gs.storeGear({ slot: 'weapon', grade: 3, ilv: 10 });          // better: old rare moves to the bag
          return { a: a.equipped, b: b.equipped, c: c.equipped, lv: s.gear.weapon.lv, pity: s.gear.weapon.pity, extra: s.gear.weapon.extra,
            add: mid - before, want: gearItemStat('weapon', 2, 10), item: s.gear.weapon.item,
            bag: s.bag.map(it => [it.grade, it.isNew]), up: combatPower() > p0 }; }""")
        check(r["a"] and not r["b"] and r["c"], "auto-equip only takes a better item", r)
        check((r["lv"], r["pity"], r["extra"]) == (12, 3, 7), "swapping items keeps the slot's level, pity and plus extra", r)
        check(abs(r["add"] - r["want"]) < 1e-9 and r["up"], "equipping adds exactly the item's base stat", r)
        check(r["item"] == {"grade": 3, "ilv": 10} and sorted(r["bag"]) == [[1, True], [2, False]], "displaced item goes to the bag, not marked new", r)

        # --- a break keeps the item: only its base stat counts while broken, and giving up resets to +1 (GS-021) ---
        r = js("""() => { const s = __gs.state(); s.selSlot = 'weapon'; s.gear.weapon.lv = 22; s.useProtect = false; __gs.setPlus(false);
          __gs.playEnhance('break'); __gs.skipEnhance(); __gs.closeEnhanceFx();
          const broken = { stat: gearStat('weapon'), want: gearItemStat('weapon', 3, 10) };
          giveUpBroken('weapon');
          return { lv: s.gear.weapon.lv, item: s.gear.weapon.item, broken, stat: gearStat('weapon'), want: slotStat('weapon', 1) + gearItemStat('weapon', 3, 10) }; }""")
        check(r["lv"] == 1 and r["item"] == {"grade": 3, "ilv": 10} and abs(r["broken"]["stat"] - r["broken"]["want"]) < 1e-9
              and abs(r["stat"] - r["want"]) < 1e-9, "break keeps the equipped item's grade and base stat", r)

        # --- bag full: common/rare are salvaged, hero/legend go to mail and wait for room ---
        r = js("""() => { const s = __gs.state(); s.bag = []; s.gear.helm.item = { grade: 4, ilv: 60 };   // nothing beats it, so nothing auto-equips
          for (let i = 0; i < 60; i++) __gs.storeGear({ slot: 'helm', grade: 1, ilv: 1 });
          const g0 = s.gold, st0 = s.stone, m0 = s.mail.items.length;
          const a = __gs.storeGear({ slot: 'helm', grade: 2, ilv: 10 });
          s.gearOpt.autoEquip = false;
          const b = __gs.storeGear({ slot: 'weapon', grade: 3, ilv: 10, quality: 4 });
          const mail = s.mail.items[s.mail.items.length - 1], mails = s.mail.items.length - m0;
          const blocked = claimMail(mail.id);
          const held = !mail.claimed && s.bag.length === 60;
          __gs.salvageOne(s.bag[0].uid);
          const ok = claimMail(mail.id);
          return { a: a.salvaged, gold: s.gold - g0, stone: s.stone - st0, b: b.mailed, mails, gone: !s.mail.items.includes(mail), blocked, held, ok,
            claimed: mail.claimed, bag: s.bag.length, last: s.bag[s.bag.length - 1] }; }""")
        check(r["a"] == 1 and r["b"] == 1 and r["mails"] == 1, "full bag: rare salvaged, hero mailed", r)
        check(r["gone"], "a claimed gear mail leaves the save (GS-008)", r)
        check(r["gold"] == 30 * 10 + 10 * 1 and r["stone"] == 6 + 2, "salvage pays the table (rare Lv10 + one common Lv1)", r)
        check(not r["blocked"] and r["held"] and r["ok"] and r["claimed"] and r["bag"] == 60
              and r["last"]["grade"] == 3 and r["last"]["quality"] == 4,
              "gear mail waits while the bag is full, then lands in the bag with its quality", r)
        js("__gs.equipFromBag(__gs.state().bag.at(-1).uid)")

        # --- locks and bulk salvage ---
        r = js("""() => { const s = __gs.state(); s.bag = []; s.gearOpt.autoEquip = false; for (const g of [1, 1, 2, 3]) __gs.storeGear({ slot: 'cape', grade: g, ilv: 5 });
          s.bag.forEach(it => it.locked = false); __gs.toggleGearLock(s.bag[0].uid);
          __gs.salvageUpTo(2); return s.bag.map(it => [it.grade, it.locked]); }""")
        check(sorted(r) == [[1, True], [3, False]], "bulk salvage skips locked items and higher grades", r)

        # --- save and reload keep the bag, items and options ---
        js("__gs.save()")
        before = js("JSON.stringify({ bag: __gs.state().bag, gear: __gs.state().gear, opt: __gs.state().gearOpt, seq: __gs.state().gearSeq })")
        pg.reload(); pg.wait_for_function("window.__gs"); pg.wait_for_timeout(300)
        after = js("JSON.stringify({ bag: __gs.state().bag, gear: __gs.state().gear, opt: __gs.state().gearOpt, seq: __gs.state().gearSeq })")
        check(before == after, "bag, equipped items and options survive a reload")
        js("__gs.tab('enhance')")
        pg.locator('.gslot[data-slot="weapon"]').click()
        check(js("document.querySelector('.gslot[data-slot=weapon] img').src.includes('weapon-g3-q4')")
              and "최상급" in pg.locator("#enh-item-name").inner_text(), "forge shows the equipped weapon quality and icon")

        # --- bag dialog: equip, lock and salvage from the UI; NEW clears when closed ---
        js("""() => { const s = __gs.state(); s.bag = []; s.gearOpt.autoEquip = false; s.gear.boots.item = null;
          __gs.storeGear({ slot: 'boots', grade: 2, ilv: 8 }); __gs.storeGear({ slot: 'boots', grade: 1, ilv: 8 }); __gs.tab('enhance'); }""")
        check(js("document.querySelector('.gslot[data-slot=boots]').classList.contains('has-new')"), "slot shows a NEW dot")
        pg.locator('.gslot[data-slot="boots"]').click()
        pg.locator("#btn-gear-bag").click()
        check(js("document.getElementById('gear-bag').open") and pg.locator("#gear-bag-list .gear-card").count() == 3, "bag opens on the selected slot with worn + 2 items")
        theme = js("""async () => {
          const src = node => getComputedStyle(node, '::before').borderImageSource;
          const base = document.querySelector('.gear-card.base .gico');
          const rare = document.querySelector('.gear-card.g2 .gico');
          const common = document.querySelector('.gear-card.g1 .gico');
          const images = await Promise.all([1, 2, 3, 4].map(g => fetch(ART[`grade-g${g}-frame-slot`]).then(r => r.ok)));
          return {base: src(base), rare: src(rare), common: src(common), images};
        }""")
        check(theme["base"] == "none" and theme["rare"] != "none" and theme["common"] != "none"
              and theme["rare"] != theme["common"] and all(theme["images"]),
              "graded bag icons use available theme frames and base gear keeps its appearance", theme)
        pg.locator("#gear-bag-list [data-equip]").first.click()
        r = js("({ item: __gs.state().gear.boots.item, bag: __gs.state().bag.map(it => it.grade) })")
        check(r["item"] == {"grade": 2, "ilv": 8} and r["bag"] == [1], "equip button wears the best item", r)
        check(js("getComputedStyle(document.querySelector('.gslot[data-slot=boots]'), '::before').borderImageSource") == theme["rare"],
              "equipping the item applies its grade frame in the forge")
        pg.locator("#gear-bag-list [data-lock]").first.click()
        check(pg.locator("#gear-bag-list [data-salvage]").first.is_disabled(), "a locked item cannot be salvaged")
        pg.locator("#gear-bag-list [data-lock]").first.click()
        pg.locator("#gear-bag-list [data-salvage]").first.click()
        check(js("__gs.state().bag.length") == 0, "salvage button removes the item")
        js("__gs.storeGear({ slot: 'boots', grade: 1, ilv: 2 })")
        pg.locator("#gear-bag-close").click()
        check(not js("document.getElementById('gear-bag').open") and js("__gs.state().bag.every(it => !it.isNew)"), "closing the bag clears NEW")
        lay = js("({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth })")
        check(lay["sw"] <= lay["cw"], "no horizontal scroll at 390px", lay)
        check(not errs, "no page errors", errs)
        pg.context.close()

        # --- idle reward: gear rolled once, stable across reload, not doubled by the ad ---
        pg, errs = page()
        js = pg.evaluate
        r = js(f"""() => {{ const s = __gs.state(); s.stage = 18; s.step = 5; s.highest = {{ stage: 18, step: 5 }}; s.bag = [];
          let total = 0; for (let i = 0; i < 300; i++) total += __gs.rollIdleGear(8, 18, 4).length;
          return {{ mean: total / 300, want: 8 * 100 * __gs.idleGearPerStep(18, 4) }}; }}""")
        check(abs(r["mean"] - r["want"]) < max(1, 0.1 * r["want"]), "idle gear count follows the expected rate", r)
        pend = js(f"__gs.away(8*{H})")
        check(isinstance(pend.get("gear"), list), "pending idle reward carries its gear", pend)
        pg.reload(); pg.wait_for_function("window.__gs"); pg.wait_for_timeout(300)
        again = js("__gs.state().pendingOffline")
        check(again["gear"] == pend["gear"], "reopening keeps the same gear")
        n = len(pend["gear"])
        js("__gs.doubleOffline()")
        check(len(js("__gs.state().pendingOffline.gear")) == n, "the 2x ad does not double gear")
        if n:
            check("획득 장비" in js("document.getElementById('offline-body').textContent"), "idle popup lists gained gear")
        bag0 = js("__gs.state().bag.length")
        js("document.getElementById('offline-ok').click()")
        r = js("({ bag: __gs.state().bag.length, equipped: Object.values(__gs.state().gear).filter(g => g.item).length, pending: __gs.state().pendingOffline })")
        check(r["pending"] is None and r["bag"] + r["equipped"] >= min(n, 1) and r["bag"] - bag0 <= n, "claiming stores the idle gear", r)
        check(not errs, "no page errors (idle)", errs)
        pg.context.close()

        # --- old save from before #33: starter piece on every slot, nothing else touched ---
        old = {"ver": 4, "gold": 777, "stone": 9, "party": ["roro", "miri"], "owned": {"roro": {"star": 1, "shards": 0}, "miri": {"star": 2, "shards": 1}},
               "gear": {k: {"lv": 7, "broken": False, "pity": 2, "extra": 0} for k in ["helm", "armor", "weapon", "gloves", "boots", "cape"]},
               "train": {"atk": 0, "hp": 0, "crit": 0, "cdmg": 0, "aspd": 0}}
        init = f"if(!sessionStorage.s){{const d={json.dumps(old)}; d.lastSeen=Date.now()-30000; localStorage.setItem('{SAVE_KEY}', JSON.stringify(d)); sessionStorage.s=1;}}"
        pg, errs = page(init=init)
        r = pg.evaluate("""() => { const s = __gs.state(); return { party: s.party, gold: s.gold, stone: s.stone, lv: SLOTS.map(k => s.gear[k].lv),
          items: SLOTS.map(k => s.gear[k].item), bag: s.bag, pity: s.gearDropPity, opt: s.gearOpt, stat: gearStat('weapon') === slotStat('weapon', 7) }; }""")
        check(r["party"] == ["roro", "miri"] and r["lv"] == [7] * 6, "old save keeps companions and gear levels (?test refills currency)", r)
        check(r["items"] == [None] * 6 and r["bag"] == [] and r["pity"] == 0 and r["opt"] == {"autoEquip": True, "autoSalvage": 0} and r["stat"],
              "old save wears the starter piece everywhere with unchanged stats", r)
        old["gear"]["weapon"]["item"] = {"grade": 2, "ilv": 10}
        pg.evaluate(f"localStorage.setItem('{SAVE_KEY}', JSON.stringify({json.dumps(old)}))")
        pg.reload(); pg.wait_for_function("window.__gs")
        r = pg.evaluate("""() => { const s = __gs.state(); const item = equippedItem('weapon');
          return { ver: s.ver, name: gearItemName(item), art: gearItemArtKey(item),
            stat: gearStat('weapon') === slotStat('weapon', 7) + gearItemStat('weapon', 2, 10) }; }""")
        check(r == {"ver": 7, "name": "희귀 하급 무기 Lv.10", "art": "weapon-g2-q1", "stat": True},
              "v4 equipped weapon keeps its stat and gets the matching low-quality icon", r)
        check(not errs, "no page errors (old save)", errs)
        browser.close()

    print("---")
    print("all gear drop checks passed" if not fails else f"{len(fails)} failed: {fails}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
