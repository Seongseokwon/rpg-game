#!/usr/bin/env python3
"""#228 with #238: the start screen leads with starting without an account, and there is no device-only start any
more, not even for a player who still has a device-only save (the server save is the only record)."""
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
READY = "!document.getElementById('cloud-guest').disabled && !document.getElementById('cloud-start').classList.contains('cloud-restoring')"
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
        check(page.locator('#cloud-offline').count() == 0, 'no device-only start is offered')
        check(page.evaluate('document.scrollingElement.scrollWidth <= innerWidth'), 'no sideways scroll')

        # A player who still has a device-only save sees the same screen: it is not a way into the game.
        page.evaluate("localStorage.setItem('goddess-spring-offline-v1', JSON.stringify({gold: 4321, stage: 3, highest: {stage: 3, step: 4}}))")
        page.reload()
        page.wait_for_function(READY, timeout=15000)
        check(page.evaluate(FIRST) == 'cloud-guest', 'returning device player: the first button still starts without an account', page.evaluate(FIRST))
        check(guest.inner_text() == '가입 없이 바로 시작', 'the guest start text is unchanged', guest.inner_text())
        check(page.locator('#cloud-offline, .cloud-resume').count() == 0, 'no resume-this-device button')
        check(page.evaluate("JSON.parse(localStorage.getItem('goddess-spring-offline-v1')).gold") == 4321, 'the device-only save is left untouched')
        check(not errors, 'no page errors', errors)
        browser.close()
finally:
    server.shutdown()

print('---')
print('ALL PASS' if not fails else f'{len(fails)} FAIL: {fails}')
raise SystemExit(1 if fails else 0)
