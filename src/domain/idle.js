// GS-060 (#148): idle, offline and mail rewards as pure functions. Input: the values the game keeps in `S` plus
// the clocks; output: a result object. The game script (src/game/60-idle-mail-rank.js) pays the result into `S`,
// rolls the gear and draws it. The loaders put these exports on window, so names must not clash with the game
// script. The 06 audit doc §4 asks for Node tests of farmStepForOffline and the offline settlement, which is why
// the clock rules live here rather than inside grantOffline.
import {
  OFFLINE_STEPS_PER_HOUR, OFFLINE_STAR_PER_HOUR, OFFLINE_CAP_HOURS, IDLE_GOLD_PER_STAGE,
  CHEST_FILL_MS, CHEST_MAX, CHEST_CLAIM_BONUS, CHEST_STAR_PER_CHARGE, chestClaimReward, stepStoneOf, MAIL_DAY, stageStepCount, isBossStep, purchaseMailId,
} from '../rules.js';
import { OFFLINE_MIN_MS, STAR_PACKS } from '../game-data.js';

// The already-cleared step the idle reward farms: one step back, never a boss step and never past 1-1. A boss
// still to beat (`farmBoss`) or a stage waiting to be entered (`pendingStage`) means the current step is already
// a cleared one, so it stays.
export function farmStepForOffline({ stage, step, farmBoss, pendingStage }) {
  if (!farmBoss && !pendingStage) {
    if (step === 1 && stage > 1) { stage -= 1; step = stageStepCount(stage); }
    else if (step > 1) step -= 1;
  }
  if (isBossStep(stage, step)) step -= 1;
  return { stage, step };
}

// Rewards for farming an already-cleared normal step for `hours`. Offline claims replace `gold` with
// `offlineGoldFor` (the knee curve); chests keep this linear rate.
export function idleReward(hours, stage, step) {
  const steps = hours * OFFLINE_STEPS_PER_HOUR;
  return {
    hours, stage, step,
    gold: Math.floor(steps * IDLE_GOLD_PER_STAGE * stage),
    stone: Math.floor(steps * stepStoneOf(stage)),
    exp: Math.floor(steps * (8 + stage)),
    star: Math.floor(hours * OFFLINE_STAR_PER_HOUR),
    doubled: false,
  };
}

// What `grantOffline` should do, given the clocks. `now` is the monotonic-bounded game clock, `deviceNow` the raw
// device clock, `serverSavedAt` the server's own time for the last save it took (null when unknown).
// - 'wait': GS-005, the device clock ran ahead of the bound (forwarded, or a sleeping phone paused it), so settle
//   on the next server clock sync instead of paying a cheat or underpaying a real absence.
// - 'none': the clock rolled back, or the absence was too short to pay. `lastSeen` stays put.
// - 'pay': pay `hours`, never more than the cap and never more than the server saw pass.
export function offlineSettlement({ now, deviceNow, lastSeen, serverSavedAt = null, capHours = OFFLINE_CAP_HOURS }) {
  if (deviceNow - now >= OFFLINE_MIN_MS) return { kind: 'wait' };
  const last = lastSeen || now;
  if (now < last) return { kind: 'none' };
  const ms = Math.min(now - last, serverSavedAt ? Math.max(0, now - serverSavedAt) : Infinity);
  if (ms < OFFLINE_MIN_MS) return { kind: 'none' };
  return { kind: 'pay', hours: Math.min(capHours || OFFLINE_CAP_HOURS, ms / 3600000) };
}

// The idle chest after `dt` ms of the page being alive. A full chest stops accumulating and drops the part-charge.
// Capping a single tick (CHEST_TICK_CAP, so frozen or closed time is paid by the offline popup instead of twice)
// is the caller's job: `tickChest` does it, while the `__gs.addChestTime` test hook fills the chest at once.
export function chestFill({ stored = 0, accMs = 0 }, dt) {
  if (stored >= CHEST_MAX) return { stored, accMs: 0 };
  accMs += dt;
  while (accMs >= CHEST_FILL_MS && stored < CHEST_MAX) { accMs -= CHEST_FILL_MS; stored++; }
  return stored >= CHEST_MAX ? { stored, accMs: 0 } : { stored, accMs };
}

// One claim of `n` chest charges, each worth half an hour of idle farming plus the claim bonus (#202: pressing the
// chest is what makes an hour of watching beat an hour away). Star is counted per charge, as the server's
// per-charge allowance is, so a real claim never trips economyViolation.
export function chestReward(n, stage, step) {
  const r = idleReward(0.5 * n, stage, step);
  r.exp = Math.floor(r.exp * (1 + CHEST_CLAIM_BONUS));   // experience is not a currency the server bounds
  Object.assign(r, chestClaimReward(n, stage));
  r.bonus = CHEST_CLAIM_BONUS;
  return r;
}

// ---- Mail ----
// A mail definition (src/rules.js MAIL_SEED, LINK_MAIL) as an item in the save.
export function mailFrom(m, now) {
  return {
    id: m.id, title: m.title, sender: m.sender, message: m.message,
    rewards: m.rewards.map(r => ({ ...r })),
    createdAt: now, expireAt: now + m.days * MAIL_DAY, claimed: false,
  };
}

// #230: a purchase the server verified, as the mail that pays it. Paid goods do not run out: the expiry is ten years.
export const PURCHASE_MAIL_DAYS = 3650;
const PURCHASE_CURRENCIES = ['gold', 'stone', 'star'];
export function purchaseMailFrom(grant, now) {
  if (!grant || typeof grant.receipt_id !== 'string' || !grant.receipt_id || !grant.rewards || typeof grant.rewards !== 'object') return null;
  const rewards = PURCHASE_CURRENCIES.filter(k => Number.isSafeInteger(grant.rewards[k]) && grant.rewards[k] > 0).map(k => ({ typ: k, amount: grant.rewards[k] }));
  if (!rewards.length) return null;
  const pack = STAR_PACKS.find(p => p.id === grant.product);
  return {
    id: purchaseMailId(grant.receipt_id), title: pack ? pack.name : '구매 상품', sender: '상점',
    message: '구매해 주셔서 고맙습니다. 구매한 상품을 보냅니다.', rewards,
    createdAt: now, expireAt: now + PURCHASE_MAIL_DAYS * MAIL_DAY, claimed: false,
  };
}
// Mails for the grants this save has not received yet (one per receipt, ever: a purchase mail is never pruned).
export function newPurchaseMails(items, grants, now) {
  if (!Array.isArray(grants)) return [];
  const have = new Set((items || []).map(m => m && m.id));
  const out = [];
  for (const g of grants) {
    const m = purchaseMailFrom(g, now);
    if (m && !have.has(m.id)) { have.add(m.id); out.push(m); }
  }
  return out;
}
export const isPurchaseMail = m => !!m && typeof m.id === 'string' && m.id.startsWith('purchase:');

export const isGearMail = m => !!m && typeof m.id === 'string' && m.id.startsWith('gear-');
export const mailLive = (m, now) => !m.claimed && (m.expireAt || 0) > now;

// GS-008: a claimed or expired gear mail holds nothing more, so it leaves the save. Welcome and link mails stay:
// the server pays them by seeing them claimed (economyViolation), and they are few. Returns the same array when
// nothing is dropped, so the caller can skip the write.
export function pruneMail(items, now) {
  return items.some(m => isGearMail(m) && (m.claimed || (m.expireAt || 0) <= now))
    ? items.filter(m => !(isGearMail(m) && (m.claimed || (m.expireAt || 0) <= now)))
    : items;
}
