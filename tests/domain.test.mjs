// GS-060 (#148): pure domain functions in src/domain/, tested in Node without a browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gachaOdds, rollSummon } from '../src/domain/summon.js';
import { PITY_HARD } from '../src/game-data.js';

const POOL = [1, 2, 3, 4].flatMap(rare => [{ id: 'a' + rare, rare }, { id: 'b' + rare, rare }]);
const seq = (...v) => { let k = 0; return () => v[k++ % v.length]; };

test('summon odds add up to 100% and the hard pity roll is a legend', () => {
  for (let p = 0; p < PITY_HARD; p++) {
    const o = gachaOdds(p);
    assert.ok(Math.abs(o[1] + o[2] + o[3] + o[4] - 100) < 1e-9, 'pity ' + p);
  }
  assert.equal(gachaOdds(PITY_HARD - 1)[4], 100);
});

test('a roll counts pity up, a legend resets it', () => {
  assert.deepEqual(rollSummon(POOL, 1, 3, () => 0.5), { units: [{ id: 'b1', rare: 1 }], pity: 4 });
  const hard = rollSummon(POOL, 1, PITY_HARD - 1, () => 0.999);
  assert.equal(hard.units[0].rare, 4);
  assert.equal(hard.pity, 0);
});

test('a 10-pull with no hero turns its last card into a hero without touching pity', () => {
  const r = rollSummon(POOL, 10, 0, () => 0.99);
  assert.deepEqual(r.units.map(u => u.rare), [1, 1, 1, 1, 1, 1, 1, 1, 1, 3]);
  assert.equal(r.pity, 10);
  // each roll uses two numbers (grade, then hero); 0.05 rolls a hero, so the commons stay commons
  const hit = rollSummon(POOL, 10, 0, seq(0.05, 0, 0.99, 0, 0.99, 0));
  assert.deepEqual(hit.units.map(u => u.rare), [3, 1, 1, 3, 1, 1, 3, 1, 1, 3]);
});

test('rolls do not change the pool', () => {
  const before = JSON.stringify(POOL);
  rollSummon(POOL, 10, 0, () => 0.3);
  assert.equal(JSON.stringify(POOL), before);
});

// ---- enhancement (src/domain/enhance.js) ----
import { enhanceOdds, rollOutcome, rollEnhancePlan, enhancedGear, plusGain, ENHANCE_MAX } from '../src/domain/enhance.js';
import { ENHANCE, PITY_N } from '../src/game-data.js';
import { slotStat } from '../src/rules.js';

test('enhance odds add up to 100% and the plus ticket moves 10% of great/success to fail', () => {
  for (let t = 1; t <= ENHANCE_MAX; t++) for (const plus of [false, true]) {
    const o = enhanceOdds(t, plus);
    assert.ok(Math.abs(o.g + o.s + o.k + o.d + o.x - 100) < 1e-9, `+${t} plus=${plus}`);
    if (plus) { assert.ok(Math.abs(o.g - 0.9 * ENHANCE[t].g) < 1e-9); assert.equal(o.d, ENHANCE[t].d); assert.equal(o.x, ENHANCE[t].x); }
  }
  const o = { g:10, s:20, k:30, d:20, x:20 };
  assert.deepEqual([0, 9.99, 10, 29.99, 30, 59.99, 60, 79.99, 80, 99.99].map(r => rollOutcome(o, r)),
    ['great', 'great', 'success', 'success', 'fail', 'fail', 'drop', 'drop', 'break', 'break']);
});

test('an enhance plan: level changes, stats, plus bonus, and broken or maxed gear refuses', () => {
  const g = { lv:10, pity:0, extra:3, broken:false };
  const at = r => () => r / 100;   // rand() * 100 lands on r
  const o = enhanceOdds(11, false);
  const great = rollEnhancePlan('weapon', g, { rand: at(0) });
  assert.equal(great.result, 'great'); assert.equal(great.afterLv, 12);
  assert.equal(great.beforeStat, slotStat('weapon', 10) + 3); assert.equal(great.afterStat, slotStat('weapon', 12) + 3);
  assert.equal(rollEnhancePlan('weapon', g, { rand: at(o.g + 0.01) }).afterLv, 11);
  assert.equal(rollEnhancePlan('weapon', g, { rand: at(o.g + o.s + 0.01) }).result, 'fail');
  const drop = rollEnhancePlan('weapon', g, { rand: at(o.g + o.s + o.k + 0.01) });
  if (o.d > 0) { assert.equal(drop.result, 'drop'); assert.equal(drop.afterLv, 9); }
  const plus = rollEnhancePlan('weapon', g, { plus:true, rand: at(0) });
  assert.equal(plus.extra, plusGain('weapon', 10, 12));
  assert.equal(plus.afterStat, slotStat('weapon', 12) + 3 + plus.extra);
  assert.equal(rollEnhancePlan('weapon', { ...g, broken:true }), null);
  assert.equal(rollEnhancePlan('weapon', { ...g, lv:ENHANCE_MAX }), null);
  assert.equal(rollEnhancePlan('weapon', { lv:24, pity:0 }, { forced:'great' }).afterLv, ENHANCE_MAX);
});

test('protection turns drop and break into fail; enhance pity forces a success', () => {
  const g = { lv:22, pity:0, extra:0 };
  const last = () => 0.99999;   // the break end of the odds
  assert.equal(rollEnhancePlan('helm', g, { rand: last }).result, 'break');
  assert.equal(rollEnhancePlan('helm', g, { protect:true, rand: last }).result, 'fail');
  const need = PITY_N[23];
  assert.equal(rollEnhancePlan('helm', { ...g, pity: need - 1 }, { rand: last }).result, 'success');
});

test('enhancedGear applies a plan without touching the input', () => {
  const g = { lv:10, pity:2, extra:1, broken:false, item:{ grade:3 } };
  const before = JSON.stringify(g);
  assert.deepEqual(enhancedGear(g, { result:'success', afterLv:11, extra:0.5 }), { lv:11, pity:0, extra:1.5, broken:false });
  assert.deepEqual(enhancedGear(g, { result:'fail', afterLv:10, extra:0 }), { lv:10, pity:3, extra:1, broken:false });
  assert.deepEqual(enhancedGear(g, { result:'drop', afterLv:9, extra:0 }), { lv:9, pity:3, extra:1, broken:false });
  assert.deepEqual(enhancedGear(g, { result:'break', afterLv:10, extra:0 }), { lv:10, pity:0, extra:1, broken:true });
  assert.equal(JSON.stringify(g), before);
});

// ---- Idle, offline and mail (#148, GS-064 / 06 audit doc §4) ----
import {
  farmStepForOffline, idleReward, offlineSettlement, chestFill, chestReward, mailFrom, pruneMail, mailLive,
} from '../src/domain/idle.js';
import {
  OFFLINE_STEPS_PER_HOUR, OFFLINE_STAR_PER_HOUR, OFFLINE_CAP_HOURS, IDLE_GOLD_PER_STAGE,
  CHEST_FILL_MS, CHEST_MAX, CHEST_STAR_PER_CHARGE, chestClaimReward, stepStoneOf, MAIL_DAY,
} from '../src/rules.js';
const CHEST_CHARGES_PER_HOUR = 3600000 / CHEST_FILL_MS;
import { OFFLINE_MIN_MS, CHEST_TICK_CAP } from '../src/game-data.js';

test('the farmed step is a cleared, non-boss step', () => {
  assert.deepEqual(farmStepForOffline({ stage: 3, step: 5 }), { stage: 3, step: 4 });
  assert.deepEqual(farmStepForOffline({ stage: 3, step: 1 }), { stage: 2, step: 20 - 1 });   // 20 is a boss step
  assert.deepEqual(farmStepForOffline({ stage: 1, step: 1 }), { stage: 1, step: 1 });        // nothing before 1-1
  assert.deepEqual(farmStepForOffline({ stage: 2, step: 11 }), { stage: 2, step: 10 - 1 });  // 10 is a boss step
  // A boss still to beat or a stage waiting to be entered: the current step is already cleared, so it stays.
  assert.deepEqual(farmStepForOffline({ stage: 4, step: 20, farmBoss: true }), { stage: 4, step: 19 });
  assert.deepEqual(farmStepForOffline({ stage: 4, step: 7, pendingStage: true }), { stage: 4, step: 7 });
});

test('idle rewards scale with hours and stage, and chest charges pay half an hour each', () => {
  const r = idleReward(2, 5, 9);
  const steps = 2 * OFFLINE_STEPS_PER_HOUR;
  assert.deepEqual(r, {
    hours: 2, stage: 5, step: 9,
    gold: steps * IDLE_GOLD_PER_STAGE * 5, stone: steps * stepStoneOf(5),
    exp: steps * 13, star: 2 * OFFLINE_STAR_PER_HOUR, doubled: false,
  });
  assert.equal(idleReward(0, 5, 9).gold, 0);
  // #202: claiming by hand pays the bonus, which is what makes an hour of watching beat an hour away. Star is
  // counted per charge, as the server's allowance is, so a real claim never trips economyViolation.
  for (const n of [1, 2, 3, CHEST_MAX]) {
    const c = chestReward(n, 3, 4);
    assert.equal(c.hours, 0.5 * n);
    assert.equal(c.star, n * CHEST_STAR_PER_CHARGE, 'charges ' + n);
    assert.deepEqual({ gold: c.gold, stone: c.stone, star: c.star }, chestClaimReward(n, 3), 'charges ' + n);
    assert.ok(c.gold > idleReward(0.5 * n, 3, 4).gold, 'the bonus is paid');
  }
  // The chest fills at the offline rate while the page is alive, so with the bonus an hour of watching pays more
  // idle reward than an hour away, before the kills on screen are counted.
  const perHour = chestReward(CHEST_CHARGES_PER_HOUR, 3, 4);
  assert.ok(perHour.gold > idleReward(1, 3, 4).gold);
});

test('the offline settlement obeys both clocks and the cap', () => {
  const now = 10_000_000_000;
  const hour = 3600000;
  const pay = o => offlineSettlement({ now, deviceNow: now, lastSeen: now - 3 * hour, ...o });
  assert.deepEqual(pay({}), { kind: 'pay', hours: 3 });
  // GS-005: the device clock ran past the monotonic bound, so wait for the server clock instead of paying.
  assert.deepEqual(offlineSettlement({ now, deviceNow: now + OFFLINE_MIN_MS, lastSeen: now - 3 * hour }), { kind: 'wait' });
  assert.deepEqual(offlineSettlement({ now, deviceNow: now + OFFLINE_MIN_MS - 1, lastSeen: now - 3 * hour }).kind, 'pay');
  // A clock rolled back, and an absence too short to pay, both pay nothing.
  assert.deepEqual(offlineSettlement({ now, deviceNow: now, lastSeen: now + 1 }), { kind: 'none' });
  assert.deepEqual(offlineSettlement({ now, deviceNow: now, lastSeen: now - OFFLINE_MIN_MS + 1 }), { kind: 'none' });
  assert.deepEqual(offlineSettlement({ now, deviceNow: now, lastSeen: now - OFFLINE_MIN_MS }).kind, 'pay');
  // Never more than the cap, and never more than the server saw pass since the save it took.
  assert.equal(offlineSettlement({ now, deviceNow: now, lastSeen: now - 50 * hour }).hours, OFFLINE_CAP_HOURS);
  assert.equal(pay({ capHours: 2 }).hours, 2);
  assert.equal(pay({ serverSavedAt: now - hour }).hours, 1);
  assert.equal(pay({ serverSavedAt: now + hour }).kind, 'none');   // server ahead: nothing has passed
  assert.equal(pay({ serverSavedAt: null }).hours, 3);              // server time unknown: the device bound stands
});

test('the chest fills to the cap, and a single tick never pays frozen time', () => {
  assert.deepEqual(chestFill({ stored: 0, accMs: 0 }, CHEST_FILL_MS), { stored: 1, accMs: 0 });
  assert.deepEqual(chestFill({ stored: 0, accMs: 0 }, CHEST_FILL_MS / 2), { stored: 0, accMs: CHEST_FILL_MS / 2 });
  // Over the cap the extra time is dropped, not banked (GS-022: the chest is worth at most CHEST_MAX charges).
  assert.deepEqual(chestFill({ stored: 0, accMs: 0 }, 10 * CHEST_FILL_MS), { stored: CHEST_MAX, accMs: 0 });
  assert.deepEqual(chestFill({ stored: CHEST_MAX, accMs: 999 }, CHEST_FILL_MS), { stored: CHEST_MAX, accMs: 0 });
  // GS-004: capping one tick is the caller's job, so the chest keeps paying frozen time only through tickChest.
  let c = { stored: 0, accMs: 0 };
  for (let i = 0; i < 60; i++) c = chestFill(c, CHEST_TICK_CAP);
  assert.deepEqual(c, { stored: Math.floor(60 * CHEST_TICK_CAP / CHEST_FILL_MS), accMs: 60 * CHEST_TICK_CAP % CHEST_FILL_MS });
});

test('mail items carry their own reward copies, and spent gear mail leaves the save', () => {
  const now = 1_700_000_000_000;
  const def = { id: 'gear-1', title: 't', sender: 's', message: 'm', days: 3, rewards: [{ typ: 'gear', item: { grade: 2 } }] };
  const m = mailFrom(def, now);
  assert.equal(m.expireAt, now + 3 * MAIL_DAY);
  assert.equal(m.claimed, false);
  m.rewards[0].typ = 'gold';
  assert.equal(def.rewards[0].typ, 'gear', 'the definition is not shared');
  const live = mailFrom({ ...def, id: 'gear-2' }, now);
  const welcome = mailFrom({ ...def, id: 'welcome-1' }, now - 10 * MAIL_DAY);
  const items = [{ ...live, claimed: true }, live, { ...live, id: 'gear-3', expireAt: now - 1 }, welcome];
  const kept = pruneMail(items, now);
  assert.deepEqual(kept.map(x => x.id), ['gear-2', 'welcome-1'], 'claimed and expired gear mail goes, welcome stays');
  assert.equal(pruneMail(kept, now), kept, 'nothing to drop returns the same array');
  assert.equal(mailLive(live, now), true);
  assert.equal(mailLive({ ...live, claimed: true }, now), false);
  assert.equal(mailLive({ ...live, expireAt: now }, now), false);
});
