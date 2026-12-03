#!/usr/bin/env python3
"""The stage choice doesn't pause combat and survives a reload."""
from playwright.sync_api import sync_playwright
from check_build import game_url
from check_env import chrome_path


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path())
        page = browser.new_page(viewport={'width': 390, 'height': 844})
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.goto(game_url() + '?test')
        page.wait_for_function('window.__gs && battle.mobs.length > 0')
        page.evaluate("S.stage=2; S.step=1; S.wave=1; S.stageBlessing=null; offerStageBlessing()")
        assert page.locator('#stage-blessing').is_visible()
        assert page.locator('#stage-blessing-choices button').count() == 3
        before = page.evaluate('battle.time')
        page.wait_for_timeout(300)
        assert page.evaluate('battle.time') > before
        page.locator('#stage-blessing-choices button').first.click()
        selected = page.evaluate('S.stageBlessing')
        assert selected == {'stage': 2, 'id': 'fire'}, selected
        page.reload()
        page.wait_for_function('window.__gs && battle.mobs.length > 0')
        assert page.evaluate('S.stageBlessing') == selected
        assert page.locator('#stage-blessing').is_hidden()
        page.evaluate("S.stage=3; S.stageBlessing=null; offerStageBlessing()")
        page.wait_for_function("S.stageBlessing?.stage === 3", timeout=12000)
        assert page.evaluate('S.stageBlessing.id') == 'ice'
        assert not errors, errors
        browser.close()
    print('PASS stage blessing choice, automatic fallback, progress and reload')

if __name__ == '__main__':
    main()
