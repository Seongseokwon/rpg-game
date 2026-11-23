#!/usr/bin/env python3
"""Regression checks on a packed file:// build for:
corrupt saves are backed up (not overwritten), no dev wealth without ?test,
skill level raises skill damage and caps at 10, broken gear grants no stats.
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SAVE_KEY = "goddess-spring-v03"
CHROME = os.environ.get("CHROME", "/usr/bin/google-chrome-stable")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--index", type=Path, default=ROOT / "index.html")
    url = ap.parse_args().index.resolve().as_uri()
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
            pg.wait_for_function("window.__gs")
            return pg, errs

        # fresh game without ?test starts poor
        pg, errs = page()
        check(pg.evaluate("__gs.state().gold") == 0, "no dev wealth without ?test", pg.evaluate("__gs.state().gold"))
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
        check(not errs, "no page errors", errs)
        browser.close()

    print("---")
    print("all fix checks passed" if not fails else f"{len(fails)} failed: {fails}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
