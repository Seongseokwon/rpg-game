#!/usr/bin/env python3
"""Cloud preview smoke test with a deterministic authentication/save server."""
import os
import subprocess
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from check_env import chrome_path
root = Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory() as temp:
    html = Path(temp) / 'index.html'
    env = {**os.environ, 'SUPABASE_URL':'https://example.invalid', 'SUPABASE_PUBLISHABLE_KEY':'public-test-key'}
    subprocess.run(['python3', str(root/'src/pack.py'), '--cloud', '--prod', '--output', str(html)], env=env, check=True)
    content = html.read_text(encoding='utf-8')
    assert content.count('window.__CLOUD_CONFIG=') == 1
    html.write_text(content.replace('window.__CLOUD_CONFIG=', 'SupabaseSDK = window.__fakeSDK; window.__CLOUD_CONFIG=', 1), encoding='utf-8')
    server = ThreadingHTTPServer(('127.0.0.1',0), partial(SimpleHTTPRequestHandler, directory=temp))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=chrome_path())
            page = browser.new_page(viewport={'width':390,'height':844})
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.add_init_script('''(() => {
              const id = 'test-account';
              if (!localStorage.getItem('goddess-spring-v03')) localStorage.setItem('goddess-spring-v03', JSON.stringify({ver:4,gold:999999}));
              const session = () => ({access_token:'fake', user:{id,is_anonymous:true}});
              window.__fakeSDK = {createClient: () => ({auth:{
                getSession: async () => ({data:{session:localStorage.getItem('mock-login') && !sessionStorage.getItem('mock-session-removed') ? session() : null}}),
                refreshSession: async () => sessionStorage.getItem('mock-refresh-offline')
                  ? {data:{session:null},error:{name:'AuthRetryableFetchError'}}
                  : {data:{session:null},error:{code:'refresh_token_not_found'}},
                signInAnonymously: async () => {localStorage.setItem('mock-login','1'); return {data:{session:session()}}},
                signInWithOAuth: async () => {window.__oauthCalled = true; return {error:null}},
                signOut: async () => {localStorage.removeItem('mock-login'); return {error:null}}
              }})};
              const oldFetch = window.fetch;
              window.fetch = (url, options) => String(url).startsWith('https://example.invalid/functions/v1/save')
                ? Promise.resolve(new Response(JSON.stringify(sessionStorage.getItem('mock-session-replaced') ? {error:'session_replaced'} : String(url).includes('operation=activate') ? {active:true} : options?.method === 'POST' ? {revision:1,server_time:'now'} : (sessionStorage.getItem('mock-conflict') ? {save:{revision:2,data:{ver:4,gold:15}}} : {save:null})), {status:sessionStorage.getItem('mock-session-unauthorized') ? 401 : sessionStorage.getItem('mock-session-replaced') ? 409 : 200}))
                : oldFetch(url,options);
            })()''')
            page.goto(f'http://127.0.0.1:{server.server_port}/')
            page.wait_for_function("!document.getElementById('cloud-google').disabled")
            assert page.locator('#cloud-start').is_visible()
            assert page.locator('#cloud-google').is_visible()
            assert page.locator('#cloud-guest').is_visible()
            page.screenshot(path='/tmp/rpg-cloud-start-390.png')
            page.locator('#cloud-google').click()
            assert page.evaluate('window.__oauthCalled === true')
            page.reload(); page.wait_for_function("!document.getElementById('cloud-google').disabled")
            page.locator('#cloud-guest').click()
            page.wait_for_function("document.getElementById('cloud-start').hidden")
            page.wait_for_timeout(800)
            assert page.locator('#field').is_visible()
            assert page.locator('#cur-gold span').text_content() == '0'
            assert page.evaluate("JSON.parse(localStorage.getItem('goddess-spring-v03')).gold") == 999999
            assert page.evaluate("window.__CLOUD_SAVE_KEY") == 'goddess-spring-account-v1:test-account'
            page.reload(); page.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame")
            page.evaluate("sessionStorage.setItem('mock-session-removed','1'); document.dispatchEvent(new Event('visibilitychange'))")
            page.wait_for_function("document.getElementById('cloud-start-status').textContent.includes('다른 기기')")
            assert page.evaluate("localStorage.getItem('mock-login')") is None
            assert page.evaluate("Object.keys(localStorage).some(k => k.endsWith(':pending'))")
            page.evaluate("sessionStorage.removeItem('mock-session-removed'); localStorage.setItem('mock-login','1')")
            page.reload(); page.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame")
            page.evaluate("sessionStorage.setItem('mock-session-unauthorized','1'); sessionStorage.setItem('mock-refresh-offline','1'); document.dispatchEvent(new Event('visibilitychange'))")
            page.wait_for_timeout(300)
            assert page.locator('#cloud-start').is_hidden()
            page.evaluate("sessionStorage.removeItem('mock-refresh-offline'); document.dispatchEvent(new Event('visibilitychange'))")
            page.wait_for_function("document.getElementById('cloud-start-status').textContent.includes('다른 기기')")
            assert page.evaluate("localStorage.getItem('mock-login')") is None
            assert page.evaluate("Object.keys(localStorage).some(k => k.endsWith(':pending'))")
            page.evaluate("sessionStorage.removeItem('mock-session-unauthorized')")
            page.evaluate("sessionStorage.removeItem('mock-session-removed'); localStorage.setItem('mock-login','1')")
            page.reload(); page.wait_for_function("document.getElementById('cloud-start').hidden")
            page.evaluate("""() => {
              localStorage.setItem('goddess-spring-account-v1:test-account', JSON.stringify({ver:4,gold:42}));
              sessionStorage.setItem('mock-conflict','1');
              // The injected snapshot represents a previous run, not the current in-memory game.
              window.__persistGame = null;
            }""")
            page.reload(); page.wait_for_function("document.getElementById('cloud-conflict').open")
            assert page.evaluate("JSON.parse(localStorage.getItem('goddess-spring-account-v1:test-account')).gold") == 42
            with page.expect_navigation():
                page.locator('#cloud-use-server').click()
            page.wait_for_function("JSON.parse(localStorage.getItem('goddess-spring-account-v1:test-account')).gold === 15")
            assert page.evaluate("JSON.parse(localStorage.getItem('goddess-spring-account-v1:test-account-conflict-backup')).gold") == 42
            page.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame")
            page.evaluate("sessionStorage.setItem('mock-session-replaced','1'); document.dispatchEvent(new Event('visibilitychange'))")
            page.wait_for_function("document.getElementById('cloud-start-status').textContent.includes('다른 기기')")
            assert page.locator('#cloud-start').is_visible()
            assert page.evaluate("localStorage.getItem('mock-login')") is None
            assert page.evaluate("Object.keys(localStorage).some(k => k.endsWith(':pending'))")
            page.screenshot(path='/tmp/rpg-cloud-guest.png')
            # A page-exit keepalive upload that lands after unload must not look like a conflict.
            context = browser.new_context(viewport={'width':390,'height':844})
            landed = context.new_page()
            landed.on('pageerror', lambda e: errors.append(str(e)))
            landed.add_init_script('''(() => {
              const id = 'test-account';
              localStorage.setItem('mock-login','1');
              const session = () => ({access_token:'fake', user:{id,is_anonymous:true}});
              window.__fakeSDK = {createClient: () => ({auth:{
                getSession: async () => ({data:{session:session()}}),
                refreshSession: async () => ({data:{session:session()}}),
                signOut: async () => ({error:null})
              }})};
              const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {status}));
              // jsonb does not keep key order; return stored objects with their keys reversed.
              const reorder = v => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reorder(x)])) : v;
              const oldFetch = window.fetch;
              window.fetch = (url, options = {}) => {
                if (!String(url).startsWith('https://example.invalid/functions/v1/save')) return oldFetch(url, options);
                if (String(url).includes('operation=activate')) return reply({active:true});
                const stored = JSON.parse(localStorage.getItem('mock-server') || 'null');
                if (options.method !== 'POST') return reply({save: stored && {...stored, data: reorder(stored.data)}, server_time: new Date().toISOString()});
                const body = JSON.parse(options.body);
                if (body.base_revision !== (stored ? stored.revision : 0)) return reply({conflict:true, revision: stored ? stored.revision : 0}, 409);
                const revision = body.base_revision + 1;
                localStorage.setItem('mock-server', JSON.stringify({revision, save_ver: body.save_ver, data: body.data, device_id: body.device_id, server_saved_at: new Date().toISOString()}));
                localStorage.setItem('mock-server-writes', String(Number(localStorage.getItem('mock-server-writes') || 0) + 1));
                // The write is persisted, but the unloading page never sees the response.
                return options.keepalive ? new Promise(() => {}) : reply({revision, server_time: new Date().toISOString()});
              };
            })()''')
            landed.goto(f'http://127.0.0.1:{server.server_port}/')
            landed.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame")
            landed.evaluate('window.__persistGame()')  # urgent save: uploads after 3 seconds
            landed.wait_for_function("localStorage.getItem('mock-server') && !Object.keys(localStorage).some(k => k.endsWith(':pending'))", timeout=10000)
            landed.wait_for_timeout(5600)  # a non-urgent 5-second save leaves a pending snapshot behind
            assert landed.evaluate("Object.keys(localStorage).some(k => k.endsWith(':pending'))")
            writes = int(landed.evaluate("localStorage.getItem('mock-server-writes')"))
            landed.reload(); landed.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame")
            landed.wait_for_function("document.getElementById('cloud-state').textContent !== ''")
            landed.wait_for_timeout(500)
            assert int(landed.evaluate("localStorage.getItem('mock-server-writes')")) == writes + 1, 'page exit should upload once'
            assert not landed.evaluate("document.getElementById('cloud-conflict').open"), 'landed keepalive upload shown as conflict'
            server_revision = landed.evaluate("JSON.parse(localStorage.getItem('mock-server')).revision")
            local_revision = landed.evaluate("JSON.parse(localStorage[Object.keys(localStorage).find(k => k.endsWith(':meta'))]).revision")
            assert local_revision == server_revision, (local_revision, server_revision)
            # A genuine change from another device still opens the conflict dialog.
            landed.evaluate("""() => {
              const stored = JSON.parse(localStorage.getItem('mock-server'));
              localStorage.setItem('mock-server', JSON.stringify({...stored, revision: stored.revision + 5, data: {...stored.data, gold: 123456789}}));
            }""")
            landed.reload(); landed.wait_for_function("document.getElementById('cloud-conflict').open")
            context.close()
            assert not errors, errors
            browser.close()
        print('PASS cloud start: first launch, guest session and restored session')
    finally: server.shutdown()
