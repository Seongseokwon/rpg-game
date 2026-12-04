#!/usr/bin/env python3
"""Check the pilot atlas, animation frame selection and static-art fallback."""
from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import game_url

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=chrome_path(), headless=True)
    page = browser.new_page(viewport={'width': 390, 'height': 844})
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.goto(game_url('device') + '?test&animdebug=1')
    page.wait_for_function('window.__gs && battle.mobs.length > 0', timeout=15000)
    assert page.evaluate("artRequests.has('anim/roro')"), 'party atlas should be requested before the first attack'
    result = page.evaluate('''async () => {
      await loadArt('anim/roro');
      const hero = battle.party.find(p => p.id === 'roro');
      const target = battle.mobs[0]; hero.target = target;
      startAttackMotion(hero, 'basic');
      const indices = [0, 0.07, 0.14, 0.197, 0.198, 0.20, 0.27, 0.34].map(t => {
        hero.mot.t = t; return heroAnimationFrame(hero)?.index;
      });
      const valid = heroAnimationFrame(hero);
      const sheet = imgs['anim/roro']; delete imgs['anim/roro'];
      const missing = heroAnimationFrame(hero) === null;
      imgs['anim/roro'] = sheet;
      const other = {...hero, id:'tani'};
      const otherFallback = heroAnimationFrame(other) === null;
      hero.mot = null;
      return {indices, missing, otherFallback, size:[sheet.width,sheet.height],
        duration:valid.meta.anims.atk1.frames.length / valid.meta.anims.atk1.fps,
        hitFrame:valid.meta.anims.atk1.events.hit};
    }''')
    assert result['indices'] == [0,1,2,2,3,3,4,5], result
    assert result['missing'] and result['otherFallback'], result
    assert result['size'][0] <= 2048 and result['duration'] == 0.4 and result['hitFrame'] == 3, result
    page.emulate_media(reduced_motion='reduce')
    reduced = page.evaluate("""() => {
      const hero = battle.party.find(p => p.id === 'roro'); hero.target = battle.mobs[0];
      startAttackMotion(hero, 'basic');
      return [0, 0.1, 0.2, 0.35].map(t => { hero.mot.t = t; return heroAnimationFrame(hero)?.index; });
    }""")
    assert reduced == [3,3,3,3], reduced
    cached = page.evaluate("""() => {
      const source = document.createElement('canvas'); source.width = 2; source.height = 2;
      const a = spriteSurface(source, 3, 3, null, 1);
      const b = spriteSurface(source, 4, 3, null, 1);
      const c = spriteSurface(source, 3, 3, null, 1);
      return a !== b && a === c && a.width === 3;
    }""")
    assert cached, 'resizing one frame must not reset a cached surface of another size'
    page.wait_for_function("document.getElementById('anim-debug-frame')?.textContent.startsWith('기본 공격')")
    assert page.locator('#anim-debug canvas').is_visible()
    page.get_by_label('프레임').fill('3')
    page.wait_for_function("document.getElementById('anim-debug-frame')?.textContent.includes('타격')")
    assert page.get_by_label('재생 속도').input_value() == '0'
    page.get_by_label('동료', exact=True).select_option('saebyeol')
    page.wait_for_function("document.getElementById('anim-debug-frame')?.textContent === '정지 이미지'")
    assert page.get_by_label('프레임').is_disabled()
    page.get_by_label('스킨').select_option('saebyeolXmas')
    page.wait_for_function("!!getArt('saebyeolXmas')")
    page.get_by_label('동료', exact=True).select_option('roro')
    page.wait_for_function("document.getElementById('anim-debug-frame')?.textContent.startsWith('기본 공격')")
    page.locator('#anim-debug button').click()
    assert page.locator('#anim-debug').count() == 0
    assert not errors, errors
    print('PASS animation pilot', result)
    browser.close()
