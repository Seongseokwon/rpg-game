"""Shared Vite builds and a local HTTP server for the Playwright checks (src/check-*.py).

device: `vite build --mode device` -- no login, ?test and __gs available, unminified.
cloud:  `vite build` with a fake Supabase address -- the production build (no ?test, no __gs) that also lets a
        page swap in window.__fakeSDK (GAME_TEST_SDK=1). Network calls go to https://example.invalid.

`npm run check` builds both once and passes them in GAME_DIST_DEVICE / GAME_DIST_CLOUD; a check run on its
own builds what it needs into a temporary folder.
"""
from __future__ import annotations

import atexit
import os
import shutil
import subprocess
import tempfile
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FAKE_CLOUD_ENV = {
    'SUPABASE_URL': 'https://example.invalid',
    'SUPABASE_PUBLISHABLE_KEY': 'public-test-key',
    'GAME_TEST_SDK': '1',
}
_built: dict[str, Path] = {}


def build(kind: str, out: Path) -> Path:
    """Run the Vite build for `kind` ('device' or 'cloud') into `out` and return it."""
    env = {k: v for k, v in os.environ.items() if not k.startswith('VERCEL')}
    args = ['npm', 'run', 'build', '--', '--outDir', str(out), '--emptyOutDir']
    if kind == 'device':
        args += ['--mode', 'device']
    elif kind == 'cloud':
        env.update(FAKE_CLOUD_ENV)
    else:
        raise ValueError(kind)
    subprocess.run(args, cwd=ROOT, env=env, check=True, stdout=subprocess.DEVNULL)
    return out


def dist(kind: str = 'device') -> Path:
    """Folder holding the built game for `kind`, building it once per process when not supplied."""
    given = os.environ.get('GAME_DIST_' + kind.upper())
    if given and (Path(given) / 'index.html').is_file():
        return Path(given)
    if kind not in _built:
        temp = Path(tempfile.mkdtemp(prefix=f'game-{kind}-'))
        atexit.register(shutil.rmtree, temp, True)
        _built[kind] = build(kind, temp / 'dist')
    return _built[kind]


class _Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def serve(directory: Path) -> ThreadingHTTPServer:
    """Serve `directory` on 127.0.0.1 in a daemon thread. The base URL is f'http://127.0.0.1:{srv.server_port}/'."""
    srv = ThreadingHTTPServer(('127.0.0.1', 0), partial(_Quiet, directory=str(directory)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def game_url(kind: str = 'device', directory: Path | None = None) -> str:
    """URL of index.html for a served build (append '?test' as needed)."""
    srv = serve(directory or dist(kind))
    return f'http://127.0.0.1:{srv.server_port}/index.html'
