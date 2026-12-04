#!/usr/bin/env python3
"""#240/#242: rapid saves against a save server that enforces the 2 s interval (429) and revisions (409) on the
production (cloud) build. A burst of saves never loses progress or hits a revision conflict; a 429 that outlasts the
resends shows a late-save status and retries by itself; a dropped connection retries by itself with a growing delay
and the status says so; the server ends with the newest progress. Each run of failures sends one save_issue event,
and a ranking load sends rank_load (#240, #251)."""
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


# A save server in the page: 2 s between saves (429 with retry_after_ms), base_revision must match (409 conflict).
# sessionStorage 'mock-mode': 'limit' answers every save with 429; 'down' fails every save as a network error.
INIT = '''(() => {
  const id = 'test-account';
  localStorage.setItem('mock-login', '1');
  const session = () => ({access_token:'fake', user:{id, is_anonymous:true}});
  window.__fakeSDK = {createClient: () => ({auth:{
    getSession: async () => ({data:{session:session()}}),
    refreshSession: async () => ({data:{session:session()}}),
    signOut: async () => ({error:null})
  }})};
  // A failure the cloud runtime saw before the game script loaded waits here; the game sends it on (#278 review).
  window.__pendingGameEvents = [['save_issue', {kind:'server', tries:1}]];
  const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {status}));
  const log = name => { const l = JSON.parse(sessionStorage.getItem('mock-log') || '[]'); l.push([name, Date.now()]); sessionStorage.setItem('mock-log', JSON.stringify(l)); };
  const oldFetch = window.fetch;
  window.fetch = (url, options = {}) => {
    url = String(url);
    if (!url.startsWith('https://example.invalid/functions/v1/save')) return oldFetch(url, options);
    if (url.includes('operation=events')) {
      const sent = JSON.parse(sessionStorage.getItem('mock-events') || '[]');
      sent.push(...JSON.parse(options.body).events);
      sessionStorage.setItem('mock-events', JSON.stringify(sent));
      return reply({recorded: 1});
    }
    if (url.includes('operation=leaderboard')) return reply({top:[{rank:1, nickname:'샘빛용사', score:'9', detail:{stage:2, step:3}}], me:{nickname:null}, near:[], guest:false});
    if (url.includes('operation=')) return reply(url.includes('ping') || url.includes('activate') ? {active:true, server_time:new Date().toISOString()} : {recorded:true});
    if (options.method !== 'POST') return reply({save:null, server_time:new Date().toISOString()});
    const mode = sessionStorage.getItem('mock-mode');
    if (mode === 'down') { log('down'); return Promise.reject(new TypeError('Failed to fetch')); }
    if (mode === 'reject') { log('422'); return reply({error:'invalid_game_data'}, 422); }
    const body = JSON.parse(options.body);
    const rev = Number(sessionStorage.getItem('mock-rev') || 0);
    const last = Number(sessionStorage.getItem('mock-last') || 0);
    const left = last + 2000 - Date.now();
    if (mode === 'limit' || left > 0) { log('429'); return reply({error:'rate_limited', retry_after_ms: Math.max(left, 0)}, 429); }
    if (body.base_revision !== rev) { log('409'); return reply({conflict:true, revision:rev}, 409); }
    sessionStorage.setItem('mock-rev', String(rev + 1));
    sessionStorage.setItem('mock-last', String(Date.now()));
    sessionStorage.setItem('mock-data', JSON.stringify(body.data));
    log('200');
    return reply({revision: rev + 1, server_time: new Date().toISOString()});
  };
})()'''

LOG = "JSON.parse(sessionStorage.getItem('mock-log') || '[]').map(e => e[0])"
STATE = "document.getElementById('cloud-state').textContent"

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path())
        page = browser.new_page(viewport={'width': 390, 'height': 844})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.add_init_script(INIT)
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        page.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame", timeout=15000)
        page.evaluate("window.__persistGame()")
        page.wait_for_function(f"{STATE} === '클라우드 저장됨'", timeout=20000)

        # A burst: 30 saves in 3 s, as from tapping training x10, summons and enhancing in a row.
        page.evaluate("""async () => { for (let i = 0; i < 30; i++) { window.__persistGame(); await new Promise(r => setTimeout(r, 100)); } }""")
        page.evaluate("window.__persistGame()")
        local = page.evaluate("localStorage.getItem(window.__CLOUD_SAVE_KEY) || 'null'")
        page.wait_for_function("!Object.keys(localStorage).some(k => k.endsWith(':pending'))", timeout=20000)
        log = page.evaluate(LOG)
        check('409' not in log, 'a burst of saves never hits a revision conflict', log)
        server_data = page.evaluate("JSON.parse(sessionStorage.getItem('mock-data'))")
        local = json.loads(local)
        check(server_data is not None and local is not None and server_data.get('gold', -1) >= local.get('gold', 0),
              'the server holds the newest progress after the burst', [server_data and server_data.get('gold'), local and local.get('gold')])
        check(page.evaluate(STATE) == '클라우드 저장됨', 'status ends at 클라우드 저장됨', page.evaluate(STATE))

        # The server keeps refusing for being too frequent: after the resends the status says the save is late.
        page.evaluate("sessionStorage.setItem('mock-mode', 'limit'); sessionStorage.setItem('mock-log', '[]')")
        page.evaluate("window.__persistGame()")
        page.wait_for_function(f"{STATE}.startsWith('저장 지연')", timeout=25000)
        check(True, 'a save refused past the resends shows 저장 지연')
        page.evaluate("sessionStorage.removeItem('mock-mode')")
        page.wait_for_function(f"{STATE} === '클라우드 저장됨'", timeout=20000)
        check(True, 'the late save goes through by itself once the server accepts it')

        # The connection drops: the save retries by itself, each time waiting longer, without another save.
        page.evaluate("sessionStorage.setItem('mock-mode', 'down'); sessionStorage.setItem('mock-log', '[]')")
        page.evaluate("window.__persistGame()")
        page.wait_for_function(f"{LOG}.length >= 3", timeout=30000)
        times = page.evaluate("JSON.parse(sessionStorage.getItem('mock-log')).map(e => e[1])")
        gaps = [b - a for a, b in zip(times, times[1:])]
        check(len(gaps) >= 2 and gaps[1] > gaps[0] * 1.5, 'failed uploads retry by themselves with a growing delay', gaps)
        check(page.evaluate(STATE) == '연결 확인 중…', 'status says the connection is being checked', page.evaluate(STATE))
        page.evaluate("sessionStorage.removeItem('mock-mode'); window.__persistGame()")
        page.wait_for_function(f"{STATE} === '클라우드 저장됨'", timeout=30000)
        check(True, 'the queued save lands once the connection is back')
        check('409' not in page.evaluate(LOG), 'no revision conflict after the retries')

        # A save the server refuses (422) is a rejection, not a lost connection, in the events.
        page.evaluate("sessionStorage.setItem('mock-mode', 'reject'); sessionStorage.setItem('mock-log', '[]')")
        page.evaluate("window.__persistGame()")
        page.wait_for_function(f"{LOG}.includes('422')", timeout=15000)
        page.evaluate("sessionStorage.removeItem('mock-mode'); window.__persistGame()")
        page.wait_for_function(f"{STATE} === '클라우드 저장됨'", timeout=30000)
        # #240/#251: the failures above and a ranking load reach the behaviour events, once per run of failures.
        page.locator('#btn-rank').click()
        page.wait_for_selector('#rank-list .rank-row', timeout=5000)
        page.locator('#rank-close').click()
        page.evaluate("() => window.__trackGameEvent('session_end', {sec: 0}, true)")   # sends the queued batch now
        page.wait_for_function("JSON.parse(sessionStorage.getItem('mock-events') || '[]').some(e => e.name === 'rank_load')", timeout=10000)
        events = page.evaluate("JSON.parse(sessionStorage.getItem('mock-events') || '[]')")
        issues = [e['detail'] for e in events if e['name'] == 'save_issue']
        check([i['kind'] for i in issues] == ['server', 'rate_limited', 'offline', 'rejected'],
              'one save_issue per run of failures, with its kind, including one queued before the game loaded', issues)
        check(all(i['tries'] == 1 for i in issues), 'save_issue marks the first failure of the run', issues)
        rank = [e['detail'] for e in events if e['name'] == 'rank_load']
        check(len(rank) == 1 and rank[0]['ok'] is True and rank[0]['timeout'] is False and rank[0]['board'] == 'stage'
              and isinstance(rank[0]['ms'], int) and 0 <= rank[0]['ms'] < 10000, 'rank_load records the board, time and outcome', rank)
        check(not errors, 'no page errors', errors)
        browser.close()
finally:
    server.shutdown()

print('---')
print('ALL PASS' if not fails else f'{len(fails)} FAIL: {fails}')
raise SystemExit(1 if fails else 0)
