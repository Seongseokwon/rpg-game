import test from 'node:test';
import assert from 'node:assert/strict';
import { TOWER_MAX_FLOOR, towerFloor, nextTowerFloor, towerTitles, blessingChoices, validBlessing,
  blessingAttackMultiplier, blessingExtraSeconds, activeBlessing, orderBlessings, BLESSINGS, GUARDIAN_TRIALS } from '../src/domain/strategy-challenges.js';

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
  const guardStage = [...Array(40).keys()].map(i => i + 1).find(n => validBlessing(n, 'guard'));
  const noGuard = [...Array(40).keys()].map(i => i + 1).find(n => !validBlessing(n, 'guard'));
  assert.equal(blessingExtraSeconds(guardStage, {stage:guardStage, id:'guard'}), 5);
  assert.equal(blessingExtraSeconds(noGuard, {stage:noGuard, id:'guard'}), 0);
});
test('#225: every hero element has a blessing that some stage offers', async () => {
  const { HEROES } = await import('../src/rules.js');
  const elements = new Set(Object.values(HEROES).map(h => h.el));
  const offered = new Set();
  for (let stage = 2; stage <= 40; stage++) for (const c of blessingChoices(stage)) offered.add(c.id);
  for (const el of elements) {
    const card = BLESSINGS.find(b => b.element === el);
    assert.ok(card, 'no blessing for ' + el);
    assert.ok(offered.has(card.id), card.id + ' is never offered');
  }
  assert.equal(activeBlessing(3, {stage:3, id:'lightning'})?.name, '번개의 울림');
  assert.equal(activeBlessing(4, {stage:3, id:'lightning'}), null);
  assert.equal(activeBlessing(3, {stage:3, id:'forged'}), null);
});
test('PR #268 review: party-matching cards come first without changing the three cards', () => {
  for (let stage = 1; stage <= 40; stage++) {
    const choices = blessingChoices(stage);
    for (const party of [[], ['빛'], ['불', '불', '빛'], ['번개', '얼음']]) {
      const ordered = orderBlessings(choices, party);
      assert.deepEqual(ordered.map(c => c.id).sort(), choices.map(c => c.id).sort());
    }
  }
  const ids = (cards, party) => orderBlessings(cards, party).map(c => c.id);
  const pool = id => BLESSINGS.find(b => b.id === id);
  const cards = ['fire', 'ice', 'guard'].map(pool);
  assert.deepEqual(ids(cards, ['빛']), ['guard', 'fire', 'ice']);
  assert.deepEqual(ids(cards, ['얼음', '빛']), ['ice', 'guard', 'fire']);
  assert.deepEqual(ids(cards, ['불', '얼음', '얼음']), ['ice', 'fire', 'guard']);
  assert.deepEqual(ids(cards, []), ['guard', 'fire', 'ice']);
});
test('guardian trials describe independent counter mechanics', () => {
  assert.deepEqual(GUARDIAN_TRIALS.map(x => x.shield.id), ['element', 'guard', 'ranged']);
  assert.equal(new Set(GUARDIAN_TRIALS.map(x => x.id)).size, 3);
});
