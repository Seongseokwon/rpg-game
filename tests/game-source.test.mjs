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

function summonTutorialHarness({ ready, open, stage = 4 }) {
  const src = gameSource();
  const start = src.indexOf('const SUMMON_TUTORIAL_NEXT =');
  const end = src.indexOf('// GS-048: measuring the target', start);
  assert.ok(start >= 0 && end > start);
  const S = { tutorial: stage, owned: { roro: true } };
  const calls = [];
  const deferred = Function('S', 'freeSummonReady', 'summonOpen', 'closeSummon', 'track', 'save', 'renderTutor',
    src.slice(start, end) + '\nreturn { step: TUTORIAL[S.tutorial], endTutorial };'
  )(S, () => ready, open, () => calls.push('close'), (name, props) => calls.push([name, props]),
    () => calls.push('save'), () => calls.push('render'));
  return { ...deferred, S, calls };
}

test('onboarding defers unavailable free summon and party guidance without logging a summon', () => {
  for (const open of [false, true]) {
    const { step, S, calls, endTutorial } = summonTutorialHarness({ ready: false, open });
    assert.equal(step.at(), open ? '#summon-close' : '#btn-summon');
    assert.equal(step.defer(), true);
    assert.match(step.say(), /오늘 무료 소환은 이미 사용/);
    endTutorial(false);
    assert.equal(S.tutorial, 6);
    assert.deepEqual(calls, [...(open ? ['close'] : []), ['tutorial_step', { step: 6 }], 'save', 'render']);
    endTutorial(false);
    assert.equal(S.tutorial, 6, 'stale double acknowledgment cannot end the full guide');
  }
});

test('available free summon still uses normal guidance even if an old acknowledgment fires', () => {
  const { step, S, calls, endTutorial } = summonTutorialHarness({ ready: true, open: true });
  assert.equal(step.defer(), false);
  assert.equal(step.at(), '#btn-pull-free');
  endTutorial(false);
  assert.equal(S.tutorial, 4);
  assert.deepEqual(calls, []);
});

test('skip and final acknowledgment retain their distinct existing guide events', () => {
  const skip = summonTutorialHarness({ ready: false, open: false });
  skip.endTutorial(true);
  assert.deepEqual(skip.calls, [['tutorial_step', { step: 4, skip: true }], 'save', 'render']);
  const last = summonTutorialHarness({ ready: true, open: false, stage: 7 });
  last.endTutorial(false);
  assert.deepEqual(last.calls, [['tutorial_step', { step: 8 }], 'save', 'render']);
});
