#!/usr/bin/env python3
"""Exercise mine enemy traits, rock king armor and chapter dialogue in battle."""
from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import game_url


def main():
    url = game_url('device') + '?test'
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path())
        page = browser.new_page(viewport={'width': 390, 'height': 844})
        errors = []
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(url)
        page.wait_for_function('window.__gs && battle.party.length')
        traits = page.evaluate('''() => {
          __gs.go(25, 1, 1);
          const make = (type, boss=false, kind='normal') => makeMob({type, boss, kind, hp:1000, maxhp:1000,
            homeX:330, y:groundY(.5), groundT:.5, atkCd:99, speed:150});
          const bat = make('slime'), goblin = make('mushroom'), golem = make('wolf');
          const speeds = [bat.speed, goblin.speed, golem.speed];
          const hover = mobPose(bat).hover;
          hitMob(golem, 100, false);
          const golemHp = golem.hp;
          battle.party.forEach(p => { p.atkCd = p.skillCd = 99; });
          goblin.arrived = true; goblin.x = 330; goblin.mot = {kind:'atk', t:.41, fired:true};
          battle.mobs = [goblin]; battle.phase = 'fight';
          updateBattle(.02);
          const cadence = goblin.atkCd;
          __gs.go(20, 1, 1); const forest = make('wolf'); hitMob(forest, 100, false);
          __gs.go(25, 1, 1); battle.dungeon = {}; const dungeon = make('wolf'); battle.dungeon = null;
          return {speeds, hover, golemHp, cadence, forestHp:forest.hp, dungeonRole:dungeon.mineRole};
        }''')
        assert traits['speeds'] == [195, 150, 120] and traits['hover'] > 0, traits
        assert traits['golemHp'] == 910 and traits['cadence'] == 1.6, traits
        assert traits['forestHp'] == 900 and traits['dungeonRole'] is None, traits
        print('PASS mine bat, goblin and golem use their own traits; forest and dungeon stay unchanged')

        boss = page.evaluate('''() => {
          __gs.go(40, 20, 3); spawnWave();
          const king = battle.mobs.find(m => m.boss);
          king.hp = king.maxhp = 1000; battle.floats = [];
          renderBattleStatus();
          const armorVisible = !document.getElementById('boss-armor').hidden;
          const story = document.getElementById('mine-story-lines').textContent;
          hitMob(king,100,false); const first=king.hp;
          hitMob(king,100,false); const second=king.hp;
          renderBattleStatus();
          const broken = document.getElementById('boss-armor').hidden;
          hitMob(king,100,false); const third=king.hp;
          const notices=battle.floats.filter(f => f.text === '외피 파괴!').length;
          return {role:king.mineRole, first, second, third, armorVisible, broken, notices, story};
        }''')
        assert (boss['role'], boss['first'], boss['second'], boss['third']) == ('king', 915, 830, 730), boss
        assert boss['armorVisible'] and boss['broken'] and boss['notices'] == 1 and len(boss['story'].splitlines()) == 2, boss
        print('PASS rock king armor mitigates damage, breaks once and updates the boss HUD')

        barrier = page.evaluate('''() => {
          for (const id of ['tani', 'gureum']) S.owned[id] = {star:1, shards:0};
          S.party = ['roro', 'tani', 'gureum'];
          __gs.go(40, 20, 3); spawnWave();
          const king = battle.mobs.find(m => m.boss);
          king.x = 338;
          king.hp = 700; king.maxhp = 1000;
          const hint = document.getElementById('boss-pattern');
          hitMob(king, 100, false);
          renderBattleStatus();
          const bothNeeded = !hint.hidden && hint.textContent.includes('방어·지원');
          hitMob(king, 100, false);
          const mitigated = king.hp;
          fireSkill(battle.party.find(p => p.id === 'gureum'));
          renderBattleStatus();
          const guardNeeded = !hint.hidden && hint.textContent.includes('방어') && !hint.textContent.includes('지원');
          fireSkill(battle.party.find(p => p.id === 'tani'));
          renderBattleStatus();
          hitMob(king, 100, false);
          const afterBreak = king.hp, hiddenAfterBreak = hint.hidden;
          S.clearedStage[40] = true;
          spawnWave();
          const repeat = battle.mobs.find(m => m.boss);
          delete S.clearedStage[40];
          return {bothNeeded, guardNeeded, hiddenAfterBreak, mitigated, afterBreak, noRepeatWall:!repeat.pattern};
        }''')
        assert barrier == {'bothNeeded': True, 'guardNeeded': True, 'hiddenAfterBreak': True,
                           'mitigated': 590, 'afterBreak': 490, 'noRepeatWall': True}, barrier
        print('PASS defense and support skills jointly break the first-clear barrier')

        story = page.evaluate('''() => {
          __gs.go(20, stageStepCount(20), 3); advanceStep();
          const during = document.getElementById('mine-story').hidden;
          updateBattle(STAGE_CLEAR_END);
          return {during, result: document.getElementById('mine-story-title').textContent};
        }''')
        # #198: the clear result card comes first, then hands over to the stage-21 mine line.
        assert story['during'] and '20스테이지 클리어' in story['result'], story
        page.wait_for_timeout(3700)
        story = page.evaluate('''() => {
          const card = document.getElementById('mine-story');
          const stage = {visible:!card.hidden, title:document.getElementById('mine-story-title').textContent,
            lines:document.getElementById('mine-story-lines').textContent.split('\\n').length,
            phase:battle.phase, pointer:getComputedStyle(card).pointerEvents};
          battle.dungeon = {}; showMineStory('stage', 25); battle.dungeon = null;
          const hiddenDungeon = card.hidden;
          __gs.go(41, 1, 1); showMineStory('stage', 41);
          return {stage, hiddenDungeon, hiddenSky:card.hidden};
        }''')
        assert story['stage']['visible'] and '챕터 2' in story['stage']['title'], story  # #194: chapter card after the forest king
        assert story['stage']['lines'] == 2 and story['stage']['phase'] in ('advance', 'fight') and story['stage']['pointer'] == 'none', story
        assert story['hiddenDungeon'] and story['hiddenSky'], story
        locations = page.evaluate('''async () => {
          const keys = ['bgMine', 'mine-forge', 'mine-vein', 'mine-lair', 'mine-king-arena'];
          await Promise.all(keys.map(key => loadArt(key)));
          const scene = () => [keys.find(key => currentBgImg() === imgs[key]), document.getElementById('st-region').textContent];
          const visits = [21, 27, 28, 30, 34, 35, 38, 39, 40].map(stage => {
            __gs.go(stage, stage === 40 ? 19 : 1);
            return scene();
          });
          __gs.go(34, 20, 3);
          advanceStep();
          const clearing = scene();
          tickStageClear(STAGE_CLEAR_DARK);
          const next = scene();
          tickStageClear(STAGE_CLEAR_END);
          __gs.go(40, 20, 2);
          const approach = scene();
          __gs.go(40, 20, 3); spawnWave(); renderUI();
          const king = scene();
          advanceStep();
          const kingClear = scene();
          tickStageClear(STAGE_CLEAR_END);
          const retry = scene();
          return {visits, clearing, next, approach, king, kingClear, retry};
        }''')
        entrance = ['bgMine', '갱도 입구']
        forge = ['mine-forge', '용광로']
        vein = ['mine-vein', '깊은 광맥']
        lair = ['mine-lair', '바위왕의 굴']
        arena = ['mine-king-arena', '바위왕의 굴']
        assert locations == {
            'visits': [entrance] * 2 + [forge] * 3 + [vein] * 3 + [lair],
            'clearing': forge, 'next': vein, 'approach': lair,
            'king': arena, 'kingClear': arena, 'retry': lair,
        }, locations
        print('PASS four mine locations, background and HUD transitions, and the rock king arena')

        assert not errors, errors
        print('PASS stage and boss dialogue is non-blocking and restricted to the mine campaign')
        browser.close()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
