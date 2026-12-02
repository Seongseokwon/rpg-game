// GS-060 (#148): what a battle pays, as pure functions. Input: the values the game keeps in `S` plus a random
// source; output: a reward object. The game script (src/game/10-battle.js) adds it to `S`, spawns the loot and
// draws it. The loaders put these exports on window, so names must not clash with the game script.
// The 06 audit doc §4 asks for Node tests of the combat reward path, which is why these live here.
import {
  KILL_GOLD_PER_STAGE, KILL_STONE_CHANCE, STEP_GOLD_PER_STAGE, stepStoneOf, stepClearExp,
  bossRewardOf, firstClearRewardOf, expToNext, stageStepCount,
} from '../rules.js';

// One kill on `stage`. `rand` is called once for the stone roll, so a caller that also rolls gear keeps its own
// source. Dungeon kills pay the same gold and stone; only gear differs (#33), which the caller handles.
export function killReward(stage, rand = Math.random) {
  const gold = KILL_GOLD_PER_STAGE * stage;
  return { gold, stone: rand() < KILL_STONE_CHANCE ? 1 : 0 };
}

// Clearing one normal step on `stage`.
export function stepClearReward(stage) {
  return { gold: STEP_GOLD_PER_STAGE * stage, stone: stepStoneOf(stage), exp: stepClearExp(stage) };
}

// GS-022: a boss beaten again on a stage already cleared (the last open stage's loop) pays no boss bonus.
export function bossRepeatAt(stage, step, clearedStage) {
  return step === stageStepCount(stage) && !!(clearedStage && clearedStage[stage]);
}

// The boss bonus for `stage`-`step`, or null when this kill is not a paying boss.
export function bossClearReward(stage, step, clearedStage) {
  return bossRewardOf(stage, step, bossRepeatAt(stage, step, clearedStage)) || null;
}

// The first clear of `stage`, or null when it was already cleared. The caller marks `clearedStage`.
export function firstClearReward(stage, clearedStage) {
  return clearedStage && clearedStage[stage] ? null : firstClearRewardOf(stage);
}

// Levels gained by adding `n` experience at `level`/`exp`. Returns the new level and the leftover experience.
export function levelAfterExp(level, exp, n) {
  exp += n;
  while (exp >= expToNext(level)) { exp -= expToNext(level); level++; }
  return { level, exp };
}

// The highest step reached after clearing `stage`-`step`. `highest` is unchanged when it is already further on,
// so repeating a cleared step (and the idle reward, which farms one) never moves it.
export function highestAfter(highest, stage, step) {
  if (stage > highest.stage || (stage === highest.stage && step > highest.step)) return { stage, step };
  return highest;
}
