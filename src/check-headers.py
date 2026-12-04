#!/usr/bin/env python3
"""#248: vercel.json sends the security headers on every path, and the Content-Security-Policy it reports on
(Report-Only for now) would not block anything the production (cloud) build does. The policy is enforced here on
the served pages, with the Supabase hosts swapped for the check build's fake address, while the game starts,
saves, switches tabs and opens the ranking and the privacy page; no violation may be reported."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import dist, serve

ROOT = Path(__file__).resolve().parent.parent
fails = []


def check(ok, name, info=''):
    print(('PASS ' if ok else 'FAIL ') + name, info)
    if not ok:
        fails.append(name)


vercel = json.loads((ROOT / 'vercel.json').read_text(encoding='utf8'))
every = next((h for h in vercel['headers'] if h['source'] == '/(.*)'), None)
check(every is not None, 'vercel.json has headers for every path')
sent = {h['key']: h['value'] for h in (every or {}).get('headers', [])}
for key, value in {'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
                   'Referrer-Policy': 'strict-origin-when-cross-origin'}.items():
    check(sent.get(key) == value, f'{key}: {value}', sent.get(key))
check('camera=()' in sent.get('Permissions-Policy', ''), 'Permissions-Policy turns off the camera and others', sent.get('Permissions-Policy'))
csp = sent.get('Content-Security-Policy-Report-Only', '')
check("frame-ancestors 'none'" in csp and "object-src 'none'" in csp and "script-src 'self'" in csp, 'CSP is set in Report-Only mode', csp)
# A later header block for the same path would be merged by Vercel; none may weaken these.
check(not any('Content-Security-Policy' in h['key'] for b in vercel['headers'] if b is not every for h in b['headers']),
      'no other header block sets a CSP')

enforced = csp.replace('https://*.supabase.co', 'https://example.invalid').replace('wss://*.supabase.co', 'wss://example.invalid')

INIT = '''(() => {
  const id = 'test-account';
  localStorage.setItem('mock-login', '1');
  const session = () => ({access_token:'fake', user:{id, is_anonymous:false, email:'a@example.invalid', app_metadata:{provider:'email'}}});
  window.__fakeSDK = {createClient: () => ({auth:{
    getSession: async () => ({data:{session:session()}}),
    refreshSession: async () => ({data:{session:session()}}),
    getUser: async () => ({data:{user:session().user}}),
    signOut: async () => ({error:null})
  }})};
  window.__violations = [];
  document.addEventListener('securitypolicyviolation', e => window.__violations.push(e.violatedDirective + ' ' + e.blockedURI));
})()'''


def fake_server(route):
    url = route.request.url
    if 'operation=leaderboard' in url:
        body = {'top': [{'rank': 1, 'nickname': '샘빛용사', 'score': '1205', 'detail': {'stage': 12, 'step': 5}}], 'me': {'nickname': None}, 'near': [], 'guest': False}
    elif 'operation=' in url:
        body = {'active': True, 'server_time': '2026-12-04T00:00:00.000Z'}
    elif route.request.method == 'POST':
        body = {'revision': 1, 'server_time': '2026-12-04T00:00:00.000Z'}
    else:
        body = {'save': None, 'server_time': '2026-12-04T00:00:00.000Z'}
    route.fulfill(status=200, json=body, headers={'Access-Control-Allow-Origin': '*'})


def with_policy(route):
    response = route.fetch()
    headers = dict(response.headers)
    if 'text/html' in headers.get('content-type', ''):
        headers['content-security-policy'] = enforced
    route.fulfill(response=response, headers=headers)


def wait_until(page, expression, timeout=10000):
    """wait_for_function evaluates its predicate with eval, which the enforced policy blocks; poll instead."""
    for _ in range(timeout // 100):
        if page.evaluate(f'() => {expression}'):
            return
        page.wait_for_timeout(100)
    raise TimeoutError(expression)


server = serve(dist('cloud'))
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path())
        page = browser.new_page(viewport={'width': 390, 'height': 844})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.add_init_script(INIT)
        page.route('https://example.invalid/**', fake_server)
        page.route(f'http://127.0.0.1:{server.server_port}/**', with_policy)
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        wait_until(page, "document.getElementById('cloud-start').hidden && !!window.__persistGame", 15000)
        page.evaluate("() => window.__persistGame()")
        wait_until(page, "document.getElementById('cloud-state').textContent === '클라우드 저장됨'")
        for tab in ('hero', 'gear', 'shop', 'battle'):
            button = page.locator(f'[data-tab="{tab}"]').first
            if button.is_visible():
                button.click()
                page.wait_for_timeout(300)
        page.locator('#btn-rank').click()
        page.wait_for_selector('#rank-list .rank-row', timeout=5000)
        page.locator('#rank-close').click()
        page.wait_for_timeout(1500)   # images, sounds and battle effects loading after the first frame
        violations = page.evaluate('() => window.__violations')
        check(not violations, 'the game runs under the policy without a violation', violations)
        page.goto(f'http://127.0.0.1:{server.server_port}/privacy.html')
        page.wait_for_load_state('load')
        violations = page.evaluate('() => window.__violations')
        check(not violations, 'the privacy page runs under the policy without a violation', violations)
        check(not errors, 'no page errors', errors)
        browser.close()
finally:
    server.shutdown()

print('---')
print('ALL PASS' if not fails else f'{len(fails)} FAIL: {fails}')
raise SystemExit(1 if fails else 0)
