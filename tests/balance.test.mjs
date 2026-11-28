// Balance regression for design §13 (npm run test:balance). See src/balance.mjs for the model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as R from '../src/rules.js';
import * as D from '../src/game-data.js';
import { SCENARIOS, SNAPSHOT, balanceRows, sampleStep, levelAtStage, scenarioState, partySkillDps, skillUnits, supportBuffOf, waveTransitionSec } from '../src/balance.mjs';
import { simulateNewPlayer } from '../src/newplayer.mjs';

// §13 table: normal enemy HP and attack at each stage's representative step, before the wave HP multiplier
// (#75 follow-up). The doc rounds; the game floors HP, so a 1-point difference is expected.
const DOC_13 = [
  [1, 120, 9], [10, 523, 39], [20, 2386, 179], [21, 1958, 147], [30, 4796, 360],
  [40, 11551, 866], [41, 9478, 711], [50, 20424, 1532], [60, 42655, 3199],
];

test('§13 normal enemy HP and attack match the design table', () => {
  for (const [stage, hp, atk] of DOC_13) {
    const step = sampleStep(stage);
    const gotHp = Math.floor(R.MOB_HP_BASE * R.mobScale(stage, step));
    const gotAtk = Math.round(R.mobAtkValue(false, false, 'normal', stage, step));
    assert.ok(Math.abs(gotHp - hp) <= 1, `stage ${stage}-${step} HP ${gotHp} vs doc ${hp}`);
    assert.equal(gotAtk, atk, `stage ${stage}-${step} attack`);
  }
});

test('wave HP multiplier: normal waves get it on top of §13, bosses do not', () => {
  for (const [stage] of DOC_13) {
    const step = sampleStep(stage), design = R.MOB_HP_BASE * R.mobScale(stage, step);
    assert.equal(R.mobHp('slime', false, 'normal', stage, step), Math.floor(design * R.waveHpMul(stage)), `stage ${stage}`);
  }
  for (const st of [1, 15, 41, 60, 80]) assert.ok(R.waveHpMul(st) > 0, `stage ${st}`);
  assert.equal(R.mobHp('slime', false, 'mini', 10, 10), Math.floor(R.MOB_HP_BASE * R.mobScale(10, 10) * R.MOB_MINI_MUL));
  assert.equal(R.mobHp('slime', false, 'stage', 30, 20), Math.floor(R.MOB_HP_BASE * R.mobScale(30, 20) * R.MOB_STAGE_MUL));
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
// GS-030: a normal wave, as played (kills with basic attacks, skills and support buffs, plus the walk between
// waves), takes 5-8 s on every §13 row.
test('GS-030: every §13 row clears a normal wave in 5-8 s; stage 10 mid-boss within the timer', () => {
  const rows = balanceRows();
  for (const r of rows) assert.ok(r.waveSec >= 5 && r.waveSec <= 8, `stage ${r.stage}-${r.step} wave ${r.waveSec}s`);
  const at = st => rows.find(r => r.stage === st);
  assert.ok(at(10).bossSec < R.BOSS_TIME_LIMIT, `10 mid-boss ${at(10).bossSec}s`);
});

test('GS-030: the wave estimate counts skills and the walk between waves from the game tables', () => {
  assert.ok(Math.abs(waveTransitionSec() - (D.MOB_DEATH_LINGER + D.WAVE_ADVANCE_SEC
    + (D.MOB_START_X + D.MOB_START_JITTER / 2 - (R.HEROES.roro.range - 4)) / D.MOB_WALK_SPEED)) < 1e-9);
  const s = scenarioState(SCENARIOS[1]);
  assert.ok(partySkillDps(s, 3) > 0, 'Roro and companions cast skills');
  assert.equal(skillUnits({ aoe: true, typ: 'slashwave' }, 5), D.MAX_TARGETS);
  assert.equal(skillUnits({ aoe: true, typ: 'mbolt', hits: 2 }, 2), 4);
  assert.equal(skillUnits({ aoe: true, typ: 'arrow', hits: 3 }, 2), 3);
  assert.equal(skillUnits({ aoe: false, typ: 'shock', hits: 2 }, 4), 2);
  assert.ok(supportBuffOf({ ...s, party: ['roro', 'gureum'], owned: { roro: { star: 1 }, gureum: { star: 1 } } }) > 0);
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

// #75 (F-2): the end-of-region wall used to grow 1.0x -> 2.0x -> 3.0x the timer. Region bosses now lose a
// little HP and gain a little time each region, and their kill-time / timer ratios stay close together.
test('region boss walls: less HP and more time each region, kill/timer ratios within 1.0-1.3 and close together', () => {
  const H = R.REGION_BOSS_HP_MUL, T = R.REGION_BOSS_TIME;
  assert.ok(H[0] > H[1] && H[1] > H[2], `region boss HP multipliers go down: ${H}`);
  assert.ok(T[0] < T[1] && T[1] < T[2], `region boss timers go up: ${T}`);
  assert.equal(T[0], R.BOSS_TIME_LIMIT, 'region 1 keeps the 30 s timer');
  for (const st of [20, 40, 60]) assert.equal(R.bossTimeLimit(st, 20), T[R.regionIndexOf(st)]);
  for (const [st, step] of [[10, 10], [30, 20], [50, 10], [40, 10]]) assert.equal(R.bossTimeLimit(st, step), R.BOSS_TIME_LIMIT, `stage ${st}-${step} keeps 30 s`);
  const walls = balanceRows().filter(r => r.boss === 'king').map(r => r.bossRatio);
  assert.equal(walls.length, 3);
  for (const w of walls) assert.ok(w >= 1.0 && w <= 1.3, `region wall ratio ${w}`);
  assert.ok(Math.max(...walls) / Math.min(...walls) <= 1.3, `region walls stay close: ${walls}`);
});

test('estimates match tests/balance.snapshot.json (after an intended change: npm run balance -- --write)', () => {
  const snap = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
  assert.deepEqual(balanceRows(), snap);
});

test('§13 region bosses use the region multiplier (x16 on stage 20, lower later: #75); stage and mid bosses keep x11 / x7.5', () => {
  [20, 40, 60].forEach((st, i) => {
    assert.equal(R.bossHpAt(st, 20), R.mobHp('slime', false, 'king', st, 20), `stage ${st} region boss HP`);
    assert.equal(R.bossHpAt(st, 20), Math.floor(R.MOB_HP_BASE * R.mobScale(st, 20) * R.REGION_BOSS_HP_MUL[i]));
  });
  assert.equal(R.REGION_BOSS_HP_MUL[0], R.MOB_REGION_MUL);
  assert.equal(R.bossHpAt(30, 20), R.mobHp('wolf', false, 'stage', 30, 20));
  assert.equal(R.bossHpAt(30, 10), R.mobHp('wolf', false, 'mini', 30, 10));
});

// GS-024: the welcome mail must not distort the early curve. A new player (src/newplayer.mjs) reaches stage 10
// with at most 30% more power than the same run without any welcome mail, never hits a boss wall on the way,
// and still clears the 1-10 mid-boss on campaign income alone (the mail covers the first enhances).
// The pre-GS-024 mail (MAIL_SEED_LEGACY) is held to fail this, so the check has teeth.
// Design §13's 5,700 assumes about 6,400 gold spent by stage 10; the campaign alone pays about 117,000, so
// the absolute number is not compared here (doc mismatch: GS-032).
test('GS-024: the welcome mail adds at most 30% power at stage 10 in the new-player run', () => {
  const run = simulateNewPlayer({ until: 10 });
  const base = simulateNewPlayer({ until: 10, mail: [] });
  const legacy = simulateNewPlayer({ until: 10, mail: R.MAIL_SEED_LEGACY });
  assert.ok(run.reached && base.reached, `wall: ${JSON.stringify(run.wall || base.wall)}`);
  assert.ok(run.power <= 1.3 * base.power, `stage 10: ${run.power} vs ${base.power} without mail`);
  assert.ok(legacy.power > 1.3 * base.power, `old mail ${legacy.power} should exceed the band (${base.power})`);
  assert.ok(simulateNewPlayer({ until: 10, dayOne: false }).reached, 'campaign income plus mail clears to stage 10');
  // The tutorial's first enhance (GS-040) is paid by the mail alone.
  const mail = k => R.MAIL_SEED.reduce((a, m) => a + m.rewards.filter(r => r.typ === k).reduce((b, r) => b + r.amount, 0), 0);
  assert.ok(mail('gold') >= 45 && mail('stone') >= 3 && mail('star') >= 100);
});
