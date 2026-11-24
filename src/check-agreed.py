#!/usr/bin/env python3
"""Regression checks for agreed mobile controls and skin ownership rules."""
import os
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=str(root)))
threading.Thread(target=server.serve_forever, daemon=True).start()
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome-stable'))
        page = browser.new_page(viewport={'width': 390, 'height': 844})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(f'http://127.0.0.1:{server.server_port}/index.html')
        page.wait_for_function('window.__gs !== undefined')
        page.wait_for_timeout(500)
        assert page.locator('#game-main').evaluate('(e) => e.scrollHeight <= e.clientHeight')
        assert not page.locator('#speeds').is_visible()
        for name in ['enhance', 'train', 'party', 'skill', 'shop']:
            page.locator(f'[data-tab="{name}"]').click()
            page.locator(f'[data-tab="{name}"]').click()
            assert page.evaluate('__gs.state().tab') == 'battle'
        page.locator('[data-tab="shop"]').click()
        page.locator('[data-shop-tab="skins"]').click()
        assert page.locator('#shop-skins').is_visible()
        assert page.locator('[data-buyskin="saebyeol-xmas"]').first.is_disabled()
        assert page.evaluate('''() => { const s = __gs.state(); s.gold = 1e9; const before = s.gold;
            __gs.buySkin('saebyeol-xmas', 'gold'); return s.gold === before && !s.skins['saebyeol-xmas']; }''')
        page.evaluate("__gs.grant('saebyeol'); __gs.buySkin('saebyeol-xmas', 'gold')")
        assert page.evaluate("!!__gs.state().skins['saebyeol-xmas']")
        page.locator('#btn-summon').click()
        assert page.locator('.summon-bg').evaluate("e => getComputedStyle(e).objectFit") == 'contain'
        page.set_viewport_size({'width': 1100, 'height': 800})
        assert page.locator('.summon-bg').evaluate('e => e.naturalWidth') != 720
        assert not errors, errors
        browser.close()
    print('PASS agreed mobile and shop behavior')
finally:
    server.shutdown()
