// #55 deploy tooling: version bump, FORCE_UPDATE literal, migration baseline, allowed origins, build kind, Vercel skip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pickBump, bumpVersion, forceFlag } from '../scripts/release.mjs';
import { BASELINE, baselineToRepair, checkOrigins } from '../scripts/deploy-server.mjs';
import { buildKind } from '../vite.config.mjs';

test('bump is patch unless a label, message or flag asks for more', () => {
  assert.equal(pickBump(), 'patch');
  assert.equal(pickBump({ labels: '개선,release:minor' }), 'minor');
  assert.equal(pickBump({ labels: 'release:minor,release:major' }), 'major');
  assert.equal(pickBump({ message: 'Merge pull request #60\n\nNew region [minor]' }), 'minor');
  assert.equal(pickBump({ message: 'Save format 5 [MAJOR]' }), 'major');
  assert.equal(pickBump({ flag: 'major', labels: 'release:minor' }), 'major');
  assert.throws(() => pickBump({ flag: 'huge' }));
});

test('versions bump as SemVer', () => {
  assert.equal(bumpVersion('1.0.0', 'patch'), '1.0.1');
  assert.equal(bumpVersion('1.4.9', 'minor'), '1.5.0');
  assert.equal(bumpVersion('1.4.9', 'major'), '2.0.0');
  assert.throws(() => bumpVersion('1.0', 'patch'));
});

test('FORCE_UPDATE is read from src/rules.js as a one-line literal', () => {
  const rules = readFileSync(new URL('../src/rules.js', import.meta.url), 'utf8');
  assert.equal(typeof forceFlag(rules), 'boolean');
  assert.equal(forceFlag('const FORCE_UPDATE = true;'), true);
  assert.throws(() => forceFlag('const FORCE_UPDATE = !0;'));
});

test('baseline migrations match the migration files and must be applied in order', () => {
  // fileURLToPath and readdirSync, not URL.pathname and `ls`: both break on Windows and on paths with spaces (#59).
  const files = readdirSync(fileURLToPath(new URL('../supabase/migrations', import.meta.url)));
  for (const [v] of BASELINE) assert.ok(files.some(f => f.startsWith(v + '_')), `missing migration ${v}`);
  const row = flags => Object.fromEntries(BASELINE.map(([v], i) => [v, flags[i]]));
  assert.deepEqual(baselineToRepair(row([false, false, false, false, false])), []);
  assert.deepEqual(baselineToRepair(row([true, true, true, false, false])), BASELINE.slice(0, 3).map(([v]) => v));
  assert.deepEqual(baselineToRepair(row([true, true, true, true, true])).length, 5);
  assert.throws(() => baselineToRepair(row([true, false, true, false, false])), /out of order/);
});

test('GAME_ALLOWED_ORIGIN is a list of exact origins', () => {
  assert.equal(checkOrigins(' https://pink-island-eight.vercel.app , https://preview.example.app '), 'https://pink-island-eight.vercel.app,https://preview.example.app');
  assert.equal(checkOrigins('http://localhost:5173'), 'http://localhost:5173');
  for (const bad of ['', 'https://*.vercel.app', 'https://a.vercel.app/', 'pink-island-eight.vercel.app']) assert.throws(() => checkOrigins(bad));
});

test('only production and the fixed preview branch get the cloud build', () => {
  assert.equal(buildKind('production', {}), 'cloud');
  assert.equal(buildKind('device', {}), 'device');
  assert.equal(buildKind('production', { VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main' }), 'cloud');
  assert.equal(buildKind('production', { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'preview' }), 'cloud');
  assert.equal(buildKind('production', { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'claude/some-pr' }), 'device');
});

test('Vercel builds production only from release commits', () => {
  // A script that fails to start also exits 1, which reads as BUILD; the stdout line proves it ran (#59).
  const script = fileURLToPath(new URL('../scripts/vercel-ignore.mjs', import.meta.url));
  const run = env => {
    const r = spawnSync(process.execPath, [script], { encoding: 'utf8', env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ...env } });
    assert.match(r.stdout, r.status === 0 ? /^skip: / : /^build: /, r.stderr);
    return r.status;
  };
  const BUILD = 1, SKIP = 0;
  assert.equal(run({ VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_MESSAGE: 'release: v1.0.1\n\npatch' }), BUILD);
  assert.equal(run({ VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_MESSAGE: 'Merge pull request #60 from x/y' }), SKIP);
  assert.equal(run({ VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_MESSAGE: 'Merge pull request #60', GAME_DEPLOY_ANY_COMMIT: '1' }), BUILD);
  assert.equal(run({ VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_MESSAGE: 'wip' }), BUILD);
});
