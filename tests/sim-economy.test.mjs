// Economy simulation regression (GS-033). See scripts/sim-economy.mjs for the model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { simulateEconomy, SNAPSHOT, STALL_DAYS } from '../scripts/sim-economy.mjs';

test('the economy run matches tests/economy.snapshot.json (after an intended change: npm run sim:economy -- --write)', () => {
  assert.deepEqual(simulateEconomy(), JSON.parse(readFileSync(SNAPSHOT, 'utf8')));
});

test('a player who never plays stalls on the STALL_DAYS-th day', () => {
  const r = simulateEconomy({ days: STALL_DAYS + 1, activeSec: 0 });
  assert.deepEqual(r.failures.find(f => f.kind === 'stall'), { kind: 'stall', day: STALL_DAYS });
  assert.equal(r.rows[STALL_DAYS - 2].fail.includes('stall'), false);
  assert.equal(r.contentEnd, null);
});
