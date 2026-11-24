#!/usr/bin/env python3
import argparse
import base64
from pathlib import Path

root = Path(__file__).resolve().parent.parent
src = root / "src"
art = root / "art"
parser = argparse.ArgumentParser(description="Pack the game into a single HTML file")
parser.add_argument("--prod", action="store_true", help="disable debug/test entry points")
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
    end = "\n\n\nload();"
    if js.count(test_flag) != 1 or js.count(start) != 1 or js.count(end) != 1:
        raise SystemExit("production build markers are missing or ambiguous")
    js = js.replace(test_flag, "const TEST_MODE = false;", 1)
    before, rest = js.split(start, 1)
    _, after = rest.split(end, 1)
    js = before + end + after
shell = (src / "shell.html").read_text(encoding='utf-8')
html = shell.replace("/*__CSS__*/", css).replace("/*__ART__*/", art_js).replace("/*__JS__*/", js)
out.write_text(html, encoding='utf-8')
print("packed", out, "bytes", out.stat().st_size, "art keys", len(ART_MAP))
