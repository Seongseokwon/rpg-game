#!/usr/bin/env python3
"""Critical battle art loads before the UI, while the rest can arrive after play starts."""
import json
import re
import time
from pathlib import PurePosixPath
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

from check_build import game_url
from check_env import chrome_path


def asset_matches(url, stems):
    filename = PurePosixPath(urlsplit(url).path).name
    return any(re.fullmatch(re.escape(stem) + r"-[\w-]{8}\.webp", filename) for stem in stems)


def hold_optional_art(page, critical):
    held = []
    allowed = []
    blocking = True

    def route_image(route):
        if blocking and not asset_matches(route.request.url, critical):
            held.append(route)
            return
        if blocking:
            allowed.append(route.request.url)
        route.continue_()

    def release():
        nonlocal blocking
        blocking = False
        for route in held:
            if asset_matches(route.request.url, ["gear-weapon"]):
                route.abort()
            else:
                route.continue_()

    page.route("**/assets/*.webp", route_image)
    return held, allowed, release


def assert_critical_first(page, held, allowed):
    """Only critical art (at most 10 files) loads before play; the rest waits behind it.

    A slow runner can re-request an image it already fetched, and the optional art can start
    just after the first mobs appear, so count distinct files and give the held art a moment.
    """
    deadline = time.time() + 3
    while not held and time.time() < deadline:
        page.wait_for_timeout(50)
    # The atlas has the same roro-<hash>.webp basename as the static portrait, but
    # it is a low-priority request made only after the initial critical-art gate.
    atlas = page.evaluate("new URL(ART['anim/roro'], location.href).href")
    critical_allowed = {url for url in allowed if url != atlas}
    assert held and 0 < len(critical_allowed) <= 10, (len(held), allowed)


def main():
    url = game_url()
    hud = ["avatar-roro", "cur-gold", "cur-stone", "cur-star", "nav-battle", "nav-enhance"]
    mine_backdrops = ["bg-mine-forge", "bg-mine-vein", "bg-mine-lair", "bg-mine-king-arena"]
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=chrome_path())
        page = browser.new_page(viewport={"width": 390, "height": 844})
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        mine_requests = []
        page.on("request", lambda request: mine_requests.append(request.url) if asset_matches(request.url, mine_backdrops) else None)
        held, allowed, release = hold_optional_art(page, ["bg-forest", "roro", "slime", *hud])
        page.goto(url + "?test", wait_until="domcontentloaded")
        page.wait_for_function("window.__gs && battle.mobs.length > 0")
        assert_critical_first(page, held, allowed)
        assert page.evaluate("currentBgImg() === imgs.bg && !!imgs.roro && !!imgs.slime")
        page.locator("#btn-auto").click()
        assert page.locator("#btn-auto").get_attribute("aria-pressed") == "false"

        page.evaluate("""() => {
          S.tutorial = -1;
          S.owned.miri = {star:1, shards:0};
          __gs.tab('enhance');
        }""")
        weapon = page.locator('.gslot[data-slot="weapon"] img')
        assert weapon.get_attribute("src") is None
        page.locator('[data-tab="party"]').click()
        portrait = page.locator('.roster-card[data-rid="miri"] > img')
        assert portrait.get_attribute("src") is None
        page.locator("#btn-summon").click()
        assert page.locator(".summon-bg").get_attribute("src") is None
        assert not page.locator('img[src=""]').count()

        release()
        page.wait_for_function("document.querySelector('.summon-bg')?.naturalWidth > 0")
        page.locator("#summon-close").click()
        portrait.wait_for(state="visible")
        assert portrait.evaluate("(img) => img.complete && img.naturalWidth > 0")
        page.locator('[data-tab="enhance"]').click()
        assert weapon.get_attribute("src") is None and not errors, errors
        page.evaluate("loadBackgroundArt()")
        assert not mine_requests, mine_requests
        page.close()

        page = browser.new_page(viewport={"width": 390, "height": 844})
        heroes = ["roro", "miri", "tani", "haneul"]
        saved = {
            "ver": 5, "stage": 30, "step": 4, "wave": 1,
            "highest": {"stage": 30, "step": 4}, "tutorial": -1,
            "lastSeen": int(time.time() * 1000), "party": heroes,
            "owned": {hero: {"star": 1, "shards": 0} for hero in heroes},
        }
        page.add_init_script("localStorage.setItem('goddess-spring-v03', " + json.dumps(json.dumps(saved)) + ")")
        held, allowed, release = hold_optional_art(
            page, ["bg-mine-forge", "slime", "mushroom", "wolf", *heroes, *hud[:2]])
        page.goto(url, wait_until="domcontentloaded")
        page.wait_for_function("window.__gs && battle.mobs.length > 0")
        assert_critical_first(page, held, allowed)
        assert page.evaluate("""() => S.stage === 30 && currentBgImg() === imgs['mine-forge']
          && S.party.length === 4 && S.party.every(id => !!imgs[id])""")
        release()
        page.close()

        # Future sky art can be exercised without opening stage 41 to players.
        page = browser.new_page(viewport={"width": 390, "height": 844})
        page.goto(url + "?test")
        page.wait_for_function("window.__gs && battle.mobs.length > 0")
        result = page.evaluate("""async () => {
          const keys = ['sky-cloudslime', 'sky-batbird', 'sky-wingwolf', 'sky-wingwolf-elite',
                        'sky-boss-wingwolf', 'sky-king', 'sky-boss'];
          await Promise.all(keys.map(key => loadArt(key)));
          S.stage = 41; S.step = 20; S.wave = 3; battle.dungeon = null; battle.bgOverride = null;
          const bossBg = backgroundArtKey(41);
          battle.stageClear = {fromStage: 41}; S.stage = 42;
          const clearingBg = backgroundArtKey(41);
          battle.stageClear = null; S.stage = 41;
          const resolved = [mobArtKey({type:'slime'}), mobArtKey({type:'mushroom'}),
            mobArtKey({type:'wolf'}), mobArtKey({type:'wolf', elite:true}), mobArtKey({type:'wolf', boss:true})];
          S.stage = 60;
          resolved.push(mobArtKey({type:'kingslime', boss:true}));
          return {loaded: keys.every(key => imgs[key]?.naturalWidth > 0), bossBg, clearingBg, resolved};
        }""")
        assert result == {"loaded": True, "bossBg": "sky-boss", "clearingBg": "sky-boss", "resolved": [
            "sky-cloudslime", "sky-batbird", "sky-wingwolf", "sky-wingwolf-elite",
            "sky-boss-wingwolf", "sky-king"]}, result
        page.close()

        # #204: the first load fetches only the core Jua subset; a common syllable outside the UI text (a nickname)
        # pulls in the rest file, and a syllable the font never had falls back without errors.
        page = browser.new_page(viewport={"width": 390, "height": 844})
        fonts = []
        page.on("request", lambda r: fonts.append(PurePosixPath(urlsplit(r.url).path).name) if r.url.endswith(".woff2") else None)
        page.goto(url + "?test")
        page.wait_for_function("window.__gs && document.fonts.status === 'loaded'")
        page.wait_for_timeout(500)
        first = [f.split("-")[1] for f in fonts]
        assert first == ["core"], fonts
        page.evaluate("""() => { const p = document.createElement('p'); p.style.fontFamily = 'Jua'; p.textContent = '휑뷁';
          document.getElementById('phone').append(p); }""")
        page.wait_for_function("document.fonts.status === 'loaded'")
        page.wait_for_timeout(500)
        assert [f.split("-")[1] for f in fonts] == ["core", "rest"], fonts
        browser.close()
    print("PASS first load: new and resumed games play before other art, and late/failed images are safe")
    print("PASS mine backgrounds wait until their location is needed")
    print("PASS #204: only the core font subset loads first; the rest loads when a nickname needs it")


if __name__ == "__main__":
    main()
