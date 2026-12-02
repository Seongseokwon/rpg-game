// Economy simulation regression (GS-033). See scripts/sim-economy.mjs for the model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simulateEconomy, SNAPSHOT, STALL_DAYS } from '../scripts/sim-economy.mjs';
import { SHARD_TICKET_PRICE, SHARD_TICKET_WEAPON_LV } from '../src/game-data.js';
import { regionBossPattern } from '../src/rules.js';

test('the economy run matches tests/economy.snapshot.json (after an intended change: npm run sim:economy -- --write)', () => {
  assert.deepEqual(simulateEconomy(), JSON.parse(readFileSync(SNAPSHOT, 'utf8')));
});

test('a player who never plays stalls on the STALL_DAYS-th day', () => {
  const r = simulateEconomy({ days: STALL_DAYS + 1, activeSec: 0 });
  assert.deepEqual(r.failures.find(f => f.kind === 'stall'), { kind: 'stall', day: STALL_DAYS });
  assert.equal(r.rows[STALL_DAYS - 2].fail.includes('stall'), false);
  assert.equal(r.contentEnd, null);
});

test('GS-027: five or thirty minutes of active play per day can reach the end without an economy warning', () => {
  for (const activeSec of [5 * 60, 30 * 60]) {
    const { contentEnd, failures } = simulateEconomy({ activeSec });
    assert.ok(contentEnd, `${activeSec / 60} min/day: did not clear all open stages`);
    assert.deepEqual(failures.filter(f => f.kind !== 'boss'), [], `${activeSec / 60} min/day`);
  }
});

test('#195: a region boss stops the player before the content end and extra shard entries absorb surplus stones', () => {
  const { contentEnd, failures, rows } = simulateEconomy();
  // #220: faster waves for an overpowered party bring the content end one day earlier (day 6 -> 5); owner to confirm.
  assert.ok(contentEnd >= 5);
  assert.ok(failures.some(f => f.kind === 'boss' && regionBossPattern(f.stage, f.step) && f.day < contentEnd));
  assert.ok(rows.at(-1).stone <= Math.floor(121656 / 5));
  const purchases = rows.filter(r => r.shardTicketStone > 0);
  assert.ok(purchases.length > 1);
  for (const { day, weapon, shardTicketStone } of purchases) {
    assert.ok(day >= contentEnd);
    assert.equal(weapon, SHARD_TICKET_WEAPON_LV);
    assert.equal(shardTicketStone, SHARD_TICKET_PRICE);
  }
});
