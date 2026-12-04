#!/usr/bin/env python3
"""Validate non-destructive migration, future-save protection and production build."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
from check_env import chrome_path, save_ver
from check_build import dist, serve
SAVE_VER = save_ver()
# window.__gs exists before the art has loaded; the buttons are wired after it (startGame's bind()), so a click
# right after __gs can be lost when the machine is slow.
READY = "window.__gs && !!document.getElementById('btn-settings').onclick"

# The device build keeps __gs for the migration checks; the cloud (production) build must drop it.
device = serve(dist('device'))
cloud = serve(dist('cloud'))
try:
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=chrome_path())
        page = b.new_page(); errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        url = f'http://127.0.0.1:{device.server_port}'
        page.goto(url + '/index.html'); page.wait_for_function(READY)
        # #192: the monster scaling block is for ?test only; players never see it in settings.
        debug = "document.getElementById('btn-settings').click(), document.getElementById('balance-debug').textContent"
        assert page.evaluate(debug) == '', 'balance debug shown without ?test'
        page.goto(url + '/index.html?test'); page.wait_for_function(READY)
        assert '몬스터 스케일링' in page.evaluate(debug), 'balance debug missing under ?test'
        page.goto(url + '/index.html'); page.wait_for_function(READY)
        for ver in range(6):
            old = json.loads((Path(__file__).resolve().parent.parent / 'tests' / 'fixtures' / 'save' / f'v{ver}.json').read_text(encoding='utf-8'))
            page.evaluate("([key, val]) => localStorage.setItem(key, val)", ['goddess-spring-v03', json.dumps(old)])
            page.reload(); page.wait_for_function(READY)
            state = page.evaluate('__gs.state()')
            assert state['ver'] == SAVE_VER and state['party'] == old['party'] and state['owned']['hwasan'] == old['owned']['hwasan']
            assert state['gold'] == old['gold'] and state['gear']['weapon']['lv'] == 8
            assert state['highest'] == {'stage': 8, 'step': 3} and state['unknownFutureField'] == old['unknownFutureField']
        # Unversioned saves are treated as v0.
        old.pop('ver')
        page.evaluate("([key, val]) => localStorage.setItem(key, val)", ['goddess-spring-v03', json.dumps(old)])
        page.reload(); page.wait_for_function(READY)
        assert page.evaluate('__gs.state().ver') == SAVE_VER and page.evaluate('__gs.state().gold') == old['gold']
        # Legacy IDs are not playable, but the original remains recoverable.
        legacy = {'ver':2, 'gold':1234, 'party':['roro','removed','miri'],
                  'owned':{'roro':{'star':1,'shards':0}, 'removed':{'star':2,'shards':4}, 'miri':{'star':2,'shards':3}}}
        raw_legacy = json.dumps(legacy)
        page.evaluate("([key, val]) => localStorage.setItem(key, val)", ['goddess-spring-v03', raw_legacy])
        page.reload(); page.wait_for_function(READY); page.wait_for_timeout(300)
        assert page.evaluate("__gs.state().party") == ['roro', 'miri']
        assert page.evaluate("!('removed' in __gs.state().owned)")
        assert page.evaluate("localStorage.getItem('goddess-spring-v03-unknown-heroes')") == raw_legacy
        bad = '{broken JSON'
        page.evaluate("([key, val]) => localStorage.setItem(key, val)", ['goddess-spring-v03', bad])
        page.reload(); page.wait_for_function(READY)
        assert page.evaluate("Object.keys(localStorage).filter(k => k.startsWith('goddess-spring-v03-corrupt-')).length") == 1
        page.evaluate('__gs.state().gold = 777; __gs.save()')
        page.reload(); page.wait_for_function(READY)
        assert page.evaluate('__gs.state().gold') == 777
        assert page.evaluate("Object.keys(localStorage).filter(k => k.startsWith('goddess-spring-v03-corrupt-')).length") == 1
        future = json.dumps({'ver':999, 'party':['roro'], 'gold':8765})
        page.evaluate("([key, val]) => localStorage.setItem(key, val)", ['goddess-spring-v03', future])
        page.reload(); page.wait_for_function(READY)
        page.evaluate('__gs.save()')
        assert page.evaluate("localStorage.getItem('goddess-spring-v03')") == future
        page.goto(f'http://127.0.0.1:{cloud.server_port}/index.html?test'); page.wait_for_timeout(1000)
        assert page.evaluate('window.__gs === undefined')
        # game.js is a module in the Vite build, so TEST_MODE is not a page global; check the shipped code instead.
        shipped = ''.join(f.read_text(encoding='utf-8') for f in (dist('cloud') / 'assets').glob('*.js'))
        assert '__gs' not in shipped and 'TEST_MODE' not in shipped and '(=|&|$)' not in shipped, 'test entry points in production build'
        # #263: the settings test tools are not in the production markup at all.
        html = (dist('cloud') / 'index.html').read_text(encoding='utf-8')
        assert all(t not in html for t in ('settings-test-tools', 'btn-test-wealth', 'btn-reset-party', 'btn-reseed-mail', '테스트 재화')), 'test tools markup in production build'
        assert page.locator('#btn-settings').count() == 1
        assert not errors, errors
        b.close()
    print('PASS cloud preparation: migrations, future save and production build')
finally:
    device.shutdown(); cloud.shutdown()
