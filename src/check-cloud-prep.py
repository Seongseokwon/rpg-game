#!/usr/bin/env python3
"""Validate non-destructive migration, future-save protection and production build."""
import json
import os
import subprocess
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory() as temp:
    for name, args in [('debug.html', []), ('prod.html', ['--prod'])]:
        subprocess.run(['python3', str(root / 'src/pack.py'), *args, '--output', str(Path(temp) / name)], check=True)
    server = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=temp))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome-stable'))
            page = b.new_page(); errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            url = f'http://127.0.0.1:{server.server_port}'
            page.goto(url + '/debug.html'); page.wait_for_function('window.__gs')
            for ver in [None, 0, 1, 2, 3, 4]:
                old = {'gold': 1234, 'party':['roro','hwasan'], 'owned':{'roro':{'star':1,'shards':0}, 'hwasan':{'star':3,'shards':7}}, 'gear':{'weapon':{'lv':8,'broken':False,'pity':2}}}
                if ver is not None: old['ver'] = ver
                page.evaluate("([key, val]) => localStorage.setItem(key, val)", ['goddess-spring-v03', json.dumps(old)])
                page.reload(); page.wait_for_function('window.__gs')
                state = page.evaluate('__gs.state()')
                assert state['ver'] == 4 and state['party'] == old['party'] and state['owned']['hwasan'] == old['owned']['hwasan']
                assert state['gold'] == 1234 and state['gear']['weapon']['lv'] == 8
            future = json.dumps({'ver':999, 'party':['roro'], 'gold':8765})
            page.evaluate("([key, val]) => localStorage.setItem(key, val)", ['goddess-spring-v03', future])
            page.reload(); page.wait_for_function('window.__gs')
            page.evaluate('__gs.save()')
            assert page.evaluate("localStorage.getItem('goddess-spring-v03')") == future
            page.goto(url + '/prod.html?test'); page.wait_for_timeout(1000)
            assert page.evaluate('window.__gs === undefined')
            assert page.evaluate('TEST_MODE === false')
            assert not errors, errors
            b.close()
        print('PASS cloud preparation: migrations, future save and production build')
    finally:
        server.shutdown()
