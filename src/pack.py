#!/usr/bin/env python3
import argparse
import base64
import json
import os
from pathlib import Path

root = Path(__file__).resolve().parent.parent
src = root / "src"
art = root / "art"
parser = argparse.ArgumentParser(description="Pack the game into a single HTML file")
parser.add_argument("--prod", action="store_true", help="disable debug/test entry points")
parser.add_argument("--cloud", action="store_true", help="enable experimental cloud sign-in screen")
parser.add_argument("--output", type=Path, default=root / "index.html")
args = parser.parse_args()
out = args.output

ART_MAP = {
    "bg": "bg-forest.jpg",
    "bgMine": "bg-mine.jpg",
    "bgSky": "bg-sky.jpg",
    "roro": "roro.png",
    "miri": "miri.png",
    "tani": "tani.png",
    "haneul": "haneul.png",
    "danbi": "danbi.png",
    "toto": "toto.png",
    "saebyeol": "saebyeol.png",
    "iseul": "iseul.png",
    "haram": "haram.png",
    "noel": "noel.png",
    "bulssi": "bulssi.png",
    "hwasan": "hwasan.png",
    "seori": "seori.png",
    "bingha": "bingha.png",
    "nunhwa": "nunhwa.png",
    "saebyeolXmas": "saebyeol-xmas.png",
    "noelXmas": "noel-xmas.png",
    "nunhwaXmas": "nunhwa-xmas.png",
    "haneulXmas": "haneul-xmas.png",
    "chani": "chani.png",
    "sujeong": "sujeong.png",
    "hari": "hari.png",
    "byeorak": "byeorak.png",
    "eunbit": "eunbit.png",
    "gureum": "gureum.png",
    "slime": "slime.png",
    "mushroom": "mushroom.png",
    "wolf": "wolf.png",
    "kingslime": "kingslime.png",
    "summonBgWide": "summon-bg-wide.webp",
    "summonBgPortrait": "summon-bg-portrait.webp",
    "gold": "cur-gold.png",
    "exp": "cur-exp.png",
    "stone": "cur-stone.png",
    "star": "cur-star.png",
    "helm": "gear-helm.png",
    "armor": "gear-armor.png",
    "weapon": "gear-weapon.png",
    "gloves": "gear-gloves.png",
    "boots": "gear-boots.png",
    "cape": "gear-cape.png",
    "avatar": "avatar-roro.png",
    "navBattle": "nav-battle.png",
    "navEnhance": "nav-enhance.png",
    "navTrain": "nav-train.png",
    "navParty": "nav-party.png",
    "navSkill": "nav-skill.png",
    "navShop": "nav-shop.png",
    "hudMail": "hud-mail.png",
    "hudSettings": "hud-settings.png",
}

def data_uri(path: Path, mime: str = "") -> str:
    raw = path.read_bytes()
    if not mime:
        ext = path.suffix.lower()
        if ext in {".jpg", ".jpeg"}:
            mime = "image/jpeg"
        elif ext == ".webp":
            mime = "image/webp"
        else:
            mime = "image/png"
    return f"data:{mime};base64," + base64.b64encode(raw).decode("ascii")

missing = [k for k, fn in ART_MAP.items() if not (art / fn).exists()]
if missing:
    raise SystemExit("missing art: " + ", ".join(missing))

parts = []
for k, fn in ART_MAP.items():
    key = f'"{k}"' if '-' in k or not k.isidentifier() else k
    parts.append(f'  {key}: "{data_uri(art / fn)}"')
art_js = "window.__ART = {\n" + ",\n".join(parts) + "\n};\n"

font = Path("fonts/Jua-Regular.woff2")
css = (src / "game.css").read_text(encoding='utf-8').replace(
    f"../art/{font.as_posix()}", data_uri(art / font, "font/woff2")
)
font_license = (art / font.with_name("OFL-Jua.txt")).read_text(encoding='utf-8').strip()
css = f"/*\n{font_license}\n*/\n{css}"
js = (src / "game.js").read_text(encoding='utf-8')
if args.prod:
    test_flag = "const TEST_MODE = /[?&]test(=|&|$)/.test(location.search);"
    start = "window.__gs = {"
    end = "\n\n\nfunction initializeStoredGame()"
    if js.count(test_flag) != 1 or js.count(start) != 1 or js.count(end) != 1:
        raise SystemExit("production build markers are missing or ambiguous")
    js = js.replace(test_flag, "const TEST_MODE = false;", 1)
    before, rest = js.split(start, 1)
    _, after = rest.split(end, 1)
    js = before + end + after
shell = (src / "shell.html").read_text(encoding='utf-8')
html = shell.replace("/*__CSS__*/", css).replace("/*__ART__*/", art_js).replace("/*__JS__*/", js)
if args.cloud:
    url = os.environ.get("SUPABASE_URL", "")
    key = os.environ.get("SUPABASE_PUBLISHABLE_KEY", "")
    if not url.startswith("https://") or not key:
        raise SystemExit("--cloud requires SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY")
    config = json.dumps({"url": url.rstrip("/"), "key": key}, ensure_ascii=True).replace("<", "\\u003c")
    splash = data_uri(art / "splash-well.webp")
    start_css = (src / "cloud-start.css").read_text(encoding="utf-8")
    vendor = (src / "vendor/supabase-2.49.8.js").read_text(encoding="utf-8")
    start_js = (src / "cloud-start.js").read_text(encoding="utf-8")
    cloud_sync = (src / "cloud-sync.mjs").read_text(encoding="utf-8").replace('export function createCloudSync', 'function createCloudSync', 1)
    cloud_runtime = (src / "cloud-runtime.js").read_text(encoding="utf-8")
    cloud_html = """<section id="cloud-start" role="region" aria-labelledby="cloud-title" style="--cloud-splash:url('SPLASH')"><div class="cloud-title"><small>THE GODDESS SPRING</small><h1 id="cloud-title">여신의 샘</h1></div><div class="cloud-actions"><p>샘의 빛과 함께 모험을 시작하세요.<br>소중한 모험을 이어 갑니다.</p><button type="button" id="cloud-google"><svg class="google-g" aria-hidden="true" viewBox="0 0 48 48"><path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11c-.5 2.5-2 4.6-4.1 6v5.1h6.7c3.9-3.6 6-8.9 6-14.8z"/><path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.7-5.1c-1.8 1.2-4.1 2-6.8 2-5.3 0-9.8-3.6-11.4-8.5H5.7v5.3C9.1 39.4 16 44 24 44z"/><path fill="#FBBC05" d="M12.6 27.5a12 12 0 0 1 0-7v-5.3H5.7a20 20 0 0 0 0 17.6z"/><path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.9-5.9A20 20 0 0 0 5.7 15.2l6.9 5.3C14.2 15.6 18.7 12 24 12z"/></svg>Google로 계속</button><button type="button" id="cloud-guest">게스트로 시작</button><p id="cloud-start-status" role="status" aria-live="polite">로그인 상태 확인 중…</p><button type="button" id="cloud-offline">기기에서 계속</button></div></section>""".replace('SPLASH', splash)
    conflict_html = '<dialog id="cloud-conflict"><div class="cloud-conflict-card"><h2>저장 기록 선택</h2><p>이 기기와 서버의 진행이 다릅니다. 선택하지 않은 기록은 백업으로 보존합니다.</p><div id="cloud-conflict-comparison"></div><p id="cloud-conflict-status" role="status"></p><button type="button" id="cloud-use-device">이 기기 진행으로 계속</button><button type="button" id="cloud-use-server">서버 진행으로 계속</button><button type="button" id="cloud-conflict-later">나중에 선택</button></div></dialog>'
    payload = '<style>' + start_css + '</style>' + cloud_html + conflict_html + '<script>' + vendor + '\nwindow.__CLOUD_CONFIG=' + config + ';\n' + cloud_sync + '\n' + cloud_runtime + '\n' + start_js + '</script>'
    html = html.replace('<div id="balance-debug"></div>', '<div id="balance-debug"></div><div id="cloud-account"><p id="cloud-account-label"></p><button type="button" id="cloud-connect">Google 계정 연결</button><button type="button" id="cloud-logout">로그아웃</button><p id="cloud-account-status" role="status"></p></div>', 1)
    html = html.replace('<div id="hud-actions">', '<button type="button" id="cloud-state" aria-label="클라우드 저장 상태">클라우드 연결 중</button><div id="hud-actions">', 1)
    html = html.replace('<script>window.__ART = {', payload + '<script>window.__ART = {', 1)
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(html, encoding='utf-8')
print("packed", out, "bytes", out.stat().st_size, "art keys", len(ART_MAP))
