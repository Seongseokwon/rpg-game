#!/usr/bin/env python3
"""Strategy encounters leave the campaign and the auto-skill preference intact."""
from playwright.sync_api import sync_playwright
from check_build import game_url
from check_env import chrome_path


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=chrome_path())
        for width, height in [(360, 640), (390, 844)]:
            page = browser.new_page(viewport={'width': width, 'height': height})
            errors = []
            page.on('pageerror', lambda e: errors.append(str(e)))
            page.goto(game_url() + '?test')
            page.wait_for_function('window.__gs && battle.mobs.length > 0')
            page.evaluate('S.stage=7; S.tutorial=-1; S.strategy=null; S.auto=true; openDungeon()')
            assert page.locator('[data-strategy="tower"]').is_visible()
            assert page.locator('[data-strategy="resonance"]').is_visible()
            page.locator('[data-strategy="tower"]').click()
            page.wait_for_function("battle.dungeon?.mode === 'tower' && battle.bossActive")
            assert page.evaluate('battle.mobs[0].pattern.id') == 'element'
            page.evaluate('finishStrategy(true)')
            assert page.evaluate('S.strategy.towerBest') == 1
            assert page.evaluate('S.stage') == 7
            assert '탑의 도전자' in page.locator('#dungeon-result-body').inner_text()
            page.locator('#dungeon-result-ok').click()
            page.evaluate('openDungeon()')
            page.locator('[data-strategy="protection"]').click()
            page.wait_for_function("battle.dungeon?.mode === 'protection' && battle.bossActive")
            assert page.evaluate('battle.dungeon.manual && S.auto')
            assert page.locator('#btn-auto').is_disabled()
            assert page.evaluate("""() => {
              const boss = battle.mobs[0];
              hitMob(boss, boss.maxhp * 10, false);
              const raised = !!activeBossBarrier(boss);
              counterBossBarrier('tani', {defBuff:1});
              const countered = raised && boss.hp > 0 && !activeBossBarrier(boss) && boss.strategyCountered;
              const before = [S.gold, S.stone, S.star, JSON.stringify(S.mission)];
              hitMob(boss, boss.maxhp * 10, false);
              return countered && boss.hp === 0 && JSON.stringify(before) === JSON.stringify([S.gold, S.stone, S.star, JSON.stringify(S.mission)]);
            }""")
            page.evaluate('finishStrategy(false)')
            assert page.evaluate('S.auto && S.strategy.trials.length === 0')
            page.locator('#dungeon-result-ok').click()
            page.evaluate('openDungeon()')
            page.locator('[data-strategy="gale"]').click()
            page.wait_for_function("battle.dungeon?.mode === 'gale' && battle.bossActive")
            page.evaluate('finishStrategy(true)')
            assert page.evaluate("S.strategy.trials.includes('gale')")
            page.reload()
            page.wait_for_function('window.__gs && battle.mobs.length > 0')
            assert page.evaluate("S.strategy.towerBest === 1 && S.strategy.trials.includes('gale') && S.auto")
            assert not errors, errors
            page.close()
        browser.close()
    print('PASS tower, guardian trials and progress at both mobile sizes')

if __name__ == '__main__':
    main()
