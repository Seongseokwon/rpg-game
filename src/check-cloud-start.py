#!/usr/bin/env python3
"""Cloud preview smoke test with a deterministic authentication/save server."""
from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import dist, serve
server = serve(dist('cloud'))  # production build; the init script's __fakeSDK replaces Supabase
try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path())
        page = browser.new_page(viewport={'width':390,'height':844})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        # Records whether the login buttons were ever on screen during a page load (sampled every frame).
        page.add_init_script('''(() => {
          window.__loginSeen = false;
          const tick = () => {
            const google = document.getElementById('cloud-google'), panel = document.getElementById('cloud-start');
            if (google && google.getClientRects().length) window.__loginSeen = true;
            if (!panel || !panel.hidden) requestAnimationFrame(tick);
          };
          document.addEventListener('DOMContentLoaded', tick);
        })()''')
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
        # #90: the privacy policy is linked from the start screen and the account panel, and ships in both builds.
        link = page.locator('#cloud-start .cloud-privacy')
        assert link.is_visible() and link.get_attribute('href') == '/privacy.html'
        note = page.locator('#cloud-start .cloud-quick-note').inner_text()
        assert '게스트 계정' in note and '진행을 서버에 저장' in note and '로그아웃 뒤에도' in note, note
        assert '설정에서 계정을 연결' in note, note
        assert page.locator('#cloud-account .cloud-privacy').get_attribute('href') == '/privacy.html'
        policy = browser.new_page(viewport={'width':390,'height':844})
        for root in (server, serve(dist('device'))):
            r = policy.goto(f'http://127.0.0.1:{root.server_port}/privacy.html')
            assert r.ok and policy.locator('h1').inner_text() == '개인정보 처리방침', 'privacy page missing'
            assert policy.evaluate('document.scrollingElement.scrollWidth <= innerWidth'), 'privacy page scrolls sideways on a phone'
            assert policy.locator('a[href="/licenses.html"]').count() == 1
            notice = policy.goto(f'http://127.0.0.1:{root.server_port}/licenses.html')
            assert notice.ok and 'SIL OPEN FONT LICENSE Version 1.1' in policy.inner_text('body')
            assert 'Copyright (c) 2020 Supabase' in policy.inner_text('body')
            assert policy.evaluate('document.scrollingElement.scrollWidth <= innerWidth'), 'license page scrolls sideways on a phone'
            policy.goto(f'http://127.0.0.1:{root.server_port}/privacy.html')
        policy.screenshot(path='/tmp/rpg-privacy-390.png', full_page=True)
        policy.close()
        page.locator('#cloud-google').click()
        assert page.evaluate('window.__oauthCalled === true')
        page.reload(); page.wait_for_function("!document.getElementById('cloud-google').disabled")
        # __loginSeen is sampled on animation frames; the form can appear and enable within the frame this wait
        # returns in, so let the sampler run before reading it (it raced on CI, #60).
        page.evaluate('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')
        assert page.evaluate('window.__loginSeen') is True and page.locator('#cloud-google').is_visible(), 'no session: the login form must show'
        page.locator('#cloud-guest').click()
        page.wait_for_function("document.getElementById('cloud-start').hidden")
        page.wait_for_timeout(800)
        assert page.locator('#field').is_visible()
        assert page.locator('#cur-gold span').text_content() == '0'
        assert page.evaluate("JSON.parse(localStorage.getItem('goddess-spring-v03')).gold") == 999999
        assert page.evaluate("window.__CLOUD_SAVE_KEY") == 'goddess-spring-account-v1:test-account'
        page.reload(); page.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame")
        # A saved login (also every quiet-update reload) shows only the loading screen, never the login form.
        assert page.evaluate('window.__loginSeen') is False, 'login form flashed while restoring a saved session'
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
        # The server copy is the record: it replaces the device snapshot without asking, before the game loads.
        page.reload(); page.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame")
        assert page.evaluate("JSON.parse(localStorage.getItem('goddess-spring-account-v1:test-account-conflict-backup')).gold") == 42
        assert page.evaluate("JSON.parse(localStorage.getItem('goddess-spring-account-v1:test-account')).gold") == 15, 'the game must start from the server save'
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
        assert not landed.evaluate("localStorage.getItem('goddess-spring-account-v1:test-account-conflict-backup')"), 'landed keepalive upload rolled back'
        server_revision = landed.evaluate("JSON.parse(localStorage.getItem('mock-server')).revision")
        local_revision = landed.evaluate("JSON.parse(localStorage[Object.keys(localStorage).find(k => k.endsWith(':meta'))]).revision")
        assert local_revision == server_revision, (local_revision, server_revision)
        # A genuine change from another device still opens the conflict dialog.
        landed.evaluate("""() => {
          const stored = JSON.parse(localStorage.getItem('mock-server'));
          localStorage.setItem('mock-server', JSON.stringify({...stored, revision: stored.revision + 5, data: {...stored.data, gold: 123456789}}));
        }""")
        landed.reload(); landed.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame")
        assert landed.evaluate("JSON.parse(localStorage.getItem('goddess-spring-account-v1:test-account')).gold") == 123456789
        assert landed.evaluate("localStorage.getItem('goddess-spring-account-v1:test-account-conflict-backup')"), 'the replaced device copy must be kept'
        context.close()
        # GS-007: the 15-second session check is a ping without save data, and a hidden tab sends none.
        context = browser.new_context(viewport={'width':390,'height':844})
        pinged = context.new_page()
        pinged.on('pageerror', lambda e: errors.append(str(e)))
        pinged.clock.install()
        pinged.add_init_script('''(() => {
          localStorage.setItem('mock-login','1');
          const session = () => ({access_token:'fake', user:{id:'test-account',is_anonymous:true}});
          window.__fakeSDK = {createClient: () => ({auth:{
            getSession: async () => ({data:{session:session()}}),
            refreshSession: async () => ({data:{session:session()}}),
            signOut: async () => ({error:null})
          }})};
          window.__calls = [];
          let hidden = false;
          Object.defineProperty(document, 'hidden', { configurable:true, get: () => hidden });
          window.__hide = v => { hidden = v; };
          const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {status}));
          const oldFetch = window.fetch;
          window.fetch = (url, options = {}) => {
            if (!String(url).startsWith('https://example.invalid/functions/v1/save')) return oldFetch(url, options);
            const u = new URL(url), op = u.searchParams.get('operation');
            window.__calls.push({ op, method: options.method || 'GET', read: u.searchParams.has('save_ver') });
            if (op === 'activate') return reply({active:true});
            if (op === 'ping') return sessionStorage.getItem('mock-down') ? reply({}, 503) : reply({active:true, server_time:new Date().toISOString()});
            if (op) return reply({});
            // An unreachable server refuses saves too; a save that went through would rightly count as contact.
            if (sessionStorage.getItem('mock-down')) return reply({}, 503);
            return options.method === 'POST' ? reply({revision:1, server_time:new Date().toISOString()}) : reply({save:null, server_time:new Date().toISOString()});
          };
        })()''')
        pinged.goto(f'http://127.0.0.1:{server.server_port}/')
        pinged.wait_for_function("document.getElementById('cloud-start').hidden && !!window.__persistGame")
        pinged.clock.run_for(4000)
        start = pinged.evaluate('window.__calls.length')
        pinged.clock.run_for(31000)
        late = pinged.evaluate(f'window.__calls.slice({start})')
        pings = [c for c in late if c['op'] == 'ping']
        assert len(pings) >= 2, late
        assert not [c for c in late if c['read']], ('periodic check still reads the save', late)
        pinged.evaluate('window.__hide(true)')
        start = pinged.evaluate('window.__calls.length')
        pinged.clock.run_for(46000)
        hidden_calls = pinged.evaluate(f'window.__calls.slice({start})')
        assert not [c for c in hidden_calls if c['op'] == 'ping' or c['read']], ('hidden tab still checks the session', hidden_calls)
        # The server copy is the record, so an unreachable server ends the session instead of letting it drift.
        pinged.evaluate("sessionStorage.setItem('mock-down','1')")
        pinged.evaluate('window.__hide(false)')
        pinged.clock.run_for(50000)
        assert pinged.locator('#cloud-start').is_visible(), 'repeated failed session checks must stop the game'
        assert '인터넷 연결' in pinged.locator('#cloud-start-status').inner_text()
        assert pinged.locator('#cloud-state').text_content()   # the start panel covers the HUD, so read the node, not the render == '연결 끊김'
        context.close()
        assert not errors, errors
        browser.close()
    print('PASS cloud start: first launch, guest session and restored session')
finally: server.shutdown()
