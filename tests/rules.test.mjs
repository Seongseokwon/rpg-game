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
  // A server-made temporary name can never be chosen, and is recognised until the player picks a name.
  assert.ok(R.nicknameError('u_20261202004217'));
  assert.ok(R.tempNickname('u_20261202004217') && !R.tempNickname('Roro2026') && !R.tempNickname(null));
});

test('stage score and power ceiling', () => {
  assert.equal(R.stageScoreOf({ highest: { stage: 12, step: 7 } }), 1207);
  assert.equal(R.stageScoreOf({}), 0);
  const s = fresh(300); for (const k of R.SLOTS) s.gear[k].lv = 25;
  assert.ok(R.powerV1(s) < R.powerCeiling(), 'strong legit roro stays under the cheat ceiling');
});

// A version just below v, or null at 0.0.0 (nothing is below the floor before launch).
const versionBelow = v => { const [M, m, p] = v.split('.').map(Number); return p ? `${M}.${m}.${p - 1}` : m ? `${M}.${m - 1}.999` : M ? `${M - 1}.999.999` : null; };

test('#37: app versions compare as SemVer and classify updates', () => {
  assert.equal(R.compareVersions('1.2.10', '1.10.0'), -1);
  assert.equal(R.compareVersions('2.0.0', '1.99.99'), 1);
  assert.equal(R.compareVersions('1.0.0', '1.0.0'), 0);
  assert.equal(R.compareVersions('1.0', '1.0.0'), null);
  const m = (version, forceUpdate = false, minClientVersion = '1.0.0') => ({ version, forceUpdate, minClientVersion });
  assert.equal(R.updateKind('1.2.3', m('1.2.3')), 'none');
  assert.equal(R.updateKind('1.2.3', m('1.2.3', true)), 'none', 'force only applies to a newer build');
  assert.equal(R.updateKind('1.2.3', m('1.2.2', true)), 'none', 'a rollback is not pushed onto open tabs');
  assert.equal(R.updateKind('1.2.3', m('1.2.4')), 'soft');
  assert.equal(R.updateKind('1.2.3', m('1.3.0')), 'soft');
  assert.equal(R.updateKind('1.2.3', m('1.2.4', true)), 'force');
  assert.equal(R.updateKind('1.2.3', m('2.0.0')), 'force', 'a major is forced even without the flag');
  assert.equal(R.updateKind('1.2.3', m('1.3.0', false, '1.3.0')), 'force', 'below the server minimum');
  assert.equal(R.updateKind('1.2.3', null), 'none');
  assert.equal(R.updateKind('1.2.3', { version: 'x' }), 'none');
  assert.deepEqual(R.versionManifest('1.4.0'), { version: '1.4.0', forceUpdate: R.FORCE_UPDATE, minClientVersion: R.MIN_CLIENT_VERSION });
  assert.equal(R.clientVersionSupported(R.MIN_CLIENT_VERSION), true);
  const below = versionBelow(R.MIN_CLIENT_VERSION);
  if (below) assert.equal(R.clientVersionSupported(below), false);
  assert.equal(R.clientVersionSupported('garbage'), false);
  assert.equal(R.clientVersionSupported(42), false);
});

// --- gear drops (#33) ---
test('#33: item base stat = 13% of the +5 milestone x (1 + 0.1 x (ilv - 1)) x grade', () => {
  const near = (a, b) => assert.ok(Math.abs(a - b) < 0.05, a + ' vs ' + b);
  near(R.gearItemStat('weapon', 1, 20), 22.62);
  near(R.gearItemStat('weapon', 4, 20), 58.81);
  near(R.gearItemStat('helm', 1, 20), 150.8);
  near(R.gearItemStat('helm', 4, 20), 392.08);
  near(R.gearItemStat('cape', 4, 20), 3.92);
  near(R.gearItemStat('armor', 1, 1), 6.5);
});

test('#33: the item adds on top of the slot enhancement and survives a broken slot', () => {
  const s = fresh(30);
  s.gear.weapon.lv = 12;
  const plain = R.gearStatOf(s, 'weapon');
  s.gear.weapon.item = { grade: 2, ilv: 15 };
  assert.equal(R.gearStatOf(s, 'weapon'), plain + R.gearItemStat('weapon', 2, 15));
  assert.ok(R.powerV1(s) > R.powerV1({ ...s, gear: { ...s.gear, weapon: { ...s.gear.weapon, item: null } } }));
  s.gear.weapon.broken = true;
  assert.equal(R.gearStatOf(s, 'weapon'), R.gearItemStat('weapon', 2, 15), 'broken loses enhancement only');
  s.gear.weapon.item = { grade: 9, ilv: 15 };
  assert.equal(R.gearStatOf(s, 'weapon'), 0, 'an unknown grade counts as the starter piece');
});

test('weapon quality multiplies only the item base stat, with legacy weapons at 1x', () => {
  const s = fresh(30);
  s.gear.weapon.lv = 12;
  const enhancement = R.gearStatOf(s, 'weapon');
  const item = { grade: 2, ilv: 15 };
  s.gear.weapon.item = item;
  const base = R.gearItemStat('weapon', 2, 15);
  assert.equal(R.gearStatOf(s, 'weapon'), enhancement + base);
  for (const [i, mul] of [1, 1.02, 1.04, 1.06].entries()) {
    s.gear.weapon.item = { ...item, quality: i + 1 };
    assert.equal(R.gearStatOf(s, 'weapon'), enhancement + base * mul);
  }
});

test('#33: saves without items keep their exact stats', () => {
  const s = fresh(40);
  s.gear.weapon.lv = 12;
  const before = R.powerV1(s);
  for (const k of R.SLOTS) s.gear[k].item = null;
  assert.equal(R.powerV1(s), before);
});

test('#33: at stage 20, even all-legend drops stay below 40% of the planned enhancement stat', () => {
  // design §13: weapon +12 on arrival at stage 20; other slots at the same level for the bound.
  for (const k of R.SLOTS) {
    const share = R.gearItemStat(k, 4, 20) / R.slotStat(k, 12);
    assert.ok(share < 0.40, k + ' ' + share.toFixed(3));
  }
});

test('#33: the cheat ceiling covers maxed gear with level-60 legend items', () => {
  const s = fresh(1000);
  s.job = 2; s.branch = 'light';
  for (const k of R.SLOTS) Object.assign(s.gear[k], { lv: 25, extra: 0.5 * R.slotStat(k, 25), item: { grade: 4, ilv: R.GEAR_ILV_MAX } });
  s.gear.weapon.item.quality = 4;
  assert.ok(R.powerV1(s) < R.powerCeiling());
});
