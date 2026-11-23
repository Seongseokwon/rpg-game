#!/usr/bin/env python3
import base64
from pathlib import Path

root = Path(__file__).resolve().parent.parent
src = root / "src"
art = root / "art"
out = root / "index.html"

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
    "miri-showcase": "miri-showcase.png",
    "saebyeol-showcase": "saebyeol-showcase.png",
    "noel-showcase": "noel-showcase.png",
    "haneul-showcase": "haneul-showcase.png",
    "nunhwa-showcase": "nunhwa-showcase.png",
    "tani-showcase": "tani-showcase.png",
    "gold": "cur-gold.png",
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
        mime = "image/jpeg" if path.suffix.lower() in {".jpg", ".jpeg"} else "image/png"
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
css = (src / "game.css").read_text().replace(
    f"../art/{font.as_posix()}", data_uri(art / font, "font/woff2")
)
font_license = (art / font.with_name("OFL-Jua.txt")).read_text().strip()
css = f"/*\n{font_license}\n*/\n{css}"
js = (src / "game.js").read_text()
shell = (src / "shell.html").read_text()
html = shell.replace("/*__CSS__*/", css).replace("/*__ART__*/", art_js).replace("/*__JS__*/", js)
out.write_text(html)
print("packed", out, "bytes", out.stat().st_size, "art keys", len(ART_MAP))
