#!/usr/bin/env python3
"""#91 save history restore, the guest link banner and the link reward mail.

Runs the production (cloud) Vite build against an in-page fake Supabase client and save server that keeps
snapshots like write_game_save / restore_game_save, so no network is used.
"""
from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import dist, serve

# The fake server: a live save plus snapshots (newest last). A save or a restore at a stale revision is a conflict.
FAKE = r'''(() => {
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const linked = () => localStorage.getItem('mock-linked') === '1';
  const user = () => ({id:'acct-1', is_anonymous:!linked(), email:linked() ? 'friend@example.com' : undefined, app_metadata:{provider:linked() ? 'email' : 'anonymous'}});
  const session = () => localStorage.getItem('mock-login') ? {access_token:'fake', refresh_token:'r', user:user()} : null;
  window.__fakeSDK = {createClient: () => ({auth:{
    onAuthStateChange: () => ({data:{subscription:{unsubscribe(){}}}}),
    getSession: async () => ({data:{session:session()}, error:null}),
    refreshSession: async () => ({data:{session:session()}, error:null}),
    signInAnonymously: async () => { localStorage.setItem('mock-login', '1'); return {data:{session:session()}, error:null}; },
    signInWithOAuth: async () => ({error:null}),
    signOut: async (o = {}) => { if (o.scope !== 'others') localStorage.removeItem('mock-login'); return {error:null}; }
  }})};
  const oldFetch = window.fetch;
  window.fetch = (url, options = {}) => {
    url = String(url);
    if (!url.startsWith('https://example.invalid/functions/v1/save')) return oldFetch(url, options);
    const s = read('mock-server', null);
    const now = new Date().toISOString();
    let body, status = 200;
    const snapshot = () => s.backups.push({id:s.nextId++, revision:s.revision, data:s.data, saved_at:s.saved_at});
    // Like check-cloud-email: a save sent while the page unloads is treated as lost (its landing is a separate case).
    if (options.method === 'POST' && options.keepalive) return Promise.reject(new TypeError('Failed to fetch'));
    // #92: like write_game_save, refuse a write (save or restore) within 2 s of the last one.
    const writing = options.method === 'POST' && !url.includes('operation=activate');
    const left = 2000 - (Date.now() - Date.parse(s.saved_at));
    if (writing && left > 0) { localStorage.setItem('mock-limited', String(Number(localStorage.getItem('mock-limited') || 0) + 1)); return Promise.resolve(new Response(JSON.stringify({error:'rate_limited', retry_after_ms:left}), {status:429})); }
    if (url.includes('operation=activate')) body = {active:true};
    else if (url.includes('operation=backups')) body = {backups:s.backups.slice(-10).reverse().map(b => ({id:b.id, saved_at:b.saved_at, stage:b.data.stage, step:b.data.step, power:1000 + b.id}))};
    else if (url.includes('operation=restore')) {
      const req = JSON.parse(options.body);
      const b = s.backups.slice(-10).find(x => x.id === req.backup_id);
      if (!b) { body = {error:'backup_not_found'}; status = 404; }
      else if (req.base_revision !== s.revision) { body = {conflict:true, revision:s.revision}; status = 409; }
      else { snapshot(); Object.assign(s, {revision:s.revision + 1, data:b.data, saved_at:now}); body = {conflict:false, revision:s.revision, server_time:now, data:b.data}; }
    } else if (options.method === 'POST') {
      const req = JSON.parse(options.body);
      if (req.base_revision !== s.revision) { body = {conflict:true, revision:s.revision}; status = 409; }
      else { snapshot(); Object.assign(s, {revision:s.revision + 1, data:req.data, saved_at:now}); body = {conflict:false, revision:s.revision, server_time:now}; }
    } else body = {save:{revision:s.revision, save_ver:4, data:s.data, server_saved_at:s.saved_at}, server_time:now};
    write('mock-server', s);
    return Promise.resolve(new Response(JSON.stringify(body), {status}));
  };
})()'''


def seed(stage):
    """A server with 4 snapshots (gold 100..400) and a live save with gold 500, all at `stage`."""
    save = lambda gold: {'ver': 4, 'gold': gold, 'stage': stage, 'step': 3, 'highest': {'stage': stage, 'step': 3}, 'mail': {'items': [], 'seeded': True}}
    return ("if (!localStorage.getItem('mock-server')) localStorage.setItem('mock-server', JSON.stringify(%s));"
            % ('{"revision":5,"nextId":5,"saved_at":"2026-11-01T00:00:00Z","data":%s,"backups":[%s]}' % (
                _js(save(500)), ','.join('{"id":%d,"revision":%d,"data":%s,"saved_at":"2026-11-28T0%d:00:00Z"}' % (i, i, _js(save(i * 100)), i - 1) for i in range(1, 5)))))


def _js(v):
    import json
    return json.dumps(v)


server = serve(dist('cloud'))
base = f'http://127.0.0.1:{server.server_port}/'
KEY = 'goddess-spring-account-v1:acct-1'
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path())

        def fresh(stage=12, linked=False):
            ctx = browser.new_context(viewport={'width': 390, 'height': 844})
            ctx.add_init_script(FAKE)
            ctx.add_init_script(seed(stage))
            ctx.add_init_script("localStorage.setItem('mock-login', '1');" + ("localStorage.setItem('mock-linked', '1');" if linked else ''))
            page = ctx.new_page()
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.on('dialog', lambda d: d.accept())
            return ctx, page, errors

        def in_game(page):
            page.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame", timeout=15000)
            page.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")

        def open_settings(page):
            page.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
            if page.locator('#btn-settings').get_attribute('aria-expanded') != 'true': page.evaluate("document.getElementById('btn-settings').click()")
            page.wait_for_selector('#settings-pop.show')

        def local(page): return page.evaluate("k => { window.__persistGame(); return JSON.parse(localStorage.getItem(k)); }", KEY)

        def server_state(page): return page.evaluate("JSON.parse(localStorage.getItem('mock-server'))")

        # 1. Guest at stage 12: the link banner shows; closing it hides it for 3 days on this device.
        ctx, page, errors = fresh(12)
        page.goto(base); in_game(page)
        page.wait_for_selector('#link-banner:not([hidden])')
        box = page.locator('#link-banner').bounding_box()
        assert box['y'] + box['height'] <= 844 and box['width'] > 300, box
        page.screenshot(path='/tmp/rpg-link-banner-390.png')
        page.click('#link-banner-go')
        page.wait_for_selector('#settings-pop.show')
        assert page.evaluate("document.activeElement.id") == 'cloud-connect'
        assert page.locator('#link-banner').is_hidden(), 'the banner never covers the settings menu'
        page.evaluate("document.getElementById('btn-settings').click()")
        page.wait_for_selector('#link-banner:not([hidden])')
        page.click('#link-banner-close')
        assert page.locator('#link-banner').is_hidden()
        page.reload(); in_game(page); page.wait_for_timeout(300)
        assert page.locator('#link-banner').is_hidden(), 'closed banner stays hidden'
        page.evaluate("localStorage.setItem('goddess-spring-link-banner:acct-1', String(Date.now() - 3 * 86400000 - 60000))")
        page.reload(); in_game(page)
        page.wait_for_selector('#link-banner:not([hidden])')
        assert not any(m.get('id') == 'link-star' for m in local(page)['mail']['items']), 'guests get no link reward'

        # 2. Restore: the list shows the latest snapshots; restoring one keeps the current progress as a snapshot.
        open_settings(page)
        page.click('#cloud-history')
        page.wait_for_selector('#cloud-history-list li')
        rows = page.locator('#cloud-history-list li')
        assert rows.count() >= 4, rows.count()
        page.locator('#cloud-history-box').scroll_into_view_if_needed()
        page.screenshot(path='/tmp/rpg-save-history-390.png')
        assert '12-3 스테이지' in rows.first.inner_text() and '전투력' in rows.first.inner_text(), rows.first.inner_text()
        target = server_state(page)['backups'][1]   # gold 200
        assert target['data']['gold'] == 200
        before = server_state(page)
        idx = [b['id'] for b in reversed(before['backups'][-10:])].index(target['id'])
        rows.nth(idx).locator('button').click()
        page.wait_for_selector('#cloud-restore-confirm[open]')
        page.screenshot(path='/tmp/rpg-restore-confirm-390.png')
        page.click('#cloud-restore-no')
        assert page.locator('#cloud-restore-confirm').evaluate('d => !d.open')
        assert server_state(page)['data']['gold'] >= 500, 'cancel changes nothing'
        rows.nth(idx).locator('button').click()
        page.wait_for_selector('#cloud-restore-confirm[open]')
        try:
            with page.expect_navigation(timeout=10000):
                page.click('#cloud-restore-yes')
        except Exception:
            print('DEBUG', page.locator('#cloud-restore-status').inner_text(), page.locator('#cloud-state').inner_text(), errors, server_state(page)['revision'], page.evaluate("Object.keys(localStorage).filter(k => k.includes('cloud')).map(k => k + '=' + localStorage.getItem(k).slice(0, 80))")); raise
        in_game(page)
        after = server_state(page)
        assert int(page.evaluate("localStorage.getItem('mock-limited') || '0'")) >= 1, 'the restore met the 2 s save interval and waited it out'
        assert after['data']['gold'] == 200, after['data']
        kept = after['backups'][-1]
        assert kept['data']['gold'] >= 500, 'the progress right before the restore is kept as a snapshot'
        assert 200 <= local(page)['gold'] < 500, local(page)['gold']
        page.wait_for_timeout(5500)   # the next autosave lands on the restored revision without a conflict
        assert not page.locator('#cloud-conflict').evaluate('d => d.open')
        assert server_state(page)['revision'] > after['revision'], 'autosave after restore'
        assert not errors, errors
        ctx.close()

        # 3. Another device saved meanwhile: the existing conflict choice opens instead of anything being overwritten.
        ctx, page, errors = fresh(12)
        page.goto(base); in_game(page)
        open_settings(page)
        page.click('#cloud-history')
        page.wait_for_selector('#cloud-history-list li')
        page.evaluate("() => { const s = JSON.parse(localStorage.getItem('mock-server')); s.revision += 5; localStorage.setItem('mock-server', JSON.stringify(s)); }")
        page.locator('#cloud-history-list li').first.locator('button').click()
        page.click('#cloud-restore-yes')
        page.wait_for_function("document.getElementById('cloud-conflict').open")
        assert page.locator('#cloud-restore-confirm').evaluate('d => !d.open')
        assert server_state(page)['data']['gold'] == 500, 'nothing restored'
        assert not errors, errors
        ctx.close()

        # 4. Below stage 10 the guest sees no banner.
        ctx, page, errors = fresh(9)
        page.goto(base); in_game(page); page.wait_for_timeout(300)
        assert page.locator('#link-banner').is_hidden()
        ctx.close()

        # 5. A linked account: no banner, and the link reward mail arrives once (10 summons of star).
        ctx, page, errors = fresh(12, linked=True)
        page.goto(base); in_game(page); page.wait_for_timeout(300)
        assert page.locator('#link-banner').is_hidden()
        mails = [m for m in local(page)['mail']['items'] if m['id'] == 'link-star']
        assert len(mails) == 1 and mails[0]['rewards'] == [{'typ': 'star', 'amount': 1000}], mails
        assert local(page)['mail'].get('linkGiven') is True
        page.reload(); in_game(page)
        assert len([m for m in local(page)['mail']['items'] if m['id'] == 'link-star']) == 1, 'sent once'
        assert not errors, errors
        ctx.close()
        browser.close()
    print('check-cloud-restore: ok')
finally:
    server.shutdown()
