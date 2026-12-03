import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { migrateSave, SAVE_MIGRATIONS, FutureSaveError } from '../src/save-migrations.js';
import { SAVE_VER, SLOTS } from '../src/rules.js';

const defaults = () => ({ ver:SAVE_VER, tutorial:0, gold:0, owned:{roro:{star:1, shards:0}}, party:['roro'],
  gear:Object.fromEntries(SLOTS.map(s => [s, {lv:0, broken:false, pity:0, extra:0, item:null}])) });

for (let ver = 0; ver <= 5; ver++) test(`v${ver} fixture preserves progress and migrates to current save`, () => {
  const input = JSON.parse(readFileSync(new URL(`./fixtures/save/v${ver}.json`, import.meta.url), 'utf8'));
  const before = structuredClone(input), base = defaults(), baseBefore = structuredClone(base);
  const result = migrateSave(input, base);
  assert.equal(result.ver, SAVE_VER);
  for (const key of ['gold','stone','stage','party','owned','unknownFutureField']) assert.deepEqual(result[key], input[key]);
  assert.equal(result.step, Math.ceil(input.step * (input.stage <= 10 ? 10 : input.stage <= 20 ? 15 : 20) / 20));
  assert.equal(result.highest.stage, input.highest.stage);
  assert.equal(result.gear.weapon.lv, 8);
  assert.equal(result.gear.weapon.pity, 2);
  assert.equal(result.gear.weapon.extra, 0);
  assert.equal(result.tutorial, ver === 5 ? 3 : -1);
  if (input.train) assert.deepEqual(result.train, input.train);
  if (input.skillLv) assert.deepEqual(result.skillLv, input.skillLv);
  if (input.skins) assert.deepEqual(result.skins, input.skins);
  assert.deepEqual(input, before);
  assert.deepEqual(base, baseBefore);
  assert.deepEqual(migrateSave(result, defaults()), result);
});

test('unnumbered saves and incomplete current saves retain the same compatibility repairs', () => {
  const data = { chestStored:99, chestAccMs:-5, gachaPity:999, plusTicket:-2, offlineCapHours:0,
    pendingOffline:'bad', speed:4, gear:{weapon:{lv:9, pity:-3, extra:-1}} };
  const out = migrateSave(data, defaults());
  assert.equal(out.ver, SAVE_VER); assert.equal(out.chestStored, 4); assert.equal(out.chestAccMs, 0);
  assert.equal(out.gachaPity, 50); assert.equal(out.plusTicket, 0); assert.equal(out.offlineCapHours, 8);
  assert.equal(out.pendingOffline, null); assert.equal(out.gear.weapon.pity, 0); assert.equal(out.gear.weapon.extra, 0);
  assert.equal('speed' in out, false);
  assert.deepEqual(migrateSave({...data, ver:SAVE_VER}, defaults()), out);
});

test('invalid and newer saves are rejected without modifying them', () => {
  for (const value of [null, [], {ver:-1}, {ver:1.5}, {ver:'5'}]) assert.throws(() => migrateSave(value, defaults()));
  const future = {ver:SAVE_VER+1, gold:123};
  assert.throws(() => migrateSave(future, defaults()), FutureSaveError);
  assert.deepEqual(future, {ver:SAVE_VER+1, gold:123});
});

test('each numbered migration leaves its input unchanged', () => {
  const full = migrateSave({ver:5}, defaults());
  for (const step of SAVE_MIGRATIONS) {
    const input = structuredClone(full), before = structuredClone(input);
    step(input);
    assert.deepEqual(input, before);
  }
});

test('v6 saves gain safe strategy defaults without losing progression', () => {
  const old = {ver:6, gold:123, stage:12, owned:{roro:{star:2, shards:9}}, party:['roro']};
  const out = migrateSave(old, defaults());
  assert.equal(out.ver, 7);
  assert.equal(out.gold, 123);
  assert.equal(out.stage, 12);
  assert.deepEqual(out.owned, old.owned);
  assert.deepEqual(out.strategy, {towerBest:0, trials:[]});
  assert.equal(out.stageBlessing, null);
  assert.deepEqual(migrateSave(out, defaults()), out);
});
