#!/usr/bin/env python3
"""GS-070: uncaught errors on a player's device reach the save server (operation=client_error) on the production
(cloud) build: message, stack, app version and screen; the same error once per device, at most 3 per page, and
an error the server could not take is sent again later."""
import json
from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import dist, serve

server = serve(dist('cloud'))
fails = []


def check(ok, name, info=''):
    print(('PASS ' if ok else 'FAIL ') + name, info)
    if not ok:
        fails.append(name)


INIT = '''(() => {
  const id = 'test-account';
  localStorage.setItem('mock-login', '1');
  const session = () => ({access_token:'fake', user:{id, is_anonymous:true}});
  window.__fakeSDK = {createClient: () => ({auth:{
    getSession: async () => ({data:{session:session()}}),
    refreshSession: async () => ({data:{session:session()}}),
    signOut: async () => ({error:null})
  }})};
  window.__boom = message => { throw new Error(message); };
  const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {status}));
  const oldFetch = window.fetch;
  window.fetch = (url, options = {}) => {
    url = String(url);
    if (!url.startsWith('https://example.invalid/functions/v1/save')) return oldFetch(url, options);
    if (url.includes('operation=client_error')) {
      const reports = JSON.parse(localStorage.getItem('mock-reports') || '[]');
      reports.push({body: JSON.parse(options.body), auth: options.headers.Authorization, keepalive: options.keepalive === true});
      localStorage.setItem('mock-reports', JSON.stringify(reports));
      return sessionStorage.getItem('mock-report-down') ? reply({error:'storage_error'}, 502) : reply({recorded:true, id:reports.length});
    }
    if (url.includes('operation=activate')) return reply({active:true});
    if (options.method === 'POST') return reply({revision:1, server_time:new Date().toISOString()});
    return reply({save:null, server_time:new Date().toISOString()});
  };
})()'''

REPORTS = "JSON.parse(localStorage.getItem('mock-reports') || '[]')"
SENT = "JSON.parse(localStorage.getItem('goddess-spring-reported-errors') || '[]')"

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path())
        page = browser.new_page(viewport={'width': 390, 'height': 844})
        page.add_init_script(INIT)

        def start():
            page.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame", timeout=15000)

        def boom(message):
            page.evaluate("m => setTimeout(() => __boom(m))", message)

        page.goto(f'http://127.0.0.1:{server.server_port}/')
        start()
        page.evaluate("document.querySelector('[data-tab=\"hero\"]')?.click()")
        tab = page.evaluate("document.querySelector('.tab.on, [data-tab].on')?.dataset.tab || null")
        boom('boom-070')
        page.wait_for_function(f"{REPORTS}.length === 1")
        page.wait_for_function(f"{SENT}.length === 1")
        report = page.evaluate(f"{REPORTS}[0]")
        body = report['body']
        print('report', json.dumps(body, ensure_ascii=False)[:300])
        check(body['message'] == 'Error: boom-070', 'message carries the error type and text', body['message'])
        check('__boom' in (body['stack'] or '') and len(body['stack']) <= 2000, 'stack head is sent', (body['stack'] or '')[:80])
        version = page.evaluate('window.__APP_VERSION')
        check(body['app_version'] == version and bool(version), 'app version is sent', [body['app_version'], version])
        check(isinstance(body['screen'], str) and 0 < len(body['screen']) <= 32, 'current screen is sent', [body['screen'], tab])
        check(len(body['signature']) == 16 and body['signature'] == page.evaluate(f"{SENT}[0]"), 'signature is remembered on the device', body['signature'])
        check(report['auth'] == 'Bearer fake' and report['keepalive'], 'sent with the session token, surviving a reload', report)
        check(page.evaluate("document.getElementById('toast').textContent") == '일시적인 문제가 생겼습니다. 진행은 계속 저장됩니다.', 'player still sees the error notice')

        boom('boom-070')
        page.wait_for_timeout(400)
        check(page.evaluate(f"{REPORTS}.length") == 1, 'the same error is not sent twice on a page')

        # A new page load: the same error stays known; new errors go, at most 3 per page.
        page.reload()
        start()
        boom('boom-070')
        page.wait_for_timeout(400)
        check(page.evaluate(f"{REPORTS}.length") == 1, 'the same error is not sent again from this device')
        for i in range(1, 6):
            boom(f'other-{i}')
        page.wait_for_function(f"{REPORTS}.length >= 4")
        page.wait_for_timeout(400)
        sent = page.evaluate(f"{REPORTS}.map(r => r.body.message)")
        check(sent == ['Error: boom-070', 'Error: other-1', 'Error: other-2', 'Error: other-3'], 'a page sends at most 3 new errors', sent)

        # The server could not take the report: it stays unsent on the device and goes on the next occurrence.
        page.evaluate("sessionStorage.setItem('mock-report-down', '1')")
        page.reload()
        start()
        boom('down-1')
        page.wait_for_function(f"{REPORTS}.length === 5")
        page.wait_for_timeout(300)
        check(page.evaluate(f"{SENT}.length") == 4, 'a failed report is not marked as sent', page.evaluate(SENT))
        page.evaluate("sessionStorage.removeItem('mock-report-down')")
        page.reload()
        start()
        boom('down-1')
        page.wait_for_function(f"{REPORTS}.length === 6")
        page.wait_for_function(f"{SENT}.length === 5")
        check(True, 'the failed report is sent again later')
        browser.close()
finally:
    server.shutdown()

print('---')
print('ALL PASS' if not fails else f'{len(fails)} FAIL: {fails}')
raise SystemExit(1 if fails else 0)
