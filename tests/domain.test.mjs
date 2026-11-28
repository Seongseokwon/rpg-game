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
