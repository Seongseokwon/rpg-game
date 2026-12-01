#!/usr/bin/env python3
"""Regression for #74: sound effects and vibration (src/sfx.js).

Audio output itself is not judged here; the check reads window.Sfx: the audio context state and the
list of sounds the game asked for (Sfx.recent), so it runs the same headless or not.
"""
from __future__ import annotations

import sys

from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import game_url


def main() -> int:
    url = game_url("device") + "?test"
    fails: list[str] = []

    def check(ok: bool, name: str, info: object = "") -> None:
        print(("PASS " if ok else "FAIL ") + name, info)
        if not ok:
            fails.append(name)

    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path(), headless=True)
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True)
        pg = ctx.new_page()
        errs: list[str] = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(url)
        pg.wait_for_function("window.__gs && window.Sfx")
        pg.wait_for_timeout(1200)

        st = pg.evaluate("() => ({ state: Sfx.state, sound: Sfx.sound, vibrate: Sfx.vibrate })")
        check(st["state"] == "locked", "no audio before the first gesture", st)
        check(st["sound"] and st["vibrate"], "sound and vibration start on", st)

        pg.click("#btn-settings")
        pg.wait_for_timeout(200)
        r = pg.evaluate("() => ({ state: Sfx.state, tap: Sfx.recent.includes('tap') })")
        check(r["state"] == "running", "first tap starts the audio context", r)
        check(r["tap"], "button press asks for the tap sound", r)
        pg.click("#settings-close")

        # Let the opening waves fight until the first kill. Since #95 a new game's level-1 Roro hits one enemy
        # at a time, so the first kill takes about 5 s (was about 3 s); wait for it instead of a fixed 4 s.
        try:
            pg.wait_for_function("() => Sfx.recent.includes('kill')", timeout=20000)
        except Exception:
            pass  # reported by the check below
        names = pg.evaluate("() => Sfx.recent.slice()")
        check(any(n in names for n in ("hit", "crit")), "battle hits ask for hit sounds", names[-12:])
        check("kill" in names, "kills ask for the kill sound", names[-12:])

        level_up = pg.evaluate("""() => {
          const level = S.level, exp = S.exp, floats = battle.floats;
          S.level = 1; S.exp = 0; battle.floats = []; Sfx.recent.length = 0;
          addExp(1);
          const noLevel = Sfx.recent.filter(name => name === 'levelUp').length === 0 && battle.floats.length === 0;
          addExp(expToNext(1) + expToNext(2));
          const result = {noLevel, level: S.level,
            sounds: Sfx.recent.filter(name => name === 'levelUp').length,
            text: battle.floats.map(f => f.text), glow: document.getElementById('avatar-wrap').classList.contains('level-up')};
          S.level = level; S.exp = exp; battle.floats = floats;
          return result;
        }""")
        check(level_up["noLevel"] and level_up["level"] == 3 and level_up["sounds"] == 1
              and level_up["text"] == ["레벨 업! Lv.3"] and level_up["glow"],
              "level up shows one final-level cue with avatar glow and sound", level_up)

        def asked(js: str, want: str, label: str) -> None:
            pg.evaluate("() => { Sfx.recent.length = 0; }")
            pg.evaluate(js)
            pg.wait_for_timeout(150)
            got = pg.evaluate("() => Sfx.recent.slice()")
            check(want in got, label, got)

        asked("() => { doEnhance('great'); skipEnhance(); }", "enhGreat", "great enhance asks for its sound")
        pg.evaluate("() => closeEnhanceFx()")
        asked("() => { doEnhance('break'); skipEnhance(); }", "enhBreak", "broken enhance asks for its sound")
        pg.evaluate("() => closeEnhanceFx()")
        asked("() => showGachaResult([{ id:'noel', name:'노을', rare:4, isNew:true, star:1, shard:0 }, { id:'miri', name:'미리', rare:2, isNew:false, star:1, shard:5 }])",
              "summon4", "summon result asks for its best grade's sound")
        asked("() => failBoss()", "bossFail", "a failed boss asks for its sound")
        pg.evaluate("() => document.getElementById('gacha-result').close()")

        # Switches persist per device and do not touch the save.
        pg.click("#btn-settings")
        pg.uncheck("#opt-sound")
        save_before = pg.evaluate("() => JSON.stringify(__gs.state().showNames)")
        r = pg.evaluate("() => ({ sound: Sfx.sound, state: Sfx.state, stored: localStorage.getItem('goddess-sfx-v1') })")
        check(not r["sound"] and r["state"] == "suspended", "turning sound off stops the audio", r)
        pg.reload()
        pg.wait_for_function("window.__gs && window.Sfx")
        r = pg.evaluate("() => ({ sound: Sfx.sound, box: document.getElementById('opt-sound').checked })")
        check(not r["sound"] and not r["box"], "sound off is kept after reload", r)
        check(pg.evaluate("() => JSON.stringify(__gs.state().showNames)") == save_before, "switches leave the game save alone")
        vib = pg.evaluate("() => ({ can: Sfx.canVibrate, hidden: document.getElementById('opt-vibrate-row').hidden })")
        check(vib["hidden"] == (not vib["can"]), "vibration switch shows only where the device can vibrate", vib)

        check(not errs, "no page errors", errs)
        browser.close()

    print("---")
    print("all sfx checks passed" if not fails else f"{len(fails)} failed: {fails}")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
