// GS-060 (#148): pure domain functions in src/domain/, tested in Node without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gachaOdds, rollSummon } from '../src/domain/summon.js';
import { PITY_HARD } from '../src/game-data.js';

const POOL = [1, 2, 3, 4].flatMap(rare => [{ id: 'a' + rare, rare }, { id: 'b' + rare, rare }]);
const seq = (...v) => { let k = 0; return () => v[k++ % v.length]; };

test('summon odds add up to 100% and the hard pity roll is a legend', () => {
  for (let p = 0; p < PITY_HARD; p++) {
    const o = gachaOdds(p);
    assert.ok(Math.abs(o[1] + o[2] + o[3] + o[4] - 100) < 1e-9, 'pity ' + p);
  }
  assert.equal(gachaOdds(PITY_HARD - 1)[4], 100);
});

test('a roll counts pity up, a legend resets it', () => {
  assert.deepEqual(rollSummon(POOL, 1, 3, () => 0.5), { units: [{ id: 'b1', rare: 1 }], pity: 4 });
  const hard = rollSummon(POOL, 1, PITY_HARD - 1, () => 0.999);
  assert.equal(hard.units[0].rare, 4);
  assert.equal(hard.pity, 0);
});

test('a 10-pull with no hero turns its last card into a hero without touching pity', () => {
  const r = rollSummon(POOL, 10, 0, () => 0.99);
  assert.deepEqual(r.units.map(u => u.rare), [1, 1, 1, 1, 1, 1, 1, 1, 1, 3]);
  assert.equal(r.pity, 10);
  // each roll uses two numbers (grade, then hero); 0.05 rolls a hero, so the commons stay commons
  const hit = rollSummon(POOL, 10, 0, seq(0.05, 0, 0.99, 0, 0.99, 0));
  assert.deepEqual(hit.units.map(u => u.rare), [3, 1, 1, 3, 1, 1, 3, 1, 1, 3]);
});

test('rolls do not change the pool', () => {
  const before = JSON.stringify(POOL);
  rollSummon(POOL, 10, 0, () => 0.3);
  assert.equal(JSON.stringify(POOL), before);
});

// ---- enhancement (src/domain/enhance.js) ----
import { enhanceOdds, rollOutcome, rollEnhancePlan, enhancedGear, plusGain, ENHANCE_MAX } from '../src/domain/enhance.js';
import { ENHANCE, PITY_N } from '../src/game-data.js';
import { slotStat } from '../src/rules.js';

test('enhance odds add up to 100% and the plus ticket moves 10% of great/success to fail', () => {
  for (let t = 1; t <= ENHANCE_MAX; t++) for (const plus of [false, true]) {
    const o = enhanceOdds(t, plus);
    assert.ok(Math.abs(o.g + o.s + o.k + o.d + o.x - 100) < 1e-9, `+${t} plus=${plus}`);
    if (plus) { assert.ok(Math.abs(o.g - 0.9 * ENHANCE[t].g) < 1e-9); assert.equal(o.d, ENHANCE[t].d); assert.equal(o.x, ENHANCE[t].x); }
  }
  const o = { g:10, s:20, k:30, d:20, x:20 };
  assert.deepEqual([0, 9.99, 10, 29.99, 30, 59.99, 60, 79.99, 80, 99.99].map(r => rollOutcome(o, r)),
    ['great', 'great', 'success', 'success', 'fail', 'fail', 'drop', 'drop', 'break', 'break']);
});

test('an enhance plan: level changes, stats, plus bonus, and broken or maxed gear refuses', () => {
  const g = { lv:10, pity:0, extra:3, broken:false };
  const at = r => () => r / 100;   // rand() * 100 lands on r
  const o = enhanceOdds(11, false);
  const great = rollEnhancePlan('weapon', g, { rand: at(0) });
  assert.equal(great.result, 'great'); assert.equal(great.afterLv, 12);
  assert.equal(great.beforeStat, slotStat('weapon', 10) + 3); assert.equal(great.afterStat, slotStat('weapon', 12) + 3);
  assert.equal(rollEnhancePlan('weapon', g, { rand: at(o.g + 0.01) }).afterLv, 11);
  assert.equal(rollEnhancePlan('weapon', g, { rand: at(o.g + o.s + 0.01) }).result, 'fail');
  const drop = rollEnhancePlan('weapon', g, { rand: at(o.g + o.s + o.k + 0.01) });
  if (o.d > 0) { assert.equal(drop.result, 'drop'); assert.equal(drop.afterLv, 9); }
  const plus = rollEnhancePlan('weapon', g, { plus:true, rand: at(0) });
  assert.equal(plus.extra, plusGain('weapon', 10, 12));
  assert.equal(plus.afterStat, slotStat('weapon', 12) + 3 + plus.extra);
  assert.equal(rollEnhancePlan('weapon', { ...g, broken:true }), null);
  assert.equal(rollEnhancePlan('weapon', { ...g, lv:ENHANCE_MAX }), null);
  assert.equal(rollEnhancePlan('weapon', { lv:24, pity:0 }, { forced:'great' }).afterLv, ENHANCE_MAX);
});

test('protection turns drop and break into fail; enhance pity forces a success', () => {
  const g = { lv:22, pity:0, extra:0 };
  const last = () => 0.99999;   // the break end of the odds
  assert.equal(rollEnhancePlan('helm', g, { rand: last }).result, 'break');
  assert.equal(rollEnhancePlan('helm', g, { protect:true, rand: last }).result, 'fail');
  const need = PITY_N[23];
  assert.equal(rollEnhancePlan('helm', { ...g, pity: need - 1 }, { rand: last }).result, 'success');
});

test('enhancedGear applies a plan without touching the input', () => {
  const g = { lv:10, pity:2, extra:1, broken:false, item:{ grade:3 } };
  const before = JSON.stringify(g);
  assert.deepEqual(enhancedGear(g, { result:'success', afterLv:11, extra:0.5 }), { lv:11, pity:0, extra:1.5, broken:false });
  assert.deepEqual(enhancedGear(g, { result:'fail', afterLv:10, extra:0 }), { lv:10, pity:3, extra:1, broken:false });
  assert.deepEqual(enhancedGear(g, { result:'drop', afterLv:9, extra:0 }), { lv:9, pity:3, extra:1, broken:false });
  assert.deepEqual(enhancedGear(g, { result:'break', afterLv:10, extra:0 }), { lv:10, pity:0, extra:1, broken:true });
  assert.equal(JSON.stringify(g), before);
});
