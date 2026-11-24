import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/rules.js';

const fresh = (level = 1) => ({
  level, job: 0, branch: null, skins: {}, party: ['roro'], owned: { roro: { star: 1 } },
  train: { atk: 0, hp: 0, crit: 0, cdmg: 0, aspd: 0 },
  gear: Object.fromEntries(R.SLOTS.map(k => [k, { lv: 0, broken: false, pity: 0, extra: 0 }])),
});

test('power v1 matches the owner simulation start value', () => {
  assert.equal(R.POWER_VER, 1);
  assert.equal(R.powerV1(fresh(1)), 688);
});

test('power v1 is the geometric mean of offense and survival over the party', () => {
  const s = fresh(80);
  s.gear.weapon.lv = 12; s.gear.helm.lv = 9; s.train.atk = 40;
  s.owned.tani = { star: 4 }; s.owned.miri = { star: 2 }; s.party = ['roro', 'tani', 'miri'];
  let off = 0, sur = 0;
  for (const id of s.party) {
    const c = R.heroCombatStatsOf(s, id);
    off += c.atk / R.HEROES[id].period * (1 + c.crit * (c.cdmg - 1)) / Math.max(0.3, 1 - c.aspd) * (1 + 0.2 * (0.35 + c.sk));
    sur += c.hp * (1 + c.def / 100);
  }
  assert.equal(R.powerV1(s), Math.floor(10 * Math.sqrt(off * sur)));
  assert.ok(R.powerV1(s) > R.powerV1(fresh(80)), 'companions add power');
});

test('rules are pure: same input, same output, input untouched', () => {
  const s = fresh(30); s.gear.cape.lv = 7; s.train.hp = 120;
  const snapshot = JSON.stringify(s);
  assert.deepEqual(R.playerStatsOf(s), R.playerStatsOf(s));
  assert.equal(R.powerV1(s), R.powerV1(s));
  assert.equal(JSON.stringify(s), snapshot);
});

test('broken gear and plus extra feed stats', () => {
  const s = fresh(10); s.gear.weapon.lv = 10;
  const base = R.gearStatOf(s, 'weapon');
  s.gear.weapon.extra = 7.5; assert.equal(R.gearStatOf(s, 'weapon'), base + 7.5);
  s.gear.weapon.broken = true; assert.equal(R.gearStatOf(s, 'weapon'), 0);
});

test('nickname rule: Korean 2-10, English/digits 4-16, letters required, reserved and blocked words', () => {
  for (const ok of ['샘빛', '샘빛로로', 'Roro', 'Roro2026', 'abcdefghijklmnop', '로로7', 'Sigma9']) assert.equal(R.nicknameError(ok), null, ok);
  for (const bad of ['가', '가나다라마바사아자차카', 'abc', 'abcdefghijklmnopq', '1234', 'ab cd', '로로!', '운영자', 'admin1', 'GMroro', '시발로']) assert.ok(R.nicknameError(bad), bad);
});

test('stage score and power ceiling', () => {
  assert.equal(R.stageScoreOf({ highest: { stage: 12, step: 7 } }), 1207);
  assert.equal(R.stageScoreOf({}), 0);
  const s = fresh(300); for (const k of R.SLOTS) s.gear[k].lv = 25;
  assert.ok(R.powerV1(s) < R.powerCeiling(), 'strong legit roro stays under the cheat ceiling');
});
