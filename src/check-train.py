#!/usr/bin/env python3
"""Regression checks for training upgrades on the device Vite build.

Opens the game over HTTP the same way a player does, seeds an older save
that has no S.train field, then taps x1 / x10 / MAX and long-presses each
stat. Checks gold, level text, power pop, combat stats, caps, disabled
buttons, no double-buy, no sticky-nav intercept, train migration, and
console errors.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright
from check_env import chrome_path, save_ver
from check_build import game_url
SAVE_VER = save_ver()

ROOT = Path(__file__).resolve().parent.parent
SAVE_KEY = "goddess-spring-v03"
CHROME = chrome_path()

OLD_SAVE = {
    "gold": 50000,
    "stone": 200,
    "star": 500,
    "protect": 2,
    "restore": 1,
    "level": 8,
    "exp": 10,
    "stage": 3,
    "step": 5,
    "wave": 1,
    "farmBoss": False,
    "pendingStage": False,
    "auto": True,
    "speed": 1,  # older saves carry the removed speed setting; load() drops it
    "tab": "battle",
    "selSlot": "weapon",
    "useProtect": True,
    "job": 0,
    "branch": None,
    "ver": 3,
    "party": ["roro", "miri"],
    "owned": {"roro": {"star": 1, "shards": 0}, "miri": {"star": 1, "shards": 0}},
    "gachaPity": 0,
    "skillLv": {},
    "gear": {
        "helm": {"lv": 3, "broken": False, "pity": 0},
        "armor": {"lv": 2, "broken": False, "pity": 0},
        "weapon": {"lv": 4, "broken": False, "pity": 0},
        "gloves": {"lv": 1, "broken": False, "pity": 0},
        "boots": {"lv": 1, "broken": False, "pity": 0},
        "cape": {"lv": 0, "broken": False, "pity": 0},
    },
    "highest": {"stage": 3, "step": 4},
    "clearedBoss": {},
    "lastSeen": 0,
    "showNames": False,
    # The stage blessing is already chosen, so the choice panel (#236) does not cover the training tab. 'guard' only
    # lengthens boss time and leaves the stats this check reads unchanged.
    "stageBlessing": {"stage": 3, "id": "guard"},
}

TRAIN_KEYS = ["atk", "hp", "crit", "cdmg", "aspd"]
DEFS = {
    "atk": {"base": 80, "ratio": 1.07, "late": 1.01, "cap": 250},
    "hp": {"base": 70, "ratio": 1.08, "cap": 9999},
    "crit": {"base": 180, "ratio": 1.10, "cap": 40},
    "cdmg": {"base": 150, "ratio": 1.09, "cap": 166},
    "aspd": {"base": 200, "ratio": 1.11, "cap": 166},
}


def train_cost(key: str, level: int) -> int:
    d = DEFS[key]
    late = max(0, level - 150) if "late" in d else 0
    return max(1, math.floor(d["base"] * (d["ratio"] ** (level - late)) * (d.get("late", 1) ** late)))


def cost_range(key: str, lv: int, n: int) -> int:
    return sum(train_cost(key, lv + i) for i in range(n))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", help="game index.html URL (default: build and serve the device build)")
    args = ap.parse_args()
    url = (args.url or game_url("device")) + "?test"
    fails: list[str] = []
    logs: list[str] = []

    def check(ok: bool, name: str, detail: str = "") -> None:
        line = ("PASS " if ok else "FAIL ") + name + (("  " + detail) if detail else "")
        print(line)
        logs.append(line)
        if not ok:
            fails.append(name + (": " + detail if detail else ""))

    with sync_playwright() as p:
        browser = p.chromium.launch(
            executable_path=CHROME,
            args=["--disable-dev-shm-usage", "--allow-file-access-from-files"],
        )
        ctx = browser.new_context(viewport={"width": 390, "height": 844})
        page = ctx.new_page()
        page_errors: list[str] = []
        console_errors: list[str] = []
        page.on("pageerror", lambda e: page_errors.append(str(e)))
        page.on(
            "console",
            lambda m: console_errors.append(f"{m.type}: {m.text}")
            if m.type == "error"
            else None,
        )

        raw = json.dumps(OLD_SAVE)
        page.add_init_script(
            "try { localStorage.setItem(%s, %s); } catch (e) {}"
            % (json.dumps(SAVE_KEY), json.dumps(raw))
        )

        page.goto(url, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => !!(window.__gs && window.__gs.state)", timeout=20000)
        page.wait_for_timeout(400)

        boot = page.evaluate(
            """() => {
              const S = window.__gs.state();
              return {
                train: S.train,
                gold: S.gold,
                ver: S.ver,
                party: S.party,
                hasTrainKeys: S.train && ['atk','hp','crit','cdmg','aspd'].every(k => typeof S.train[k] === 'number'),
              };
            }"""
        )
        check(isinstance(boot.get("train"), dict) and boot.get("hasTrainKeys"),
              "old-save train migration", str(boot.get("train")))
        check(boot.get("ver") == SAVE_VER, f"save version migrated to {SAVE_VER}", str(boot.get("ver")))
        check(boot.get("party") == ["roro", "miri"], "ver 3 party preserved", str(boot.get("party")))
        check(boot.get("gold") >= 100_000_000, "TEST_WEALTH gold applied", str(boot.get("gold")))

        page.evaluate("() => window.__gs.tab('train')")
        page.wait_for_selector("#pane-train.on .train-row button.buy", timeout=5000)
        page.wait_for_timeout(200)

        page.evaluate(
            """() => {
              window.__trainLog = [];
              window.__trainDebug = { childList: 0, removedBuy: 0 };
              const list = document.getElementById('train-list');
              const mo = new MutationObserver((muts) => {
                for (const m of muts) {
                  if (m.type !== 'childList') continue;
                  window.__trainDebug.childList += 1;
                  const gone = [...m.removedNodes].filter(n =>
                    n.nodeType === 1 && (n.matches?.('button.buy, .train-row') || n.querySelector?.('button.buy'))
                  );
                  window.__trainDebug.removedBuy += gone.length;
                }
              });
              mo.observe(list, { childList: true, subtree: true });
            }"""
        )
        page.wait_for_timeout(500)
        rebuilds = page.evaluate("() => window.__trainDebug")
        check(rebuilds.get("removedBuy") == 0,
              "train buy buttons not rebuilt while idle",
              f"childList={rebuilds.get('childList')} removedBuy={rebuilds.get('removedBuy')}")

        def snapshot(key: str) -> dict:
            return page.evaluate(
                """(key) => {
                  const S = window.__gs.state();
                  const row = document.querySelector('.train-row[data-tk="'+key+'"]');
                  const btn = row && row.querySelector('button.buy');
                  const pop = document.getElementById('power-pop');
                  const dbg = window.__gs.balanceDebug();
                  const hero = window.__gs.heroStats('roro');
                  return {
                    lv: S.train[key],
                    gold: S.gold,
                    power: window.__gs.power(),
                    roroAtk: hero.atk,
                    roroHp: hero.hp,
                    roroCrit: hero.crit,
                    roroCdmg: hero.cdmg,
                    roroAspd: hero.aspd,
                    trainAtk: dbg.trainAtk,
                    lvText: row && row.querySelector('.lv') && row.querySelector('.lv').textContent,
                    valText: row && row.querySelector('.tv') && row.querySelector('.tv').textContent,
                    disabled: !btn || btn.disabled,
                    btnText: btn && btn.textContent.replace(/\\s+/g,' ').trim(),
                    popShown: !!(pop && pop.classList.contains('show')),
                    popText: pop && pop.innerText.replace(/\\s+/g,' ').trim(),
                  };
                }""",
                key,
            )

        def drain_log() -> list:
            return page.evaluate("""() => { const a = window.__trainLog||[]; window.__trainLog=[]; return a; }""")

        def click_mult(which: str) -> None:
            page.locator(f'#train-mult button[data-tm="{which}"]').click()
            page.wait_for_timeout(80)

        def click_buy(key: str, timeout: int = 4000) -> dict:
            btn = page.locator(f'.train-row[data-tk="{key}"] button.buy')
            btn.scroll_into_view_if_needed()
            page.wait_for_timeout(80)
            intercept = page.evaluate(
                """(key) => {
                  const btn = document.querySelector('.train-row[data-tk="'+key+'"] button.buy');
                  const r = btn.getBoundingClientRect();
                  const x = r.left + r.width/2, y = r.top + r.height/2;
                  const top = document.elementFromPoint(x, y);
                  const nav = document.getElementById('nav');
                  return {
                    tag: top && top.tagName,
                    cls: top && top.className,
                    isBuy: !!(top && (top === btn || btn.contains(top))),
                    isNav: !!(nav && (nav === top || nav.contains(top))),
                    y, navTop: nav && nav.getBoundingClientRect().top,
                  };
                }""",
                key,
            )
            btn.click(timeout=timeout)
            page.wait_for_timeout(180)
            return intercept

        # --- x1 on every stat ---
        click_mult("1")
        for key in TRAIN_KEYS:
            before = snapshot(key)
            intercept = click_buy(key)
            after = snapshot(key)
            check(intercept.get("isBuy") and not intercept.get("isNav"),
                  f"x1 {key} not covered by sticky nav", json.dumps(intercept, ensure_ascii=False))
            check(after["lv"] == before["lv"] + 1, f"x1 {key} level +1",
                  f"{before['lv']} -> {after['lv']}")
            expected = train_cost(key, before["lv"])
            buys = drain_log()
            check(len(buys) == 1 and buys[0]["key"] == key and buys[0]["n"] == 1 and buys[0]["cost"] == expected,
                  f"x1 {key} gold deduction",
                  f"expected cost {expected}, log={buys}")
            check(after["lvText"] == f"Lv.{after['lv']}", f"x1 {key} level label",
                  str(after["lvText"]))
            check(after["power"] > before["power"], f"x1 {key} power increases",
                  f"{before['power']} -> {after['power']}")
            check(after["popShown"] and "전투력" in (after["popText"] or ""),
                  f"x1 {key} power pop", str(after["popText"]))
            if key == "atk":
                check(after["roroAtk"] > before["roroAtk"] and after["trainAtk"] > before["trainAtk"],
                      "x1 atk combat stats change",
                      f"atk {before['roroAtk']} -> {after['roroAtk']}, train {before['trainAtk']} -> {after['trainAtk']}")
            elif key == "hp":
                check(after["roroHp"] > before["roroHp"], "x1 hp combat stats change",
                      f"{before['roroHp']} -> {after['roroHp']}")
            elif key == "crit":
                check(after["roroCrit"] > before["roroCrit"], "x1 crit combat stats change",
                      f"{before['roroCrit']} -> {after['roroCrit']}")
            elif key == "cdmg":
                check(after["roroCdmg"] > before["roroCdmg"], "x1 cdmg combat stats change",
                      f"{before['roroCdmg']} -> {after['roroCdmg']}")
            elif key == "aspd":
                check(after["roroAspd"] > before["roroAspd"], "x1 aspd combat stats change",
                      f"{before['roroAspd']} -> {after['roroAspd']}")

        # --- x10 atk ---
        click_mult("10")
        before = snapshot("atk")
        intercept = click_buy("atk")
        after = snapshot("atk")
        check(after["lv"] == before["lv"] + 10, "x10 atk level +10",
              f"{before['lv']} -> {after['lv']}")
        expected = cost_range("atk", before["lv"], 10)
        buys = drain_log()
        check(len(buys) == 1 and buys[0]["n"] == 10 and buys[0]["cost"] == expected,
              "x10 atk gold deduction",
              f"expected cost {expected}, log={buys}")
        check(after["power"] > before["power"] and after["roroAtk"] > before["roroAtk"],
              "x10 atk power and combat stats")
        check(after["popShown"], "x10 atk power pop")
        check(intercept.get("isBuy") and not intercept.get("isNav"), "x10 atk not covered by nav")

        # --- MAX with a tight gold budget ---
        # The battle keeps running behind the tab: a kill between setting the budget and the buy adds kill gold
        # and leaves change. Hold the enemies on the field unkillable for this block, then give their HP back.
        # (wait for a wave on the field first: while one stands unkillable, no wave clears and no new one comes)
        page.wait_for_function("battle.mobs.some(m => m.hp > 0)", timeout=15000)
        page.evaluate("() => { for (const m of battle.mobs) { m._heldHp = m.hp; if (m.hp > 0) m.hp = 1e15; } }")
        before = snapshot("hp")
        n_max = 7
        budget = cost_range("hp", before["lv"], n_max)
        page.evaluate("(g) => window.__gs.wealth(g, null, null)", budget)
        click_mult("max")
        before = snapshot("hp")
        click_buy("hp")
        after = snapshot("hp")
        page.evaluate("() => { for (const m of battle.mobs) if (m._heldHp != null) { if (m.hp > 0) m.hp = Math.min(m.hp, m._heldHp); delete m._heldHp; } }")
        check(after["lv"] == before["lv"] + n_max, "MAX hp buys only what gold allows",
              f"{before['lv']} -> {after['lv']} gold {before['gold']} -> {after['gold']}")
        buys = drain_log()
        check(len(buys) == 1 and buys[0]["n"] == n_max and buys[0]["cost"] == budget and after["gold"] == 0,
              "MAX hp spends all budgeted gold",
              f"gold {after['gold']} log={buys}")
        # leftover gold 0: button should disable (cannot afford next)
        check(after["disabled"], "MAX then disabled when gold is 0")

        # restore wealth for remaining tests
        page.evaluate("() => window.__gs.wealth(100000000, null, null)")
        click_mult("1")

        # --- long-press each remaining affordable stat (use atk) ---
        before = snapshot("atk")
        btn = page.locator('.train-row[data-tk="atk"] button.buy')
        btn.scroll_into_view_if_needed()
        box = btn.bounding_box()
        check(bool(box), "long-press atk button has a box")
        if box:
            page.mouse.move(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
            page.mouse.down()
            page.wait_for_timeout(700)
            page.mouse.up()
            page.wait_for_timeout(200)
        after = snapshot("atk")
        gained = after["lv"] - before["lv"]
        check(4 <= gained <= 7, "long-press atk buys several levels, not one or a flood",
              f"+{gained} ({before['lv']} -> {after['lv']})")
        buys = drain_log()
        log_n = sum(b["n"] for b in buys)
        log_cost = sum(b["cost"] for b in buys)
        expected = cost_range("atk", before["lv"], gained)
        check(log_n == gained and log_cost == expected,
              "long-press atk gold matches levels gained",
              f"gained={gained} log_n={log_n} expected_cost={expected} log_cost={log_cost} log={buys}")
        check(after["roroAtk"] > before["roroAtk"], "long-press atk combat stats change")

        # a follow-up short tap must still be exactly +1 (no sticky hold / double fire)
        before = snapshot("atk")
        click_buy("atk")
        after = snapshot("atk")
        check(after["lv"] == before["lv"] + 1, "tap after long-press is a single buy",
              f"{before['lv']} -> {after['lv']}")
        drain_log()

        # --- cap disables the button and does not spend ---
        page.evaluate("() => { window.__gs.setTrain('atk', 250); window.__gs.wealth(100000000, null, null); }")
        page.wait_for_timeout(120)
        before = snapshot("atk")
        check(before["lv"] == 250 and before["disabled"], "atk cap disables buy button",
              f"lv={before['lv']} disabled={before['disabled']} text={before['btnText']}")
        # clicking a disabled control should not change state; use dispatch in case Playwright refuses
        try:
            page.locator('.train-row[data-tk="atk"] button.buy').click(timeout=1500, force=True)
        except Exception as exc:
            logs.append("cap click note: " + str(exc))
        page.wait_for_timeout(150)
        after = snapshot("atk")
        cap_buys = drain_log()
        # gold may rise from kills while the battle keeps running; it must never drop
        check(after["lv"] == 250 and after["gold"] >= before["gold"] and cap_buys == [],
              "capped atk click does not spend or level",
              f"lv {after['lv']} gold {before['gold']} -> {after['gold']} log={cap_buys}")

        # low gold disables (after resetting atk off cap)
        page.evaluate("() => { window.__gs.setTrain('atk', 0); window.__gs.wealth(10, null, null); }")
        page.wait_for_timeout(120)
        poor = snapshot("atk")
        check(poor["disabled"] and poor["lv"] == 0, "low gold disables buy",
              f"disabled={poor['disabled']} text={poor['btnText']}")

        # --- leaving the train tab must still switch tabs (regression: setTab threw) ---
        page.evaluate("() => window.__gs.tab('train')")
        for tab in ["battle", "enhance", "train", "party", "skill", "shop"]:
            page.locator(f'button[data-tab="{tab}"]:visible').click(timeout=3000)
            page.wait_for_timeout(80)
            now = page.evaluate("() => window.__gs.state().tab")
            check(now == tab, f"nav click switches to {tab}", f"tab={now}")

        check(not page_errors, "no page errors", " | ".join(page_errors[:5]))
        # ignore isolated file:// noise if any slipped in as error; still report
        noisy = [e for e in console_errors if "Failed to load resource" in e or "Not allowed to load local resource" in e]
        real = [e for e in console_errors if e not in noisy]
        check(not real, "no console errors", " | ".join(real[:5]))

        browser.close()

    print("---")
    if fails:
        print(f"{len(fails)} failed")
        return 1
    print("all training checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
