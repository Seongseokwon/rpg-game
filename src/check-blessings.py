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
        page.evaluate("S.party=['roro']; S.stage=2; S.step=1; S.wave=1; S.stageBlessing=null; offerStageBlessing()")
        assert page.locator('#stage-blessing').is_visible()
        assert page.locator('#stage-blessing-choices button').count() == 3
        before = page.evaluate('battle.time')
        page.wait_for_timeout(300)
        assert page.evaluate('battle.time') > before
        page.locator('#stage-blessing-choices button').first.click()
        selected = page.evaluate('S.stageBlessing')
        assert selected == {'stage': 2, 'id': 'fire'}, selected
        badge = page.locator('#stage-blessing-badge')
        assert badge.is_visible() and badge.inner_text() == '축복 · 불꽃의 기세', badge.inner_text()
        page.reload()
        page.wait_for_function('window.__gs && battle.mobs.length > 0')
        assert page.evaluate('S.stageBlessing') == selected
        assert page.locator('#stage-blessing').is_hidden()
        page.wait_for_function("document.getElementById('stage-blessing-badge').textContent === '축복 · 불꽃의 기세'")
        assert page.evaluate("document.scrollingElement.scrollWidth <= innerWidth"), 'no sideways scroll'
        page.evaluate("S.stage=3; S.stageBlessing=null; offerStageBlessing()")
        page.wait_for_function("S.stageBlessing?.stage === 3", timeout=12000)
        # PR #268 review: a 빛-only party has no element card at stage 3, so 단단한 발걸음 comes first and is auto-picked.
        assert page.evaluate('S.stageBlessing.id') == 'guard', page.evaluate('S.stageBlessing')
        # The badge follows the stage: a choice from another stage is not shown.
        page.evaluate("S.stage=4; S.stageBlessing={stage:3, id:'ice'}; clearTimeout(blessingTimer); blessingOfferStage=4; renderStageHeading()")
        assert page.locator('#stage-blessing-badge').is_hidden()
        # Two 불 companions: the 불 card moves to the front at a stage that offers it, behind the same rotation.
        page.evaluate("for (const id of ['miri','tani']) if (!S.owned[id]) S.owned[id] = {lv:1, shards:0}; S.party=['roro','miri','tani']; S.stage=6; S.stageBlessing=null; blessingOfferStage=0; offerStageBlessing()")
        names = page.evaluate("[...document.querySelectorAll('#stage-blessing-choices b')].map(b => b.textContent)")
        assert names[0] == '불꽃의 기세' and sorted(names) == sorted(c['name'] for c in page.evaluate('blessingChoices(6)')), names
        assert not errors, errors
        browser.close()
    print('PASS stage blessing choice, automatic fallback, progress and reload')

if __name__ == '__main__':
    main()
