#!/usr/bin/env node
// Server deploy (#55): database migrations, the GAME_ALLOWED_ORIGIN secret and every Edge Function, with the
// Supabase CLI. No dashboard SQL Editor and no code pasting. The release workflow runs this on every main merge,
// before the client goes out; it also runs by hand:  npm run deploy:server  [-- --dry-run]
//
// Environment (GitHub Secrets in CI, your shell locally; never commit them):
//   SUPABASE_ACCESS_TOKEN   personal access token (Supabase dashboard > Account > Access Tokens)
//   SUPABASE_PROJECT_REF    project ref, the 20 letters in https://<ref>.supabase.co
//   SUPABASE_DB_PASSWORD    database password (Project Settings > Database)
//   GAME_ALLOWED_ORIGIN     optional; comma-separated exact origins allowed to call the save function
//
// Locally the same names can sit in .env.deploy (git-ignored); variables already in the shell win.
//
// --dry-run         show the migrations that would be applied; change nothing.
// --functions-only  redeploy the Edge Functions from this checkout only (rollback: check out an older release tag).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dryRun = process.argv.includes('--dry-run');
const functionsOnly = process.argv.includes('--functions-only');
const envFile = join(root, '.env.deploy');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}
const { SUPABASE_ACCESS_TOKEN: token, SUPABASE_PROJECT_REF: ref, SUPABASE_DB_PASSWORD: password } = process.env;
const origins = (process.env.GAME_ALLOWED_ORIGIN || '').trim();

// Migrations applied by hand in the SQL Editor before the CLI took over left no history. Each probe says whether
// that migration's objects already exist, so the first CLI run records them as applied instead of re-running them.
// Only these five predate the CLI; every later migration is tracked by `supabase db push` itself.
export const BASELINE = [
  ['20261124000000', "to_regclass('public.saves') is not null"],
  ['20261124010000', "to_regprocedure('public.claim_game_session(uuid,uuid,boolean)') is not null"],
  ['20261124020000', "exists(select 1 from pg_proc where proname = 'write_game_save' and prosrc like '%offset 720%')"],
  ['20261124030000', "to_regclass('public.activity_days') is not null"],
  ['20261124040000', "to_regclass('public.leaderboard_entries') is not null"],
];

export function checkOrigins(value) {
  const list = value.split(',').map(s => s.trim()).filter(Boolean);
  const bad = list.filter(o => !/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(o));
  if (!list.length || bad.length) throw new Error(`GAME_ALLOWED_ORIGIN must be exact origins like https://example.vercel.app, comma-separated, no wildcard or trailing slash: ${bad.join(', ') || '(empty)'}`);
  return list.join(',');
}

// Applied versions must be a prefix of BASELINE: a gap means the database was hand-edited out of order.
export function baselineToRepair(row) {
  const flags = BASELINE.map(([v]) => row[v] === true);
  const applied = flags.lastIndexOf(true) + 1;
  if (flags.slice(0, applied).includes(false)) {
    throw new Error('baseline migrations were applied out of order: ' + BASELINE.map(([v], i) => `${v}=${flags[i]}`).join(' '));
  }
  return BASELINE.slice(0, applied).map(([v]) => v);
}

async function query(sql) {
  const r = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: sql }),
  });
  if (!r.ok) throw new Error(`database query failed (${r.status}): ${(await r.text()).slice(0, 300)}`);
  return r.json();
}

function supabase(args, { secret = [] } = {}) {
  const shown = args.map(a => secret.some(s => s && a.includes(s)) ? '***' : a).join(' ');
  console.log(`$ supabase ${shown}`);
  // Windows: npx.cmd cannot be spawned without a shell (CVE-2024-27980); run npm's npx-cli.js with this Node.
  const [npx, ...npxPre] = process.platform === 'win32'
    ? [process.execPath, join(process.env.npm_execpath ? dirname(process.env.npm_execpath) : join(dirname(process.execPath), 'node_modules/npm/bin'), 'npx-cli.js')]
    : ['npx'];
  const run = spawnSync(npx, [...npxPre, '--no-install', 'supabase', ...args], { cwd: root, stdio: 'inherit' });
  if (run.error) console.error(`could not start ${npx}: ${run.error.message}`);
  if (run.status !== 0) throw new Error(`supabase ${args[0]} ${args[1] || ''} failed`);
}

function deployFunctions(remote) {
  // The save handler checks the user token itself (/auth/v1/user), so the gateway JWT check stays off.
  const functions = readdirSync(join(root, 'supabase/functions'), { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('_')).map(d => d.name);
  supabase(['functions', 'deploy', ...functions, remote, '--use-api', '--no-verify-jwt', '--yes']);
  console.log(`deployed functions: ${functions.join(', ')} on ${ref}`);
}

async function main() {
  const required = functionsOnly ? ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_PROJECT_REF'] : ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_PROJECT_REF', 'SUPABASE_DB_PASSWORD'];
  const missing = required.filter(k => !process.env[k]);
  if (missing.length) throw new Error(`missing ${missing.join(', ')} (see DEPLOY.md, "서버 배포 준비")`);
  if (!/^[a-z]{20}$/.test(ref)) throw new Error('SUPABASE_PROJECT_REF must be the 20-letter project ref');
  const allowed = origins ? checkOrigins(origins) : '';
  const remote = `--remote=${ref}`;
  if (functionsOnly) { deployFunctions(remote); return; }

  console.log('1/4 migration history');
  const [{ has_history }] = await query("select to_regclass('supabase_migrations.schema_migrations') is not null as has_history");
  const [{ recorded }] = has_history ? await query('select count(*)::int as recorded from supabase_migrations.schema_migrations') : [{ recorded: 0 }];
  if (!recorded) {
    const [row] = await query('select ' + BASELINE.map(([v, probe]) => `${probe} as "${v}"`).join(', '));
    const versions = baselineToRepair(row);
    if (versions.length && dryRun) console.log(`would record as already applied: ${versions.join(' ')}`);
    else if (versions.length) supabase(['migration', 'repair', '--status', 'applied', ...versions, remote, '-p', password, '--yes'], { secret: [password] });
    else console.log('fresh database: every migration will be applied');
  } else console.log(`${recorded} migrations already recorded`);

  console.log('2/4 database migrations');
  supabase(['db', 'push', remote, '-p', password, '--yes', ...(dryRun ? ['--dry-run'] : [])], { secret: [password] });
  if (dryRun) { console.log('dry run: secrets and functions not touched'); return; }

  console.log('3/4 function secrets');
  if (allowed) supabase(['secrets', 'set', `GAME_ALLOWED_ORIGIN=${allowed}`, remote, '--yes']);
  else console.log('GAME_ALLOWED_ORIGIN not given: keeping the value already on the project');

  console.log('4/4 edge functions');
  deployFunctions(remote);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(error => { console.error(`deploy:server failed: ${error.message}${error.cause ? ` (${error.cause.message || error.cause})` : ''}`); process.exit(1); });
}
