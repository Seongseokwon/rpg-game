#!/usr/bin/env python3
"""#50 email and password login: sign-up, sign-in, errors, reset, guest linking and device-save migration.

Runs the packed cloud build against an in-page fake Supabase client and save server, so no network is used.
"""
import os
import subprocess
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright
from check_env import chrome_path

FAKE = r'''(() => {
  const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const session = () => { const user = read('mock-user', null); return user ? {access_token:'fake:' + user.id, refresh_token:'r', user} : null; };
  const emailUser = (id, email) => ({id, email, is_anonymous:false, app_metadata:{provider:'email', providers:['email']}, identities:[{}]});
  const err = (code, message) => ({data:{user:null, session:null}, error:{code, message, status:400}});
  window.__fakeSDK = {createClient: () => ({auth:{
    onAuthStateChange: () => ({data:{subscription:{unsubscribe(){}}}}),
    getSession: async () => ({data:{session:session()}, error:null}),
    refreshSession: async () => ({data:{session:session()}, error:null}),
    signInAnonymously: async () => { write('mock-user', {id:'guest-' + Date.now(), is_anonymous:true, app_metadata:{provider:'anonymous'}}); return {data:{session:session()}, error:null}; },
    signInWithOAuth: async () => { window.__oauthCalled = true; return {error:null}; },
    signUp: async ({email, password, options}) => {
      const users = read('mock-users', {});
      if (users[email]) return err('user_already_exists', 'User already registered');
      if (password.length < 8) return err('weak_password', 'Password should be at least 8 characters.');
      users[email] = {id:'email-' + Object.keys(users).length, password}; write('mock-users', users);
      window.__signupRedirect = options && options.emailRedirectTo;
      write('mock-user', emailUser(users[email].id, email));
      return {data:{user:session().user, session:session()}, error:null};
    },
    signInWithPassword: async ({email, password}) => {
      const found = read('mock-users', {})[email];
      if (!found || found.password !== password) return err('invalid_credentials', 'Invalid login credentials');
      write('mock-user', emailUser(found.id, email));
      return {data:{user:session().user, session:session()}, error:null};
    },
    resetPasswordForEmail: async (email, options) => { window.__resetTo = options.redirectTo; return {data:{}, error:null}; },
    updateUser: async (attrs) => {
      const user = read('mock-user', null);
      if (!user) return err('session_not_found', 'Auth session missing!');
      const users = read('mock-users', {});
      if (attrs.email) {
        if (users[attrs.email]) return err('email_exists', 'A user with this email address has already been registered');
        users[attrs.email] = {id:user.id, password:attrs.password};
        Object.assign(user, emailUser(user.id, attrs.email));
      } else {
        const entry = Object.values(users).find(u => u.id === user.id);
        if (entry.password === attrs.password) return err('same_password', 'New password should be different from the old password.');
        entry.password = attrs.password;
      }
      write('mock-users', users); write('mock-user', user);
      return {data:{user}, error:null};
    },
    signOut: async (options = {}) => { if (options.scope !== 'others') localStorage.removeItem('mock-user'); return {error:null}; }
  }})};
  const oldFetch = window.fetch;
  window.fetch = (url, options = {}) => {
    url = String(url);
    if (!url.startsWith('https://example.invalid/functions/v1/save')) return oldFetch(url, options);
    const auth = (options.headers || {}).Authorization || '';
    const uid = auth.replace('Bearer fake:', '');
    const user = read('mock-user', {});
    const server = read('mock-server', {});
    let body;
    if (url.includes('operation=activate')) body = {active:true};
    else if (url.includes('operation=leaderboard')) body = {top:[], me:{nickname:null, rank:null}, guest:user.is_anonymous === true};
    // A save sent while the page unloads is treated as lost. If it landed, the next start would see a newer
    // server revision than the client recorded and ask for a conflict choice (a separate, existing issue).
    else if (options.method === 'POST' && options.keepalive) return Promise.reject(new TypeError('Failed to fetch'));
    else if (options.method === 'POST') {
      const posted = JSON.parse(options.body);
      const revision = (server[uid]?.revision || 0) + 1;
      server[uid] = {revision, save_ver:posted.save_ver, data:posted.data}; write('mock-server', server);
      body = {revision, server_time:new Date().toISOString()};
    } else body = {save:server[uid] || null, server_time:new Date().toISOString()};
    return Promise.resolve(new Response(JSON.stringify(body), {status:200}));
  };
})()'''

LEGACY = '{"ver":4,"gold":4321,"stage":3,"step":2,"highest":{"stage":3,"step":2}}'
root = Path(__file__).resolve().parent.parent
with tempfile.TemporaryDirectory() as temp:
    html = Path(temp) / 'index.html'
    env = {**os.environ, 'SUPABASE_URL':'https://example.invalid', 'SUPABASE_PUBLISHABLE_KEY':'public-test-key'}
    subprocess.run(['python3', str(root/'src/pack.py'), '--cloud', '--prod', '--output', str(html)], env=env, check=True, stdout=subprocess.DEVNULL)
    content = html.read_text(encoding='utf-8')
    html.write_text(content.replace('window.__CLOUD_CONFIG=', 'SupabaseSDK = window.__fakeSDK; window.__CLOUD_CONFIG=', 1), encoding='utf-8')
    class Quiet(SimpleHTTPRequestHandler):
        def log_message(self, *args): pass
    server = ThreadingHTTPServer(('127.0.0.1',0), partial(Quiet, directory=temp))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_port}/'
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(executable_path=chrome_path())
            def fresh(seed=''):
                ctx = browser.new_context(viewport={'width':390,'height':844})
                ctx.add_init_script(FAKE)
                if seed: ctx.add_init_script(seed)
                page = ctx.new_page()
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                page.on('dialog', lambda d: d.accept())
                return ctx, page, errors
            def ready(page): page.wait_for_function("!document.getElementById('cloud-email-submit').disabled")
            def in_game(page):
                try: page.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame", timeout=10000)
                except Exception:
                    print('DEBUG', page.evaluate("[document.getElementById('cloud-start').hidden, !!window.__persistGame, document.getElementById('cloud-start-status').textContent, document.getElementById('cloud-email-error').textContent]"), errors); raise
            def submit(page, email=None, password=None):
                if email is not None: page.fill('#cloud-email', email)
                if password is not None: page.fill('#cloud-password', password)
                page.click('#cloud-email-submit')
            def gold(page): return page.evaluate('S.gold')  # idle play keeps earning, so compare ranges
            def error_text(page): return page.locator('#cloud-email-error').inner_text()
            def open_settings(page):
                # A reload can show the offline-reward dialog over the HUD.
                page.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
                if page.locator('#btn-settings').get_attribute('aria-expanded') != 'true': page.evaluate("document.getElementById('btn-settings').click()")
                page.wait_for_selector('#settings-pop.show')

            # 1. Layout: the email form sits beside Google, guest and device buttons, all on a small phone.
            ctx, page, errors = fresh("if (!localStorage.getItem('goddess-spring-v03')) localStorage.setItem('goddess-spring-v03', '%s')" % LEGACY)
            page.goto(base); ready(page)
            for sel in ['#cloud-email', '#cloud-password', '#cloud-email-submit', '#cloud-google', '#cloud-guest', '#cloud-offline']:
                assert page.locator(sel).is_visible(), sel
            page.set_viewport_size({'width':375,'height':667})
            box = page.locator('#cloud-guest').bounding_box()
            assert box['y'] + box['height'] <= 667, box
            page.set_viewport_size({'width':390,'height':844})
            assert page.locator('#cloud-password').get_attribute('type') == 'password'

            # 2. Client-side validation in Korean, before any request.
            submit(page, '', '')
            assert '이메일을 입력' in error_text(page)
            submit(page, 'friend@', 'spring2026')
            assert '이메일 형식' in error_text(page)
            page.click('[role=tab][data-mode=signup]')
            assert page.locator('#cloud-email-submit').inner_text() == '이메일로 가입하고 시작'
            submit(page, 'friend@example.com', 'short1')
            assert '8자 이상' in error_text(page)
            assert page.evaluate("localStorage.getItem('mock-users')") is None
            print('PASS email form: layout and Korean validation')

            # 3. Sign-up starts the game and carries the device-only save into the new account.
            submit(page, 'Friend@Example.com ', 'spring2026')
            in_game(page)
            uid = page.evaluate("JSON.parse(localStorage.getItem('mock-user')).id")
            assert page.evaluate('window.__CLOUD_SAVE_KEY') == 'goddess-spring-account-v1:' + uid
            assert 4321 <= gold(page) < 99999, gold(page)
            assert page.evaluate("localStorage.getItem('goddess-spring-v03')") == LEGACY, 'the source device save was changed'
            assert page.evaluate("localStorage.getItem('goddess-spring-v03-moved-to-account')") == uid
            page.wait_for_function("(id) => JSON.parse(localStorage.getItem('mock-server') || '{}')[id]?.data?.gold === 4321", arg=uid, timeout=8000)
            open_settings(page)
            assert page.locator('#cloud-account-label').inner_text() == '이메일 계정 · fr***@example.com'
            assert page.locator('#cloud-connect').is_hidden() and page.locator('#cloud-connect-email').is_hidden()
            assert page.evaluate('window.__signupRedirect') == base
            print('PASS sign-up: game starts, device progress moved and uploaded, email label')

            # 4. Email accounts may register a ranking nickname.
            page.keyboard.press('Escape')
            page.evaluate("document.getElementById('btn-rank').click()")
            page.wait_for_selector('#rank-nick')
            page.evaluate("document.getElementById('rank-close').click()")

            # 5. The session survives a reload.
            page.reload(); in_game(page)
            assert page.evaluate('window.__CLOUD_SAVE_KEY') == 'goddess-spring-account-v1:' + uid

            # 6. Logout saves first, then requires a new login.
            open_settings(page)
            page.click('#cloud-logout')
            page.wait_for_load_state('load'); ready(page)
            assert page.locator('#cloud-start').is_visible()
            assert page.evaluate("localStorage.getItem('mock-user')") is None
            print('PASS session kept after reload; logout returns to the start screen')

            # 7. Error messages for duplicate sign-up and wrong password.
            page.click('[role=tab][data-mode=signup]')
            submit(page, 'friend@example.com', 'spring2026')
            page.wait_for_function("document.getElementById('cloud-email-error').textContent.length > 0")
            assert '이미 가입된 이메일' in error_text(page), error_text(page)
            page.click('[role=tab][data-mode=signin]')
            submit(page, 'friend@example.com', 'wrong-pass')
            page.wait_for_function("document.getElementById('cloud-email-error').textContent.length > 0")
            assert error_text(page) == '이메일 또는 비밀번호가 맞지 않습니다.', error_text(page)
            assert not page.locator('#cloud-email-submit').is_disabled()
            print('PASS errors: duplicate email and wrong password in Korean')

            # 8. Password reset mail, then the link brings the player back to set a new password.
            page.click('#cloud-forgot')
            assert page.locator('#cloud-password').is_hidden() and page.locator('#cloud-email-submit').inner_text() == '재설정 메일 받기'
            submit(page, 'friend@example.com')
            page.wait_for_function("document.getElementById('cloud-start-status').textContent.includes('재설정 메일을 보냈습니다')")
            assert page.evaluate('window.__resetTo') == base + '?auth=recovery'
            page.evaluate("(id) => localStorage.setItem('mock-user', JSON.stringify({id, email:'friend@example.com', is_anonymous:false, app_metadata:{provider:'email', providers:['email']}}))", uid)
            page.goto(base + '?auth=recovery'); ready(page)
            assert page.locator('#cloud-start').is_visible(), 'a reset link must not skip the new-password step'
            assert page.locator('#cloud-email').is_hidden() and page.locator('#cloud-password').is_visible()
            assert page.locator('#cloud-email-title').inner_text() == '새 비밀번호를 정해 주세요.'
            assert page.locator('#cloud-guest').is_disabled()
            submit(page, password='newspring1')
            in_game(page)
            assert page.evaluate('location.search') == ''
            assert 4321 <= gold(page) < 99999, gold(page)
            open_settings(page); page.click('#cloud-logout'); page.wait_for_load_state('load'); ready(page)
            submit(page, 'friend@example.com', 'spring2026')
            page.wait_for_function("document.getElementById('cloud-email-error').textContent.length > 0")
            submit(page, 'friend@example.com', 'newspring1')
            in_game(page)
            assert page.evaluate('window.__CLOUD_SAVE_KEY') == 'goddess-spring-account-v1:' + uid
            assert not errors, errors
            print('PASS password reset: mail, new password, sign-in with the new password')
            ctx.close()

            # 9. A guest links an email and password: same user ID, same save, ranking opens.
            ctx, page, errors = fresh("if (!localStorage.getItem('goddess-spring-v03')) localStorage.setItem('goddess-spring-v03', '%s')" % LEGACY)
            page.goto(base); ready(page)
            page.click('#cloud-guest'); in_game(page)
            guest_id = page.evaluate("JSON.parse(localStorage.getItem('mock-user')).id")
            key = 'goddess-spring-account-v1:' + guest_id
            assert gold(page) < 4321, 'guests must not take the device save'
            # Stand in for some guest play: 777 gold in the guest's own save (the in-memory game is not saved over it).
            page.wait_for_function("(k) => !!localStorage.getItem(k)", arg=key, timeout=10000)
            page.evaluate("(k) => { window.__persistGame = null; const s = JSON.parse(localStorage.getItem(k)); s.gold = 777; localStorage.setItem(k, JSON.stringify(s)); " +
                          "for (const p of Object.keys(localStorage).filter(p => p.endsWith(':pending'))) localStorage.setItem(p, JSON.stringify({data:s, deviceId:null})); }", key)
            page.reload(); in_game(page)
            assert 777 <= gold(page) < 4321, gold(page)
            page.evaluate("document.getElementById('btn-rank').click()")
            page.wait_for_function("document.getElementById('rank-me').textContent.includes('게스트 계정은 랭킹에')")
            assert '이메일' in page.locator('#rank-me').inner_text()
            page.evaluate("document.getElementById('rank-close').click()")
            open_settings(page)
            assert page.locator('#cloud-account-label').inner_text() == '게스트 계정'
            assert page.locator('#cloud-connect').is_visible() and page.locator('#cloud-connect-email').is_visible()
            page.click('#cloud-connect-email')
            page.fill('#cloud-link-email', 'guest@example.com'); page.fill('#cloud-link-password', 'abc')
            page.click('#cloud-link-submit')
            assert '8자 이상' in page.locator('#cloud-account-status').inner_text()
            page.fill('#cloud-link-password', 'guestpass1'); page.click('#cloud-link-submit')
            page.wait_for_function("document.getElementById('cloud-account-label').textContent.startsWith('이메일 계정')", timeout=8000)
            assert page.evaluate("JSON.parse(localStorage.getItem('mock-user')).id") == guest_id
            assert page.evaluate('window.__CLOUD_SAVE_KEY') == key
            assert page.locator('#cloud-connect-email').is_hidden() and page.locator('#cloud-link-form').is_hidden()
            server_save = page.evaluate("(id) => JSON.parse(localStorage.getItem('mock-server'))[id].data.gold", guest_id)
            assert server_save == 777, server_save
            page.keyboard.press('Escape')
            page.evaluate("document.getElementById('btn-rank').click()")
            page.wait_for_selector('#rank-nick')
            page.evaluate("document.getElementById('rank-close').click()")
            open_settings(page); page.click('#cloud-logout'); page.wait_for_load_state('load'); ready(page)
            submit(page, 'guest@example.com', 'guestpass1'); in_game(page)
            assert page.evaluate('window.__CLOUD_SAVE_KEY') == key
            assert 777 <= gold(page) < 4321, gold(page)
            assert page.evaluate("localStorage.getItem('goddess-spring-v03-moved-to-account')") is None, 'linked guest took the device save'
            assert not errors, errors
            print('PASS guest link: same user ID and progress, ranking nickname opens')
            ctx.close()

            # 10. A server save that differs from the device save opens the existing conflict dialog.
            seed = ("if (!localStorage.getItem('mock-users')) {"
                    "localStorage.setItem('goddess-spring-v03', '%s');"
                    "localStorage.setItem('mock-users', JSON.stringify({'old@example.com':{id:'email-old', password:'oldpass12'}}));"
                    "localStorage.setItem('mock-server', JSON.stringify({'email-old':{revision:5, save_ver:4, data:{ver:4, gold:15}}}));}") % LEGACY
            ctx, page, errors = fresh(seed)
            page.goto(base); ready(page)
            submit(page, 'old@example.com', 'oldpass12')
            page.wait_for_function("document.getElementById('cloud-conflict').open", timeout=10000)
            assert page.evaluate("JSON.parse(localStorage.getItem('mock-server'))['email-old'].data.gold") == 15, 'server save overwritten without a choice'
            assert page.evaluate("localStorage.getItem('goddess-spring-v03')") == LEGACY
            with page.expect_navigation():
                page.click('#cloud-use-server')
            in_game(page)
            assert 15 <= gold(page) < 4321, gold(page)
            assert page.evaluate("JSON.parse(localStorage.getItem('goddess-spring-account-v1:email-old-conflict-backup')).gold") == 4321
            assert not errors, errors
            print('PASS existing server save: conflict dialog, device save kept as backup')
            ctx.close()

            # 11. Google and offline still work as before.
            ctx, page, errors = fresh()
            page.goto(base); ready(page)
            page.click('#cloud-google')
            assert page.evaluate('window.__oauthCalled === true')
            page.reload(); ready(page)
            page.click('#cloud-offline'); page.wait_for_function("document.getElementById('cloud-start').hidden")
            assert page.evaluate('window.__CLOUD_SAVE_KEY') == 'goddess-spring-offline-v1'
            assert not errors, errors
            print('PASS Google and device-only start unchanged')
            ctx.close()
            browser.close()
    finally: server.shutdown()
