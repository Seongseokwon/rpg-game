import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAVE_VER, SLOTS, stageStepCount, stageMidBossStep, isBossStep, bossKindAt, bossRewardOf, BOSS_REWARD, regionBossPattern, stageScoreOf, paceViolation, stepClearExp } from '../src/rules.js';
import { migrateSave } from '../src/save-migrations.js';
import { farmStepForOffline } from '../src/domain/idle.js';

const defaults = () => ({ ver:SAVE_VER, stage:1, step:1, wave:1, highest:{stage:1,step:0}, gear:Object.fromEntries(SLOTS.map(s => [s, {lv:0, item:null}])) });

test('stage length and mini-boss positions follow the campaign range', () => {
  for (const [stage, count, mini] of [[1,10,5],[10,10,5],[11,15,8],[20,15,8],[21,20,10],[40,20,10]]) {
    assert.equal(stageStepCount(stage), count);
    assert.equal(stageMidBossStep(stage), mini);
    assert.equal(isBossStep(stage, mini), true);
    assert.equal(isBossStep(stage, count), true);
    assert.equal(isBossStep(stage, mini - 1), false);
    assert.equal(bossKindAt(stage, mini), 'mini');
    assert.deepEqual(bossRewardOf(stage, mini, false), BOSS_REWARD.mini);
    assert.equal(farmStepForOffline({stage, step:mini + 1}).step, mini - 1);
  }
  assert.equal(bossKindAt(20,15), 'king');
  assert.ok(regionBossPattern(20,15));
  assert.equal(regionBossPattern(20,8), undefined);
  for (const stage of [1,10,11,20,21]) assert.ok(Math.abs(stageStepCount(stage) * stepClearExp(stage) - 20 * (8 + stage)) <= stageStepCount(stage) / 2);
});

test('legacy saves keep items, stage and equivalent progress and migrate only once', () => {
  for (const [stage, step, expected] of [[1,1,1],[5,9,5],[5,19,9],[11,10,8],[20,20,15],[21,19,19]]) {
    const original = { ...defaults(), ver:5, stage, step, highest:{stage,step}, gold:777, owned:{roro:{star:3}}, clearedStage:{1:true} };
    const got = migrateSave(original, defaults());
    assert.equal(got.step, expected);
    assert.equal(got.highest.step, expected);
    assert.deepEqual([got.stage,got.gold,got.owned,got.clearedStage],[stage,777,original.owned,original.clearedStage]);
    assert.ok(stageScoreOf(got) >= stageScoreOf(original) - 1);
    assert.deepEqual(migrateSave(got, defaults()), got);
  }
  for (const [stage, flag, step] of [[2,'farmBoss',4],[11,'farmBoss',7],[2,'pendingStage',9],[11,'pendingStage',14]]) {
    const got = migrateSave({...defaults(), ver:5, stage, step:19, [flag]:true}, defaults());
    assert.equal(got.step, step);
    assert.equal(got[flag], true);
  }
});

test('server pace validation compares legacy and converted positions without false flags or a free jump', () => {
  const old = { ver:5, highest:{stage:4,step:10} };
  const same = { ver:6, highest:{stage:4,step:5} };
  assert.equal(paceViolation(old, same, 0), null);
  assert.ok(paceViolation(old, {ver:6, highest:{stage:40,step:1}}, 0));
});
