"""#37 app version and update checks.

Part A uses the packed build (pack.py) over HTTP with ?test so __gs can hold a reveal open.
Part B uses the Vite cloud build with a fake server for the save-before-reload and refusal paths.
"""
import base64, json, os, subprocess, tempfile, threading, time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from check_env import chrome_path

repo = Path(__file__).resolve().parent.parent
APP = json.loads((repo / 'package.json').read_text(encoding='utf-8'))['version']
major, minor, patch = map(int, APP.split('.'))
SOFT = f'{major}.{minor}.{patch + 1}'
FORCE = f'{major + 1}.0.0'
tmp = tempfile.TemporaryDirectory()
packed = Path(tmp.name) / 'packed'
dist = Path(tmp.name) / 'dist'
subprocess.run(['python3', str(repo / 'src/pack.py'), '--output', str(packed / 'index.html')], check=True, stdout=subprocess.DEVNULL)
env = {**os.environ, 'SUPABASE_URL': 'https://example.invalid', 'SUPABASE_PUBLISHABLE_KEY': 'public-test-key'}
subprocess.run(['npm', 'run', 'build', '--', '--outDir', str(dist)], cwd=repo, env=env, check=True, stdout=subprocess.DEVNULL)
for d in (packed, dist):
    shipped = json.loads((d / 'version.json').read_text(encoding='utf-8'))
    assert shipped['version'] == APP and isinstance(shipped['forceUpdate'], bool) and shipped['minClientVersion'], shipped
vercel = json.loads((repo / 'vercel.json').read_text(encoding='utf-8'))
cache = {h['source']: h['headers'][0]['value'] for h in vercel.get('headers', [])}
assert cache.get('/version.json') in ('no-store', 'no-cache') and cache.get('/') in ('no-store', 'no-cache') and cache.get('/index.html') in ('no-store', 'no-cache'), cache
assert 'immutable' in cache.get('/assets/(.*)', ''), cache
assert all(p.name == 'version.json' or p.name == 'index.html' or p.parent.name == 'assets' for p in dist.rglob('*') if p.is_file()), 'unhashed file outside assets/'
assert not list(dist.rglob('*sw*.js')) and 'serviceWorker' not in (dist / 'index.html').read_text(encoding='utf-8'), 'no service worker (#37)'
print('PASS build: version.json from package.json, cache headers, hashed assets, no service worker')


def serve(directory):
    srv = ThreadingHTTPServer(('127.0.0.1', 0), partial(SimpleHTTPRequestHandler, directory=str(directory)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def manifest(version, force=False, min_client='1.0.0'):
    return {'version': version, 'forceUpdate': force, 'minClientVersion': min_client}


HIDE = "Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});document.dispatchEvent(new Event('visibilitychange'))"
SHOW = "Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'});document.dispatchEvent(new Event('visibilitychange'))"
# Record, at the moment the page unloads, whether a bout or reveal was still running.
UNLOAD_PROBE = "addEventListener('beforeunload',()=>{try{sessionStorage.setItem('probe-unload',JSON.stringify({busy:window.__gs?window.__gs.updateBusy():null,at:Date.now()}))}catch(e){}})"

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=chrome_path())
    # ---------- Part A: packed build ----------
    srv = serve(packed)
    page = b.new_page(viewport={'width': 390, 'height': 844})
    errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
    loads = []; page.on('load', lambda _: loads.append(time.time()))
    state = {'manifest': manifest(APP), 'fail': False, 'hits': 0}
    def version_route(r):
        state['hits'] += 1
        if state['fail']: r.abort(); return
        r.fulfill(status=200, json=state['manifest'])
    page.route('**/version.json*', version_route)
    page.add_init_script(UNLOAD_PROBE)
    page.goto(f'http://127.0.0.1:{srv.server_port}/?test')
    page.wait_for_function('window.__gs && document.getElementById("app-version").textContent', timeout=15000)
    page.wait_for_timeout(800)
    assert state['hits'] >= 1, 'version.json not checked at start'
    page.locator('#btn-settings').click()
    assert page.locator('#app-version').inner_text() == f'버전 {APP}' and page.locator('#app-version').is_visible()
    page.locator('#btn-settings').click()
    assert not page.evaluate("document.getElementById('update-modal').open"), 'same version must do nothing'
    print('PASS settings shows the running version; same version does nothing')

    # Offline: a failed check stays quiet and retries when the connection returns.
    state['fail'] = True; hits = state['hits']
    page.evaluate(SHOW); page.wait_for_timeout(500)
    assert state['hits'] == hits + 1 and not page.evaluate("document.getElementById('update-modal').open")
    state['fail'] = False
    page.evaluate("window.dispatchEvent(new Event('online'))"); page.wait_for_timeout(500)
    assert state['hits'] == hits + 2, 'no recheck after the connection returned'
    assert not errors, errors
    print('PASS offline check: quiet failure, recheck on online')

    # Quiet (non-forced) update: never interrupts an open tab, applies after a return from the background.
    state['manifest'] = manifest(SOFT)
    page.evaluate("document.getElementById('btn-settings').click()")  # any interaction; nothing should happen
    page.wait_for_timeout(1500)
    assert len(loads) == 1 and not page.evaluate("document.getElementById('update-modal').open"), 'quiet update interrupted play'
    gold = page.evaluate('window.__gs.state().gold')
    page.evaluate(HIDE); page.wait_for_timeout(200)
    page.evaluate(SHOW)
    deadline = time.time() + 15
    while len(loads) < 2 and time.time() < deadline: page.wait_for_timeout(200)
    assert len(loads) == 2, 'quiet update did not reload after the return'
    page.wait_for_function('window.__gs', timeout=15000)
    probe = json.loads(page.evaluate("sessionStorage.getItem('probe-unload')"))
    assert probe['busy'] is False, 'reloaded during a bout or reveal'
    assert page.evaluate('window.__gs.state().gold') >= gold, 'progress lost across the update reload'
    # The served page is still the old build: the guard stops a reload loop.
    page.wait_for_timeout(600)
    page.evaluate(HIDE); page.evaluate(SHOW); page.wait_for_timeout(2500)
    assert len(loads) == 2, 'quiet update reload loop'
    print('PASS quiet update: no interruption, reload after return and save, no loop')

    # Forced update held behind a reveal: notice waits for the enhance result to close, then save and reload.
    page.evaluate("window.__gs.playEnhance('success')")
    assert page.evaluate('window.__gs.enhPhase()') is not None
    state['manifest'] = manifest(FORCE)
    page.evaluate(SHOW); page.wait_for_timeout(1200)
    assert len(loads) == 2, 'forced update reloaded during the enhance reveal'
    assert not page.evaluate("document.getElementById('update-modal').open"), 'notice covered the reveal'
    page.evaluate('window.__gs.closeEnhanceFx()')
    deadline = time.time() + 20
    while len(loads) < 3 and time.time() < deadline: page.wait_for_timeout(200)
    assert len(loads) == 3, 'forced update did not reload'
    page.wait_for_function('window.__gs', timeout=15000)
    probe = json.loads(page.evaluate("sessionStorage.getItem('probe-unload')"))
    assert probe['busy'] is False, 'forced reload cut a bout or reveal'
    # Still the old build after reload: notice stays up with a manual retry, no automatic loop.
    page.wait_for_function("document.getElementById('update-modal').open", timeout=5000)
    page.wait_for_function("!document.getElementById('update-now').disabled", timeout=5000)
    assert FORCE in page.locator('#update-version').inner_text()
    page.keyboard.press('Escape'); page.wait_for_timeout(200)
    assert page.evaluate("document.getElementById('update-modal').open"), 'forced notice was dismissible'
    page.wait_for_timeout(1500)
    assert len(loads) == 3, 'forced update reload loop'
    assert page.evaluate('document.scrollingElement.scrollHeight <= innerHeight + 1'), 'notice made the page scroll'
    if os.environ.get('UPDATE_SHOT'): page.screenshot(path=os.environ['UPDATE_SHOT'])
    print('PASS forced update: waits for the reveal, saves, reloads once, cannot be dismissed')

    # A failed local save never reloads.
    page.evaluate("sessionStorage.removeItem('goddess-spring-update-reload')")
    page.evaluate("(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(k).startsWith('goddess-spring-v03')) throw new Error('quota'); return set.call(this, k, v); }; })()")
    page.locator('#update-now').click()
    page.wait_for_function("document.getElementById('update-now').textContent === '다시 시도'", timeout=15000)
    assert len(loads) == 3, 'reloaded although the save failed'
    assert '저장하지 못해서' in page.locator('#update-status').inner_text()
    assert not errors, errors
    print('PASS failed save: no reload, retry offered')
    page.close(); srv.shutdown()

    # ---------- Part B: Vite cloud build ----------
    srv = serve(dist)
    def b64(o): return base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
    uid = '00000000-0000-0000-0000-000000000037'
    token = b64({'alg': 'none'}) + '.' + b64({'sub': uid, 'exp': int(time.time()) + 3600, 'session_id': '00000000-0000-0000-0000-000000000038'}) + '.test'
    page = b.new_page(viewport={'width': 390, 'height': 844})
    errors = []; page.on('pageerror', lambda e: errors.append(str(e)))
    loads = []; page.on('load', lambda _: loads.append(time.time()))
    events = []  # ('write', status) and ('unload',) in order
    cloud = {'manifest': manifest(APP), 'write': 200, 'writes': []}
    def route(r):
        u = r.request.url
        if '/auth/v1/signup' in u:
            r.fulfill(status=200, json={'access_token': token, 'refresh_token': 'test-refresh', 'expires_in': 3600, 'expires_at': int(time.time()) + 3600, 'token_type': 'bearer', 'user': {'id': uid, 'is_anonymous': True, 'app_metadata': {}, 'user_metadata': {}, 'aud': 'authenticated'}})
        elif 'operation=activate' in u: r.fulfill(status=200, json={'active': True})
        elif '/functions/v1/save' in u and r.request.method == 'GET': r.fulfill(status=200, json={'save': None, 'server_time': time.strftime('%Y-%m-%dT%H:%M:%S.000Z', time.gmtime())})
        elif '/functions/v1/save' in u:
            body = r.request.post_data_json; cloud['writes'].append(body); events.append(('write', cloud['write']))
            if cloud['write'] == 426: r.fulfill(status=426, json={'error': 'CLIENT_VERSION_UNSUPPORTED', 'minClientVersion': FORCE})
            elif cloud['write'] != 200: r.fulfill(status=cloud['write'], json={'error': 'service_unavailable'})
            else: r.fulfill(status=200, json={'revision': len([e for e in events if e == ('write', 200)]), 'server_time': 'now'})
        else: r.fulfill(status=404, json={})
    page.route('https://example.invalid/**', route)
    page.route('**/version.json*', lambda r: r.fulfill(status=200, json=cloud['manifest']))
    page.expose_function('probeUnload', lambda: events.append(('unload',)))
    page.add_init_script("addEventListener('beforeunload',()=>{window.probeUnload&&window.probeUnload()})")
    page.goto(f'http://127.0.0.1:{srv.server_port}/')
    page.wait_for_function("!document.getElementById('cloud-guest').disabled", timeout=15000)
    page.locator('#cloud-guest').click(); page.wait_for_function("document.getElementById('cloud-start').hidden", timeout=15000)
    page.wait_for_timeout(1000)
    assert page.evaluate('window.__gs === undefined') and page.evaluate("document.getElementById('app-version').textContent") == f'버전 {APP}'

    # Forced update with the server down: the notice stays, nothing reloads, progress stays on the device.
    cloud['write'] = 503
    cloud['manifest'] = manifest(SOFT, force=True)
    page.evaluate("window.__persistGame()")
    page.evaluate(SHOW)
    page.wait_for_function("document.getElementById('update-modal').open", timeout=5000)
    page.wait_for_function("document.getElementById('update-now').textContent === '다시 시도'", timeout=30000)
    assert len(loads) == 1 and ('unload',) not in events, 'reloaded without a confirmed server save'
    assert cloud['writes'] and cloud['writes'][-1]['client_version'] == APP and cloud['writes'][-1]['save_ver'] == 4
    # Server back: the retry button saves to the server first, then reloads.
    cloud['write'] = 200
    page.locator('#update-now').click()
    deadline = time.time() + 30
    while len(loads) < 2 and time.time() < deadline: page.wait_for_timeout(200)
    assert len(loads) == 2, 'forced update did not reload after the server save'
    i = events.index(('unload',))
    assert ('write', 200) in events[:i], 'reloaded before the server save landed'
    print('PASS forced update (cloud): reload only after a confirmed server save')

    # Server refuses this build: same notice, writes stop, the snapshot stays queued for the new build.
    page.wait_for_function("document.getElementById('cloud-start').hidden", timeout=15000)
    # The reloaded page is still the old build, so the forced notice comes back with a manual retry only.
    page.wait_for_function("document.getElementById('update-modal').open && !document.getElementById('update-now').disabled", timeout=10000)
    assert len(loads) == 2
    # Start the refusal case from a clean page that is up to date with version.json.
    cloud['manifest'] = manifest(APP)
    page.evaluate("sessionStorage.removeItem('goddess-spring-update-reload')")
    page.reload(); page.wait_for_function("document.getElementById('cloud-start').hidden", timeout=15000)
    page.wait_for_timeout(800)
    assert not page.evaluate("document.getElementById('update-modal').open")
    cloud['write'] = 426
    page.evaluate("window.__persistGame()")
    page.wait_for_function("document.getElementById('update-modal').open", timeout=10000)
    deadline = time.time() + 15
    while len(loads) < 4 and time.time() < deadline: page.wait_for_timeout(200)
    assert len(loads) == 4, ('server refusal did not lead to the update reload', page.locator('#update-status').inner_text(), page.locator('#cloud-state').inner_text(), events[-5:])
    page.wait_for_function("document.getElementById('cloud-start').hidden", timeout=15000)
    page.wait_for_timeout(500)
    queued = page.evaluate("Object.keys(localStorage).filter(k => k.endsWith(':pending')).length")
    # The reloaded page is still the old build: one refused upload, then no loop and no repeated writes.
    page.wait_for_function("document.getElementById('update-modal').open", timeout=10000)
    before = len(cloud['writes'])
    page.evaluate("window.__persistGame()"); page.evaluate(HIDE); page.evaluate(SHOW)
    page.wait_for_timeout(5000)
    assert len(cloud['writes']) == before, 'refused build kept uploading'
    assert len(loads) == 4, 'refusal reload loop'
    assert queued == 1, 'refused snapshot was not kept for the updated build'
    assert '업데이트' in page.locator('#cloud-state').inner_text()
    assert not errors, errors
    print('PASS server refusal: CLIENT_VERSION_UNSUPPORTED shows the notice, stops uploads, keeps the snapshot')
    b.close()
srv.shutdown(); tmp.cleanup()
