#!/usr/bin/env python3
"""Exercise melee impact timing, pose bounds and reduced-motion feedback."""
from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import game_url

with sync_playwright() as playwright:
    browser = playwright.chromium.launch(executable_path=chrome_path(), headless=True)
    page = browser.new_page(viewport={'width':390, 'height':844})
    page.goto(game_url('device') + '?test')
    page.wait_for_function('window.__gs && battle.mobs.length > 0', timeout=15000)
    result = page.evaluate('''() => {
      resetPartyCombat();
      const hero = battle.party[0], mob = battle.mobs[0];
      Object.assign(mob, {x:300, hp:1e9, maxhp:1e9, arrived:true});
      battle.mobs = [mob]; battle.parts = []; battle.floats = [];
      hero.target = mob; startAttackMotion(hero, 'basic');
      let impact = null, maxOffset = 0;
      for (let i=0; i<40; i++) {
        tickHeroMotion(hero, 0.01);
        maxOffset = Math.max(maxOffset, heroPose(hero).ox);
        if (impact === null && mob.hp < 1e9) impact = (i+1)*0.01;
      }
      hero.target = mob; startAttackMotion(hero, 'basic');
      hero.mot.t = 0.21;
      const returnStart = heroPose(hero).ox;
      hero.mot.t += 0.01;
      const returnNext = heroPose(hero).ox;
      hero.mot.t = 0.21;
      const before = heroPose(hero).ox;
      hero.target = null; battle.mobs = [];
      hero.mot.t += 0.01;
      const after = heroPose(hero).ox;
      battle.mobs = [mob];
      battle.floats = [];
      for (let i=0; i<10; i++) addFloat(300, 100, 1, false, mob);
      const maxFloatRise = 100 - Math.min(...battle.floats.map(f => f.y));
      const uniqueSlots = new Set(battle.floats.slice(0, 9).map(f => f.slot)).size;
      const floatXs = battle.floats.map(f => f.x);
      battle.parts = Array.from({length:60}, () => ({typ:'dust'}));
      hitSpark(0, 0, false, 'roro');
      return {impact, maxOffset, before, after, returnStart, returnNext, maxFloatRise, uniqueSlots, floatXs, parts:battle.parts.length};
    }''')
    assert result['impact'] is not None and result['impact'] <= 0.25, result
    assert 0 <= result['maxOffset'] <= 90, result
    assert abs(result['after'] - result['before']) < 20, result
    assert abs(result['returnNext'] - result['returnStart']) < 2, result
    assert result['maxFloatRise'] <= 40 and result['uniqueSlots'] == 9, result
    assert min(result['floatXs']) >= 30 and max(result['floatXs']) <= 400, result
    assert result['parts'] == 60, result
    flash = page.evaluate('''() => {
      const source = document.createElement('canvas'); source.width=2; source.height=1;
      const ctx = source.getContext('2d'); ctx.fillStyle='#204060'; ctx.fillRect(0,0,1,1);
      const a = spriteSurface(source, 2, 1, null, 1);
      const pixel = Array.from(a.getContext('2d').getImageData(0,0,2,1).data);
      return {pixel, reused:a === spriteSurface(source, 2, 1, null, 0.5)};
    }''')
    assert flash['pixel'] == [255,255,255,255,0,0,0,0] and flash['reused'], flash
    page.emulate_media(reduced_motion='reduce')
    reduced = page.evaluate('''() => {
      battle.shake = null; shakeBattle(6, 0.3);
      const hero = battle.party[0]; hero.target = battle.mobs[0]; startAttackMotion(hero, 'basic');
      hero.mot.t = 0.21;
      return {shake:battle.shake, offset:heroPose(hero).ox};
    }''')
    assert reduced['shake'] is None and reduced['offset'] <= 20, reduced
    print('PASS combat feel', result, reduced)
    browser.close()
