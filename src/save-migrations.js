// Save versions 0–5 predate a documented schema history. These idempotent steps
// formalize the compatibility repairs previously performed at load time; their
// numbering does not assert when an individual field was introduced.
import { SAVE_VER, SLOTS, OFFLINE_CAP_HOURS, CHEST_MAX, stageStepCount, stageMidBossStep } from './rules.js';
import { PITY_HARD } from './game-data.js';
import { TOWER_MAX_FLOOR, GUARDIAN_TRIALS, validBlessing } from './domain/strategy-challenges.js';

export class FutureSaveError extends Error {
  constructor() { super('newer save version'); this.name = 'FutureSaveError'; }
}

// Each step returns a new save and leaves its input (including nested gear) alone.
export const SAVE_MIGRATIONS = [
  s => ({ ...s, tutorial: Number.isInteger(s.tutorial) ? s.tutorial : -1 }),
  s => ({ ...s, skillLv: s.skillLv || {}, skins: s.skins || {}, skinEq: s.skinEq || {}, clearedStage: s.clearedStage || {} }),
  s => ({ ...s, offlineCapHours: s.offlineCapHours > 0 ? s.offlineCapHours : OFFLINE_CAP_HOURS,
    pendingOffline: s.pendingOffline && typeof s.pendingOffline === 'object' ? s.pendingOffline : null }),
  s => ({ ...s, chestAccMs: Math.max(0, +s.chestAccMs || 0), chestStored: Math.max(0, Math.min(CHEST_MAX, s.chestStored|0)),
    gachaPity: Math.max(0, Math.min(PITY_HARD, s.gachaPity|0)), plusTicket: Math.max(0, s.plusTicket|0) }),
  s => {
    const gear = { ...s.gear };
    for (const slot of SLOTS) {
      const item = gear[slot];
      // Preserve the previous load failure for malformed slot entries.
      if (item == null || typeof item !== 'object') throw new Error('invalid gear slot');
      gear[slot] = { ...item, extra: Math.max(0, +item.extra || 0), pity: Math.max(0, Math.floor(+item.pity) || 0) };
    }
    const { speed, ...rest } = s;
    return { ...rest, gear };
  },
  s => {
    const stage = Math.max(1, s.stage || 1);
    const convert = (st, step) => Math.min(stageStepCount(st), Math.max(0, Math.ceil((step || 0) * stageStepCount(st) / 20)));
    let step = Math.max(1, convert(stage, s.step));
    if (s.step < 20) step = Math.min(step, stageStepCount(stage) - 1);
    if (s.farmBoss) step = stageMidBossStep(stage) - 1;
    if (s.pendingStage) step = stageStepCount(stage) - 1;
    const result = { ...s };
    if (Number.isInteger(s.step)) result.step = step;
    if (s.highest) {
      let highestStep = convert(s.highest.stage, s.highest.step);
      if (s.highest.step < 20) highestStep = Math.min(highestStep, stageStepCount(s.highest.stage) - 1);
      result.highest = { ...s.highest, step: highestStep };
    }
    return result;
  },
  s => {
    const old = s.strategy && typeof s.strategy === 'object' && !Array.isArray(s.strategy) ? s.strategy : {};
    const towerBest = Number.isInteger(old.towerBest) && old.towerBest >= 0 && old.towerBest <= TOWER_MAX_FLOOR ? old.towerBest : 0;
    const trials = Array.isArray(old.trials) ? [...new Set(old.trials.filter(id => GUARDIAN_TRIALS.some(t => t.id === id)))] : [];
    const b = s.stageBlessing;
    const stageBlessing = b && validBlessing(b.stage, b.id) ? {stage:b.stage, id:b.id} : null;
    return { ...s, strategy: { ...old, towerBest, trials }, stageBlessing };
  },
];

// Defaults are supplied by the caller so dynamic fields (e.g. lastSeen) retain
// the same value and new-player defaults stay owned by the game.
export function migrateSave(data, defaults) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid save');
  const ver = data.ver == null ? 0 : data.ver;
  if (!Number.isInteger(ver) || ver < 0) throw new Error('invalid save version');
  if (ver > SAVE_VER) throw new FutureSaveError();
  let save = { ...defaults, ...data, gear: { ...defaults.gear, ...(data.gear || {}) } };
  // Old players without this field skip the new-player guide, even when the
  // supplied default for a new game is 0.
  if (!Number.isInteger(data.tutorial)) save.tutorial = -1;
  for (let v = ver; v < SAVE_VER; v++) {
    if (!SAVE_MIGRATIONS[v]) throw new Error('missing save migration');
    save = { ...SAVE_MIGRATIONS[v](save), ver: v + 1 };
  }
  // Older clients could write incomplete fields even at v5. Retain the same
  // defensive repairs for every load, without changing the save version.
  for (const normalize of SAVE_MIGRATIONS.slice(0, 5)) save = normalize(save);
  save = SAVE_MIGRATIONS[6](save);
  return save;
}
