// #248 (permission review): the database rules every migration so far keeps, checked on the SQL text so a new table
// or function cannot ship without them. The client reaches the database only through the save function (service
// role); the API keys in the page get nothing but reading their own save while their session is the active one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../migrations/', import.meta.url);
const sql = readdirSync(dir).sort().map(f => readFileSync(new URL(f, dir), 'utf8')).join('\n')
  .replace(/--[^\n]*/g, '');   // comments mention table and function names too
const names = re => [...new Set([...sql.matchAll(re)].map(m => m[1]))];

test('every table has row level security on and every client privilege revoked', () => {
  const tables = names(/create table (?:if not exists )?public\.([a-z_]+)/g);
  assert.ok(tables.length >= 10, tables.join());
  const revoked = sql.match(/revoke all on public\.[^;]+from public, anon, authenticated/g).join(' ');
  for (const t of tables) {
    assert.match(sql, new RegExp(`alter table public\\.${t} enable row level security`), `${t}: row level security`);
    assert.ok(revoked.includes(`public.${t}`), `${t}: revoke all from public, anon, authenticated`);
  }
});

test('the client roles may only read their own profile, save and backups, and write nothing', () => {
  const grants = [...sql.matchAll(/grant ([a-z, ]+) on (?!function)([^;]+?) to ([a-z_, ]+);/g)];
  for (const [, what, on, to] of grants) {
    if (!/anon|authenticated|public/.test(to)) continue;
    assert.equal(what.trim(), 'select', `${on}: only select for ${to}`);
    assert.equal(on.trim(), 'public.profiles, public.saves, public.save_backups');
  }
  for (const policy of names(/create policy ([a-z_]+)/g)) {
    const body = sql.slice(sql.indexOf(`create policy ${policy}`)).split(';')[0];
    assert.match(body, /for select to authenticated/, `${policy}: read-only`);
    assert.match(body, /auth\.uid\(\) = user_id/, `${policy}: own rows only`);
  }
});

test('every function runs with an empty search path and only the service role may execute it', () => {
  const functions = names(/create (?:or replace )?function public\.([a-z_]+)/g);
  assert.ok(functions.length >= 15, functions.join());
  const revoked = names(/revoke all on function public\.([a-z_]+)\([^)]*\) from public, anon, authenticated/g);
  for (const f of functions) assert.ok(revoked.includes(f), `${f}: execute revoked from public, anon, authenticated`);
  for (const def of sql.match(/create (?:or replace )?function public\.[a-z_]+[\s\S]*?as \$\$/g)) {
    if (/security definer/.test(def)) assert.match(def, /set search_path = ''/, def.slice(0, 80));
  }
  for (const [, f, to] of sql.matchAll(/grant execute on function public\.([a-z_]+)\([^)]*\) to ([a-z_, ]+);/g))
    assert.equal(to.trim(), 'service_role', `${f}: executed by ${to}`);
});

test('sequences behind the id columns keep no client privileges', () => {
  assert.match(sql, /from information_schema\.sequences where sequence_schema = 'public'/);
  assert.match(sql, /revoke all on sequence %I\.%I from public, anon, authenticated/);
});
