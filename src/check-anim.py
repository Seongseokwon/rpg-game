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
      hero.animNextAttack2 = false;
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
    idle = page.evaluate('''() => {
      const p = {...battle.party.find(p => p.id === 'roro'), down:0, mot:null, recoil:0, reviveT:0, fly:false};
      const phase = battle.phase, time = battle.time;
      battle.phase = 'fight';
      const samples = [0, 0.2, 0.4, 0.6, 0.8].map(t => {
        battle.time = t; const f = heroAnimationFrame(p); return [f?.name, f?.index];
      });
      battle.phase = phase; battle.time = time;
      return samples;
    }''')
    assert idle == [['idle',0], ['idle',1], ['idle',2], ['idle',3], ['idle',0]], idle
    alternate = page.evaluate('''async () => {
      await loadArt('anim/roro-atk2');
      const p = {...battle.party.find(p => p.id === 'roro'), animNextAttack2:false, down:0};
      const target = battle.mobs[0]; p.target = target;
      startAttackMotion(p, 'basic'); const first = heroAnimationFrame(p)?.name;
      startAttackMotion(p, 'basic'); p.mot.t = 0.198;
      const second = heroAnimationFrame(p);
      const saved = imgs['anim/roro-atk2']; delete imgs['anim/roro-atk2'];
      const fallback = heroAnimationFrame(p)?.name; imgs['anim/roro-atk2'] = saved;
      return {first, second:[second?.name,second?.index], fallback};
    }''')
    assert alternate == {'first':'atk1','second':['atk2',2],'fallback':'atk1'}, alternate
    extra = page.evaluate('''async () => {
      await Promise.all(['walk','hit','skill','ko','victory'].map(name => loadArt('anim/roro-' + name)));
      const p = {...battle.party.find(p => p.id === 'roro'), down:0, mot:null, recoil:0, reviveT:0, fly:false};
      const phase = battle.phase, time = battle.time;
      battle.phase = 'advance'; battle.time = 0.25;
      const walking = heroAnimationFrame(p);
      p.recoil = 0.13;
      const hit = heroAnimationFrame(p);
      p.recoil = 0; p.mot = {kind:'skill', role:'melee', t:0.15};
      const skill = heroAnimationFrame(p);
      p.mot = null; p.down = 1;
      const ko = heroAnimationFrame(p);
      p.down = 0; p.reviveT = 0.2;
      const revive = heroAnimationFrame(p);
      p.reviveT = 0;
      const stageClear = battle.stageClear; battle.stageClear = {elapsed:0.4};
      p.mot = {kind:'basic', role:'melee', t:0.1};
      const victory = heroAnimationFrame(p); battle.stageClear = stageClear; p.mot = null;
      const saved = imgs['anim/roro-walk']; delete imgs['anim/roro-walk']; p.recoil = 0;
      const missing = heroAnimationFrame(p) === null;
      imgs['anim/roro-walk'] = saved; battle.phase = phase; battle.time = time;
      return {walk:[walking?.name, walking?.index, walking?.sheet === saved, Math.round(walking.frame.w * walking.clipScale)],
              hit:[hit?.name, hit?.sheet === imgs['anim/roro-hit']],
              skill:[skill?.name, skill?.index, skill?.sheet === imgs['anim/roro-skill']],
              ko:[ko?.name, ko?.index, ko?.sheet === imgs['anim/roro-ko']],
              revive:[revive?.name, revive?.sheet === imgs['anim/roro-ko']],
              victory:[victory?.name, victory?.index, victory?.sheet === imgs['anim/roro-victory']], missing};
    }''')
    assert extra == {'walk':['walk',2,True,264], 'hit':['hit',True], 'skill':['skill',2,True],
                     'ko':['ko',3,True], 'revive':['revive',True], 'victory':['victory',2,True], 'missing':True}, extra
    states = page.evaluate('''() => {
      const original = window.__HERO_ANIM.roro;
      const originalPhase = battle.phase, originalTime = battle.time;
      const frames = original.anims.atk1.frames;
      const looping = {fps:10, loop:true, frames};
      const once = {fps:10, loop:false, frames};
      window.__HERO_ANIM.roro = {...original, anims: {...original.anims,
        idle:looping, walk:looping, fly:looping, hit:once, ko:once, revive:once, skill:once}};
      const p = {...battle.party.find(p => p.id === 'roro'), down:0, mot:null, recoil:0, reviveT:0, fly:false};
      const sample = () => { const f = heroAnimationFrame(p); return [f?.name, f?.index]; };
      battle.time = 0.7; battle.phase = 'fight'; const idle = sample();
      battle.phase = 'advance'; const walk = sample();
      p.fly = true; const fly = sample(); p.fly = false;
      p.recoil = 0.07; const hit = sample(); p.recoil = 0;
      p.reviveT = 0.2; const revive = sample(); p.reviveT = 0;
      p.down = 1; const ko = sample(); p.down = 0;
      p.mot = {kind:'skill', role:'melee', t:0.1}; const skill = sample();
      delete window.__HERO_ANIM.roro.anims.walk; p.mot = null; const missing = heroAnimationFrame(p) === null;
      window.__HERO_ANIM.roro = original; battle.phase = originalPhase; battle.time = originalTime;
      return {idle, walk, fly, hit, revive, ko, skill, missing};
    }''')
    assert states == {'idle':['idle',1], 'walk':['walk',1], 'fly':['fly',1],
                      'hit':['hit',1], 'revive':['revive',0], 'ko':['ko',5],
                      'skill':['skill',1], 'missing':True}, states
    page.emulate_media(reduced_motion='reduce')
    reduced = page.evaluate("""() => {
      const hero = battle.party.find(p => p.id === 'roro'); hero.target = battle.mobs[0];
      hero.animNextAttack2 = false;
      startAttackMotion(hero, 'basic');
      return [0, 0.1, 0.2, 0.35].map(t => { hero.mot.t = t; return heroAnimationFrame(hero)?.index; });
    }""")
    assert reduced == [3,3,3,3], reduced
    assert page.evaluate("heroAnimationFrame({...battle.party.find(p => p.id === 'roro'), down:7, mot:null})?.index") == 3
    assert page.evaluate("heroAnimationFrame({...battle.party.find(p => p.id === 'roro'), down:0, mot:null, reviveT:0.2})?.index") == 3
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
    base = page.url.split('/index.html')[0]
    page.goto(base + '/roro-rig-preview/')
    page.wait_for_function("document.getElementById('status')?.textContent.startsWith('동작을 선택')")
    assert page.locator('#view').is_visible()
    page.select_option('#motion', 'attack')
    page.locator('#pause').click()
    assert page.locator('#pause').inner_text() == '재생'
    assert not errors, errors
    print('PASS animation pilot', result)
    browser.close()
