#!/usr/bin/env python3
"""#230: a purchase the server verified arrives as one mail (on start and when the page comes back), pays its star
when claimed, goes to the server as a claimed purchase mail, and never arrives twice (reload, repeated answers)."""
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
  const id = 'buyer';
  localStorage.setItem('mock-login', '1');
  const session = () => ({access_token:'fake', user:{id, is_anonymous:false}});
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
  let revision = 0;
  window.fetch = (url, options = {}) => {
    url = String(url);
    if (!url.startsWith('https://example.invalid/functions/v1/save')) return oldFetch(url, options);
    if (url.includes('operation=purchases')) {
      localStorage.setItem('mock-purchase-asks', String(Number(localStorage.getItem('mock-purchase-asks') || 0) + 1));
      // Down until the check says otherwise, so the first ask (at start) fails.
      if (!localStorage.getItem('mock-purchases-up')) return reply({error:'storage_error'}, 502);
      return reply({purchases: JSON.parse(localStorage.getItem('mock-purchases') || '[]')});
    }
    if (url.includes('operation=activate')) return reply({active:true});
    if (url.includes('operation=')) return reply({});
    if (options.method === 'POST') {
      const body = JSON.parse(options.body);
      localStorage.setItem('mock-last-save', JSON.stringify(body.data));
      revision = body.base_revision + 1;
      return reply({conflict:false, revision, server_time:new Date().toISOString()});
    }
    return reply({save:null, server_time:new Date().toISOString()});
  };
})()'''
READY = "document.getElementById('cloud-start').hidden && !!window.__persistGame"
LOCAL = "JSON.parse(localStorage.getItem(window.__CLOUD_SAVE_KEY))"
PURCHASE_MAILS = f"{LOCAL}.mail.items.filter(m => m.id.startsWith('purchase:'))"

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path())
        page = browser.new_page(viewport={'width': 390, 'height': 844})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.add_init_script(INIT)
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        page.wait_for_function(READY, timeout=15000)
        page.wait_for_function("Number(localStorage.getItem('mock-purchase-asks')) >= 1", timeout=5000)
        page.evaluate("window.__persistGame()")
        check(page.evaluate(f"{PURCHASE_MAILS}.length") == 0, 'no purchase, no purchase mail')

        # A purchase is verified while the game is in the background; coming back delivers it. The ask at start
        # failed, so coming back asks again at once (a failure is not remembered).
        page.evaluate("localStorage.setItem('mock-purchases-up', '1')")
        page.evaluate("""localStorage.setItem('mock-purchases', JSON.stringify([{receipt_id:'GPA.1', product:'large', rewards:{star:7000}, granted_at:new Date().toISOString()}]))""")
        page.evaluate("__setHidden(true)")
        page.evaluate("__setHidden(false)")
        page.wait_for_function(f"{PURCHASE_MAILS}.length === 1", timeout=5000)
        check('우편함' in page.locator('#toast').inner_text(), 'a toast says the purchase arrived', page.locator('#toast').inner_text())
        mail = page.evaluate(f"{PURCHASE_MAILS}[0]")
        check(mail['id'] == 'purchase:GPA.1' and mail['rewards'] == [{'typ': 'star', 'amount': 7000}] and not mail['claimed'], 'one mail at the server amount', mail)

        star = page.evaluate(f"{LOCAL}.star")
        page.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
        page.locator('#btn-mail').click()
        row = page.locator('.mail-row[data-id="purchase:GPA.1"]')
        row.wait_for(timeout=5000)
        check('가득한 샘빛' in row.inner_text() and '기한 없음' in row.inner_text(), 'the row names the pack and does not expire', row.inner_text())
        row.locator('.mail-claim').click()
        page.wait_for_timeout(300)
        after = page.evaluate(LOCAL)
        check(after['star'] == star + 7000, 'claiming pays 7000 star', [star, after['star']])
        page.wait_for_function("(JSON.parse(localStorage.getItem('mock-last-save') || '{}').mail?.items || []).some(m => m.id === 'purchase:GPA.1' && m.claimed)", timeout=10000)
        check(True, 'the claimed purchase mail is sent to the server with the save')

        # The server keeps listing the grant; neither coming back nor a reload sends a second mail. Coming back
        # within 30 seconds of a successful ask does not ask again.
        asks = page.evaluate("Number(localStorage.getItem('mock-purchase-asks'))")
        page.evaluate("__setHidden(true)")
        page.evaluate("__setHidden(false)")
        page.wait_for_timeout(500)
        check(page.evaluate("Number(localStorage.getItem('mock-purchase-asks'))") == asks, 'coming back right after an ask does not ask again', asks)
        page.evaluate("window.__persistGame()")
        page.reload()
        page.wait_for_function(READY, timeout=15000)
        page.wait_for_timeout(800)
        mails = page.evaluate(PURCHASE_MAILS)
        check(len(mails) == 1 and mails[0]['claimed'], 'still one purchase mail, claimed, after coming back and a reload', mails)
        check(page.evaluate(f"{LOCAL}.star") == star + 7000, 'no second payment')
        check(not errors, 'no page errors', errors)
        browser.close()
finally:
    server.shutdown()

print('---')
print('ALL PASS' if not fails else f'{len(fails)} FAIL: {fails}')
raise SystemExit(1 if fails else 0)
