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

ART_MAP = json.loads((src / "art-map.json").read_text(encoding="utf-8"))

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
rules = (src / "rules.js").read_text(encoding='utf-8')
# rules.js is an ES module for Vite/Node/Deno; inline it as plain script by dropping its single export block.
rules_body, sep, tail = rules.rpartition("\nexport {")
if not sep or tail.count("};") != 1 or tail.strip().split("};", 1)[1].strip():
    raise SystemExit("rules.js must end with exactly one export { ... }; block")
js = rules_body + "\n" + (src / "game.js").read_text(encoding='utf-8')
# #37: the app version comes from package.json; version.json beside the page says what is deployed.
import re
app_version = json.loads((root / "package.json").read_text(encoding="utf-8"))["version"]
if not re.fullmatch(r"\d+\.\d+\.\d+", app_version):
    raise SystemExit("package.json version must be major.minor.patch")
min_client = re.search(r"^const MIN_CLIENT_VERSION = '([0-9.]+)';$", rules, re.M)
force_update = re.search(r"^const FORCE_UPDATE = (true|false);$", rules, re.M)
if not min_client or not force_update:
    raise SystemExit("rules.js must define MIN_CLIENT_VERSION and FORCE_UPDATE literals")
js = "window.__APP_VERSION = " + json.dumps(app_version) + ";\n" + js
manifest = {"version": app_version, "forceUpdate": force_update.group(1) == "true", "minClientVersion": min_client.group(1)}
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
    cloud_email = (src / "cloud-email.mjs").read_text(encoding="utf-8").replace('export const CloudEmail', 'const CloudEmail', 1)
    cloud_runtime = (src / "cloud-runtime.js").read_text(encoding="utf-8")
    cloud_html = (src / "cloud-start.html").read_text(encoding="utf-8").replace("SPLASH", splash)
    conflict_html = (src / "cloud-conflict.html").read_text(encoding="utf-8")
    account_html = (src / "cloud-account.html").read_text(encoding="utf-8")
    payload = '<style>' + start_css + '</style>' + cloud_html + conflict_html + '<script>' + vendor + '\nwindow.__CLOUD_CONFIG=' + config + ';\n' + cloud_sync + '\n' + cloud_email + '\n' + cloud_runtime + '\n' + start_js + '</script>'
    html = html.replace('<div id="balance-debug"></div>', '<div id="balance-debug"></div>' + account_html, 1)
    html = html.replace('<span id="lv-text">Lv.1</span></div>', '<span id="lv-text">Lv.1</span></div><button type="button" id="cloud-state" aria-label="클라우드 저장 상태">클라우드 연결 중</button>', 1)
    html = html.replace('<script>window.__ART = {', payload + '<script>window.__ART = {', 1)
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(html, encoding='utf-8')
(out.parent / "version.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding='utf-8')
print("packed", out, "bytes", out.stat().st_size, "art keys", len(ART_MAP))
