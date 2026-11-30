// GS-060 (#148): gear enhancement as pure functions. Input: the slot's gear, the chosen scrolls and a random
// source; output: a result object. The game script (src/game/30-ui.js) pays the cost, applies the result to S and
// plays the effect. The loaders put these exports on window, so names must not clash with the game script.
import { ENHANCE, PITY_N, PLUS_ODDS_MUL, PLUS_BONUS } from '../game-data.js';
import { slotStat } from '../rules.js';

export const ENHANCE_MAX = 25;

// Outcome odds (percent: great, success, fail, drop, break) for enhancing to level `t`. The plus ticket trades 10%
// of great and success for fail; drop and break stay.
export function enhanceOdds(t, plus) {
  const r = ENHANCE[t];
  if (!plus) return { g:r.g, s:r.s, k:r.k, d:r.d, x:r.x };
  const g = r.g*PLUS_ODDS_MUL, sv = r.s*PLUS_ODDS_MUL;
  return { g, s:sv, k: r.k + (r.g + r.s - g - sv), d:r.d, x:r.x };
}

// One outcome from odds `o` and a number in [0, 100).
export function rollOutcome(o, r = Math.random()*100) {
  if (r < o.g) return 'great';
  if (r < o.g+o.s) return 'success';
  if (r < o.g+o.s+o.k) return 'fail';
  if (r < o.g+o.s+o.k+o.d) return 'drop';
  return 'break';
}

// Extra stat a plus ticket adds on a level gain from `from` to `to`.
export function plusGain(slot, from, to) { return PLUS_BONUS * (slotStat(slot, to) - slotStat(slot, from)); }

// One enhancement attempt on `gear` ({ lv, pity, extra, broken }) of `slot`. `protect` turns drop and break into fail,
// `plus` uses the plus odds and bonus, `forced` skips the roll (test hooks). Returns null when the gear cannot be
// enhanced; otherwise { slot, result, useP, plus, extra, beforeLv, afterLv, broken, beforeStat, afterStat }.
export function rollEnhancePlan(slot, gear, { protect = false, plus = false, forced = null, rand = Math.random } = {}) {
  if (!gear || gear.broken || gear.lv >= ENHANCE_MAX) return null;
  const t = gear.lv + 1;
  let result = forced || 'fail';
  if (!forced) {
    const pityNeed = PITY_N[t];
    if (pityNeed && gear.pity + 1 >= pityNeed) result = 'success';
    else result = rollOutcome(enhanceOdds(t, plus), rand()*100);
    if ((result==='drop' || result==='break') && protect) result = 'fail';
  }
  const beforeLv = gear.lv, extraBefore = gear.extra || 0;
  let afterLv = beforeLv;
  if (result==='great') afterLv = Math.min(ENHANCE_MAX, beforeLv+2);
  else if (result==='success') afterLv = beforeLv+1;
  else if (result==='drop') afterLv = Math.max(0, beforeLv-1);
  // GS-021: break leaves the gear broken at its level; the player then picks restore, safe line or give up
  const extra = plus && (result==='great' || result==='success') ? plusGain(slot, beforeLv, afterLv) : 0;
  return {
    slot, result, useP: protect, plus, extra, beforeLv, afterLv, broken: result==='break',
    beforeStat: slotStat(slot, beforeLv) + extraBefore,
    afterStat: result==='break' ? 0 : slotStat(slot, afterLv) + extraBefore + extra,
  };
}

// The slot's gear fields after `plan` lands: { lv, pity, extra, broken }. A break keeps lv and extra for the
// recovery choice; pity counts every attempt that did not raise the level.
export function enhancedGear(gear, plan) {
  const out = { lv: gear.lv, pity: gear.pity || 0, extra: gear.extra || 0, broken: !!gear.broken };
  if (plan.result==='great' || plan.result==='success') { out.lv = plan.afterLv; out.pity = 0; out.extra += plan.extra; }
  else if (plan.result==='drop') { out.lv = plan.afterLv; out.pity++; }
  else if (plan.result==='break') { out.broken = true; out.pity = 0; }
  else out.pity++;
  return out;
}
