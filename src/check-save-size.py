#!/usr/bin/env python3
"""Save size at the end of content (GS-008) on the device Vite build.

Fills a live game to every bound the save has: all companions at max star, every skin and skill, training at its cap,
gear +25 with an item on every slot, a full bag, every welcome/link mail plus GEAR_MAIL_MAX waiting gear mails, a full
mission and attendance board, every stage and dungeon level cleared, and an unclaimed offline reward with the most
idle gear. The cloud upload of that save must stay at or under 70% of the 64 KB server limit.
Also checks the gear-mail bound itself: claimed and expired gear mails leave the save, and hero/legend drops are
salvaged once GEAR_MAIL_MAX are waiting.

--write  also stores the filled save as tests/fixtures/save/full.json (the Node test reads it).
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
FIXTURE = ROOT / "tests" / "fixtures" / "save" / "full.json"
LIMIT = 65536
BUDGET = int(LIMIT * 0.7)

FILL = r"""() => {
  const s = __gs.state(), now = gameNow(), MAX = Number.MAX_SAFE_INTEGER;
  for (const k of ['gold', 'stone', 'star', 'exp', 'protect', 'restore', 'plusTicket', 'safeTicket']) s[k] = MAX;
  s.level = 10000; s.job = 2; s.branch = 'light';
  s.stage = STAGE_OPEN; s.step = 20; s.wave = 3; s.highest = { stage: STAGE_OPEN, step: 20 };
  for (let st = 1; st <= STAGE_OPEN; st++) { s.clearedStage[st] = true; s.clearedBoss[st] = true; }
  s.owned = {}; for (const id of Object.keys(HEROES)) s.owned[id] = { star: STAR_MAX, shards: 999999999 };
  s.party = Object.keys(HEROES).slice(0, 4);
  s.skins = {}; s.skinEq = {};
  for (const k of SKINS) { s.skins[k.id] = true; s.skinEq[k.hero] = k.id; }
  for (const id of [...Object.keys(RORO_SKILLS), ...skillList().map(x => x.id), ...Object.keys(HEROES)]) s.skillLv[id] = SKILL_LV_MAX;
  for (const k of TRAIN_KEYS) s.train[k] = trainCapLevel(k);
  s.gachaPity = 49; s.gearDropPity = 39; s.chestStored = CHEST_MAX; s.chestAccMs = CHEST_FILL_MS - 1;
  const item = slot => { const it = { slot, grade: 4, ilv: GEAR_ILV_MAX }; if (slot === 'weapon') it.quality = 4; return it; };
  for (const slot of SLOTS) Object.assign(s.gear[slot], { lv: 25, broken: false, pity: 99, extra: 99, item: gearItemFields(item(slot)) });
  s.bag = [];
  while (s.bag.length < GEAR_BAG_MAX) { const it = bagPush(item(SLOTS[s.bag.length % SLOTS.length]), true); it.locked = s.bag.length % 2 === 0; }
  ensureMail(); grantLinkMail();
  for (let i = 0; i < GEAR_MAIL_MAX; i++) mailGear(item(SLOTS[i % SLOTS.length]));
  ensureMissions();
  for (const board of [s.mission.daily, s.mission.weekly]) {
    for (const t of Object.values(board.tasks)) { t.p = 999999; t.c = true; }
    board.points = 999; board.chests = [0, 1, 2, 3, 4, 5];
  }
  s.attend.monthDays = Array.from({ length: 31 }, (_, i) => i + 1); s.attend.monthChests = [0, 1, 2, 3, 4, 5]; s.attend.streak = 9999;
  const d = ensureDungeon();
  for (const x of DUNGEONS) d.cleared[x.id] = DUNGEON_DIFFS.map(v => v.id);
  for (const k of LEVEL_KINDS) d.best[k] = DUNGEON_LEVEL_MAX;
  s.pendingOffline = idleReward(OFFLINE_CAP_HOURS, STAGE_OPEN, 20);
  s.pendingOffline.gear = Array.from({ length: 200 }, (_, i) => item(SLOTS[i % SLOTS.length]));
  s.gearSeq = 999999;
  save();
  const data = JSON.parse(localStorage.getItem(SAVE_KEY));
  // The body cloud-sync.mjs uploads around the save.
  const body = JSON.stringify({ base_revision: 999999999, save_ver: data.ver, data, device_id: 'x'.repeat(36), client_version: '0.999.999' });
  return { data, bytes: new TextEncoder().encode(body).byteLength };
}"""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", help="game index.html URL (default: build and serve the device build)")
    ap.add_argument("--write", action="store_true", help="store the filled save as tests/fixtures/save/full.json")
    args = ap.parse_args()
    url = args.url or game_url("device")
    fails: list[str] = []

    def check(ok: bool, name: str, info: object = "") -> None:
        print(("PASS " if ok else "FAIL ") + name, info if not ok else "")
        if not ok:
            fails.append(name)

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path(), headless=True)
        pg = browser.new_page(viewport={"width": 390, "height": 844})
        errs: list[str] = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(url + "?test")
        pg.wait_for_function("window.__gs")
        pg.wait_for_timeout(300)
        js = pg.evaluate

        # --- gear-mail bound ---
        r = js("""() => {
          const s = __gs.state(), now = gameNow();
          ensureMail(); s.bag = []; s.gearOpt.autoEquip = false; s.gearOpt.autoSalvage = 0;
          const it = slot => ({ slot, grade: 4, ilv: 20 });
          while (s.bag.length < GEAR_BAG_MAX) bagPush(it('helm'), true);
          s.mail.items = s.mail.items.filter(m => !isGearMail(m));
          const mailed = [], salvaged = [];
          for (let i = 0; i < GEAR_MAIL_MAX + 5; i++) { const res = __gs.storeGear(it('boots')); mailed.push(res.mailed); salvaged.push(res.salvaged); }
          const waiting = gearMailWaiting();
          // One claimed and one expired gear mail drop out of the save on the next ensureMail().
          const gear = s.mail.items.filter(isGearMail);
          gear[0].claimed = true; gear[1].expireAt = now - 1;
          ensureMail();
          return { waiting, firstMailed: mailed.slice(0, GEAR_MAIL_MAX).every(n => n === 1), restSalvaged: salvaged.slice(GEAR_MAIL_MAX).every(n => n === 1),
            after: s.mail.items.filter(isGearMail).length, max: GEAR_MAIL_MAX, welcomeKept: s.mail.items.some(m => !isGearMail(m)) };
        }""")
        check(r["waiting"] == r["max"], "gear mail stops at GEAR_MAIL_MAX waiting", r)
        check(r["firstMailed"] and r["restSalvaged"], "hero/legend drops past the bound are salvaged, not mailed", r)
        check(r["after"] == r["max"] - 2, "claimed and expired gear mails leave the save", r)
        check(r["welcomeKept"], "welcome mails stay in the save", r)

        # --- full save size ---
        pg.reload(); pg.wait_for_function("window.__gs"); pg.wait_for_timeout(300)
        r = js(FILL)
        data, size = r["data"], r["bytes"]
        print(f"     full save upload: {size:,} bytes ({100 * size / LIMIT:.1f}% of {LIMIT:,}, budget {BUDGET:,})")
        check(size <= BUDGET, "full save upload fits 70% of the 64 KB limit", size)
        check(len(data["bag"]) == js("GEAR_BAG_MAX"), "fixture bag is full")
        check(sum(1 for m in data["mail"]["items"] if str(m.get("id", "")).startswith("gear-")) == js("GEAR_MAIL_MAX"), "fixture gear mail is full")
        check(len(data["pendingOffline"]["gear"]) == 200, "fixture offline reward holds the most idle gear")
        check(not errs, "no page errors", errs)
        if args.write:
            FIXTURE.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
            print(f"     wrote {FIXTURE.relative_to(ROOT)}")
        browser.close()

    if fails:
        print(f"FAIL save size: {len(fails)} failed")
        return 1
    print("PASS save size: full end-of-content save fits the cloud budget")
    return 0


if __name__ == "__main__":
    sys.exit(main())
