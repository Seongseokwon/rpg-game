// Save versions 0–5 predate a documented schema history. These idempotent steps
// formalize the compatibility repairs previously performed at load time; their
// numbering does not assert when an individual field was introduced.
import { SAVE_VER, SLOTS, OFFLINE_CAP_HOURS, CHEST_MAX } from './rules.js';
import { PITY_HARD } from './game-data.js';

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
  for (const normalize of SAVE_MIGRATIONS) save = normalize(save);
  return save;
}
