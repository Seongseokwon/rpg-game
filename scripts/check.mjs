#!/usr/bin/env node
// One entry point for every local and CI check (#55): `npm run check`.
//   npm run check                 Node tests + both Vite builds + every Playwright check
//   npm run check -- idle train   only the named Playwright checks (Node tests and builds still run)
//   npm run check -- --node       Node tests only (no browser needed)
// Playwright for Python and a Chromium are required for the browser checks; see DEPLOY.md.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gameSource } from '../src/game-source.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Every src/check-*.py. A new check must be added here, or CI will not run it.
export const CHECKS = ['agreed', 'anim', 'blessings', 'cloud-email', 'cloud-offline', 'cloud-prep', 'cloud-restore', 'cloud-start', 'combat-feel', 'combat-vfx', 'dungeon', 'dungeon-tactics', 'enhance', 'errors', 'events', 'fixes', 'gacha', 'gear-drop', 'headers',
  'idle', 'landscape', 'load-art', 'mine', 'missions', 'purchase-mail', 'relayout', 'render-rate', 'save-retry', 'save-size', 'sfx', 'strategy', 'summon', 'tabs', 'targets', 'train', 'unlock', 'update', 'vite'];
const FAKE_CLOUD_ENV = { SUPABASE_URL: 'https://example.invalid', SUPABASE_PUBLISHABLE_KEY: 'public-test-key', GAME_TEST_SDK: '1' };

const args = process.argv.slice(2);
const nodeOnly = args.includes('--node');
const picked = args.filter(a => !a.startsWith('--'));
const unknown = picked.filter(name => !CHECKS.includes(name));
if (unknown.length) { console.error(`unknown check: ${unknown.join(', ')}\navailable: ${CHECKS.join(' ')}`); process.exit(2); }
const ci = !!process.env.GITHUB_ACTIONS;
// Windows: Node refuses to spawn npm.cmd without a shell (CVE-2024-27980), and a shell would mangle
// arguments with spaces, so run npm's own JS entry with this Node. npm_execpath is set under `npm run`.
const [npm, ...npmPre] = process.platform === 'win32'
  ? [process.execPath, process.env.npm_execpath || join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')]
  : ['npm'];
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const results = [];
// Vercel variables would switch the build kind; checks always build both kinds explicitly.
const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('VERCEL')));

function step(name, cmd, cmdArgs, options = {}) {
  if (ci) console.log(`::group::${name}`); else console.log(`\n== ${name}`);
  const started = Date.now();
  const run = spawnSync(cmd, cmdArgs, { cwd: root, stdio: 'inherit', ...options, env: { ...baseEnv, ...options.env } });
  if (run.error) console.error(`${name}: could not start ${cmd}: ${run.error.message}`);
  if (ci) console.log('::endgroup::');
  const ok = run.status === 0;
  results.push({ name, ok, secs: ((Date.now() - started) / 1000).toFixed(0) });
  if (!ok && ci) console.log(`::error::${name} failed`);
  return ok;
}

step('node: test:cloud', npm, [...npmPre, 'run', 'test:cloud']);
step('node: test:rules', npm, [...npmPre, 'run', 'test:rules']);
step('node: test:balance', npm, [...npmPre, 'run', 'test:balance']);
step('node: test:deploy', npm, [...npmPre, 'run', 'test:deploy']);
step('node: animation assets', process.execPath, ['scripts/check-anim-assets.mjs']);
// #67 B-2: the game script is joined from src/game/; check the joined result, as the build ships it.
{
  const dir = mkdtempSync(join(tmpdir(), 'game-syntax-'));
  const file = join(dir, 'game.js');
  writeFileSync(file, gameSource());
  step('node: syntax src/game/ (joined)', process.execPath, ['--check', file]);
  rmSync(dir, { recursive: true, force: true });
}

if (!nodeOnly) {
  const temp = mkdtempSync(join(tmpdir(), 'game-check-'));
  try {
    const device = join(temp, 'device'), cloud = join(temp, 'cloud');
    const built = step('build: device (vite build --mode device)', npm, [...npmPre, 'run', 'build', '--', '--mode', 'device', '--outDir', device])
      && step('build: cloud (vite build, fake Supabase)', npm, [...npmPre, 'run', 'build', '--', '--outDir', cloud], { env: FAKE_CLOUD_ENV });
    if (built) {
      for (const name of picked.length ? picked : CHECKS) {
        step(`playwright: check-${name}`, python, [`check-${name}.py`], { cwd: join(root, 'src'), env: { GAME_DIST_DEVICE: device, GAME_DIST_CLOUD: cloud } });
      }
    }
  } finally { rmSync(temp, { recursive: true, force: true }); }
}

const failed = results.filter(r => !r.ok);
console.log('\n== summary');
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}  (${r.secs}s)`);
console.log(failed.length ? `\n${failed.length} failed` : `\nall ${results.length} passed`);
process.exit(failed.length ? 1 : 0);
