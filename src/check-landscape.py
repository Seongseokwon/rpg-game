#!/usr/bin/env python3
"""Landscape battlefield keeps gameplay and controls usable across rotation (#105)."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright
from check_build import game_url
from check_env import chrome_path

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=chrome_path())
    page = browser.new_page(viewport={'width': 390, 'height': 844})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(game_url() + '?test')
    page.wait_for_function('window.__gs && battle.mobs.length > 0', timeout=30000)
    page.evaluate('S.tutorial = -1')
    page.evaluate('S.level = 2; S.exp = 10; renderUI()')
    assert page.locator('#player-level').inner_text() == '로로 Lv.2'
    assert page.locator('#player-exp-text').inner_text() == '10 / 40'
    assert page.locator('#player-exp').evaluate('(e) => e.value === 10 && e.max === 40')
    page.evaluate('addExp(30); renderUI()')
    assert page.locator('#player-level').inner_text() == '로로 Lv.3'
    assert page.locator('#player-exp-text').inner_text() == '0 / 60'
    shot_dir = os.environ.get('LANDSCAPE_SHOTS')
    if shot_dir:
        Path(shot_dir).mkdir(parents=True, exist_ok=True)
    for stage in (6, 11, 20):
        page.evaluate('(stage) => __gs.go(stage, 1)', stage)
        page.wait_for_function('(stage) => S.stage === stage && currentBgImg()?.src === new URL(ART[backgroundArtKey(stage)], location.href).href', arg=stage)
        if shot_dir:
            page.screenshot(path=f'{shot_dir}/stage-{stage}-portrait.png')
        before = page.evaluate('({stage:S.stage, step:S.step, weapon:S.gear.weapon.lv})')
        page.set_viewport_size({'width': 844, 'height': 390})
        page.wait_for_function('battle.viewW > 500 && battle.viewH > 150')
        page.wait_for_timeout(300)
        assert page.evaluate('({stage:S.stage, step:S.step, weapon:S.gear.weapon.lv})') == before
        field = page.locator('#battle-scene').bounding_box()
        assert field['width'] > 500 and field['height'] > 150, field
        for selector in ('#btn-auto', '#battle-party summary', '#nav', '#field-wrap'):
            el = page.locator(selector)
            box = el.bounding_box()
            assert el.is_visible() and box and box['x'] >= 0 and box['y'] >= 0 and box['x'] + box['width'] <= 845 and box['y'] + box['height'] <= 391, (selector, box)
        assert page.evaluate('document.scrollingElement.scrollWidth <= innerWidth && document.scrollingElement.scrollHeight <= innerHeight')
        assert page.evaluate('battleSpriteScale() < 1')
        assert page.evaluate('''() => { const w = world(); return battle.party.every(p => Math.abs((p.y + w.yOff) * w.sx / 2 - battle.viewH * (0.62 + p.groundT * 0.22)) < 2); }'''), 'party feet moved off the ground after rotation'
        if shot_dir:
            page.screenshot(path=f'{shot_dir}/stage-{stage}-landscape.png')
        page.set_viewport_size({'width': 390, 'height': 844})
        page.wait_for_function('battle.viewW < 450 && battle.viewH > 200')
        assert page.evaluate('S.stage') == stage
    page.set_viewport_size({'width': 844, 'height': 390})
    page.evaluate('__gs.go(20, stageStepCount(20), 3)')
    page.wait_for_function("!document.getElementById('boss-banner').hidden", timeout=15000)
    boss = page.locator('#boss-banner').bounding_box()
    assert boss and boss['x'] > 200 and boss['x'] + boss['width'] <= 844 and boss['y'] + boss['height'] <= 390, boss
    if shot_dir:
        page.screenshot(path=f'{shot_dir}/stage-20-boss-landscape.png')
    page.set_viewport_size({'width': 667, 'height': 320})
    page.wait_for_function('battle.viewW > 400 && battle.viewH > 100')
    for selector in ('#btn-auto', '#battle-party summary', '#nav'):
        box = page.locator(selector).bounding_box()
        assert box and box['x'] >= 0 and box['y'] >= 0 and box['x'] + box['width'] <= 668 and box['y'] + box['height'] <= 321, (selector, box)
    page.locator('[data-tab="train"]').first.click()
    assert page.locator('#pane-train').is_visible()
    page.locator('[data-tab="battle"]').first.click()
    page.wait_for_function('battle.viewW > 400')
    assert page.evaluate('S.stage') == 20
    # #255/#257: check actual computed text, wrapped rows and touch controls across sizes.
    for width, height in ((360, 800), (390, 844), (430, 932), (1920, 1072)):
        page.set_viewport_size({'width': width, 'height': height})
        page.locator('[data-tab="shop"]:visible').click()
        shop = page.locator('#shop-general .shop-item').filter(has=page.locator('[data-buy="protect"]'))
        detail = shop.locator('.info span')
        assert detail.is_visible()
        assert detail.evaluate('(e) => parseFloat(getComputedStyle(e).fontSize)') >= (16 if width >= 860 else 14), width
        assert shop.evaluate('(e) => e.scrollWidth <= e.clientWidth + 1'), width
        assert shop.locator('button').bounding_box()['height'] >= 44, width
        page.locator('[data-tab="enhance"]:visible').click()
        assert page.locator('#btn-enh').bounding_box()['height'] >= 44, width
        if width >= 860:
            for selector in ('#enh-chance', '#enh-cost'):
                assert page.locator(selector).evaluate('(e) => parseFloat(getComputedStyle(e).fontSize)') >= 16, selector
    assert not errors, errors
    print('PASS landscape stage backgrounds, rotation, controls and other tabs')
    browser.close()
