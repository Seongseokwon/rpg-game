#!/usr/bin/env python3
"""GS-071: the production (cloud) build sends behaviour events to the save server (operation=events) in batches:
a new account's first run and session start, the session end when the page is hidden, the account token and
keepalive, and a batch the server could not take is sent again on the next flush."""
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
  let hidden = false;
  Object.defineProperty(document, 'hidden', {configurable:true, get: () => hidden});
  Object.defineProperty(document, 'visibilityState', {configurable:true, get: () => hidden ? 'hidden' : 'visible'});
  window.__setHidden = h => { hidden = h; document.dispatchEvent(new Event('visibilitychange')); };
  const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {status}));
  const oldFetch = window.fetch;
  window.fetch = (url, options = {}) => {
    url = String(url);
    if (!url.startsWith('https://example.invalid/functions/v1/save')) return oldFetch(url, options);
    if (url.includes('operation=events')) {
      const sent = JSON.parse(localStorage.getItem('mock-events') || '[]');
      sent.push({body: JSON.parse(options.body), auth: options.headers.Authorization, keepalive: options.keepalive === true});
      localStorage.setItem('mock-events', JSON.stringify(sent));
      return sessionStorage.getItem('mock-events-down') ? reply({error:'storage_error'}, 502) : reply({recorded: JSON.parse(options.body).events.length});
    }
    if (url.includes('operation=activate')) return reply({active:true});
    if (options.method === 'POST') return reply({revision:1, server_time:new Date().toISOString()});
    return reply({save:null, server_time:new Date().toISOString()});
  };
})()'''

SENT = "JSON.parse(localStorage.getItem('mock-events') || '[]')"

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path())
        page = browser.new_page(viewport={'width': 390, 'height': 844})
        page.add_init_script(INIT)
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        page.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame", timeout=15000)
        page.wait_for_timeout(1500)
        check(page.evaluate(f"{SENT}.length") == 0, 'nothing is sent while the page stays open (batched)')

        page.evaluate("sessionStorage.setItem('mock-events-down', '1')")
        page.evaluate("__setHidden(true)")
        page.wait_for_function(f"{SENT}.length === 1")
        first = page.evaluate(f"{SENT}[0]")
        body = first['body']
        names = [e['name'] for e in body['events']]
        print('batch', json.dumps(body, ensure_ascii=False)[:400])
        check(names[:2] == ['first_run', 'session_start'] and names[-1] == 'session_end', 'first run, session start and end are sent on hide', names)
        check(body['app_version'] == page.evaluate('window.__APP_VERSION') and bool(body['app_version']), 'app version is sent', body['app_version'])
        end = body['events'][-1]
        check(isinstance(end['detail'].get('sec'), int) and end['detail']['sec'] >= 1, 'session end carries its length in seconds', end)
        check(all(isinstance(e['at'], str) and e['at'].endswith('Z') for e in body['events']), 'each event carries its time', [e['at'] for e in body['events']])
        check(first['auth'] == 'Bearer fake' and first['keepalive'], 'sent with the session token, surviving a page close', first)
        check(not any(k in json.dumps(body) for k in ('userAgent', 'user_agent', 'test-account')), 'no browser info or account id in the body (the server takes the id from the token)')

        # The server failed: the same events wait on the page and go with the next batch.
        page.evaluate("sessionStorage.removeItem('mock-events-down')")
        page.evaluate("__setHidden(false)")
        page.wait_for_timeout(300)
        page.evaluate("__setHidden(true)")
        page.wait_for_function(f"{SENT}.length === 2")
        again = [e['name'] for e in page.evaluate(f"{SENT}[1].body.events")]
        check(again[:len(names)] == names and again[len(names):] == ['session_start', 'session_end'], 'a failed batch is sent again with the new events', again)

        # #196: the star bead packages are shown, taps are counted and nothing is sold.
        page.evaluate("__setHidden(false)")
        page.wait_for_timeout(300)
        packs = page.locator('#shop-packs .shop-item')
        page.evaluate("document.getElementById('btn-shop').click()")
        page.wait_for_timeout(200)
        check(packs.count() == 3, 'the shop general tab shows three star bead packages', packs.count())
        check('준비 중' in packs.nth(0).inner_text(), 'each card says it is not on sale yet', packs.nth(0).inner_text())
        # The cloud build has no __gs, so read the HUD. Star beads are the only currency a package would pay,
        # and kills in the stage never pay them.
        beads = page.locator('#cur-star span')
        star = beads.inner_text()
        page.evaluate("document.querySelector('[data-pack=medium]').click()")
        page.wait_for_timeout(200)
        check('준비 중' in page.locator('#toast').inner_text(), 'a tap shows the not-ready notice', page.locator('#toast').inner_text())
        check(beads.inner_text() == star, 'a tap pays no star beads', star)
        page.evaluate("__setHidden(true)")
        page.wait_for_function(f"{SENT}.length === 3")
        shop = [e for e in page.evaluate(f"{SENT}[2].body.events") if e['name'].startswith('shop_pack')]
        check([e['name'] for e in shop] == ['shop_pack_view', 'shop_pack_tap'], 'a view and a tap are recorded in that order', shop)
        check(shop[1]['detail'] == {'pack': 'medium'}, 'the tap carries the package id', shop[1])

        # A returning account (save already on the device) has no first run.
        page.evaluate("__setHidden(false)")
        page.reload()
        page.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame", timeout=15000)
        page.evaluate("__setHidden(true)")
        page.wait_for_function(f"{SENT}.length === 4")
        later = [e['name'] for e in page.evaluate(f"{SENT}[3].body.events")]
        check(later == ['session_start', 'session_end'], 'a returning account sends no first run', later)

        # #228: the guide's last '확인' is a finish, not a skip; '안내 건너뛰기' is still a skip.
        def guide_at(step, stage):
            page.evaluate("__setHidden(false)")
            page.evaluate("""([step, stage]) => { window.__haltGameSaves(); const k = window.__CLOUD_SAVE_KEY, S = JSON.parse(localStorage.getItem(k));
              S.tutorial = step; S.highest = { stage, step: 0 }; S.stage = stage; S.step = 1; S.tab = 'battle';
              localStorage.setItem(k, JSON.stringify(S)); }""", [step, stage])
            page.reload()
            page.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame", timeout=15000)

        def guide_events(n):
            page.evaluate("__setHidden(true)")
            page.wait_for_function(f"{SENT}.length === {n}")
            return [e['detail'] for e in page.evaluate(f"{SENT}[{n - 1}].body.events") if e['name'] == 'tutorial_step']

        guide_at(7, 10)
        page.locator('#nav [data-tab=skill]').click()
        page.wait_for_selector('#tutor-ok', state='visible', timeout=5000)
        page.locator('#tutor-ok').click()
        done = guide_events(5)
        check(done == [{'step': 8}], "the last step's 확인 is recorded as a finish without skip", done)
        guide_at(6, 5)   # before stage 10, so step 6 is still waiting
        page.wait_for_selector('#tutor-skip', state='visible', timeout=5000)
        page.locator('#tutor-skip').click()
        skipped = guide_events(6)
        check(skipped == [{'step': 6, 'skip': True}], '안내 건너뛰기 is still recorded as a skip', skipped)

        # #228: entering a daily dungeon is the funnel's third step.
        guide_at(8, 5)
        page.evaluate("document.getElementById('btn-dungeon').click()")
        page.wait_for_selector('[data-go=gold]:not([disabled])', timeout=5000)
        page.locator('[data-go=gold]').click()
        page.evaluate("__setHidden(true)")
        page.wait_for_function(f"{SENT}.length === 7")
        dungeon = [e['detail'] for e in page.evaluate(f"{SENT}[6].body.events") if e['name'] == 'dungeon_enter']
        check(dungeon == [{'kind': 'gold', 'diff': 1}], 'entering a dungeon is recorded with its kind and level', dungeon)
        browser.close()
finally:
    server.shutdown()

print('---')
print('ALL PASS' if not fails else f'{len(fails)} FAIL: {fails}')
raise SystemExit(1 if fails else 0)
