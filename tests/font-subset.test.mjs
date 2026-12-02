// #204: the first-load Jua subset must cover every character the UI text uses (scripts/subset-font.py).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath, not URL.pathname: on Windows the latter keeps a leading slash and join() then prefixes the
// drive again (C:\C:\...), as tests/deploy.test.mjs already notes (#59).
const root = fileURLToPath(new URL('..', import.meta.url));
const TEXT = new Set(['.js', '.mjs', '.html', '.css', '.json']);
function* files(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (TEXT.has(extname(p))) yield p;
  }
}

test('every non-ASCII character in src/ and public/ is in the core font subset', () => {
  const core = new Set(readFileSync(join(root, 'art/fonts/jua-core-chars.txt'), 'utf8'));
  const missing = new Set();
  for (const base of ['src', 'public'])
    for (const p of files(join(root, base)))
      for (const c of readFileSync(p, 'utf8')) if (c.codePointAt(0) > 0x7e && c !== '﻿' && !core.has(c)) missing.add(c);
  assert.deepEqual([...missing], [], 'run python3 scripts/subset-font.py and commit the font files');
});

test('the game loads the split subsets, not the full original', () => {
  const css = readFileSync(join(root, 'src/game.css'), 'utf8'), faces = readFileSync(join(root, 'art/fonts/jua.css'), 'utf8');
  assert.ok(!css.includes('Jua-Regular.woff2') && css.includes('../art/fonts/jua.css'));
  assert.equal(faces.match(/font-display: swap/g).length, 2);
  assert.ok(statSync(join(root, 'art/fonts/Jua-core.woff2')).size * 2 <= statSync(join(root, 'art/fonts/Jua-Regular.woff2')).size);
});
