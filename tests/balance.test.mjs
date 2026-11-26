// Balance regression for design §13 (npm run test:balance). See src/balance.mjs for the model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as R from '../src/rules.js';
import { SCENARIOS, SNAPSHOT, balanceRows, sampleStep, levelAtStage } from '../src/balance.mjs';

// §13 table: normal enemy HP and attack at each stage's representative step.
// The doc rounds; the game floors HP, so a 1-point difference is expected.
const DOC_13 = [
  [1, 120, 9], [10, 523, 39], [20, 2386, 179], [21, 1958, 147], [30, 4796, 360],
  [40, 11551, 866], [41, 9478, 711], [50, 20424, 1532], [60, 42655, 3199],
];

test('§13 normal enemy HP and attack match the design table', () => {
  for (const [stage, hp, atk] of DOC_13) {
    const step = sampleStep(stage);
    const gotHp = R.mobHp('slime', false, 'normal', stage, step);
    const gotAtk = Math.round(R.mobAtkValue(false, false, 'normal', stage, step));
    assert.ok(Math.abs(gotHp - hp) <= 1, `stage ${stage}-${step} HP ${gotHp} vs doc ${hp}`);
    assert.equal(gotAtk, atk, `stage ${stage}-${step} attack`);
  }
});

test('§13 barriers: growth jumps 1.6x into stages 21 and 41; region bosses only on 20/40/60', () => {
  assert.ok(Math.abs(R.mobGrowth(21) / R.mobGrowth(20) - R.MOB_WALL_21) < 1e-9);
  assert.ok(Math.abs(R.mobGrowth(41) / R.mobGrowth(40) - R.MOB_WALL_41) < 1e-9);
  assert.equal(R.MOB_WALL_21, 1.6);
  assert.equal(R.MOB_WALL_41, 1.6);
  assert.equal(R.bossKindAt(20, 20), 'king');
  assert.equal(R.bossKindAt(40, 20), 'king');
  assert.equal(R.bossKindAt(30, 20), 'stage');
  assert.equal(R.bossKindAt(30, 10), 'mini');
});

test('§13 scenarios are built as the doc describes (Roro gear share within 2%p)', () => {
  const rows = balanceRows();
  rows.forEach((r, i) => {
    const doc = SCENARIOS[i].doc;
    assert.ok(Math.abs(r.gearPct - doc.gearPct) <= 2, `stage ${r.stage}: gear ${r.gearPct}% vs doc ${doc.gearPct}%`);
  });
  assert.equal(levelAtStage(1), 1);
  assert.ok(levelAtStage(40) > levelAtStage(20));
});

// §13 lets region-end bosses (20/40/60) run slightly past the timer on purpose ("한 번 더 성장해야"),
// so they are tracked by the snapshot only, not held to the timer here.
test('§13 goals the current model meets: waves within 6.5s, stage 10 mid-boss within the timer', () => {
  const rows = balanceRows();
  for (const r of rows) assert.ok(r.waveSec <= 6.5, `stage ${r.stage} wave ${r.waveSec}s`);
  const at = st => rows.find(r => r.stage === st);
  assert.ok(at(10).bossSec < R.BOSS_TIME_LIMIT, `10 mid-boss ${at(10).bossSec}s`);
});

// #59 A-4: survival is now measured. Lower bound only: with gear raised evenly, Roro must take at least
// 5 hits from a normal enemy and from that stage's boss on every open stage. The issue's 5-8 band is not
// held as an upper bound yet: today's even-gear numbers sit above it and the target is the owner's call.
// The weapon-only column (§13 as written) is tracked by the snapshot only.
test('survival: with even gear Roro takes at least 5 hits from normals and bosses on open stages', () => {
  for (const r of balanceRows().filter(r => r.stage <= R.STAGE_OPEN)) {
    assert.ok(r.hitsEven >= 5, `stage ${r.stage}: ${r.hitsEven} hits from a normal enemy`);
    if (r.bossHitsEven != null) assert.ok(r.bossHitsEven >= 5, `stage ${r.stage}: ${r.bossHitsEven} hits from the ${r.boss} boss`);
  }
});

test('estimates match tests/balance.snapshot.json (after an intended change: npm run balance -- --write)', () => {
  const snap = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
  assert.deepEqual(balanceRows(), snap);
});

test('§13 region bosses use the x16 region multiplier; stage and mid bosses keep x11 / x7.5', () => {
  for (const st of [20, 40, 60]) {
    assert.equal(R.bossHpAt(st, 20), R.mobHp('slime', false, 'king', st, 20), `stage ${st} region boss HP`);
    assert.equal(R.bossHpAt(st, 20), Math.floor(R.MOB_HP_BASE * R.mobScale(st, 20) * R.MOB_REGION_MUL));
  }
  assert.equal(R.bossHpAt(30, 20), R.mobHp('wolf', false, 'stage', 30, 20));
  assert.equal(R.bossHpAt(30, 10), R.mobHp('wolf', false, 'mini', 30, 10));
});
