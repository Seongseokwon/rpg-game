#!/usr/bin/env python3
"""Regression: ally feet stay on groundY after the field resizes.

Shows or hides the boss challenge button and switches tabs at 390x844 and
1100x800. The device Vite build is copied and a temporary __unitPos probe is
injected for the check only; it is not part of the game source.
"""
from __future__ import annotations

import argparse
import os
import shutil
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import dist, game_url

ROOT = Path(__file__).resolve().parent.parent
CHROME = chrome_path()
TOL_PX = 2.0

PROBE = """
  unitPos() {
    resizeCanvas();
    const w = world();
    const vw = battle.viewW, vh = battle.viewH;
    const dpr = (canvas() && vw) ? (canvas().width / vw) : 2;
    const party = (battle.party||[]).map(p => {
      const lay = (partyLayout().find(s => s.id===p.id) || {});
      const feetCss = (p.y + w.yOff) * w.sx / dpr;
      const t = (p.groundT != null ? p.groundT : lay.groundT) || 0;
      const expectedCss = vh * (0.62 + t * 0.22);
      return {id:p.id, x:p.x, y:p.y, layoutY:lay.y, groundT:t, scale:p.scale,
        feetCss, expectedCss, dyCss: feetCss - expectedCss};
    });
    return {viewW:vw, viewH:vh, yOff:w.yOff, sx:w.sx, compact: !!(document.getElementById('field-wrap')&&document.getElementById('field-wrap').classList.contains('compact')),
      challengeHidden: document.getElementById('btn-boss-challenge').hidden, party};
  },
  layout: partyLayout,"""


def inject_probe(src: Path, dest: Path) -> None:
    """Copy the device build to dest and add the probe to the (unminified) game chunk."""
    shutil.copytree(src, dest)
    needle = "layout: partyLayout,"
    hits = [f for f in (dest / "assets").glob("*.js") if needle in f.read_text(encoding="utf-8")]
    if len(hits) != 1:
        raise SystemExit("could not inject unitPos probe: layout: partyLayout, not found once in the device build")
    hits[0].write_text(hits[0].read_text(encoding="utf-8").replace(needle, PROBE, 1), encoding="utf-8")


def worst_dy(snap: dict) -> float:
    party = snap.get("party") or []
    if not party:
        return 999.0
    return max(abs(p.get("dyCss") or 0) for p in party)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dist", type=Path, help="device Vite build folder (default: build it)")
    args = ap.parse_args()
    source = (args.dist or dist("device")).resolve()

    fails: list[str] = []

    def check(ok: bool, name: str, info: object = "") -> None:
        print(("PASS " if ok else "FAIL ") + name, info)
        if not ok:
            fails.append(name)

    with tempfile.TemporaryDirectory() as td:
        probed = Path(td) / "dist"
        inject_probe(source, probed)
        url = game_url(directory=probed)

        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=CHROME, headless=True)

            # Freeze animation frames to inspect the very first painted battle.
            first = browser.new_page(viewport={"width": 390, "height": 844})
            first.add_init_script("window.requestAnimationFrame = () => 0")
            first.goto(url + "?test")
            first.wait_for_function("window.__gs && battle.phase === 'fight' && battle.mobs.length > 0", polling=50)
            opening = first.evaluate("""() => ({phase: battle.phase, wave: S.wave,
              visible: battle.mobs.some(m => m.x < 430), scale: battleSpriteScale(), height: battle.viewH})""")
            check(opening["wave"] == 1 and opening["visible"] and 1 < opening["scale"] <= 1.5,
                  "first frame has a visible wave and larger sprites on a tall screen", opening)
            sizes = first.evaluate("""() => {
              const w = battle.viewW, h = battle.viewH;
              battle.viewW = 390; battle.viewH = 200; const short = battleSpriteScale();
              battle.viewH = 2000; const tall = battleSpriteScale();
              battle.viewW = w; battle.viewH = h;
              return {short, tall};
            }""")
            check(sizes == {"short": 1, "tall": 1.5}, "sprite scaling has compact and tall-screen limits", sizes)
            first.close()

            def open_page(width: int, height: int):
                ctx = browser.new_context(viewport={"width": width, "height": height}, device_scale_factor=1 if width >= 860 else 2)
                pg = ctx.new_page()
                errs: list[str] = []
                pg.on("pageerror", lambda e: errs.append(str(e)))
                pg.goto(url + "?test", wait_until="domcontentloaded")
                pg.wait_for_function("window.__gs")
                pg.wait_for_timeout(400)
                pg.evaluate(
                    """() => {
                      __gs.grant('danbi', 1, 0);
                      __gs.grant('tani', 1, 0);
                      __gs.grant('haneul', 1, 0);
                      __gs.setNames(true);
                      __gs.tab('battle');
                      __gs.farmStage();
                    }"""
                )
                pg.wait_for_timeout(400)
                return pg, errs

            def snap(pg):
                pg.evaluate("() => { resizeCanvas && 0; }")
                # wait a couple of frames so draw() can resize + relayout
                pg.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")
                return pg.evaluate("() => __gs.unitPos()")

            def assert_ground(pg, name: str, errs: list[str]) -> dict:
                s = snap(pg)
                dy = worst_dy(s)
                check(not errs, name + " no page errors", errs)
                check(len(s.get("party") or []) == 4, name + " party of 4", [p.get("id") for p in (s.get("party") or [])])
                check(dy <= TOL_PX, name + " feet within 2px of groundY",
                      {"maxDyCss": round(dy, 3), "view": [s.get("viewW"), s.get("viewH")],
                       "compact": s.get("compact"), "challengeHidden": s.get("challengeHidden"),
                       "party": s.get("party")})
                return s

            # --- 390x844 ---
            pg, errs = open_page(390, 844)
            s0 = assert_ground(pg, "390 challenge shown (farmStage)", errs)
            pg.evaluate("() => { const S=__gs.state(); S.pendingStage=false; S.farmBoss=false; __gs.tab('battle'); }")
            pg.wait_for_timeout(300)
            s1 = assert_ground(pg, "390 challenge hidden", errs)
            check(s0["viewH"] == s1["viewH"], "390 challenge visibility does not resize the field")
            # show again
            pg.evaluate("() => { const S=__gs.state(); S.pendingStage=true; S.step=stageStepCount(S.stage)-1; __gs.tab('battle'); }")
            pg.wait_for_timeout(300)
            assert_ground(pg, "390 challenge shown again", errs)
            pg.evaluate("() => __gs.tab('train')")
            pg.wait_for_timeout(300)
            assert_ground(pg, "390 offscreen combat keeps ground coordinates", errs)
            # Mobile tabs take the game area and keep the battle running offscreen.
            views = pg.evaluate("""() => ['enhance','train','party','skill','shop'].map(t => {
              __gs.state().tutorial = -1;
              __gs.tab(t);
              const bounds = id => document.getElementById(id).getBoundingClientRect();
              return { t, tab: __gs.state().tab, fills: Math.abs(bounds('panel').height - bounds('game-main').height) < 1,
                field: bounds('field-wrap').height, skills: bounds('skills').height, challenge: bounds('btn-boss-challenge').height };
            })""")
            check(all(v["t"] == v["tab"] and v["fills"] and v["field"] == v["skills"] == v["challenge"] == 0
                      for v in views), "390 each mobile tab fills the area between the HUD and navigation", views)
            order = pg.evaluate("""() => [...document.querySelectorAll('#nav button')]
              .filter(btn => btn.offsetWidth > 0).map(btn => btn.dataset.tab)""")
            check(order == ["train", "enhance", "battle", "party", "skill"], "390 battle is the center navigation button", order)
            pg.locator('#nav [data-tab="battle"]').click()
            pg.locator("#btn-shop").click()
            check(pg.locator("#btn-shop").get_attribute("aria-current") == "page"
                  and pg.locator("#pane-shop").is_visible(), "390 shop opens from the HUD")
            pg.locator('#nav [data-tab="battle"]').click()
            pg.evaluate("""() => {
              __gs.go(2, stageMidBossStep(2), 3);
              spawnWave();
              const boss = battle.mobs.find(m => m.boss);
              boss.hp = boss.maxhp = 1e9;
            }""")
            pg.wait_for_function("battle.bossTicking && battle.bossTimer > 0")
            healthy = pg.evaluate("[canvas().width, canvas().height]")
            pg.evaluate("__gs.tab('enhance')")
            pg.wait_for_function("!document.getElementById('nav-battle-status').hidden")
            remaining = pg.evaluate("battle.bossTimer")
            pg.wait_for_function("t => battle.bossTimer < t", arg=remaining)
            check(pg.locator("#nav-battle-status").inner_text() == "보스전 중"
                  and pg.evaluate("[canvas().width, canvas().height]") == healthy,
                  "390 boss timer advances offscreen and the battle button shows its status")
            nav_bg = pg.evaluate("""() => [...document.querySelectorAll('#nav [data-tab="battle"], #nav [data-tab="party"]')]
              .map(b => [b.classList.contains('ready'), getComputedStyle(b).backgroundColor])""")
            check(not nav_bg[0][0] and nav_bg[0][1] == nav_bg[1][1],
                  "390 battle tab is not gold when it is neither selected nor ready", nav_bg)
            forge = pg.evaluate("""() => {
              const portrait = document.querySelector('#enh-char img');
              const center = portrait.getBoundingClientRect();
              const slots = [...document.querySelectorAll('#enh-grid .gslot')].map(slot => {
                const rect = slot.getBoundingClientRect();
                return [slot.dataset.slot, rect.width, rect.height, rect.right <= center.left, rect.left >= center.right];
              });
              return { slots, portrait: portrait.naturalWidth > 0 && center.width > 0 && center.height > 0 };
            }""")
            check(forge["portrait"]
                  and [name for name, _, _, left, _ in forge["slots"] if left] == ["helm", "armor", "gloves"]
                  and [name for name, _, _, _, right in forge["slots"] if right] == ["cape", "weapon", "boots"]
                  and all(w >= 44 and h >= 44 for _, w, h, _, _ in forge["slots"]),
                  "390 forge slots flank the silhouette with 44px touch targets", forge)
            pg.locator('.gslot[data-slot="armor"]').click()
            check(pg.locator('.gslot[data-slot="armor"]').get_attribute("aria-pressed") == "true"
                  and "갑옷" in pg.locator("#enh-item-name").inner_text(),
                  "390 forge selection updates item details")
            pg.locator('#nav [data-tab="battle"]').click()
            pg.wait_for_timeout(300)
            assert_ground(pg, "390 back to battle", errs)
            pg.context.close()

            # GS-044: measure actual button boxes in each main view and common dialogs.
            # Also probe both horizontal edges of every HUD action with ranking enabled;
            # a nominally large box is not useful if a neighbour intercepts its touches.
            for width in (360, 390):
                touch, touch_errs = open_page(width, 844)
                touch.add_style_tag(content="*, *::before, *::after { animation: none !important; transition: none !important; }")
                touch.evaluate("__gs.state().tutorial = -1; document.getElementById('btn-rank').hidden = false")

                def audit_buttons(label):
                    small = touch.evaluate("""() => [...document.querySelectorAll('button')].filter(b => {
                      const r = b.getBoundingClientRect(), style = getComputedStyle(b);
                      return r.width > 0 && r.height > 0 && style.visibility === 'visible'
                        && (r.width < 43.99 || r.height < 43.99);
                    }).map(b => ({name: b.id || b.className || b.textContent.trim(),
                      width: b.getBoundingClientRect().width, height: b.getBoundingClientRect().height}))""")
                    check(not small, f"{width} {label}: visible buttons have 44px touch boxes", small)

                for tab in ('battle', 'train', 'enhance', 'party', 'skill', 'shop'):
                    touch.evaluate("tab => __gs.tab(tab)", tab)
                    audit_buttons(tab)
                touch.evaluate("__gs.tab('battle')")
                hit = touch.evaluate("""() => [...document.querySelectorAll('#hud-actions button')]
                  .filter(b => b.getBoundingClientRect().width > 0).map(b => {
                    const r = b.getBoundingClientRect(), y = (r.top + r.bottom) / 2;
                    return {id:b.id, left:r.left, right:r.right, hit:[r.left + 1, r.right - 1].every(x => {
                      const e = document.elementFromPoint(x, y); return e === b || b.contains(e);
                    })};
                  })""")
                check(all(x['hit'] and x['left'] >= 0 and x['right'] <= width for x in hit),
                      f"{width} HUD action edges do not overlap or leave the viewport", hit)
                for opener, closer, label in (('#btn-settings', '#settings-close', 'settings'),
                    ('#btn-summon', '#summon-close', 'summon'), ('#btn-mission', '#mission-close', 'mission'),
                    ('#btn-mail', '#mail-close', 'mail')):
                    touch.locator(opener).click()
                    audit_buttons(label)
                    touch.locator(closer).click()
                touch.evaluate("__gs.tab('enhance')")
                touch.locator('#btn-gear-bag').click()
                audit_buttons('gear bag')
                touch.locator('#gear-bag-close').click()
                check(not touch_errs, f"{width} touch audit has no page errors", touch_errs)
                touch.context.close()

            # #200: the story card and party health keep the field controls pressable.
            for width in (360, 390, 430):
                pg, errs = open_page(width, 844)
                pg.evaluate("__gs.state().tutorial = -1; __gs.go(24, 1); S.pendingStage = true; renderUI(); showMineStory('stage', 24)")
                summary = pg.locator('#battle-party summary')
                check(summary.bounding_box()['height'] >= 44, f"{width} party health has a 44px touch target")
                summary.click()
                pg.wait_for_timeout(300)
                blocked = pg.evaluate("""() => ['btn-boss-challenge', 'btn-auto', ...[...document.querySelectorAll('#skill-row .sk')].map((b, i) => (b.id ||= 'sk-probe-' + i))]
                  .filter(id => { const b = document.getElementById(id), r = b.getBoundingClientRect();
                    const e = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2); return !(e === b || b.contains(e)); })""")
                story = pg.evaluate("!document.getElementById('mine-story').hidden")
                check(story and not blocked, f"{width} story card and party health leave the field controls pressable", blocked)
                field = pg.evaluate("""() => { const f = document.getElementById('battle-scene').getBoundingClientRect(), l = document.getElementById('battle-party-list').getBoundingClientRect();
                  return (l.width * l.height) / (f.width * f.height); }""")
                alpha = pg.evaluate("parseFloat((getComputedStyle(document.getElementById('battle-party-list')).backgroundColor.match(/[\\d.]+(?=\\))/) || [1])[0])")
                check(field < 0.2 and alpha < 0.8, f"{width} open party health is small and see-through", [round(field, 2), alpha])
                if width == 360:
                    pg.evaluate("S.auto = false; battle.party.find(p => p.id === 'roro').skillCd = 5; renderUI()")
                    pg.locator('.sk[data-hid=roro]').click()
                    pg.wait_for_selector('.sk[data-hid=roro].queued')
                    queued = pg.locator('.sk[data-hid=roro] .skill-state').evaluate("""el => ({
                        remaining: Number(el.textContent), badge: getComputedStyle(el, '::after').content,
                    })""")
                    check(queued['remaining'] > 0 and '예약' in queued['badge'], "mobile queued skill marks the icon alongside cooldown", queued)
                shop = pg.locator('#btn-shop').bounding_box()
                pg.locator('#btn-settings').click()
                settings = pg.get_by_role('dialog', name='설정')
                check(settings.is_visible(), f"{width} settings open")
                pg.mouse.click(shop['x'] + shop['width'] / 2, shop['y'] + shop['height'] / 2)
                check(settings.is_hidden() and pg.evaluate("S.tab === 'battle'") and not errs,
                      f"{width} backdrop closes settings without activating the shop", errs)
                pg.context.close()

            pg, errs = open_page(360, 640)
            pg.locator('#nav [data-tab="enhance"]').click()
            button = pg.locator("#btn-enh")
            check(pg.evaluate("""() => {
              const pane = document.getElementById('pane-enhance');
              const action = document.getElementById('btn-enh').getBoundingClientRect();
              return pane.scrollTop === 0 && pane.scrollHeight === pane.clientHeight
                && action.bottom <= pane.getBoundingClientRect().bottom;
            }"""), "360×640 basic reinforcement fits without scrolling")
            button.click()
            check(pg.locator("#enh-overlay").is_visible() and not errs, "360×640 reinforcement starts", errs)
            pg.context.close()

            pg, errs = open_page(320, 568)
            pg.evaluate("document.getElementById('btn-rank').hidden = false")
            pg.locator('#nav [data-tab="enhance"]').click()
            check(pg.evaluate("""() => {
              const hud = document.getElementById('hud');
              const pane = document.getElementById('pane-enhance');
              const action = document.getElementById('btn-enh');
              return hud.scrollWidth <= hud.clientWidth && pane.scrollTop === 0
                && action.getBoundingClientRect().bottom <= pane.getBoundingClientRect().bottom;
            }""") and not errs, "320×568 HUD with ranking and reinforcement action both fit", errs)
            pg.locator('#nav [data-tab="battle"]').click()
            challenge = pg.locator("#btn-boss-challenge")
            pg.wait_for_function("document.querySelector('#btn-boss-challenge img').naturalWidth > 0")
            check(pg.evaluate("""() => {
              const r = id => document.getElementById(id).getBoundingClientRect();
              const field = r('battle-scene'), button = r('btn-boss-challenge'), wave = r('wave-tag');
              return Math.abs((button.left + button.right) - (field.left + field.right)) < 2
                && button.top - field.top < 16 && button.height >= 44 && button.right <= wave.left;
            }"""), "320×568 challenge is centered above the field and clear of the wave tag")
            challenge.click()
            check(pg.evaluate("S.step === stageStepCount(S.stage) && !S.pendingStage") and challenge.is_hidden(), "stage challenge starts from the field button")
            pg.evaluate("S.step = stageMidBossStep(S.stage)-1; S.farmBoss = true; renderUI()")
            check(challenge.inner_text() == "재도전", "retry label is shown for a mid-boss")
            check(challenge.locator("img").is_visible(), "the boss icon stays visible on retry")
            challenge.click()
            check(pg.evaluate("S.step === stageMidBossStep(S.stage) && !S.farmBoss"), "mid-boss retry starts from the field button")

            pg.evaluate("__gs.go(40, 19); S.pendingStage = true; renderBattleStatus()")
            check(challenge.get_attribute('aria-label') == '바위왕 도전하기', "chapter challenge names the mine boss")
            boss_layout = pg.evaluate("""() => {
                __gs.go(40, 20, 3);
                spawnWave();
                const boss = battle.mobs.find(mob => mob.boss);
                boss.barrier = { until: battle.time + 5, actions: new Set() };
                renderBattleStatus();
                gearNote({ slot: 'weapon', grade: 1, ilv: 1, quality: 1 }, {});
                const banner = document.getElementById('boss-banner');
                const notes = document.getElementById('gear-notes');
                return { name: document.getElementById('boss-name').textContent,
                    goal: document.getElementById('stage-goal').textContent,
                    clear: notes.getBoundingClientRect().top >= banner.getBoundingClientRect().bottom };
            }""")
            check(boss_layout['clear'] and boss_layout['goal'] == boss_layout['name'] == '바위왕',
                  "320×568 loot notices leave boss health and its pattern hint visible", boss_layout)

            pg.set_viewport_size({"width": 320, "height": 400})
            trigger = pg.locator('#btn-settings')
            trigger.press('Enter')
            settings = pg.get_by_role('dialog', name='설정')
            close = pg.locator('#settings-close')
            bounds = settings.bounding_box()
            check(bounds and bounds['x'] >= 0 and bounds['y'] >= 0 and bounds['x'] + bounds['width'] <= 320
                  and bounds['y'] + bounds['height'] <= 400,
                  "320×400 settings stay within the viewport", bounds)
            check(pg.evaluate("document.activeElement.id === 'settings-close'")
                  and trigger.get_attribute('aria-expanded') == 'true', "opening settings moves focus to Close")
            names = pg.locator('#opt-names')
            was_checked = names.is_checked()
            pg.keyboard.press('Tab')
            check(pg.evaluate("document.activeElement.id === 'opt-names'"), "Tab reaches the first setting")
            pg.keyboard.press('Space')
            check(names.is_checked() != was_checked, "Space toggles the focused switch")
            switches = settings.locator('label:has(input[type=checkbox]):visible')
            check(switches.count() >= 2 and all(row.bounding_box()['height'] >= 44 for row in switches.all()),
                  "320×400 settings switches have 44px touch rows")
            before = close.bounding_box()
            scrolled = pg.locator('#settings-body').evaluate('body => { body.scrollTop = body.scrollHeight; return body.scrollTop; }')
            check(scrolled > 0 and close.bounding_box() == before, "settings scroll below the fixed Close button")
            pg.keyboard.press('Escape')
            pg.wait_for_function("document.getElementById('btn-settings').getAttribute('aria-expanded') === 'false'")
            check(settings.is_hidden() and pg.evaluate("document.activeElement.id === 'btn-settings'") and not errs,
                  "Escape dismisses settings and restores trigger focus", errs)
            pg.context.close()

            # --- wide 1100x800 ---
            pg, errs = open_page(1100, 800)
            s1 = assert_ground(pg, "wide challenge shown (farmStage)", errs)
            check(s1["challengeHidden"] is False, "wide challenge button visible")
            pg.evaluate("() => { const S=__gs.state(); S.pendingStage=false; S.farmBoss=false; __gs.tab('battle'); }")
            pg.wait_for_timeout(300)
            s2 = assert_ground(pg, "wide challenge hidden", errs)
            check(s2["viewH"] == s1["viewH"], "wide challenge visibility does not resize the field")
            pg.evaluate("() => { const S=__gs.state(); S.pendingStage=true; S.step=stageStepCount(S.stage)-1; __gs.tab('battle'); }")
            pg.wait_for_timeout(300)
            assert_ground(pg, "wide challenge shown again", errs)
            pg.evaluate("() => __gs.tab('train')")
            pg.wait_for_timeout(300)
            assert_ground(pg, "wide train tab compact", errs)
            check(pg.locator("#field-wrap").is_visible() and pg.locator('#nav [data-tab="shop"]').is_visible()
                  and not pg.locator("#btn-shop").is_visible() and pg.locator("#btn-boss-challenge").is_visible(),
                  "wide view keeps the battle, bottom shop and challenge button on a growth tab")
            pg.locator("#btn-boss-challenge").click()
            check(pg.evaluate("S.tab === 'battle' && S.step === stageStepCount(S.stage) && !S.pendingStage"),
                  "wide challenge from a growth tab starts the boss and returns to battle")
            pg.evaluate("() => __gs.tab('battle')")
            pg.wait_for_timeout(300)
            assert_ground(pg, "wide back to battle", errs)
            # skill cooldown text used to sit under the label and collapse when ready, shaking the panel by 13px
            pg.context.close()
            # a fresh roro-only game: with one skill its countdown text is often empty, which is when the row shrank
            pg = browser.new_context(viewport={"width": 1280, "height": 800}).new_page()
            pg.goto(url + "?test")
            pg.wait_for_function("window.__gs")
            pg.wait_for_timeout(800)
            ys = pg.evaluate("""() => new Promise(res => { const ys = new Set(); let n = 0;
              const tick = () => { ys.add(Math.round(document.getElementById('panel').getBoundingClientRect().y));
                if (performance.now() - t0 < 6000) requestAnimationFrame(tick); else res([...ys]); }; const t0 = performance.now(); tick(); })""")
            check(len(ys) == 1, "1280 panel holds still while skills cool down", ys)
            pg.context.close()
            browser.close()

    if fails:
        print(len(fails), "relayout checks failed")
        return 1
    print("all relayout checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
