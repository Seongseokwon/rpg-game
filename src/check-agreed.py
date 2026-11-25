#!/usr/bin/env python3
"""Regression checks for agreed mobile controls and skin ownership rules."""
import os
from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import dist, serve

server = serve(dist('device'))
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path())
        page = browser.new_page(viewport={'width': 390, 'height': 844})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(f'http://127.0.0.1:{server.server_port}/index.html')
        page.wait_for_function('window.__gs !== undefined')
        page.evaluate('__gs.state().tutorial = -1')  # check every tab as an existing player; check-unlock covers locked tabs
        page.wait_for_timeout(500)
        assert page.locator('#game-main').evaluate('(e) => e.scrollHeight <= e.clientHeight')
        assert page.locator('#speeds').count() == 0
        for width, height in [(390, 844), (375, 667)]:
            page.set_viewport_size({'width': width, 'height': height})
            page.locator('#battle-party summary').click()
            assert page.evaluate("""() => {
                const d = document.querySelector('#battle-party').getBoundingClientRect();
                return ['#stage-count', '#st-name'].every(sel => {
                    const e = document.querySelector(sel).getBoundingClientRect();
                    return d.right <= e.left || d.left >= e.right || d.bottom <= e.top || d.top >= e.bottom;
                });
            }""")
            assert page.locator('#game-main').evaluate('(e) => e.scrollHeight <= e.clientHeight')
            page.locator('#battle-party summary').click()
        for name in ['enhance', 'train', 'party', 'skill', 'shop']:
            page.locator(f'[data-tab="{name}"]').click()
            page.locator(f'[data-tab="{name}"]').click()
            assert page.evaluate('__gs.state().tab') == 'battle'
        page.locator('[data-tab="shop"]').click()
        page.locator('[data-shop-tab="skins"]').click()
        assert page.locator('#shop-skins').is_visible()
        assert page.locator('[data-buyskin="saebyeol-xmas"]').first.is_disabled()
        info = page.locator('[data-buyskin="saebyeol-xmas"]').first.locator('xpath=../..').locator('.info span')
        assert info.count() == 2 and info.nth(0).evaluate('(e) => getComputedStyle(e).display') == 'block'
        assert page.evaluate('''() => { const s = __gs.state(); s.gold = 1e9; const before = s.gold;
            __gs.buySkin('saebyeol-xmas', 'gold'); return s.gold === before && !s.skins['saebyeol-xmas']; }''')
        page.evaluate("""() => { const s = __gs.state(); s.skins['saebyeol-xmas'] = true;
            s.skinEq.saebyeol = 'saebyeol-xmas'; __gs.save(); }""")
        page.reload()
        page.wait_for_function('window.__gs !== undefined')
        assert page.evaluate("!__gs.state().skins['saebyeol-xmas'] && !__gs.state().skinEq.saebyeol")
        page.evaluate("__gs.grant('saebyeol')")
        assert page.evaluate("__gs.spriteKeyFor('saebyeol') === 'saebyeol'")
        page.evaluate("__gs.buySkin('saebyeol-xmas', 'gold')")
        assert page.evaluate("!!__gs.state().skins['saebyeol-xmas']")
        page.evaluate('__gs.away(3600000)')
        assert page.locator('#offline-modal .idle-rewards li:not(.idle-gear) img').count() == 4
        assert page.locator('#offline-modal .idle-rewards li:not(.idle-gear) img').last.evaluate('(e) => e.complete && e.naturalWidth > 0')
        page.locator('#offline-ok').click()
        page.locator('#btn-summon').click()
        assert page.locator('.summon-bg').evaluate("e => getComputedStyle(e).objectFit") == 'contain'
        page.set_viewport_size({'width': 1100, 'height': 800})
        # The resize swaps in the wide image; Chrome keeps the old naturalWidth until it loads, so wait for it
        # (reading it at once raced on CI, #60). A missing swap still fails, as a timeout.
        page.wait_for_function("(() => { const e = document.querySelector('.summon-bg'); return e.complete && e.naturalWidth > 0 && e.naturalWidth !== 720; })()", timeout=5000)
        assert not errors, errors
        browser.close()
    print('PASS agreed mobile and shop behavior')
finally:
    server.shutdown()
