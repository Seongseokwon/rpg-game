// #67 B-2: src/game/ parts join into the one game script the build ships (src/game-source.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gameParts, gameSource } from '../src/game-source.mjs';

test('every part ends with a newline, so joining never glues two lines together', () => {
  const parts = gameParts();
  assert.ok(parts.length > 1);
  for (const u of parts) assert.ok(readFileSync(u, 'utf8').endsWith('\n'), basename(fileURLToPath(u)));
});

test('the joined script starts in strict mode and keeps the markers the cloud build strips', () => {
  const src = gameSource();
  assert.ok(src.startsWith("'use strict';\n"));
  // vite.config.mjs removes the test hooks between these markers; each must appear exactly once.
  for (const marker of ['const TEST_MODE = /[?&]test(=|&|$)/.test(location.search);', 'window.__gs = {', '\n\n\nfunction initializeStoredGame()'])
    assert.equal(src.split(marker).length, 2, marker);
});
