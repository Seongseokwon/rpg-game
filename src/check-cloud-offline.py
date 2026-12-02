#!/usr/bin/env python3
"""#228: the start screen leads with starting without an account, a device-only game says it is saved on this
device (not '클라우드 연결 중'), and a returning device-only player resumes from the first button."""
from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import dist, serve

server = serve(dist('cloud'))  # production build; __fakeSDK stands in for Supabase with no saved login
fails = []


def check(ok, name, info=''):
    print(('PASS ' if ok else 'FAIL ') + name, info)
    if not ok:
        fails.append(name)


INIT = '''(() => {
  window.__fakeSDK = {createClient: () => ({auth:{
    getSession: async () => ({data:{session:null}}),
    signOut: async () => ({error:null})
  }})};
})()'''
READY = "!document.getElementById('cloud-offline').disabled && !document.getElementById('cloud-start').classList.contains('cloud-restoring')"
IN_GAME = "document.getElementById('cloud-start').hidden && !!window.__persistGame"
FIRST = "document.querySelector('.cloud-actions button:not([hidden])').id"

try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path())
        page = browser.new_page(viewport={'width': 390, 'height': 844})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.add_init_script(INIT)
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        page.wait_for_function(READY, timeout=15000)

        guest = page.locator('#cloud-guest')
        check(page.evaluate(FIRST) == 'cloud-guest', 'first visit: the first button is starting without an account', page.evaluate(FIRST))
        check(guest.inner_text() == '가입 없이 바로 시작', 'it says 가입 없이 바로 시작', guest.inner_text())
        box = guest.bounding_box()
        email = page.locator('#cloud-email-form').bounding_box()
        check(box and email and box['y'] + box['height'] <= email['y'], 'it comes before the email form', [box, email])
        check(box and box['y'] + box['height'] <= 844 * 0.45, 'it is in the top half of a 390x844 phone', box)
        offline = page.locator('#cloud-offline')
        check(offline.is_visible() and '이 기기' in offline.inner_text(), 'device-only start is still offered', offline.inner_text())
        check(page.evaluate('document.scrollingElement.scrollWidth <= innerWidth'), 'no sideways scroll')

        offline.click()
        page.wait_for_function(IN_GAME, timeout=15000)
        state = page.locator('#cloud-state')
        page.wait_for_timeout(1500)
        check(state.inner_text() == '이 기기에 저장됨', "a device-only game says 이 기기에 저장됨, not 클라우드 연결 중", state.inner_text())

        # Mark the save, then come back as a returning player.
        page.evaluate("""() => { window.__persistGame(); window.__haltGameSaves();
          const S = JSON.parse(localStorage.getItem('goddess-spring-offline-v1')); S.gold = 4321; S.highest = { stage: 3, step: 4 }; S.stage = 3;
          localStorage.setItem('goddess-spring-offline-v1', JSON.stringify(S)); }""")
        page.reload()
        page.wait_for_function(READY, timeout=15000)
        check(page.evaluate(FIRST) == 'cloud-offline', 'returning device player: the first button resumes this device', page.evaluate(FIRST))
        text = offline.inner_text()
        check('이 기기의 모험 이어하기' in text and '3스테이지' in text and '이 기기에 저장됨' in text, 'it names the stage and where it is saved', text)
        check(guest.inner_text() == '가입 없이 새로 시작', 'the guest start says it starts anew', guest.inner_text())
        rb = offline.bounding_box()
        check(rb and rb['y'] + rb['height'] <= 844 * 0.45, 'the resume button is in the top half', rb)

        offline.click()
        page.wait_for_function(IN_GAME, timeout=15000)
        page.wait_for_timeout(800)
        gold = page.evaluate("JSON.parse(localStorage.getItem('goddess-spring-offline-v1')).gold")
        check(gold >= 4321, 'the same device progress continues', gold)
        check(state.inner_text() == '이 기기에 저장됨', 'still shown as saved on this device', state.inner_text())
        check(not errors, 'no page errors', errors)
        browser.close()
finally:
    server.shutdown()

print('---')
print('ALL PASS' if not fails else f'{len(fails)} FAIL: {fails}')
raise SystemExit(1 if fails else 0)
