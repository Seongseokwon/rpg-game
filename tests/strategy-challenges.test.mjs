import test from 'node:test';
import assert from 'node:assert/strict';
import { TOWER_MAX_FLOOR, towerFloor, nextTowerFloor, towerTitles, blessingChoices, validBlessing,
  blessingAttackMultiplier, blessingExtraSeconds, GUARDIAN_TRIALS } from '../src/domain/strategy-challenges.js';

test('tower floors advance in order and rotate three distinct counters', () => {
  assert.equal(nextTowerFloor(0), 1);
  assert.equal(nextTowerFloor(TOWER_MAX_FLOOR), null);
  for (const floor of [0, -1, 1.5, 41]) assert.equal(towerFloor(floor), null);
  assert.deepEqual([1, 2, 3].map(n => towerFloor(n).shield.id), ['element', 'guard', 'ranged']);
  assert.equal(towerFloor(5).boss, true);
  assert.equal(towerFloor(4).boss, false);
  assert.deepEqual(towerTitles(0), []);
  assert.deepEqual(towerTitles(5).map(t => t.floor), [1, 5]);
  assert.equal(towerTitles(41).length, 0);
});
test('blessing choices survive re-creation and effects apply only to the selected stage', () => {
  for (let stage = 1; stage <= 40; stage++) {
    const choices = blessingChoices(stage);
    assert.equal(new Set(choices.map(x => x.id)).size, 3);
    assert.deepEqual(blessingChoices(stage), choices);
    assert.equal(validBlessing(stage, 'forged'), false);
  }
  assert.equal(blessingAttackMultiplier(1, {stage:1, id:'light'}, '빛'), 1.2);
  assert.equal(blessingAttackMultiplier(2, {stage:1, id:'light'}, '빛'), 1);
  assert.equal(blessingExtraSeconds(2, {stage:2, id:'guard'}), 5);
  assert.equal(blessingExtraSeconds(1, {stage:1, id:'guard'}), 0);
});
test('guardian trials describe independent counter mechanics', () => {
  assert.deepEqual(GUARDIAN_TRIALS.map(x => x.shield.id), ['element', 'guard', 'ranged']);
  assert.equal(new Set(GUARDIAN_TRIALS.map(x => x.id)).size, 3);
});
