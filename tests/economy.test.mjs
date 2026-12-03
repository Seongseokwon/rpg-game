// #67 B-1: server bound on currency gains (src/rules.js economyViolation).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../src/rules.js';

const NOW = Date.parse('2026-11-25T03:00:00Z');   // 12:00 in Seoul
const TODAY = R.seoulDayOf(NOW);
const MIN = 60000, HOUR = 3600000, DAY = 86400000;
const save = (o = {}) => ({ gold: 0, stone: 0, star: 0, stage: 1, step: 1, highest: { stage: 1, step: 1 }, bag: [], ...o });
const check = (prev, next, elapsed) => R.economyViolation(prev, next, elapsed, NOW);
const board = (defs, chests) => ({ tasks: Object.fromEntries(defs.map(d => [d.id, { p: d.goal, c: true }])), points: 999, chests: chests.map(c => c.pt) });
const sumOf = (list, k) => list.reduce((a, r) => a + ((r.reward || r)[k] || 0), 0);

test('#230: an unverified purchase mail cannot grant star currency', () => {
  // Claimed mail IDs and amounts in a device save are client-controlled. Without a purchase the server
  // recorded, neither a fabricated receipt nor a fabricated mail may increase the allowance.
  for (const amount of [600, 3300, 7000]) {
    const prev = save({ stage: 40, highest: { stage: 40, step: 1 }, mail: { items: [] } });
    const next = { ...prev, star: amount, mail: { items: [{
      id: `purchase-${amount}`, claimed: true, rewards: [{ typ: 'star', amount }],
    }] }, purchaseReceipt: { id: `receipt-${amount}`, amount } };
    const violation = check(prev, next, 5000);
    assert.equal(violation?.currency, 'star', `${amount}: forged mail must not grant an allowance`);
    assert.ok(violation.gain >= R.ECON_REJECT_FACTOR * violation.limit, `${amount}: forged save must be rejected`);
  }
});

// #230: a purchase the server recorded (purchase_grants) is paid as the mail `purchase:<receipt>`; only the
// server's record sets the amount. BASE is the baseline save's server time.
const BASE = NOW - 10 * MIN;
const bought = (amount, claimed = true, receipt = `r-${amount}`) => ({ id: R.purchaseMailId(receipt), claimed, rewards: [{ typ: 'star', amount }] });
const grant = (amount, creditedAt = null, receipt = `r-${amount}`) => ({ receipt_id: receipt, rewards: { star: amount }, credited_at: creditedAt == null ? null : new Date(creditedAt).toISOString() });
const atStage40 = (o = {}) => save({ stage: 40, highest: { stage: 40, step: 1 }, mail: { items: [] }, ...o });
const verdict = (prev, next, grants, restored = null, elapsed = 5000) => {
  const credited = R.creditedPurchases(prev, next, grants, BASE, restored);
  return { credited, violation: R.economyViolation(prev, next, elapsed, NOW, true, credited) };
};

for (const amount of [600, 3300, 7000]) {
  test(`#230: a server-verified ${amount} star purchase claimed 5 seconds after the baseline is neither refused nor flagged`, () => {
    const prev = atStage40({ mail: { items: [bought(amount, false)] } });
    const next = { ...prev, star: amount, mail: { items: [bought(amount)] } };
    const { credited, violation } = verdict(prev, next, [grant(amount)]);
    assert.deepEqual(credited.map(g => g.receipt_id), [`r-${amount}`]);
    assert.equal(violation, null, `${amount}: ${JSON.stringify(violation)}`);
    // The mail can also arrive and be claimed between two saves.
    assert.equal(verdict(atStage40(), next, [grant(amount)]).violation, null);
    // Without the server's record the same save is still refused (the forged-mail test above, here per pack).
    const forged = verdict(prev, next, []).violation;
    assert.ok(forged && forged.gain >= R.ECON_REJECT_FACTOR * forged.limit, `${amount}: unverified claim must be refused`);
  });
}

test('#230: only the recorded amount counts, and only for the receipt the mail names', () => {
  const prev = atStage40();
  // The save claims 7000 on a 600 receipt: the server pays 600, the rest is unexplained.
  const inflated = { ...prev, star: 7000, mail: { items: [bought(7000, true, 'r-600')] } };
  const v = verdict(prev, inflated, [grant(600)]).violation;
  assert.ok(v && v.gain >= R.ECON_REJECT_FACTOR * v.limit, JSON.stringify(v));
  // Another account's receipt is not in this account's grants, and an unclaimed mail pays nothing.
  assert.deepEqual(verdict(prev, { ...prev, star: 600, mail: { items: [bought(600, true, 'r-other')] } }, [grant(600)]).credited, []);
  assert.deepEqual(verdict(prev, { ...prev, mail: { items: [bought(600, false)] } }, [grant(600)]).credited, []);
});

test('#230: a receipt is credited once: never again after the baseline holds its claim or after the mail is edited away', () => {
  const claimedAt = BASE + 5000;   // the server stamped the save that first claimed it
  const before = atStage40(), after = { ...before, star: 7000, mail: { items: [bought(7000)] } };
  // Later saves against the same older baseline still see the gain, so the grant still counts (retry, next save).
  assert.equal(verdict(before, { ...after, gold: 10 }, [grant(7000, claimedAt)]).violation, null);
  // Once the baseline itself holds the claim, nothing more is credited.
  assert.deepEqual(verdict(after, { ...after, star: 14000 }, [grant(7000, claimedAt)]).credited, []);
  // Edited save: the claimed mail was dropped, a baseline without it became old, and the mail is claimed again.
  const dropped = { ...after, mail: { items: [] } };
  const replay = verdict(dropped, { ...after, star: 14000 }, [grant(7000, BASE - HOUR)]);
  assert.deepEqual(replay.credited, []);
  assert.ok(replay.violation && replay.violation.gain >= R.ECON_REJECT_FACTOR * replay.violation.limit);
});

test('#230: a restore that rewinds past the claim lets the purchase be claimed again, once', () => {
  // Claimed and credited an hour ago, then the player restored a snapshot from before the purchase.
  const credited = BASE - HOUR, restored = BASE - 30 * MIN;
  const rewound = atStage40(), claimed = { ...rewound, star: 3300, mail: { items: [bought(3300)] } };
  assert.equal(verdict(rewound, claimed, [grant(3300, credited)], restored).violation, null);
  // Without that restore the same claim would be a replay.
  assert.deepEqual(verdict(rewound, claimed, [grant(3300, credited)]).credited, []);
  // The restored claim lands and is stamped again, after the restore: later saves against the same baseline still
  // count it, but once a baseline after that stamp lacks the mail (edited away), a fresh claim is a replay.
  assert.equal(verdict(rewound, claimed, [grant(3300, BASE + 3000)], restored).credited.length, 1);
  assert.deepEqual(verdict({ ...claimed, mail: { items: [] } }, claimed, [grant(3300, BASE - 20 * MIN)], restored).credited, []);
});

test('the fastest play the game allows for an hour fits the bound at every stage', () => {
  // Every step at the minimum step time, the most mobs per step, every kill dropping stone, a mini and a stage
  // boss every 20 steps (GS-022: a cleared stage's boss pays nothing), and on top of that both idle sources at
  // once for the whole hour: an ad-doubled offline reward, and the idle chest claimed by hand with its bonus
  // (#202). Neither could really run for a whole hour alongside the other, so this is the generous case.
  const chargesPerHour = 3600000 / R.CHEST_FILL_MS;
  for (const stage of [1, 5, 19, 20, 40]) {
    const steps = Math.floor(3600 / R.ACTIVE_STEP_MIN_SEC), bosses = Math.ceil(steps / 20);
    const boss = k => bosses * (R.BOSS_REWARD.mini[k] + R.BOSS_REWARD.stage[k]);
    const chest = R.chestClaimReward(chargesPerHour, stage);
    const offlineSteps = 2 * R.OFFLINE_STEPS_PER_HOUR;
    const gold = steps * (15 * R.KILL_GOLD_PER_STAGE * stage + R.STEP_GOLD_PER_STAGE * stage) + boss('gold')
      + offlineSteps * R.IDLE_GOLD_PER_STAGE * stage + chest.gold;
    const stone = steps * (15 + R.stepStoneOf(stage)) + boss('stone')
      + offlineSteps * R.stepStoneOf(stage) + chest.stone;
    const star = boss('star') + 2 * R.OFFLINE_STAR_PER_HOUR + chest.star;
    const prev = save({ stage, highest: { stage, step: 1 } });
    assert.equal(check(prev, { ...prev, gold, stone, star }, HOUR), null, `stage ${stage}`);
  }
});

test('GS-022: farming the last region boss again (a boss every other step) is over the bound', () => {
  const steps = Math.floor(3600 / R.ACTIVE_STEP_MIN_SEC);
  const r = R.BOSS_REWARD.region;
  const cleared = Object.fromEntries(Array.from({ length: R.STAGE_OPEN }, (_, i) => [i + 1, true]));
  const prev = save({ stage: R.STAGE_OPEN, step: 19, highest: { stage: R.STAGE_OPEN, step: 20 }, clearedStage: cleared });
  // Star has no other fast source, so the loop's star is far over the bound (stone and gold hide under the
  // field kill and salvage allowance).
  assert.equal(check(prev, { ...prev, star: Math.floor(steps / 2) * r.star }, HOUR).currency, 'star');
  assert.ok(R.econHourlyCap(R.STAGE_OPEN).star < Math.floor(steps / 2) * r.star / 20);
  // The game pays nothing for it either.
  assert.equal(R.bossRewardOf(R.STAGE_OPEN, 20, true), null);
  assert.deepEqual(R.bossRewardOf(R.STAGE_OPEN, 20, false), r);
  assert.deepEqual(R.bossRewardOf(30, 20, false), R.BOSS_REWARD.stage);
  assert.deepEqual(R.bossRewardOf(30, 10, false), R.BOSS_REWARD.mini);
  assert.equal(R.bossRewardOf(30, 7, false), null);
});

test('a single boss clear right after the last save fits the short-window floor', () => {
  // A region boss is a one-time event, proven by the stage's first clear in the same save.
  const prev = save({ stage: 20, step: 20, highest: { stage: 20, step: 19 } });
  const r = R.BOSS_REWARD.region;
  assert.equal(check(prev, { ...prev, clearedStage: { 20: true }, gold: r.gold + 600 + 1600, stone: r.stone + 3, star: r.star + 5 }, 3000), null);
  // A stage boss needs no event.
  const p30 = save({ stage: 30, step: 20, highest: { stage: 30, step: 19 } });
  const b = R.BOSS_REWARD.stage;
  assert.equal(check(p30, { ...p30, gold: b.gold + 900, stone: b.stone + 4, star: b.star }, 3000), null);
});

test('one day of every claimable reward at once fits, even seconds after the last save', () => {
  const prev = save({ mission: { dayKey: R.dayShift(TODAY, -1), weekKey: R.weekKeyOf(R.dayShift(TODAY, -7)) },
    attend: { lastDay: R.dayShift(TODAY, -1), monthKey: TODAY.slice(0, 7), monthDays: [], monthChests: [] },
    dungeon: { dayKey: R.dayShift(TODAY, -1), tickets: { gold: 0, stone: 0, shard: 0 } }, mail: { seeded: false, items: [] } });
  const next = save({
    mission: { dayKey: TODAY, weekKey: R.weekKeyOf(TODAY), daily: board(R.DAILY_MISSIONS, R.DAILY_CHESTS), weekly: board(R.WEEKLY_MISSIONS, R.WEEKLY_CHESTS) },
    attend: { lastDay: TODAY, monthKey: TODAY.slice(0, 7), monthDays: [TODAY], monthChests: R.ATTEND_MONTH.map(c => c.days) },
    dungeon: { dayKey: TODAY, tickets: { gold: 0, stone: 0, shard: 0 } },
    mail: { seeded: true, items: R.MAIL_SEED.map(m => ({ id: m.id, claimed: true, rewards: m.rewards })) },
    clearedStage: { 1: true, 2: true },
  });
  const all = [...R.DAILY_MISSIONS, ...R.DAILY_CHESTS, ...R.WEEKLY_MISSIONS, ...R.WEEKLY_CHESTS, ...R.ATTEND_MONTH, { reward: R.ATTEND_7[6] }];
  const mail = k => R.MAIL_SEED.reduce((a, m) => a + m.rewards.filter(r => r.typ === k).reduce((b, r) => b + r.amount, 0), 0);
  next.gold = sumOf(all, 'gold') + mail('gold') + 2 * 80000 + 80 * 3;
  next.stone = sumOf(all, 'stone') + mail('stone') + 2 * 240;
  next.star = sumOf(all, 'star') + mail('star') + 10;
  for (const k of ['protect', 'restore', 'safeTicket']) next[k] = sumOf(all, k);   // GS-006: reward scrolls count at shop price
  assert.ok(next.protect > 0 && next.restore > 0 && next.safeTicket > 0);
  assert.equal(check(prev, next, 5000), null);
});

test('offline play over several days is allowed a full board for each day in between', () => {
  const start = R.dayShift(TODAY, -3);
  const prev = save({ mission: { dayKey: start, daily: board(R.DAILY_MISSIONS, R.DAILY_CHESTS) } });
  const next = save({ mission: { dayKey: TODAY, daily: board(R.DAILY_MISSIONS, R.DAILY_CHESTS) } });
  // Three new days of the daily board (gold only here) in five minutes of server time: the save came in late.
  next.gold = 3 * sumOf([...R.DAILY_MISSIONS, ...R.DAILY_CHESTS], 'gold');
  next.star = 3 * sumOf([...R.DAILY_MISSIONS, ...R.DAILY_CHESTS], 'star');
  assert.equal(check(prev, next, 5 * MIN), null);
});

test('spending never trips the bound', () => {
  const prev = save({ gold: 5e9, stone: 1e6, star: 1e5 });
  assert.equal(check(prev, { ...prev, gold: 10, stone: 0, star: 0 }, 1000), null);
});

test('an edited save is caught', () => {
  const prev = save({ stage: 5, highest: { stage: 5, step: 3 }, gold: 1000, star: 50 });
  const gold = check(prev, { ...prev, gold: 1e9 }, 10 * MIN);
  assert.equal(gold.currency, 'gold');
  assert.equal(gold.gain, 1e9 - 1000);
  assert.ok(gold.limit < gold.gain);
  assert.equal(check(prev, { ...prev, star: 100000 }, MIN).currency, 'star');
  assert.equal(check(prev, { ...prev, stone: 5e6 }, 10 * MIN).currency, 'stone');
});

test('rewards are paid only from server tables and only once', () => {
  const events = (prev, next) => R.econEventAllowance(prev, next, NOW);
  const wish = R.MAIL_SEED.find(m => m.id === 'welcome-star').rewards[0].amount;
  // A welcome mail pays its server amount once; claimed before pays nothing; a made-up mail pays nothing.
  assert.equal(events(save({ mail: { items: [] } }), save({ mail: { items: [{ id: 'welcome-star', claimed: true, rewards: [{ typ: 'star', amount: 9e9 }] }] } })).star, wish);
  assert.equal(events(save({ mail: { items: [{ id: 'welcome-star', claimed: true }] } }), save({ mail: { items: [{ id: 'welcome-star', claimed: true }] } })).star, 0);
  assert.equal(events(save(), save({ mail: { items: [{ id: 'gift', claimed: true, rewards: [{ typ: 'star', amount: 5000 }] }] } })).star, 0);
  // An offline reward is recomputed from its hours: stored amounts are ignored and hours past 8 are not paid.
  const capped = events(save({ pendingOffline: { hours: 500, gold: 1e12, star: 1e9 } }), save()).star;
  assert.equal(capped, 2 * R.OFFLINE_CAP_HOURS * R.OFFLINE_STAR_PER_HOUR);
  assert.equal(check(save({ pendingOffline: { hours: 500, star: 1e9 } }), save({ star: 1e6 }), MIN).currency, 'star');
});

test('period keys from the future or moving backwards unlock nothing', () => {
  const claimed = board(R.DAILY_MISSIONS, R.DAILY_CHESTS);
  const star = sumOf([...R.DAILY_MISSIONS, ...R.DAILY_CHESTS], 'star');
  const events = (prevKey, nextKey) => R.econEventAllowance(save({ mission: { dayKey: prevKey, daily: claimed } }), save({ mission: { dayKey: nextKey, daily: claimed } }), NOW).star;
  assert.equal(events(R.dayShift(TODAY, -1), TODAY), star);   // a real reset pays the new board
  assert.equal(events(TODAY, TODAY), 0);                       // same day, nothing newly claimed
  assert.equal(events(TODAY, R.dayShift(TODAY, 5)), 0);        // a key from the future
  assert.equal(events(TODAY, R.dayShift(TODAY, -1)), 0);       // a key moving backwards
  assert.equal(events(R.dayShift(TODAY, -1), 'not-a-day'), 0);
});

test('gear owned before may be salvaged; nothing to compare is never flagged', () => {
  const bag = Array.from({ length: R.GEAR_BAG_MAX }, (_, i) => ({ uid: i + 1, slot: 'helm', grade: 4, ilv: 40 }));
  const prev = save({ stage: 40, highest: { stage: 40, step: 1 }, bag });
  const all = bag.map(R.salvageRewardOf).reduce((a, r) => ({ gold: a.gold + r.gold, stone: a.stone + r.stone }), { gold: 0, stone: 0 });
  assert.equal(check(prev, { ...prev, bag: [], ...all }, 3000), null);
  assert.equal(R.economyViolation(null, save({ gold: 1e12 }), MIN, NOW), null);
  assert.equal(R.economyViolation(save(), save({ gold: 1e12 }), NaN, NOW), null);
});

test('the shared day helpers match the game (Asia/Seoul days, Monday weeks)', () => {
  assert.equal(R.seoulDayOf(Date.parse('2026-11-24T14:59:59Z')), '2026-11-24');
  assert.equal(R.seoulDayOf(Date.parse('2026-11-24T15:00:00Z')), '2026-11-25');
  assert.equal(R.weekKeyOf('2026-11-29'), '2026-11-23');
  assert.equal(R.weekKeyOf('2026-11-30'), '2026-11-30');
  assert.equal(R.dayShift('2026-12-31', 1), '2027-01-01');
});

test('GS-024: a welcome mail an older save still holds is paid at its old amount', () => {
  const events = (prev, next) => R.econEventAllowance(prev, next, NOW);
  const legacy = R.MAIL_SEED_LEGACY.find(m => m.id === 'open-gold');
  assert.equal(legacy.rewards[0].amount, 100000);
  const items = R.MAIL_SEED_LEGACY.map(m => ({ id: m.id, claimed: false, rewards: m.rewards }));
  const prev = save({ mail: { seeded: true, items } });
  const next = save({ mail: { seeded: true, items: items.map(m => ({ ...m, claimed: true })) } });
  const total = k => R.MAIL_SEED_LEGACY.reduce((a, m) => a + m.rewards.filter(r => r.typ === k).reduce((b, r) => b + r.amount, 0), 0);
  assert.deepEqual(events(prev, next), { gold: total('gold'), stone: total('stone'), star: total('star') });
  assert.equal(check(prev, { ...next, gold: total('gold'), stone: total('stone'), star: total('star') }, MIN), null);
  // New and old ids never overlap, so neither table can pay the other's amount.
  assert.ok(R.MAIL_SEED.every(m => !R.MAIL_SEED_LEGACY.some(o => o.id === m.id)));
});

test('GS-024: first clears of stages 1-5 pay the bonus, and the server bound allows it', () => {
  const events = (prev, next) => R.econEventAllowance(prev, next, NOW);
  const cleared = { 1: true, 2: true, 3: true, 4: true, 5: true, 6: true };
  const want = { gold: 0, stone: 0, star: 0 };
  for (const st of [1, 2, 3, 4, 5, 6]) { const r = R.firstClearRewardOf(st); want.gold += r.gold; want.stone += r.stone; want.star += r.star; }
  assert.deepEqual(events(save(), save({ clearedStage: cleared })), want);
  assert.deepEqual(R.firstClearRewardOf(6), { gold: 80 * 6, stone: 0, star: 5 });
  assert.ok(R.firstClearRewardOf(1).stone > 0 && R.firstClearRewardOf(5).gold > 80 * 5);
  assert.deepEqual(events(save({ clearedStage: cleared }), save({ clearedStage: cleared })), { gold: 0, stone: 0, star: 0 });
});

test('GS-022: an idle chest claim is an event, so a full chest fits right after a boss', () => {
  const prev = save({ stage: 30, step: 20, highest: { stage: 30, step: 19 }, chestStored: R.CHEST_MAX });
  const star = R.BOSS_REWARD.stage.star + R.CHEST_MAX * R.CHEST_STAR_PER_CHARGE;
  assert.equal(check(prev, { ...prev, chestStored: 0, star }, 3000), null);
  assert.equal(R.econEventAllowance(save({ chestStored: 0 }), save({ chestStored: R.CHEST_MAX }), NOW).star, 0);
});

// #202: the claim bonus is paid by the client, so the server must allow it. The short window is the case that
// breaks: `elapsedMs` is floored at ECON_MIN_WINDOW_MS, so the hourly rate contributes almost nothing and the
// claim has to fit the event allowance plus that floor.
test('#202: a full idle chest claimed with its bonus fits the bound in the shortest window', () => {
  for (const stage of [1, 5, 20, 40, 60]) {
    for (const n of [1, 2, 3, R.CHEST_MAX]) {
      const prev = save({ stage, highest: { stage, step: 9 }, chestStored: n, gold: 0, stone: 0, star: 0 });
      const r = R.chestClaimReward(n, stage);
      const next = { ...prev, chestStored: 0, gold: r.gold, stone: r.stone, star: r.star };
      // The shortest window the server ever compares over, and a 10-minute baseline like a live save.
      for (const elapsed of [0, 1000, R.ECON_BASELINE_MS]) {
        assert.equal(check(prev, next, elapsed), null, `stage ${stage}, ${n} charges, ${elapsed} ms`);
      }
    }
  }
  // An hour of watching now beats an hour away: active kills plus the chest at 120% of the offline rate.
  assert.ok(R.CHEST_CLAIM_BONUS > 0);
  assert.equal(R.CHEST_STAR_PER_CHARGE, Math.floor(0.5 * R.OFFLINE_STAR_PER_HOUR * (1 + R.CHEST_CLAIM_BONUS)));
  // The offline reward itself is untouched: the promise of an idle game stands (#202 criterion 2).
  assert.equal(R.OFFLINE_STEPS_PER_HOUR, 100);
  assert.equal(R.OFFLINE_CAP_HOURS, 8);
  assert.equal(R.offlineGoldFor(8, 10), 880000);
});

test('GS-027: 8-hour gold grows more slowly after stage 20; older pending rewards still fit', () => {
  assert.deepEqual([19, 20, 21, 30, 40].map(stage => R.offlineGoldFor(8, stage)),
    [1672000, 1760000, 1804000, 2200000, 2640000]);
  const prev = save({ stage: 40, pendingOffline: { hours: 8, doubled: true } });
  assert.equal(check(prev, { ...prev, pendingOffline: null, gold: 7040000 }, MIN), null);
});

test('#92: the fastest possible play never trips the pace check; a jump past it does', () => {
  const h = (stage, step) => ({ highest: { stage, step } });
  for (const min of [2, 10, 60, 600]) {
    const fastest = Math.floor(min * 60 / R.ACTIVE_STEP_MIN_SEC);   // every step at the bare minimum, no boss time
    const to = { stage: 1 + Math.floor(fastest / 20), step: fastest % 20 };
    assert.equal(R.paceViolation(h(1, 0), h(to.stage, to.step), min * 60000), null, `${min} min`);
  }
  const v = R.paceViolation(h(5, 0), h(25, 0), 10 * 60000);
  assert.ok(v && v.gained === 400 && v.gained > v.limit, JSON.stringify(v));
  assert.equal(R.paceViolation(h(5, 3), h(5, 2), 1000), null, 'going back is not a violation');
});

test('#92: training paid with gold the save lost passes; training with no gold behind it is flagged', () => {
  const base = { gold: 1e6, stage: 10, highest: { stage: 10, step: 0 }, train: { atk: 10, hp: 0, crit: 0, cdmg: 0, aspd: 0 } };
  const cost = R.trainSpentOf(base, { train: { atk: 30 } });
  assert.equal(cost, Array.from({ length: 20 }, (_, i) => R.trainCost('atk', 10 + i)).reduce((a, b) => a + b));
  const paid = { ...base, gold: base.gold - cost, train: { ...base.train, atk: 30 } };
  assert.equal(R.trainViolation(base, paid, 10 * 60000, Date.parse('2026-11-30T00:00:00Z')), null);
  const free = { ...base, train: { ...base.train, atk: 200 } };
  const v = R.trainViolation(base, free, 10 * 60000, Date.parse('2026-11-30T00:00:00Z'));
  assert.ok(v && v.spent > v.available, JSON.stringify(v));
  assert.equal(R.trainSpentOf(base, { train: { atk: 5 } }), 0, 'lower training costs nothing');
});
