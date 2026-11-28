// #67 B-2: the balance tables the game script reads (src/game-data.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as D from '../src/game-data.js';
import * as R from '../src/rules.js';

const near = (a, b) => Math.abs(a - b) < 1e-9;

test('the shop texts show the prices the game charges', () => {
  const shell = readFileSync(new URL('../src/shell.html', import.meta.url), 'utf8');
  const item = name => shell.match(new RegExp(`<b>${name}</b><span>([^<]*)</span>`))[1];
  const price = p => `샘빛돌 ${p.stone.toLocaleString('en-US')}개와 골드 ${p.gold.toLocaleString('en-US')}이 듭니다.`;
  assert.ok(item('보호 주문서').endsWith(price(R.SHOP_PRICES.protect)));
  assert.ok(item('복원석').endsWith(price(R.SHOP_PRICES.restore)));
  assert.ok(item('안전선 복구').endsWith(price(R.SHOP_PRICES.safeline)));
  assert.ok(item('강화 플러스권').endsWith(price(R.PLUS_PRICE)));
});

test('odds tables add up to 100%', () => {
  for (let t = 1; t <= 25; t++) { const r = D.ENHANCE[t]; assert.ok(near(r.g + r.s + r.k + r.d + r.x, 100), `enhance +${t}`); }
  assert.equal(D.ENHANCE.length, 26);
  assert.equal(Object.values(D.GACHA_RATE).reduce((a, b) => a + b), 100);
  for (const [k, row] of Object.entries(D.GEAR_GRADE_ODDS)) assert.ok(near(row.reduce((a, b) => a + b), 100), k);
});

test('field tables cover every stage, step and wave', () => {
  for (let stage = 1; stage <= 60; stage++) {
    const row = D.MOB_MIX.find(r => stage <= r.maxStage);
    assert.ok(row, 'mix ' + stage);
    // Stage 18+ lists 0.6 in all (slime, mushroom, wolf 0.2 each); pickType gives the rest to slime. Left as is (#67).
    if (row.mix && !row.mix.eliteMix) assert.ok(near(Object.entries(row.mix).filter(([k]) => k !== 'eliteMix').reduce((a, [, v]) => a + v, 0), 1), 'mix ' + stage);
  }
  for (let step = 1; step <= 20; step++) {
    const waves = D.WAVE_COUNTS.find(r => step <= r.maxStep), elite = D.ELITE_CHANCE.find(r => step <= r.maxStep);
    assert.equal(waves.base.length, 3, 'waves ' + step);
    assert.equal(elite.waves.length, 3, 'elite ' + step);
    // Boss steps keep wave 3 for the boss (0 mobs from the table).
    if (step === 10 || step === 20) assert.equal(waves.base[2], 0, 'boss wave ' + step);
  }
});

test('GS-026: one hero or legend companion reaches 10 stars in about 90 days', async () => {
  // Expected value, not a playthrough: a stage-40 player spends every daily star orb on summons and both shard
  // tickets on the master dungeon. Star income counts missions, weekly board, attendance and 2 x 8h offline.
  const R = await import('../src/rules.js');
  const star = l => l.reduce((a, x) => a + ((x.reward || x).star || 0), 0);
  const summonsPerDay = (star(R.DAILY_MISSIONS) + star(R.DAILY_CHESTS)
    + (star(R.WEEKLY_MISSIONS) + star(R.WEEKLY_CHESTS) + star(R.ATTEND_7)) / 7 + 16 * R.OFFLINE_STAR_PER_HOUR) / 100;
  let alive = 1, rollsPerLegend = 0;
  for (let n = 1; n <= D.PITY_HARD; n++) {
    rollsPerLegend += alive;
    alive *= 1 - (n > D.PITY_SOFT ? Math.min(100, D.GACHA_RATE[4] + D.PITY_STEP * (n - D.PITY_SOFT)) : D.GACHA_RATE[4]) / 100;
  }
  const gradeRate = g => g === 4 ? 1 / rollsPerLegend : D.GACHA_RATE[g] / (100 - D.GACHA_RATE[4]) * (1 - 1 / rollsPerLegend);
  const pool = g => Object.entries(R.HEROES).filter(([id, h]) => id !== 'roro' && h.rare === g).length;
  const master = R.DUNGEON_DIFFS.find(d => d.id === 'master');
  const days = g => {
    const dungeon = master.shard.filter(([r]) => r === g).reduce((a, [, n]) => a + n, 0) * R.DUNGEON_TICKETS;
    const perDay = (summonsPerDay * gradeRate(g) * D.DUP_SHARDS[g] + dungeon) / pool(g);
    return Object.values(D.SHARD_NEED[g]).reduce((a, b) => a + b) / perDay;
  };
  for (const g of [3, 4]) assert.ok(days(g) <= 90, `grade ${g}: ${days(g).toFixed(0)} days`);
});
