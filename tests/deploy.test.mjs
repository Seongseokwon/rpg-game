// #55 deploy tooling: version bump, FORCE_UPDATE literal, migration baseline, allowed origins, build kind, Vercel deploy settings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pickBump, bumpVersion, forceFlag } from '../scripts/release.mjs';
import { BASELINE, baselineToRepair, checkOrigins } from '../scripts/deploy-server.mjs';
import { buildKind } from '../vite.config.mjs';
import { join, relative } from 'node:path';

test('game art uses WebP; only app icons may remain PNG', () => {
  const root = fileURLToPath(new URL('../art/', import.meta.url));
  const icons = new Set(['app/icon-192.png', 'app/icon-512.png', 'app/icon-maskable-512.png',
    'app/favicon-16.png', 'app/favicon-32.png', 'app/apple-touch-icon.png']);
  function scan(dir) {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return entry.name === 'raw-new' ? [] : scan(path);
      const name = relative(root, path).replaceAll('\\', '/');
      return /\.png$/i.test(name) && !icons.has(name) ? [name] : [];
    });
  }
  assert.deepEqual(scan(root), []);
});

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

test('Vercel Git deploys are off for main and agent branches; the release workflow deploys production', () => {
  // Every Git-triggered deployment counts toward the 100-a-day Hobby limit, even one an ignore step cancels.
  const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const enabled = vercel.git?.deploymentEnabled || {};
  for (const branch of ['main', 'claude/**', 'codex/**']) assert.equal(enabled[branch], false, branch);
  assert.notEqual(enabled.preview, false, 'the fixed preview branch keeps its Git deploy (cloud build)');
  assert.equal('ignoreCommand' in vercel, false);
  const release = readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8');
  const push = release.indexOf('- name: Push release commit'), deploy = release.indexOf('vercel@');
  assert.ok(push > 0 && deploy > push, 'production deploy runs after the release commit is pushed');
  assert.match(release, /if: steps\.push\.outputs\.pushed == 'true'/);
  assert.match(release, /vercel@\d+\.\d+\.\d+ deploy --prebuilt --prod/);
  const preview = readFileSync(new URL('../.github/workflows/pr-preview.yml', import.meta.url), 'utf8');
  assert.match(preview, /github\.event\.label\.name == 'preview'/);
  assert.match(preview, /--mode device/);
  // The PR's own code (npm ci, build) must run before the Vercel token is in the environment.
  assert.ok(preview.indexOf('npm run build') < preview.indexOf('secrets.VERCEL_TOKEN'));
  for (const file of [release, preview]) for (const v of file.match(/vercel@[^\s]+/g)) assert.match(v, /^vercel@\d+\.\d+\.\d+$/, 'pin the Vercel CLI');
});

test('the shipped shell includes Korean social metadata with an absolute, existing app icon', () => {
  const shell = readFileSync(new URL('../src/shell.html', import.meta.url), 'utf8');
  const head = shell.match(/<head>([\s\S]*?)<\/head>/)?.[1] || '';
  const meta = Object.fromEntries(Array.from(head.matchAll(
    /<meta (?:name|property)="([^"]+)" content="([^"]+)">/g
  ), ([, name, content]) => [name, content]));
  assert.equal(meta['og:title'], '여신의 샘');
  assert.equal(meta['twitter:title'], meta['og:title']);
  assert.equal(meta['og:type'], 'website');
  assert.equal(meta['og:locale'], 'ko_KR');
  assert.match(meta.description, /방치형 판타지 RPG/);
  assert.equal(meta['og:description'], meta.description);
  assert.equal(meta['twitter:description'], meta.description);
  assert.equal(meta['theme-color'], '#16351f');
  assert.equal(meta['twitter:card'], 'summary');
  assert.equal(meta['twitter:image'], meta['og:image']);
  assert.match(meta['og:image:alt'], /여신의 샘/);
  assert.equal(meta['twitter:image:alt'], meta['og:image:alt']);

  const image = new URL(meta['og:image']);
  assert.equal(image.protocol, 'https:');
  assert.equal(image.pathname, '/icon-512.png');
  const png = readFileSync(new URL('../art/app/icon-512.png', import.meta.url));
  assert.equal(png.readUInt32BE(16), 512);
  assert.equal(png.readUInt32BE(20), 512);
  assert.doesNotMatch(head, /name="robots"|rel="manifest"/);
});
