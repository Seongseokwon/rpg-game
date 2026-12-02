#!/usr/bin/env python3
"""#50 email and password login: sign-up, sign-in, errors, reset, guest linking and device-save migration.
Also the new-player nickname guide (temporary u_ name, then the link prompt for guests) and the reload after a link.

Runs the production (cloud) Vite build against an in-page fake Supabase client and save server, so no network is used.
"""
from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import dist, serve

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
    else if (url.includes('operation=leaderboard')) body = {top:[], me:{nickname:read('mock-names', {})[uid] || null, rank:null}, guest:user.is_anonymous === true};
    else if (url.includes('operation=nickname')) {
      // Like ensure_nickname: a temporary u_ name on the first read; a POST replaces it.
      const names = read('mock-names', {});
      if (options.method === 'POST') names[uid] = JSON.parse(options.body).nickname;
      else names[uid] = names[uid] || 'u_20261202000' + String(Object.keys(names).length + 101);
      write('mock-names', names);
      body = {nickname:names[uid], temporary:names[uid].startsWith('u_')};
    }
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
server = serve(dist('cloud'))  # production build; the init script's __fakeSDK replaces Supabase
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
        # The form's buttons start enabled in the HTML while the panel is still the loading screen (cloud-restoring,
        # inputs display:none) and cloud-start.js has not run yet; wait for the login form itself, not just the button.
        def ready(page): page.wait_for_function("!document.getElementById('cloud-start').classList.contains('cloud-restoring') && !document.getElementById('cloud-email-submit').disabled")
        def in_game(page):
            try: page.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame", timeout=10000)
            except Exception:
                print('DEBUG', page.evaluate("[document.getElementById('cloud-start').hidden, !!window.__persistGame, document.getElementById('cloud-start-status').textContent, document.getElementById('cloud-email-error').textContent]"), errors); raise
            # #194: a brand-new game opens with the story cards; skip them so later clicks do not wait for them.
            page.evaluate("document.getElementById('intro').hidden || document.getElementById('intro-skip').click()")
        def submit(page, email=None, password=None):
            if email is not None: page.fill('#cloud-email', email)
            if password is not None: page.fill('#cloud-password', password)
            page.click('#cloud-email-submit')
        # game.js is a module in the production build, so read gold through a save (the 5-second save does the same).
        def gold(page): return page.evaluate('() => { window.__persistGame(); return JSON.parse(localStorage.getItem(window.__CLOUD_SAVE_KEY)).gold; }')  # idle play keeps earning, so compare ranges
        def error_text(page): return page.locator('#cloud-email-error').inner_text()
        def open_settings(page):
            # A reload can show the offline-reward dialog over the HUD.
            page.evaluate("document.querySelectorAll('dialog[open]:not(#settings-pop)').forEach(d => d.close())")
            if not page.locator('#settings-pop').is_visible(): page.click('#btn-settings')
            page.wait_for_selector('#settings-pop[open]')

        # 1. Layout: the email form sits beside Google, guest and device buttons, all on a small phone.
        ctx, page, errors = fresh("if (!localStorage.getItem('goddess-spring-v03')) localStorage.setItem('goddess-spring-v03', '%s')" % LEGACY)
        page.goto(base); ready(page)
        for sel in ['#cloud-email', '#cloud-password', '#cloud-email-submit', '#cloud-google', '#cloud-guest', '#cloud-offline']:
            assert page.locator(sel).is_visible(), sel
        # #228: starting without an account comes first, then the email form.
        page.keyboard.press('Tab')
        assert page.locator('#cloud-guest').evaluate('b => document.activeElement === b')
        page.keyboard.press('Tab')
        assert page.locator('#cloud-start [role=tab][data-mode=signin]').evaluate('tab => document.activeElement === tab')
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
        page.fill('#cloud-link-password', 'guestpass1')
        # The link reloads the page, which starts the game as the linked account and says so once.
        with page.expect_navigation(timeout=10000):
            page.click('#cloud-link-submit')
        in_game(page)
        page.wait_for_selector('#cloud-notice[open]', timeout=8000)
        assert '이메일 계정' in page.locator('#cloud-notice-text').inner_text(), page.locator('#cloud-notice-text').inner_text()
        page.click('#cloud-notice-ok')
        page.reload(); in_game(page)
        assert not page.locator('#cloud-notice').evaluate('d => d.open'), 'the link notice came back after a reload'
        open_settings(page)
        assert page.locator('#cloud-account-label').inner_text().startswith('이메일 계정')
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
        print('PASS guest link: reload into the account, notice once, same user ID and progress, ranking nickname opens')
        ctx.close()

        # 9b. Nickname guide: after the welcome mail a new guest swaps the temporary name, then is asked to link.
        ctx, page, errors = fresh()
        page.goto(base); ready(page)
        page.click('#cloud-guest'); in_game(page)
        assert not page.locator('#nick-modal').evaluate('d => d.open'), 'the guide must wait for the welcome mail'
        page.click('#btn-mail'); page.click('#mail-claim-all'); page.click('#mail-close')
        page.wait_for_selector('#nick-modal[open]', timeout=8000)
        assert page.locator('#nick-temp').inner_text().startswith('u_2026'), page.locator('#nick-temp').inner_text()
        page.fill('#nick-input', '가'); page.click('#nick-ok')
        assert '2~10자' in page.locator('#nick-err').inner_text(), page.locator('#nick-err').inner_text()
        page.fill('#nick-input', '샘빛로로'); page.click('#nick-ok')
        page.wait_for_selector('#nick-link', state='visible')
        assert page.locator('#nick-done').inner_text() == '샘빛로로'
        guest_id = page.evaluate("JSON.parse(localStorage.getItem('mock-user')).id")
        assert page.evaluate("(id) => JSON.parse(localStorage.getItem('mock-names'))[id]", guest_id) == '샘빛로로'
        page.click('#nick-link-go')
        page.wait_for_selector('#settings-pop[open]')
        assert not page.locator('#nick-modal').evaluate('d => d.open')
        assert page.locator('#cloud-connect').is_visible() and page.locator('#cloud-connect-email').is_visible()
        page.keyboard.press('Escape')
        page.reload(); in_game(page)
        page.wait_for_timeout(500)
        assert not page.locator('#nick-modal').evaluate('d => d.open'), 'the guide is shown once'
        page.evaluate("document.getElementById('btn-rank').click()")
        page.wait_for_function("document.getElementById('rank-me').textContent.includes('샘빛로로')")
        assert '게스트 계정은 랭킹에' in page.locator('#rank-me').inner_text()
        assert not errors, errors
        print('PASS nickname guide: temporary name, Korean validation, guest link prompt, once only')
        ctx.close()

        # 9c. A failed Google link returns with an error code: the guest keeps playing and is told why; the URL is cleaned.
        ctx, page, errors = fresh()
        page.goto(base); ready(page)
        page.click('#cloud-guest'); in_game(page)
        page.goto(base + '?error=server_error&error_code=identity_already_exists&error_description=x'); in_game(page)
        page.wait_for_selector('#cloud-notice[open]', timeout=8000)
        assert '이미 다른 게임 계정' in page.locator('#cloud-notice-text').inner_text()
        assert page.evaluate('location.search') == ''
        assert not errors, errors
        print('PASS failed Google link: notice in Korean, guest progress kept, URL cleaned')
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
