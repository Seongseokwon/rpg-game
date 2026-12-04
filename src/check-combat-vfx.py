#!/usr/bin/env python3
"""The optional slash strip renders and falls back when the image is unavailable."""
from playwright.sync_api import sync_playwright
from check_env import chrome_path
from check_build import game_url

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=chrome_path(), headless=True)
    page = browser.new_page(viewport={'width':390,'height':844})
    errors = []
    page.on('pageerror', lambda err: errors.append(str(err)))
    page.goto(game_url('device') + '?test')
    page.wait_for_function('window.__gs && battle.mobs.length > 0', timeout=15000)
    data = page.evaluate('''async () => {
      const key = 'fx/slash_crescent_A_5f'; await loadArt(key);
      const sheet = imgs[key], ctx = document.createElement('canvas').getContext('2d');
      const effect = {t:0.08, life:0.22, col:'255,220,100', angle:0};
      const rendered = drawSlashFx(ctx, effect, 50, 50, 1);
      delete imgs[key]; const fallback = drawSlashFx(ctx, effect, 50, 50, 1);
      imgs[key] = sheet;
      const sparkKey = 'fx/hit_spark_1f'; await loadArt(sparkKey);
      const spark = imgs[sparkKey];
      const sparkRendered = drawHitSparkFx(ctx, effect, 50, 50, 1);
      delete imgs[sparkKey]; const sparkFallback = drawHitSparkFx(ctx, effect, 50, 50, 1);
      imgs[sparkKey] = spark;
      return {rendered, fallback, sparkRendered, sparkFallback, width:sheet.width, height:sheet.height};
    }''')
    assert data['rendered'] and not data['fallback'] and data['width'] % 5 == 0, data
    assert data['sparkRendered'] and not data['sparkFallback'], data
    assert not errors, errors
    print('PASS combat VFX', data)
    browser.close()
