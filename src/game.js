'use strict';

let SAVE_KEY = 'goddess-spring-v03';
const GAME_FONT = 'Jua, "Noto Sans CJK KR", sans-serif';
const SLOT_KR = {helm:'투구', armor:'갑옷', weapon:'무기', gloves:'장갑', boots:'신발', cape:'망토'};
const GACHA_POOL = Object.keys(HEROES).filter(id => id!=='roro').map(id => {
  const h = HEROES[id];
  return { id, name:h.name, rare:h.rare, el:h.el, role:h.role };
});
// Wishing well odds (issue #10). The odds dialog is built from these, so the shown numbers match the code.
const GACHA_RATE = { 1:58, 2:30, 3:10, 4:2 };   // percent, before soft pity
const PITY_SOFT = 40;   // legend chance rises from roll 41
const PITY_STEP = 10;   // +10%p per roll past PITY_SOFT
const PITY_HARD = 50;   // roll 50 is always a legend
const DUP_SHARDS = { 1:1, 2:1, 3:2, 4:3 };
const COMPANION_IDS = GACHA_POOL.map(x => x.id);
const EL_ORDER = ['빛','불','얼음','번개'];
const TARGET_KR = { nearest:'가장 가까운 적', front:'전열', lowhp:'체력이 낮은 적', cluster:'밀집 범위', party:'아군 전체' };
// shards needed to go from current star -> next. Higher rarity needs fewer dupes.
const SHARD_NEED = {
  1: {1:5, 2:8, 3:13, 4:20, 5:30, 6:40, 7:52, 8:64, 9:80},
  2: {1:4, 2:6, 3:10, 4:16, 5:24, 6:32, 7:40, 8:50, 9:64},
  3: {1:3, 2:5, 3:8,  4:12, 5:18, 6:24, 7:32, 8:40, 9:50},
  4: {1:2, 2:3, 3:5,  4:8,  5:12, 6:18, 7:24, 8:32, 9:40},
};
const SKILL_STAR_NOTES = {
  miri:   { 3:'불꽃 탄환이 하나 더 나갑니다.', 5:'폭발 범위가 넓어집니다.', 8:'탄환이 늘고 피해가 커집니다.', 10:'큰 화염이 한 번 더 퍼집니다.' },
  tani:   { 3:'충격파가 더 멀리 나갑니다.', 5:'충격파가 전열을 넓게 덮습니다.', 8:'피해와 범위가 한 단계 더 커집니다.', 10:'지면이 한 번 더 갈라집니다.' },
  haneul: { 3:'화살이 하나 더 날아갑니다.', 5:'약한 적을 더 세게 노립니다.', 8:'화살이 갈라져 두 명을 찌릅니다.', 10:'큰 번개가 한 줄기를 더 내리칩니다.' },
};
function defaultStarNotes(h) {
  const mot = (h && h.motion) || 'melee';
  if (mot==='caster') return { 3:'탄환이 하나 더 나갑니다.', 5:'폭발 범위가 넓어집니다.', 8:'탄환이 늘고 피해가 커집니다.', 10:'큰 마법이 한 번 더 퍼집니다.' };
  if (mot==='ranged') return { 3:'투사체가 하나 더 날아갑니다.', 5:'약한 적을 더 세게 노립니다.', 8:'투사체가 갈라져 두 명을 찌릅니다.', 10:'큰 일격이 한 줄기 더 나갑니다.' };
  if (h && h.role==='방어') return { 3:'충격파가 더 멀리 나갑니다.', 5:'충격파가 전열을 넓게 덮습니다.', 8:'피해와 범위가 한 단계 더 커집니다.', 10:'지면이 한 번 더 갈라집니다.' };
  return { 3:'베기가 더 넓어집니다.', 5:'전방을 더 깊게 가릅니다.', 8:'연속 베기가 늘어납니다.', 10:'큰 일격이 한 번 더 이어집니다.' };
}
function skillStarNotes(id) {
  return SKILL_STAR_NOTES[id] || defaultStarNotes(HEROES[id]||{});
}

let starFx = null;
const RARE_KR = ['','일반','희귀','영웅','전설'];
function skinById(id) { return SKINS.find(s => s.id===id); }
function ownsSkin(id) { return !!(S.skins && S.skins[id]); }
function hasSkinSet(hero) { return hasSkinSetOf(S, hero); }
function spriteKeyFor(id) {
  const eq = S.skinEq && S.skinEq[id];
  if (eq) {
    const skin = skinById(eq);
    if (skin && skin.image) return skin.image;
  }
  return id;
}
function spriteFor(id) {
  return ART[spriteKeyFor(id)];
}
function ensureSkins() {
  if (!S.skins) S.skins = {};
  if (!S.skinEq) S.skinEq = {};
  for (const hero of Object.keys(SKIN_SET)) {
    if (S.owned[hero]) S.skins[hero+'-base'] = true;
    if (!S.owned[hero]) continue;
    if (!S.skinEq[hero] || !ownsSkin(S.skinEq[hero])) S.skinEq[hero] = hero+'-base';
  }
}
function skinBonus() { return skinBonusOf(S); }
function fmtPct(n) {
  const s = (Math.round(n*10)/10).toString();
  return (n>=0?'+':'') + s + '%';
}
function equippedSkin(hero) {
  const id = S.skinEq && S.skinEq[hero];
  return id ? skinById(id) : skinById(hero+'-base');
}

// #31: g+s falls faster from +2; great success halved. d/x unchanged; k takes the rest.
const ENHANCE = [null,
  {g:7.5,s:92.5,k:0,d:0,x:0,stone:3,gold:45},
  {g:6,s:84,k:10,d:0,x:0,stone:4,gold:130},
  {g:5,s:75,k:20,d:0,x:0,stone:5,gold:250},
  {g:5,s:67,k:28,d:0,x:0,stone:6,gold:390},
  {g:4,s:61,k:35,d:0,x:0,stone:8,gold:540},
  {g:4,s:54,k:42,d:0,x:0,stone:10,gold:720},
  {g:3,s:50,k:47,d:0,x:0,stone:12,gold:920},
  {g:3,s:45,k:52,d:0,x:0,stone:15,gold:1120},
  {g:2.5,s:40.5,k:57,d:0,x:0,stone:18,gold:1360},
  {g:2.5,s:35.5,k:62,d:0,x:0,stone:22,gold:1600},
  {g:2,s:32,k:66,d:0,x:0,stone:26,gold:1860},
  {g:2,s:29,k:69,d:0,x:0,stone:31,gold:2100},
  {g:1.5,s:26.5,k:72,d:0,x:0,stone:37,gold:2400},
  {g:1.5,s:23.5,k:75,d:0,x:0,stone:44,gold:2700},
  {g:1.5,s:20.5,k:78,d:0,x:0,stone:52,gold:3000},
  {g:1,s:18,k:81,d:0,x:0,stone:62,gold:3300},
  {g:1,s:16,k:83,d:0,x:0,stone:74,gold:3650},
  {g:1,s:14,k:85,d:0,x:0,stone:88,gold:3950},
  {g:1,s:12,k:87,d:0,x:0,stone:105,gold:4300},
  {g:1,s:11,k:88,d:0,x:0,stone:125,gold:4700},
  {g:1,s:10,k:74,d:12,x:3,stone:150,gold:5000},
  {g:1,s:9,k:68,d:16,x:6,stone:185,gold:5400},
  {g:0.5,s:8.5,k:63,d:18,x:10,stone:230,gold:5800},
  {g:0.5,s:7.5,k:57,d:22,x:13,stone:290,gold:6200},
  {g:0.5,s:6.5,k:53,d:24,x:16,stone:360,gold:6600},
];
const PITY_N = {11:5,12:5,13:5,14:5,15:5,16:7,17:7,18:7,19:7,20:7,21:8,22:8,23:10,24:10,25:12};
// Plus ticket (#31): odds x0.9 (the cut becomes fail-keep); success adds 50% of the step's stat gain, kept until the gear breaks.
const PLUS_ODDS_MUL = 0.9, PLUS_BONUS = 0.5, PLUS_PRICE = { gold: 5000, stone: 100 };
let usePlus = false; // per session on purpose: a forgotten toggle would burn tickets
function enhanceOdds(t, plus) {
  const r = ENHANCE[t];
  if (!plus) return { g:r.g, s:r.s, k:r.k, d:r.d, x:r.x };
  const g = r.g*PLUS_ODDS_MUL, sv = r.s*PLUS_ODDS_MUL;
  return { g, s:sv, k: r.k + (r.g + r.s - g - sv), d:r.d, x:r.x };
}
function rollOutcome(o, r = Math.random()*100) {
  if (r < o.g) return 'great';
  if (r < o.g+o.s) return 'success';
  if (r < o.g+o.s+o.k) return 'fail';
  if (r < o.g+o.s+o.k+o.d) return 'drop';
  return 'break';
}
function plusGain(slot, from, to) { return PLUS_BONUS * (slotStat(slot, to) - slotStat(slot, from)); }
// Per-sprite horizontal flip so the party looks right (toward monsters)
// and monsters look left (toward the party).
// roro: source art faces slightly left / toward the camera; flip so he faces right.
// miri, tani, haneul: keep the original orientation.
// slime, mushroom, kingslime: frontal. No flip.
// wolf: already faces left toward the party. No flip.
const SPRITE_FLIP = {
  roro: true,
  miri: false,
  tani: false,
  haneul: false,
  slime: false,
  mushroom: false,
  wolf: false,
  kingslime: false,
};

const ART = window.__ART || {};
const imgs = {};
function loadImages() {
  const keys = Object.keys(ART);
  return Promise.all(keys.map(k => new Promise((res) => {
    const im = new Image();
    im.onload = () => { imgs[k] = im; res(); };
    im.onerror = () => { res(); };
    im.src = ART[k];
  })));
}

// Dev wealth only when the page is opened with ?test (check-train.py does this).
const TEST_MODE = /[?&]test(=|&|$)/.test(location.search);
const TEST_WEALTH = { gold: 100000000, stone: 1000000, star: 100000, protect: 999, restore: 999, plusTicket: 999 };

function applyTestWealth(force) {
  if (!TEST_MODE) return;
  for (const k of Object.keys(TEST_WEALTH)) {
    if (force) S[k] = TEST_WEALTH[k];
    else S[k] = Math.max(S[k] || 0, TEST_WEALTH[k]);
  }
}

// Server-corrected clock (#34): cloud responses set __clockOffset; without a server (offline/local) it is the device clock.
function gameNow() { return Date.now() + (window.__clockOffset || 0); }

function defaultState() {
  const gear = {};
  for (const s of SLOTS) gear[s] = { lv: 0, broken: false, pity: 0, extra: 0, item: null };
  return {
    gold: 0, stone: 0, star: 0, protect: 0, restore: 0, plusTicket: 0,
    level: 5, exp: 0,
    stage: 1, step: 1, wave: 1,
    farmBoss: false,
    pendingStage: false,
    auto: true, tab: 'battle',
    selSlot: 'weapon',
    useProtect: true,
    job: 0, branch: null,
    ver: SAVE_VER,
    party: ['roro'],
    owned: { roro:{star:1,shards:0} },
    gachaPity: 0,
    skillLv: {},
    skins: {},
    skinEq: {},
    train: { atk:0, hp:0, crit:0, cdmg:0, aspd:0 },
    gear,
    highest: { stage: 1, step: 0 },
    clearedBoss: {},
    clearedStage: {},
    lastSeen: gameNow(),
    showNames: false,
    mail: { items: [], seeded: false },
    offlineCapHours: 8,
    pendingOffline: null,
    chestAccMs: 0,
    chestStored: 0,
    bag: [],            // dropped gear not equipped (#33); equipped items live on S.gear[slot].item
    gearSeq: 0,
    gearDropPity: 0,
    gearOpt: { autoEquip: true, autoSalvage: 0 },
    tutorial: TEST_MODE ? -1 : 0, // #59 C-4: step of the new-player guide; -1 = save from before tab unlocks, every tab open
  };
}

let S = defaultState();
let loadFailed = false;
let saveTooNew = false;
let corruptRecovered = false;
let enhFx = null;
let skillSheetOpen = false;
let skillSheetId = null;
let skillPreviewTimer = 0;
let rosterFilter = '전체';
let curAnim = { gold:null, stone:null, star:null };

let savesHalted = false;   // the account was deleted; nothing may write its save back before the reload
function save(urgent = true) {
  if (loadFailed || savesHalted) return;
  const now = gameNow();
  // Frozen while an offline reward is unclaimed; never moves backwards when the clock is rolled back.
  if (!S.pendingOffline && now >= (S.lastSeen || 0)) S.lastSeen = now;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); if (window.__cloudStage) window.__cloudStage(S, urgent); } catch (e) {}
}
// Historical formats need no destructive conversion; preserve existing player data.
const SAVE_MIGRATIONS = {
  0: data => data,
  1: data => data,
  2: data => data,
  3: data => data,
};
function migrateSave(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('invalid save');
  let ver = data.ver == null ? 0 : data.ver;
  if (!Number.isInteger(ver) || ver < 0) throw new Error('invalid save version');
  if (ver > SAVE_VER) { saveTooNew = true; throw new Error('newer save version'); }
  let migrated = { ...data };
  while (ver < SAVE_VER) {
    const migrate = SAVE_MIGRATIONS[ver];
    if (!migrate) throw new Error('missing save migration');
    migrated = migrate(migrated);
    migrated.ver = ++ver;
  }
  return migrated;
}
function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return;
    const d = migrateSave(JSON.parse(raw));
    S = Object.assign(defaultState(), d);
    S.gear = Object.assign(defaultState().gear, d.gear || {});
    if (!Number.isInteger(d.tutorial)) S.tutorial = -1; // existing players keep every tab open and skip the guide (#59 C-4)
    if (!S.owned || typeof S.owned !== 'object' || Array.isArray(S.owned) || !Array.isArray(S.party)) throw new Error('invalid companion data');
    const invalidIds = Object.keys(S.owned).some(id => !Object.hasOwn(HEROES, id)) || S.party.some(id => !Object.hasOwn(HEROES, id));
    if (invalidIds) {
      // Preserve the unmodified save before dropping IDs this build cannot use.
      const backup = SAVE_KEY + '-unknown-heroes';
      if (!localStorage.getItem(backup)) localStorage.setItem(backup, raw);
      S.owned = Object.fromEntries(Object.entries(S.owned).filter(([id]) => Object.hasOwn(HEROES, id)));
    }
    if (!S.owned.roro) S.owned.roro = {star:1, shards:0};
    S.party = ['roro', ...new Set(S.party.filter(id => id !== 'roro' && Object.hasOwn(HEROES, id) && S.owned[id]))].slice(0, 4);
    if (!S.skillLv) S.skillLv = {};
    if (!S.skins) S.skins = {};
    if (!S.skinEq) S.skinEq = {};
    if (!S.clearedStage) S.clearedStage = {};
    if (!(S.offlineCapHours > 0)) S.offlineCapHours = 8;
    if (!S.pendingOffline || typeof S.pendingOffline !== 'object') S.pendingOffline = null;
    S.chestAccMs = Math.max(0, +S.chestAccMs || 0);
    S.chestStored = Math.max(0, Math.min(CHEST_MAX, S.chestStored|0));
    S.gachaPity = Math.max(0, Math.min(PITY_HARD, S.gachaPity|0));
    S.plusTicket = Math.max(0, S.plusTicket|0);
    for (const s of SLOTS) S.gear[s].extra = Math.max(0, +S.gear[s].extra || 0); // saves before #31 start at 0
    for (const s of SLOTS) S.gear[s].pity = Math.max(0, Math.floor(+S.gear[s].pity) || 0); // a missing pity would turn g.pity++ into NaN (#59)
    ensureGear(); // saves from before #33 wear the plain starter piece on every slot
    ensureTrain();
    ensureSkins();
    for (const skin of SKINS) if (!S.owned[skin.hero]) {
      delete S.skins[skin.id];
      if (S.skinEq[skin.hero] === skin.id) delete S.skinEq[skin.hero];
    }
    delete S.speed; // the unused x2/x4 speed setting was removed (#59); older saves may still carry it
    applyTestWealth(false);
    ensureMail();
  } catch (e) {
    // Future saves are preserved untouched; corrupt saves are replaced only after backup succeeds.
    loadFailed = true;
    let raw = null;
    try { raw = localStorage.getItem(SAVE_KEY); } catch (storageError) {}
    S = defaultState();
    applyTestWealth(false);
    ensureMail();
    ensureGear();
    if (!saveTooNew && raw) {
      try {
        localStorage.setItem(SAVE_KEY + '-corrupt-' + Date.now(), raw);
        localStorage.setItem(SAVE_KEY, JSON.stringify(S));
        corruptRecovered = true;
        loadFailed = false;
      } catch (backupError) { /* Do not overwrite the original if backup failed. */ }
    }
  }
}
function resetCompanions(fromMigrate) {
  S.party = ['roro'];
  S.owned = { roro: { star:1, shards:0 } };
  S.ver = SAVE_VER;
  ensureSkins();
  applyTestWealth(false);
  if (typeof syncPartyCombat === 'function') syncPartyCombat();
  if (!fromMigrate) {
    save();
    if (typeof renderSkillBar === 'function') renderSkillBar();
    if (typeof applyArt === 'function') applyArt();
    if (typeof renderUI === 'function') renderUI();
  }
}

function fmt(n) {
  n = Math.floor(n);
  if (n >= 100000000) {
    const v = n / 100000000;
    return (Number.isInteger(v) ? v : v.toFixed(1).replace(/\.0$/,'')) + '억';
  }
  if (n >= 10000) {
    const v = n / 10000;
    return (Number.isInteger(v) ? v : v.toFixed(1).replace(/\.0$/,'')) + '만';
  }
  return n.toLocaleString('ko-KR');
}
function regionName(stage) {
  if (stage <= 20) return '샘마을 숲';
  if (stage <= 40) return '화덕 마을 광산';
  return '구름성';
}

function mixFor(stage) {
  if (stage <= 2) return { slime: 1 };
  if (stage <= 5) {
    const t = (stage - 3) / 2;
    const m = 0.30 + t * 0.15;
    return { slime: 1 - m, mushroom: m };
  }
  if (stage <= 10) return { slime: 0.5, mushroom: 0.5 };
  if (stage <= 14) return { slime: 0.35, mushroom: 0.35, wolf: 0.30 };
  if (stage <= 17) return { slime: 0.25, mushroom: 0.30, wolf: 0.45 };
  return { slime: 0.2, mushroom: 0.2, wolf: 0.2, eliteMix: 0.4 };
}
function waveCount(step, wave) {
  const tbl = step <= 3 ? [2,3,3] : step <= 9 ? [3,3,4] : step === 10 ? [3,4,0] : step <= 19 ? [3,4,4] : [4,5,0];
  let n = tbl[wave-1];
  if (step <= 3 && wave === 3) n = Math.random() < 0.5 ? 3 : 4;
  if (step >= 4 && step <= 9 && wave === 2) n = Math.random() < 0.5 ? 3 : 4;
  if (step >= 11 && step <= 19 && wave === 3) n = Math.random() < 0.5 ? 4 : 5;
  if (step === 20 && wave < 3) n = Math.random() < 0.5 ? 4 : 5;
  return n;
}
function eliteChance(step, wave) {
  if (S.stage <= 2) return 0;
  if (step <= 3) return 0.03;
  if (step <= 9) return wave === 3 ? 0.08 : 0.05;
  if (step === 10) return 0.15;
  if (step <= 19) return wave === 3 ? 0.12 : 0.08;
  return 0.20;
}
function pickType(mix) {
  const r = Math.random();
  let a = 0;
  for (const [k, v] of Object.entries(mix)) {
    if (k === 'eliteMix') continue;
    a += v;
    if (r <= a) return k;
  }
  return 'slime';
}

function gearStat(slot) { return gearStatOf(S, slot); }
function playerStats() { ensureTrain(); return playerStatsOf(S); }
function heroStarMul(id) { return heroStarMulOf(S, id); }
function heroRare(id) { return heroRareOf(id); }
function shardNeed(id) {
  const o = S.owned[id];
  if (!o || o.star>=STAR_MAX) return 0;
  const tab = SHARD_NEED[heroRare(id)] || SHARD_NEED[2];
  return tab[o.star] || 0;
}
function ultGoldNeed(id) {
  const o = S.owned[id];
  if (!o || o.star < 5 || o.star>=STAR_MAX) return 0;
  const step = o.star - 4;
  return 8000 * step * step;
}
function canStarUp(id) {
  const o = S.owned[id];
  if (!o || o.star>=STAR_MAX) return false;
  if ((o.shards||0) < shardNeed(id)) return false;
  if (o.star>=5 && S.gold < ultGoldNeed(id)) return false;
  return true;
}
function anyStarReady() {
  return COMPANION_IDS.some(id => S.owned[id] && canStarUp(id));
}
function skillRank(id) {
  const s = (S.owned[id] && S.owned[id].star) || 1;
  if (s>=10) return 4;
  if (s>=8) return 3;
  if (s>=5) return 2;
  if (s>=3) return 1;
  return 0;
}
function starRowHtml(star, cls) {
  star = Math.max(0, Math.min(STAR_MAX, star||0));
  let h = '<span class="star-row'+(cls?(' '+cls):'')+'" aria-label="'+star+'성">';
  for (let i=0;i<5;i++) {
    let k = 'off';
    if (star<=5) k = i<star ? 'yl' : 'off';
    else k = i < (star-5) ? 'rd' : 'yl';
    h += '<span class="st '+k+'">★</span>';
  }
  return h+'</span>';
}
function starMulLabel(star) {
  const mid = Math.max(0, Math.min(4, star-1));
  const ult = Math.max(0, star-5);
  const pct = STAR_ATK_HP*100*mid + STAR_ULT_ATK_HP*100*ult;
  return fmtPct(pct);
}
function updatePartyBadge() {
  const btn = document.querySelector('.navbtn[data-tab="party"]');
  if (!btn) return;
  let dot = btn.querySelector('.tab-dot');
  if (!dot) { dot = document.createElement('span'); dot.className='tab-dot'; dot.setAttribute('aria-hidden','true'); btn.appendChild(dot); }
  dot.classList.toggle('on', anyStarReady());
}
function elCount(el) { return elCountOf(S, el); }
function elAtkMul(id) { return elAtkMulOf(S, id); }
function elemBonus() { return elemBonusOf(S); }
function synergyInfo() {
  const lines = [];
  for (const el of EL_ORDER) {
    const n = elCount(el);
    if (n>=3) lines.push({ el, n, pct:20 + elemBonus()*100 });
    else if (n>=2) lines.push({ el, n, pct:10 + elemBonus()*100 });
  }
  return lines;
}
function heroCombatStats(id) { ensureTrain(); return heroCombatStatsOf(S, id); }
function combatPower() { ensureTrain(); return powerV1(S); }

/* ===== battle runtime ===== */
const ENGAGE_X = 318;
const battle = {
  phase: 'advance',
  advanceT: 0,
  bgx: 0,
  time: 0,
  party: [],
  mobs: [],
  parts: [],
  floats: [],
  loots: [],
  bossTimer: 0,
  bossActive: false,
  shake: 0,
  hitstop: 0,
  pendingAdvance: false,
};

const GROUND_TOP = 0.62;
const GROUND_BOT = 0.84;
function groundY(t) {
  if (typeof resizeCanvas === 'function') resizeCanvas();
  const { sx, yOff } = world();
  const viewH = battle.viewH || 240;
  const viewW = Math.max(1, battle.viewW || 430);
  const yCss = viewH * (GROUND_TOP + Math.max(0, Math.min(1, t)) * (GROUND_BOT - GROUND_TOP));
  const dpr = (canvas() && battle.viewW) ? (canvas().width / viewW) : 2;
  return yCss * dpr / sx - yOff;
}
function depthScale(t) {
  return 0.88 + Math.max(0, Math.min(1, t)) * 0.20;
}
function isFlying(id) {
  return !!(HEROES[id] && HEROES[id].fly);
}
function partyLayout() {
  // Slot-based shallow depth on the walkable ground band (dirt/grass, ~62–84% of the field).
  // Back row slightly higher and smaller; front row lower and larger. 로로 always front-leftish.
  // Stay on the open left lawn, not over corner bushes, trees, or the fountain.
  const backL  = { x: 88,  t: 0.18 };
  const backR  = { x: 122, t: 0.40 };
  const frontL = { x: 156, t: 0.66 };
  const frontR = { x: 200, t: 0.90 };
  const out = [{
    id:'roro', x: frontL.x, y: groundY(frontL.t), scale: depthScale(frontL.t), fly:false, groundT: frontL.t
  }];
  // Melee and defense take the open front slot; ranged and support stand in the back row.
  // Extra frontliners overflow to the back (backR first, nearer the enemy); with no frontliner,
  // a third back-liner takes the front slot. Output keeps S.party order.
  const comps = (S.party||[]).filter(id => id!=='roro');
  const front = comps.filter(isFrontliner);
  const back = comps.filter(id => !isFrontliner(id));
  const slotOf = new Map();
  if (front.length) slotOf.set(front.shift(), frontR);
  const rest = [...back, ...front];
  const backSlots = rest.length >= 2 ? [backL, backR] : [backR];
  rest.forEach((id, i) => slotOf.set(id, backSlots[i] || frontR));
  comps.forEach(id => {
    const sl = slotOf.get(id);
    out.push({
      id, x: sl.x, y: groundY(sl.t), scale: depthScale(sl.t), fly: isFlying(id), groundT: sl.t
    });
  });
  return out;
}
function isFrontliner(id) {
  const h = HEROES[id];
  return !!h && (h.motion === 'melee' || h.role === '방어');
}
function resetPartyCombat() {
  battle.party = [];
  syncPartyCombat();
}
function syncPartyCombat(joinId) {
  const keep = new Map((battle.party||[]).map(p => [p.id, p]));
  battle.party = partyLayout().filter(p => S.party.includes(p.id)).map(slot => {
    const st = heroCombatStats(slot.id);
    const old = keep.get(slot.id);
    if (old) {
      const ratio = old.maxhp ? Math.max(0, old.hp/old.maxhp) : 1;
      old.x = slot.x; old.y = slot.y;
      old.maxhp = st.hp;
      old.hp = old.down>0 ? 0 : Math.max(1, Math.min(st.hp, Math.round(st.hp * ratio)));
      return old;
    }
    return {
      ...slot, hp: st.hp, maxhp: st.hp,
      atkCd: 0.15+Math.random()*(atkPeriodOf(slot.id))*0.5,
      skillCd: 0.6 + Math.random()*0.8, down: 0, recoil: 0,
      bob: Math.random()*6, target: null, mot: null,
      joinT: joinId===slot.id ? 0.85 : 0,
    };
  });
}

function spawnWave() {
  if (battle.dungeon) { spawnDungeonBoss(); return; }
  const stage = S.stage, step = S.step, wave = S.wave;
  const mix = mixFor(stage);
  const isBossWave = (step === 10 || step === 20) && wave === 3;
  const mobs = [];
  if (isBossWave) {
    const kind = bossKindAt(stage, step);
    const type = bossTypeAt(stage, step);
    const name = kind === 'king' ? '왕슬라임' : (kind === 'mini' ? '중간 보스' : '스테이지 보스');
    const hp = bossHpAt(stage, step);
    mobs.push(makeMob({
      type: type === 'kingslime' ? 'kingslime' : type, elite: false, boss: true, kind, name,
      hp, maxhp: hp, homeX: 338, y: groundY(0.58), scale: depthScale(0.58), groundT: 0.58, atkCd: 1.2, speed: 110,
    }));
    const adds = 1 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < adds; i++) {
      const typ = pickType(mix);
      const eh = mobHp(typ, false, 'normal', stage, step) * 0.7;
      const t = 0.22 + i * 0.40;
      mobs.push(makeMob({ type:typ, elite:false, boss:false, name:'', hp:eh, maxhp:eh,
        homeX: ENGAGE_X + 8 + i*30, y: groundY(t), scale: depthScale(t), groundT: t, atkCd: 1+Math.random(), speed: 150 }));
    }
    battle.bossTimer = BOSS_TIME_LIMIT;
    battle.bossActive = true;
    battle.bossTicking = false;
  } else {
    const n = waveCount(step, wave);
    const elP = eliteChance(step, wave);
    for (let i = 0; i < n; i++) {
      let type = pickType(mix);
      let elite = Math.random() < elP || (mix.eliteMix && Math.random() < mix.eliteMix);
      if (stage <= 2) elite = false;
      const hp = mobHp(type, elite, 'normal', stage, step);
      const col = i % 3;
      const t = n<=1 ? 0.55 : (0.14 + i * (0.72 / Math.max(1, n-1)));
      mobs.push(makeMob({
        type, elite, boss:false, name: elite ? '엘리트' : '',
        hp, maxhp: hp,
        homeX: ENGAGE_X + col*30 + Math.random()*6,
        y: groundY(t), scale: depthScale(t), groundT: t,
        atkCd: 0.8+Math.random(), speed: 150,
      }));
    }
    battle.bossActive = false;
    battle.bossTicking = false;
  }
  battle.mobs = mobs;
  battle.phase = 'fight';
}

let _mobSeq = 1;

function makeMob(o) {
  const startX = 470 + Math.random()*40;
  return {
    bob: Math.random()*6, hit: 0, dead: 0, arrived: false,
    ...o,
    _id: _mobSeq++,
    x: startX,
    homeX: o.homeX,
    speed: o.speed || 150,
  };
}

function dmgToMob(base, isSkill, isCrit, hid) {
  const st = hid ? heroCombatStats(hid) : playerStats();
  let d = base * (isSkill ? (1.35 + st.sk) : 1);
  if (isCrit) d *= (st.cdmg || 1.8);
  return Math.max(1, Math.floor(d * (0.9 + Math.random()*0.2)));
}

function hitMob(m, dmg, crit, color) {
  m.hp -= dmg;
  m.hit = 0.18;
  m.kb = (m.kb||0) + (crit ? 14 : 8);
  m.squash = 1;
  addFloat(m.x, m.y - 28, dmg, crit);
  battle.hitstop = Math.max(battle.hitstop||0, crit ? 0.06 : 0.03);
  if (crit) battle.shake = Math.max(battle.shake, 0.2);
  if (m.hp <= 0) {
    m.hp = 0;
    m.dead = 0.01;
    onKill(m);
  }
}

function onKill(m) {
  missionAdd('kill', 1);
  const g = 8 * S.stage;
  S.gold += g;
  spawnLoot(m.x, m.y, 'gold', g);
  if (Math.random() < 0.08) {
    S.stone += 1;
    spawnLoot(m.x + 10, m.y - 8, 'stone', 1);
  }
  if (!battle.dungeon) {   // dungeon bosses do not drop gear (#33)
    const kind = m.boss ? m.kind : (m.elite ? 'elite' : 'normal');
    const drop = rollKillDrop(kind, S.stage, kind === 'king' && !(S.clearedStage && S.clearedStage[S.stage]));
    if (drop) onGearDrop(drop, m.x, m.y);
  }
}

function addFloat(x, y, n, crit) {
  battle.floats.push({ x, y, n, crit, t: 0, vy: -28 });
}
function spawnLoot(x, y, typ, amt, item) {
  // Gear stands in a grade-coloured light pillar before it flies to the enhance tab.
  battle.loots.push({ x, y, typ, amt, item, t: 0, delay: Math.random()*0.15, hold: typ === 'gear' ? 1.2 : 0 });
}
function addPart(p) { battle.parts.push(p); }

const SKILL_LV_MAX = 10;
const SKILL_LV_BONUS = 0.10; // +10% skill damage per level above 1; tune with balance pass
// Skills that are cast in battle, keyed by skillList id -> hero id.
const SKILL_HERO = { 'roro-sig':'roro', 'miri-rain':'miri', 'tani-hammer':'tani', 'haneul-spear':'haneul' };
function heroOfSkill(sid) {
  if (SKILL_HERO[sid]) return SKILL_HERO[sid];
  const h = sid.endsWith('-sig') && sid.slice(0, -4);
  return h && HEROES[h] && !Object.values(SKILL_HERO).includes(h) ? h : null;
}
function skillIdOf(hid) {
  return Object.keys(SKILL_HERO).find(k => SKILL_HERO[k]===hid) || hid+'-sig';
}
function skillDef(id) {
  const d = baseSkillDef(id);
  d.mul *= 1 + SKILL_LV_BONUS * ((S.skillLv[skillIdOf(id)] || 1) - 1);
  if (S.branch==='light') d.cd *= 0.85;
  return d;
}
function baseSkillDef(id) {
  const r = skillRank(id);
  const h = HEROES[id] || {};
  const mot = h.motion || motionRoleOf(id);
  const name = h.skill || '특기';
  const cd = h.cd || 6;
  if (id==='roro') return { name:'빛의 베기', cd:3.2, mul:1.9, aoe:true, hits:1, splash:0, typ:'slashwave' };
  if (id==='miri') return { name:'불꽃 비', cd:6.5, mul:1.5+0.2*r, aoe:true, hits:1+r, splash:38+10*r, typ:'mbolt' };
  if (id==='tani') return { name:'불꽃 망치', cd:5.5, mul:2.3+0.25*r, aoe:r>=2, hits: r>=4?2:1, splash:0, wave:280+30*r, typ:'shock' };
  if (id==='haneul') return { name:'번개 창', cd:8.1, mul:2.8+0.25*r, aoe:true, hits:1+Math.floor((r+1)/2), splash:0, typ:'arrow' };
  if (mot==='caster') return { name, cd, mul:1.5+0.2*r, aoe:true, hits:1+r, splash:38+10*r, typ:'mbolt' };
  if (mot==='ranged') return { name, cd, mul:2.4+0.25*r, aoe:true, hits:1+Math.floor((r+1)/2), splash:0, typ:'arrow' };
  if (h.role==='방어') return { name, cd, mul:2.2+0.25*r, aoe:r>=2, hits:r>=4?2:1, typ:'shock', wave:280+30*r };
  return { name, cd, mul:1.9+0.2*r, aoe:true, hits:1, typ:'slashwave' };
}

function punchRecoil(p) { p.recoil = 0.18; }

const TRAIN_MILE = [50,100,150,200,250,300];
const TRAIN_TRACK = [50,100,200,400,600];
let trainMult = 1;
let trainHold = null;
let trainHeld = false;
let trainPress = null;

function ensureTrain() {
  if (!S.train || typeof S.train !== 'object' || Array.isArray(S.train))
    S.train = { atk:0, hp:0, crit:0, cdmg:0, aspd:0 };
  for (const k of TRAIN_KEYS) {
    const v = S.train[k];
    if (typeof v !== 'number' || !isFinite(v) || v < 0) S.train[k] = 0;
    else S.train[k] = Math.floor(v);
  }
}
function trainRaw(key) { return trainRawOf(S, key); }
function trainMilestonePct(key) { return trainMilestonePctOf(S, key); }
function trainTotalLevel() {
  ensureTrain();
  return TRAIN_KEYS.reduce((s,k)=>s+(S.train[k]||0),0);
}
function trainTrackPct() { ensureTrain(); return trainTrackPctOf(S); }
function trainBonus() { ensureTrain(); return trainBonusOf(S); }

function balanceDebugInfo() {
  const stage = S.stage, step = S.step;
  const st = playerStats();
  const roro = heroCombatStats('roro');
  const hpN = mobHp('slime', false, 'normal', stage, step);
  const hpMini = mobHp('slime', false, 'mini', stage, 10);
  const hpStage = mobHp('slime', false, 'stage', stage, 20);
  const hpKing = mobHp('slime', false, 'king', stage, 20);
  const atkN = mobAtkValue(false, false, 'normal', stage, step);
  return {
    stage, step,
    growth: mobGrowth(stage),
    scale: mobScale(stage, step),
    wall: (stage>=41?MOB_WALL_21*MOB_WALL_41: stage>=21?MOB_WALL_21:1),
    mobHp: hpN, mobAtk: atkN,
    miniHp: hpMini, stageHp: hpStage, regionHp: hpKing,
    gearAtk: st.gearAtk, trainAtk: st.trainAtk, roroAtk: roro.atk,
    train: { ...S.train },
    power: combatPower(),
  };
}
function renderBalanceDebug() {
  const el = document.getElementById('balance-debug');
  if (!el) return;
  const i = balanceDebugInfo();
  el.innerHTML = '<div class="set-title">몬스터 스케일링</div>'+
    '<p>스테이지 '+i.stage+'-'+i.step+' · 성장 ×'+i.growth.toFixed(2)+' · 장벽 ×'+i.wall.toFixed(2)+'</p>'+
    '<p>일반 HP '+fmt(i.mobHp)+' · 공격 '+fmt(i.mobAtk)+'</p>'+
    '<p>중간 보스 HP '+fmt(i.miniHp)+' · 스테이지 보스 '+fmt(i.stageHp)+' · 지역 보스 '+fmt(i.regionHp)+'</p>'+
    '<p>로로 장비 공격 '+fmt(i.gearAtk)+' + 훈련 '+fmt(i.trainAtk)+' = '+fmt(i.roroAtk)+' · 전투력 '+fmt(i.power)+'</p>';
}

function fmtTrainVal(key, v) {
  const d = TRAIN_DEFS[key];
  if (d.kind==='pct') return (Math.round(v*10)/10) + '%';
  return fmt(Math.round(v));
}
function trainBuyCount(key) {
  const lv = S.train[key]||0;
  const cap = trainCapLevel(key);
  const left = Math.max(0, cap - lv);
  if (trainMult === 'max' || trainMult === 0) {
    let n=0, cost=0;
    while (n<left && n<500) {
      const c = trainCost(key, lv+n);
      if (cost+c > S.gold) break;
      cost += c; n++;
    }
    return { n, cost };
  }
  const want = Math.min(left, +trainMult || 1);
  let cost=0, n=0;
  for (let i=0;i<want;i++) {
    const c = trainCost(key, lv+i);
    if (cost+c > S.gold) break;
    cost += c; n++;
  }
  return { n, cost };
}
function buyTrain(key) {
  ensureTrain();
  const d = TRAIN_DEFS[key];
  const before = combatPower();
  const beforeV = trainRaw(key);
  const { n, cost } = trainBuyCount(key);
  if (!n) {
    if ((S.train[key]||0) >= trainCapLevel(key)) toast('이미 최대 단계입니다');
    else toast('골드가 부족합니다');
    return false;
  }
  const crossed = [];
  const tBefore = trainTotalLevel();
  S.gold -= cost;
  missionAdd('train', n);
  for (let i=0;i<n;i++) {
    const lv = ++S.train[key];
    if (TRAIN_MILE.includes(lv)) crossed.push(d.name+' '+lv+'단계 달성');
  }
  const tAfter = trainTotalLevel();
  for (const mk of TRAIN_TRACK) if (tBefore < mk && tAfter >= mk) crossed.push('훈련 합계 '+mk+'단계 보상');
  syncPartyCombat();
  save();
  const after = combatPower();
  showPowerPop(d.name, beforeV, trainRaw(key), before, after, n);
  if (crossed.length) toast(crossed[0] + (crossed.length>1 ? ' 외 '+ (crossed.length-1)+'개' : ''));
  if (Array.isArray(window.__trainLog)) window.__trainLog.push({ key, n, cost, gold: S.gold, lv: S.train[key] });
  renderUI();
  return true;
}
function showPowerPop(statName, v0, v1, p0, p1, n) {
  const el = document.getElementById('power-pop');
  if (!el) return;
  const dv = v1-v0, dp = p1-p0;
  el.innerHTML = '<div class="delta">'+statName+' +'+fmtTrainValFromDelta(statName, dv)+'</div>'+
    '<div class="sub">전투력 '+fmt(p0)+' → '+fmt(p1)+(dp?'  (+'+fmt(dp)+')':'')+'</div>';
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}
function fmtTrainValFromDelta(name, dv) {
  if (name.indexOf('확률')>=0 || name.indexOf('피해')>=0 || name.indexOf('속도')>=0)
    return (Math.round(dv*10)/10)+'%';
  return fmt(Math.round(dv));
}

function easeOutCubic(k){ k=Math.max(0,Math.min(1,k)); return 1-Math.pow(1-k,3); }
function easeInCubic(k){ k=Math.max(0,Math.min(1,k)); return k*k*k; }
function easeOutBack(k){ k=Math.max(0,Math.min(1,k)); const c=1.70158; const x=k-1; return 1+x*x*((c+1)*x+c); }
function easeInOutSine(k){ k=Math.max(0,Math.min(1,k)); return 0.5-0.5*Math.cos(Math.PI*k); }

function motionRoleOf(id) {
  const h = HEROES[id];
  if (h && h.motion) return h.motion;
  if (id==='roro' || id==='tani') return 'melee';
  if (id==='miri') return 'caster';
  if (id==='haneul') return 'ranged';
  if (!h) return 'melee';
  if (h.role==='지원') return 'caster';
  if (h.el==='번개' || h.el==='바람' || h.el==='얼음') return 'ranged';
  return 'melee';
}
function elemColor(id) {
  const el = (HEROES[id]&&HEROES[id].el) || '';
  if (el==='불') return ['255,120,40','255,200,80'];
  if (el==='번개') return ['120,200,255','230,245,255'];
  if (el==='빛') return ['255,220,100','255,245,200'];
  if (el==='얼음') return ['140,210,255','230,250,255'];
  return ['200,200,200','255,255,255'];
}
const MOT_ANT = 0.14, MOT_REL = 0.08, MOT_REC = 0.18;

function startAttackMotion(p, kind) {
  p.mot = { kind, role: motionRoleOf(p.id), t: 0, fired: false };
}
function tickHeroMotion(p, dt) {
  if (p.joinT > 0) p.joinT = Math.max(0, p.joinT - dt);
  if (!p.mot) return;
  p.mot.t += dt;
  if (!p.mot.fired && p.mot.t >= MOT_ANT) {
    p.mot.fired = true;
    if (p.mot.kind==='skill') fireSkill(p);
    else fireBasic(p);
    spawnAttackTrail(p);
  }
  if (p.mot.t >= MOT_ANT+MOT_REL+MOT_REC) p.mot = null;
}
function spawnAttackTrail(p) {
  const [a,b] = elemColor(p.id);
  const role = motionRoleOf(p.id);
  for (let i=0;i<6;i++) {
    addPart({ typ:'trail', x:p.x+10, y:p.y-6, vx: 40+Math.random()*80, vy:(Math.random()-.5)*40,
      t:0, life:0.28+Math.random()*0.12, col: i%2?a:b });
  }
  if (role==='melee') addPart({ typ:'swing', x:p.x+18, y:p.y, t:0, life:0.22, col:a, owner:p.id });
  if (role==='caster') addPart({ typ:'castglow', x:p.x, y:p.y-8, t:0, life:0.3, col:a });
}
function heroPose(p) {
  const pose = { sx:1, sy:1, rot:0, ox:0, oy:0, shadow:1, flash:false, glow:0, swing:0, draw:0, scale: p.scale||1, hover:0 };
  const ph = battle.time * 2.05 + (p.bob||0);
  const walk = battle.phase === 'advance';
  if (p.fly) {
    pose.hover = 16 + Math.sin(ph) * 3;
    pose.shadow = 0.72 + Math.sin(ph) * 0.06;
  }
  if (p.joinT > 0) {
    const k = 1 - p.joinT/0.85;
    const e = easeOutBack(k);
    pose.sy = 0.2 + 0.8*e; pose.sx = 0.4 + 0.6*e;
    pose.oy = (1-e)*-40; pose.glow = 1-k;
  }
  const role = (p.mot && p.mot.role) || motionRoleOf(p.id);
  const ranged = role==='ranged';
  const rotCap = ranged ? 0.07 : 0.20; // ranged lean capped at ~4°
  if (p.mot) {
    const t = p.mot.t;
    if (t < MOT_ANT) {
      const k = easeInCubic(t/MOT_ANT);
      pose.ox = -7*k; pose.oy = 2*k;
      pose.sx = 1+0.12*k; pose.sy = 1-0.14*k;
      pose.rot = Math.max(-rotCap, -0.18*k);
      pose.draw = k; pose.glow = p.mot.role==='caster' ? k : 0;
    } else if (t < MOT_ANT+MOT_REL) {
      const k = easeOutBack((t-MOT_ANT)/MOT_REL);
      pose.ox = -7 + 16*k; pose.oy = 2-4*k;
      pose.sx = 1.12-0.28*k; pose.sy = 0.86+0.28*k;
      pose.rot = Math.max(-rotCap, Math.min(rotCap, -0.18 + 0.42*k));
      pose.swing = k; pose.flash = k>0.2 && k<0.85;
      pose.glow = p.mot.role==='caster' ? 1-k : 0;
    } else {
      const k = easeOutCubic((t-MOT_ANT-MOT_REL)/MOT_REC);
      pose.ox = 9*(1-k); pose.oy = 0;
      pose.sx = 1; pose.sy = 1; pose.rot = Math.min(rotCap, 0.24*(1-k));
    }
  } else if (walk && p.down<=0) {
    const step = battle.time * 3.15 * Math.PI + (p.bob||0);
    const bob = Math.sin(step);
    pose.oy = -Math.abs(bob)*2.6;
    pose.rot = ranged ? bob*0.07 : (0.08 + bob*0.06);
    pose.sx = 1 - bob*0.03; pose.sy = 1 + bob*0.04;
    pose.ox = 1.4;
    pose.shadow = 1 + bob*0.18;
  } else if (p.down<=0) {
    const breath = Math.sin(ph);
    pose.sy = 1 + breath*0.035; pose.sx = 1 - breath*0.028;
    pose.rot = 0; // idle stands upright
    pose.oy = breath*1.15;
    pose.shadow = 1 - breath*0.08;
  } else {
    pose.sy = 0.92; pose.rot = 0.15; pose.oy = 4;
  }
  return pose;
}
function mobPose(m) {
  const pose = { sx:1, sy:1, rot:0, ox:0, oy:0, shadow:1, flash: m.hit>0 };
  if (m.kb) pose.ox = m.kb;
  if (m.squash) { pose.sx = 1+0.18*m.squash; pose.sy = 1-0.22*m.squash; }
  if (m.mot && !m.mot.fired) {
    const k = easeInCubic(Math.min(1, m.mot.t/0.22));
    pose.ox += -8*k; pose.sx += 0.1*k; pose.sy -= 0.1*k; pose.rot = 0.2*k;
  } else if (m.mot && m.mot.fired) {
    const k = easeOutBack(Math.min(1, (m.mot.t-0.22)/0.16));
    pose.ox += -8+18*k; pose.rot = 0.2-0.45*k;
  } else if (!m.arrived) {
    const step = battle.time * 3.4 * Math.PI + (m.bob||0);
    const bob = Math.sin(step);
    pose.oy = -Math.abs(bob)*3;
    pose.rot = -0.10 + bob*0.10;
    pose.shadow = 1+bob*0.16;
  } else {
    const w = Math.sin(battle.time*1.8 + (m.bob||0));
    pose.sy = 1 + w*0.04; pose.sx = 1 - w*0.03;
    pose.rot = w*0.05; pose.oy = w*1.2;
    pose.shadow = 1-w*0.08;
  }
  return pose;
}

function maybeWalkDust(dt) {
  if (battle.phase !== 'advance' && !battle.mobs.some(m => m.hp>0 && !m.arrived)) return;
  battle._dustT = (battle._dustT||0) + dt;
  if (battle._dustT < 0.16) return;
  battle._dustT = 0;
  const walkers = battle.phase==='advance' ? battle.party.filter(p=>p.down<=0)
    : battle.mobs.filter(m=>m.hp>0 && !m.arrived);
  for (const u of walkers) {
    addPart({ typ:'dust', x:u.x + (u.id? -6: 8), y:u.y, t:0, life:0.35, vx:(Math.random()-.3)*12, vy:-6 });
  }
}

const ATK_PERIOD = { roro: 1.0, haneul: 0.7, miri: 1.4, tani: 1.8 };
const ATK_RANGE  = { roro: 365, haneul: 430, miri: 400, tani: 350 };
function atkPeriodOf(id) { return (HEROES[id] && HEROES[id].period) || ATK_PERIOD[id] || 1; }
function atkRangeOf(id) { return (HEROES[id] && HEROES[id].range) || ATK_RANGE[id] || 360; }

function atkPeriod(p) {
  const st = playerStats();
  const base = atkPeriodOf(p.id);
  const jitter = 0.92 + Math.random() * 0.16;
  return Math.max(0.28, base * (1 - st.aspd) * jitter);
}
function mobsInRange(p) {
  const reach = atkRangeOf(p.id);
  return battle.mobs.filter(m => m.hp > 0 && m.x <= reach && m.x >= p.x + 24);
}
function densestCluster(mobs) {
  let best = mobs[0], bestN = -1;
  for (const m of mobs) {
    let n = 0;
    for (const o of mobs) {
      const dx = m.x - o.x, dy = m.y - o.y;
      if (dx*dx + dy*dy < 58*58) n++;
    }
    if (n > bestN || (n === bestN && m.x < best.x)) { best = m; bestN = n; }
  }
  return best;
}
function pickTarget(p) {
  const mobs = mobsInRange(p);
  if (!mobs.length) return null;
  const rule = (HEROES[p.id] && HEROES[p.id].target) || 'front';
  if (rule === 'lowhp') return mobs.reduce((a,b) => (a.hp/a.maxhp) < (b.hp/b.maxhp) ? a : (a.hp===b.hp && a.x<b.x ? a : b));
  if (rule === 'cluster') return densestCluster(mobs);
  return mobs.reduce((a,b) => a.x <= b.x ? a : b);
}

function launchAimed(typ, from, to, dmg, crit, life, extra) {
  addPart(Object.assign({
    typ, x0: from.x + 18, y0: from.y - 36, x1: to.x, y1: to.y - 18,
    t: 0, life: life || 0.32, dmg, crit, target: to, hitDone: false,
    owner: from.id,
  }, extra || {}));
}

function launchWave(typ, from, y, vx, life, shots) {
  // mobsInRange() targets up to atkRangeOf(); the wave must fly at least that far or back-row attacks whiff.
  life = Math.max(life, (atkRangeOf(from.id) - from.x - 22) / vx);
  addPart({
    typ, x: from.x + 22, y, vx, t: 0, life, shots: shots || [],
    hitIds: {}, lastX: from.x + 22,
  });
}

function applyShot(shot) {
  if (shot.hitDone) return;
  const m = shot.target;
  if (m && m.hp > 0) {
    hitMob(m, shot.dmg, shot.crit);
    if (shot.splash) {
      for (const o of battle.mobs) {
        if (o.hp <= 0 || o === m) continue;
        const dx = o.x - m.x, dy = o.y - m.y;
        if (dx*dx + dy*dy <= shot.splash * shot.splash) {
          hitMob(o, Math.max(1, Math.floor(shot.dmg * 0.45)), false);
        }
      }
    }
  }
  shot.hitDone = true;
}

function applyWaveHits(wave, prevX, curX) {
  for (const m of battle.mobs) {
    if (m.hp <= 0 || wave.hitIds[m._id]) continue;
    const crossed = (prevX <= m.x && curX >= m.x - 8) || (curX > m.x - 20 && curX < m.x + 24);
    if (!crossed) continue;
    if (wave.typ === 'shock' && Math.abs(m.y - wave.y) > 70 && wave.shots.length === 0) {
      // ground wave still hits, slightly weaker if far in y — keep full for readability
    }
    const shot = wave.shots.find(s => s.target === m) || wave.shots[0];
    if (shot) { hitMob(m, shot.dmg, shot.crit); }
    else { hitMob(m, 1, false); }
    wave.hitIds[m._id] = true;
  }
}


function readyMobs() {
  return battle.mobs.filter(m => m.hp > 0 && m.x < 450);
}

function castSkill(hid) {
  const caster = battle.party.find(p => p.id===hid && p.down<=0);
  if (!caster || caster.mot) return false;
  if (!pickTarget(caster)) return false;
  startAttackMotion(caster, 'skill');
  return true;
}
function fireSkill(caster) {
  const hid = caster.id;
  const st = heroCombatStats(hid);
  const def = skillDef(hid);
  const main = pickTarget(caster);
  if (!main) return false;
  const inR = mobsInRange(caster);
  const targets = def.aoe ? (hid==='miri' ? inR.filter(m => {
    const dx = m.x - main.x, dy = m.y - main.y;
    return dx*dx + dy*dy < 70*70;
  }) : inR) : [main];
  const shots = targets.map(m => {
    const crit = Math.random() < st.crit;
    return { target: m, dmg: dmgToMob(st.atk * def.mul, true, crit, hid), crit };
  });
  if (hid==='roro') {
    launchWave('slashwave', caster, caster.y, 280, 0.7, shots);
    addPart({ typ:'arc', x: caster.x+30, y: caster.y, t:0, life:0.35 });
  } else if (hid==='tani' || def.typ==='shock') {
    const times = def.hits || 1;
    for (let i=0;i<times;i++) launchWave('shock', caster, caster.y, def.wave||300, 0.75+0.08*i, shots);
  } else if (hid==='miri' || def.typ==='mbolt') {
    const hits = def.hits || 1;
    for (let i=0;i<hits;i++) {
      for (const s of shots) {
        launchAimed('mbolt', caster, s.target, s.dmg, s.crit, 0.42 + i*0.08 + Math.random()*0.06, { splash: def.splash||42 });
      }
    }
  } else if (def.typ==='slashwave') {
    launchWave('slashwave', caster, caster.y - 8, 260, 0.55, shots);
  } else {
    const hits = def.hits || 1;
    const pool = shots.length ? shots : [{target:main, dmg:shots[0]&&shots[0].dmg, crit:false}];
    for (let i=0;i<hits;i++) {
      const s = pool[i % pool.length];
      launchAimed(def.typ||'arrow', caster, s.target||main, s.dmg, s.crit, 0.36 + i*0.08);
    }
  }
  battle.shake = Math.max(battle.shake, 0.22);
  battle.hitstop = Math.max(battle.hitstop||0, 0.06);
  return true;
}

function basicAttack(p) {
  if (p.mot) return false;
  if (!pickTarget(p)) return false;
  startAttackMotion(p, 'basic');
  return true;
}
function fireBasic(p) {
  const st = heroCombatStats(p.id);
  const m = pickTarget(p);
  if (!m) return false;
  p.target = m;
  const crit = Math.random() < st.crit;
  const dmg = dmgToMob(st.atk * (p.id==='tani'?0.85:1), false, crit, p.id);
  const typ = (skillDef(p.id).typ) || 'arrow';
  if (p.id==='roro' || typ==='slashwave') launchWave('slashwave', p, p.y - 8, 260, 0.55, [{target:m, dmg, crit}]);
  else if (p.id==='tani' || typ==='shock') launchWave('shock', p, p.y, 280, 0.55, [{target:m, dmg, crit}]);
  else if (p.id==='miri' || typ==='mbolt') launchAimed('mbolt', p, m, dmg, crit, 0.45, { splash: 38 });
  else launchAimed(typ, p, m, dmg, crit, 0.38);
  if (crit) battle.shake = Math.max(battle.shake, 0.16);
  return true;
}

function stepClearReward() {
  missionAdd('step', 1);
  S.gold += 30 * S.stage;
  const baseStone = 1 + Math.floor((S.stage-1)/10);
  S.stone += baseStone;
  addExp(stepClearExp(S.stage));
}
function addExp(n) {
  S.exp += n;
  while (S.exp >= expToNext(S.level)) { S.exp -= expToNext(S.level); S.level++; }
}

function bossClearReward() {
  const isChapter = S.step === 20 && isRegionBossStage(S.stage);
  const isMini = S.step === 10;
  if (isChapter) {
    S.gold += 5000; S.stone += 80; S.star += 40;
  } else if (S.step === 20) {
    S.gold += 800; S.stone += 10; S.star += 8;
  } else if (isMini) {
    S.gold += 400; S.stone += 6; S.star += 5;
  }
}
function stageFirstClearReward(stage) {
  if (!S.clearedStage) S.clearedStage = {};
  if (S.clearedStage[stage]) return;
  S.clearedStage[stage] = true;
  // Documented first-clear bonus so 1,200-step totals stay consistent.
  S.gold += 80 * stage;
  S.star += 5;
}

function markHighest() {
  if (S.stage > S.highest.stage || (S.stage===S.highest.stage && S.step > S.highest.step)) {
    S.highest = { stage:S.stage, step:S.step };
  }
}

function advanceStep() {
  stepClearReward();
  const wasBoss = S.step===10 || S.step===20;
  if (wasBoss) bossClearReward();
  if (S.step === 20) {
    S.pendingStage = false;
    S.farmBoss = false;
    stageFirstClearReward(S.stage);
    if (S.stage < STAGE_OPEN) {
      S.stage++; S.step = 1; S.wave = 1;
    } else {
      S.step = 19; S.wave = 1; S.pendingStage = true;
      toast('열린 스테이지를 모두 클리어했습니다!');
    }
  } else if (S.step === 19) {
    S.pendingStage = true;
    S.farmBoss = false;
    S.wave = 1;
    markHighest();
    save(false);
    beginAdvance(0.75);
    battle.bossActive = false;
    return;
  } else {
    S.step++; S.wave = 1; S.farmBoss = false; S.pendingStage = false;
  }
  markHighest();
  save(wasBoss);
  beginAdvance(0.75);
  battle.bossActive = false;
}

function failBoss() {
  toast(S.step===10 ? '중간 보스에 실패했습니다' : '스테이지 보스에 실패했습니다');
  if (S.step === 20) {
    S.pendingStage = true;
    S.farmBoss = false;
    S.step = 19;
  } else {
    S.farmBoss = true;
    S.pendingStage = false;
    S.step = 9;
  }
  S.wave = 1;
  battle.bossActive = false;
  beginAdvance(0.5);
  save();
  renderUI();
}

function tryBoss() {
  if (!S.farmBoss || battle.dungeon) return;
  S.farmBoss = false;
  S.step = 10;
  S.wave = 1;
  beginAdvance(0.35);
  battle.bossActive = false;
  renderUI();
}

function tryStage() {
  if (!S.pendingStage || battle.dungeon) return;
  S.pendingStage = false;
  S.farmBoss = false;
  S.step = 20;
  S.wave = 1;
  beginAdvance(0.35);
  battle.bossActive = false;
  renderUI();
}

function wipeOrTimer() {
  if (battle.dungeon) { finishDungeon(false); return; }
  if (battle.bossActive) failBoss();
  else {
    // restart wave 1 of same step
    S.wave = 1;
    resetPartyCombat();
    beginAdvance(0.6);
  }
}

function beginAdvance(sec) {
  battle.phase = 'advance';
  battle.advanceT = sec;
  battle.mobs = [];
  battle.bossActive = battle.bossActive && false;
}

function updateBattle(dt) {
  const raw = dt;
  if (battle.shake > 0) battle.shake -= raw;
  if (battle.hitstop > 0) {
    battle.hitstop -= raw;
    maybeWalkDust(0);
    return;
  }
  const spd = 1; // Speed controls are reserved for a future entitlement.
  dt *= spd;
  battle.time += dt;
  maybeWalkDust(dt);

  if (battle.phase === 'advance') {
    battle.bgx += 120 * dt;
    battle.advanceT -= dt;
    if (battle.advanceT <= 0) spawnWave();
  } else {
    battle.bgx += 3 * dt;
    // monsters walk in from the right to the engagement line
    // Back-row homes (up to ~384) lie past melee reach (350-365); a monster no living hero can reach keeps walking,
    // or a short-range party (Roro alone) waits forever on the last back-row monster.
    const reach = Math.max(0, ...battle.party.filter(p => p.down <= 0).map(p => atkRangeOf(p.id)));
    for (const m of battle.mobs) {
      if (m.hp<=0) continue;
      if (!m._id) m._id = _mobSeq++;
      const stop = reach ? Math.min(m.homeX, reach - 4) : m.homeX;
      if (m.arrived && m.x > stop) m.arrived = false;
      if (!m.arrived) {
        m.x -= (m.speed || 150) * dt;
        if (m.x <= stop) { m.x = stop; m.arrived = true; }
      }
    }
    // skills / attacks from fixed slots, staggered cadence
    for (const p of battle.party) {
      if (p.down > 0) {
        p.down -= dt;
        if (p.down <= 0) p.hp = p.maxhp * 0.3;
        p.target = null;
        continue;
      }
      if (p.recoil > 0) p.recoil -= dt;
      tickHeroMotion(p, dt);
      p.target = pickTarget(p);
      p.atkCd -= dt;
      p.skillCd -= dt;
      if (p.atkCd <= 0 && !p.mot) {
        if (p.target && basicAttack(p)) p.atkCd = atkPeriod(p);
        else p.atkCd = 0.12;
      }
      if (p.skillCd <= 0 && !p.mot && (S.auto || p.queued)) {
        if (castSkill(p.id)) {
          p.skillCd = skillDef(p.id).cd;
          p.queued = false;
        } else {
          p.skillCd = 0.12;
        }
      }
    }
    // mob attacks only after they stop at the line
    const aliveP = battle.party.filter(p=>p.down<=0);
    for (const m of battle.mobs) {
      if (m.hp<=0) { if (m.dead>=0) m.dead += dt; continue; }
      if (m.hit>0) m.hit -= dt;
      if (m.kb) m.kb = Math.max(0, m.kb - 40*dt);
      if (m.squash) m.squash = Math.max(0, m.squash - 5*dt);
      if (m.mot) {
        m.mot.t += dt;
        if (!m.mot.fired && m.mot.t >= 0.22) {
          m.mot.fired = true;
          const tgt = m.mot.tgt && m.mot.tgt.down<=0 ? m.mot.tgt : (aliveP[0]||null);
          if (tgt) {
            tgt.hp -= m.mot.dmg;
            punchRecoil(tgt);
            addFloat(tgt.x, tgt.y-30, m.mot.dmg, false);
            if (tgt.hp<=0) { tgt.hp=0; tgt.down=8; }
            battle.shake = Math.max(battle.shake, m.boss?0.18:0.08);
          }
        }
        if (m.mot.t >= 0.42) { m.mot = null; m.atkCd = m.boss ? 1.6 : 2.1; }
        continue;
      }
      if (!m.arrived) continue;
      m.atkCd -= dt;
      if (m.atkCd<=0 && aliveP.length) {
        const tgt = aliveP[Math.floor(Math.random()*aliveP.length)];
        const kind = m.boss ? (isRegionBossStage(S.stage) && S.step===20 ? 'king' : (S.step===20 ? 'stage' : 'mini')) : 'normal';
        const rawD = m.atk != null ? m.atk : mobAtkValue(!!m.elite, !!m.boss, kind, S.stage, S.step);
        const stt = playerStats();
        const dmg = Math.max(1, Math.floor(rawD * (100/(100+stt.def))));
        m.mot = { kind:'atk', t:0, fired:false, tgt, dmg };
      }
    }
    if (battle.bossActive) {
      const boss = battle.mobs.find(mm => mm.boss);
      if (boss && boss.arrived) battle.bossTicking = true;
      if (battle.bossTicking) {
        battle.bossTimer -= dt;
        if (battle.bossTimer <= 0) { battle.bossTimer = 0; wipeOrTimer(); return; }
      }
    }
    if (battle.party.every(p=>p.down>0)) { wipeOrTimer(); return; }

    // wave clear
    if (battle.mobs.length && battle.mobs.every(m => m.hp<=0 && m.dead>0.25)) {
      if (battle.dungeon) { finishDungeon(true); return; }
      if (S.wave < 3) {
        S.wave++;
        battle.bossActive = false;
        beginAdvance(0.7);
      } else {
        advanceStep();
        resetPartyCombat();
      }
    }
  }

  // particles / floats / loot
  for (const f of battle.floats) { f.t += dt; f.y += f.vy * dt; f.vy += 40*dt; }
  battle.floats = battle.floats.filter(f => f.t < 0.9);
  for (const pr of battle.parts) {
    const prevX = (pr.typ==='slashwave' || pr.typ==='shock') ? pr.x + pr.vx * pr.t : 0;
    pr.t += dt;
    if (pr.typ==='slashwave' || pr.typ==='shock') {
      const curX = pr.x + pr.vx * pr.t;
      applyWaveHits(pr, prevX, curX);
      pr.lastX = curX;
    } else if (pr.typ==='mbolt' || pr.typ==='arrow') {
      if (!pr.hitDone) {
        if (!pr.target || pr.target.hp <= 0) {
          const owner = battle.party.find(pp => pp.id === pr.owner);
          const nxt = owner ? pickTarget(owner) : null;
          if (nxt) {
            const k0 = Math.min(0.95, pr.t / (pr.life || 1));
            const cx = pr.x0 + (pr.x1 - pr.x0) * k0;
            const cy = pr.y0 + (pr.y1 - pr.y0) * k0;
            pr.x0 = cx; pr.y0 = cy;
            pr.x1 = nxt.x; pr.y1 = nxt.y;
            pr.target = nxt;
            pr.t = 0;
            pr.life = Math.max(0.16, (pr.life || 0.3) * (1 - k0));
          } else {
            pr.hitDone = true;
          }
        } else {
          pr.x1 = pr.target.x; pr.y1 = pr.target.y;
        }
      }
      if (!pr.hitDone && pr.t >= pr.life) applyShot(pr);
    }
  }
  battle.parts = battle.parts.filter(pr => pr.t < pr.life);
  const lootTo = battle.loots.length ? lootTargets() : null;
  for (const l of battle.loots) {
    l.t += dt;
    const { x: tx, y: ty } = lootTo[l.typ==='gear' ? 'gear' : l.typ==='gold' ? 'gold' : 'stone'];
    const k = Math.min(1, Math.max(0, (l.t - l.delay - l.hold) / 0.7));
    const e = k*k;
    l.cx = l.x + (tx - l.x) * e;
    l.cy = l.y + (ty - l.y) * e - Math.sin(k*Math.PI)*40;
    if (k>=1) l.done = true;
  }
  if (battle.loots.some(l=>l.done)) {
    battle.loots = battle.loots.filter(l=>!l.done);
    renderCurrencies();
  }
}

// Where flying loot lands, in field coordinates. Read layout once per frame (3 rects),
// not twice per loot: each getBoundingClientRect() forces a synchronous style/layout pass.
function lootTargets() {
  const fw = (document.getElementById('battle-scene') || document.getElementById('field-wrap')).getBoundingClientRect();
  const { yOff } = world();
  const k = 430 / fw.width;
  const at = id => {
    const r = document.getElementById(id).getBoundingClientRect();
    return { x: (r.left + r.width/2 - fw.left) * k, y: (r.top + r.height/2 - fw.top) * k - yOff };
  };
  return { gold: at('cur-gold'), stone: at('cur-stone'), gear: at('nav-enhance-btn') };
}

/* ===== canvas render ===== */
const canvas = () => document.getElementById('field');

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x+r, y);
  ctx.arcTo(x+w, y, x+w, y+h, r);
  ctx.arcTo(x+w, y+h, x, y+h, r);
  ctx.arcTo(x, y+h, x, y, r);
  ctx.arcTo(x, y, x+w, y, r);
  ctx.closePath();
}
function relayoutCombat() {
  if (battle.party && battle.party.length) syncPartyCombat();
  for (const m of battle.mobs || []) {
    if (typeof m.groundT === 'number') m.y = groundY(m.groundT);
  }
}
function resizeCanvas() {
  const fw = document.getElementById('battle-scene') || document.getElementById('field-wrap');
  const c = canvas();
  if (!fw || !c) return;
  const dpr = 2;
  const w = Math.max(1, fw.clientWidth), h = Math.max(1, fw.clientHeight);
  const changed = c.width !== w*dpr || c.height !== h*dpr;
  if (changed) {
    c.width = w * dpr; c.height = h * dpr;
  }
  battle.viewW = w; battle.viewH = h;
  if (changed) relayoutCombat();
}
function world() {
  const c = canvas();
  const sx = c.width / 430;
  const yOff = Math.max(0, (c.height / sx) - 268);
  return { sx, yOff };
}
function currentBgImg() {
  const ov = battle.bgOverride;
  if (ov==='mine') return imgs.bgMine || imgs.bg;
  if (ov==='sky') return imgs.bgSky || imgs.bg;
  if (ov==='forest') return imgs.bg;
  const st = S.stage || 1;
  if (st <= 20) return imgs.bg;
  if (st <= 40) return imgs.bgMine || imgs.bg;
  return imgs.bgSky || imgs.bg;
}

function draw() {
  resizeCanvas();
  const c = canvas();
  const ctx = c.getContext('2d');
  const W = c.width, H = c.height;
  const { sx, yOff } = world();
  const X = (x) => x * sx;
  const Y = (y) => (y + yOff) * sx;
  ctx.save();
  if (battle.shake>0) {
    ctx.translate((Math.random()-.5)*10*sx/2, (Math.random()-.5)*8*sx/2);
  }
  // background: mirror-tiled so left/right edges never show a seam
  const bg = currentBgImg();
  if (bg) {
    const bh = H, bw = bg.width * (bh / bg.height);
    function tileBg(scroll, y, tw, th, alpha) {
      ctx.save();
      ctx.globalAlpha = alpha;
      const start = Math.floor(scroll / tw) - 1;
      const end = Math.ceil((scroll + W) / tw) + 1;
      for (let i = start; i <= end; i++) {
        const sx = i * tw - scroll;
        if (i % 2 !== 0) {
          ctx.save();
          ctx.translate(sx + tw, y);
          ctx.scale(-1, 1);
          ctx.drawImage(bg, 0, 0, tw, th);
          ctx.restore();
        } else {
          ctx.drawImage(bg, sx, y, tw, th);
        }
      }
      ctx.restore();
    }
    tileBg(battle.bgx * 0.4, 0, bw, bh, 0.55);
    tileBg(battle.bgx, 0, bw, bh, 1);
  } else {
    ctx.fillStyle = '#4a8a4a'; ctx.fillRect(0,0,W,H);
  }
  // soft vignette bottom
  const g = ctx.createLinearGradient(0,H*0.7,0,H);
  g.addColorStop(0,'rgba(0,0,0,0)'); g.addColorStop(1,'rgba(0,40,10,0.25)');
  ctx.fillStyle = g; ctx.fillRect(0,0,W,H);

  const scale = 2; // canvas is 2x css

  function shadow(x,y,w, sc) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,.30)';
    const ss = sc==null ? 1 : sc;
    ctx.beginPath(); ctx.ellipse(x, y, Math.max(10, w*0.28*ss), 6*(0.8+0.2*ss), 0, 0, Math.PI*2); ctx.fill();
    ctx.restore();
  }
  function drawSprite(img, x, y, h, flip, hit, tint, acc, pose) {
    if (!img) return;
    pose = pose || { sx:1, sy:1, rot:0, ox:0, oy:0, shadow:1 };
    const dscale = pose.scale || 1;
    h = h * sx / 2 * dscale;
    const w = img.width * (h/img.height);
    const feetX = X(x + (pose.ox||0));
    const feetY = Y(y);
    const hover = (pose.hover||0) * sx;
    const bodyX = feetX;
    const bodyY = feetY + (pose.oy||0)*sx - hover;
    shadow(feetX, feetY, w, (pose.shadow==null?1:pose.shadow) * (0.85 + 0.15*dscale));
    ctx.save();
    ctx.translate(bodyX, bodyY);
    ctx.rotate(pose.rot||0);
    ctx.scale((flip?-1:1)*(pose.sx||1), pose.sy||1);
    if (hit || pose.flash) ctx.filter = 'brightness(2)';
    if (tint) {
      const tw = Math.max(2, Math.ceil(w)), th = Math.max(2, Math.ceil(h));
      const oc = drawSprite._cv || (drawSprite._cv = document.createElement('canvas'));
      if (oc.width !== tw) oc.width = tw;
      if (oc.height !== th) oc.height = th;
      const ox = oc.getContext('2d');
      ox.clearRect(0,0,tw,th);
      ox.drawImage(img, 0, 0, tw, th);
      ox.globalCompositeOperation = 'source-atop';
      ox.fillStyle = tint;
      ox.fillRect(0,0,tw,th);
      ox.globalCompositeOperation = 'source-over';
      ctx.drawImage(oc, -w/2, -h, w, h);
    } else {
      ctx.drawImage(img, -w/2, -h, w, h);
    }
    if (acc) {
      ctx.filter = 'none';
      const u = sx;
      if (acc==='flame' || acc==='ember') {
        ctx.fillStyle = acc==='ember' ? 'rgba(255,140,40,0.9)' : 'rgba(255,90,20,0.9)';
        for (let i=0;i<3;i++) {
          ctx.beginPath();
          ctx.ellipse(-10*u + i*10*u, -h - 4*u, 4*u, 7*u, 0, 0, 7);
          ctx.fill();
        }
      } else if (acc==='star') {
        ctx.fillStyle = '#ffe9a0';
        ctx.beginPath();
        const r=7*u, oy=-h-2*u;
        for (let i=0;i<5;i++) {
          const a=-Math.PI/2 + i*Math.PI*2/5, b=a+Math.PI/5;
          if (!i) ctx.moveTo(Math.cos(a)*r, oy+Math.sin(a)*r);
          else ctx.lineTo(Math.cos(a)*r, oy+Math.sin(a)*r);
          ctx.lineTo(Math.cos(b)*r*0.4, oy+Math.sin(b)*r*0.4);
        }
        ctx.closePath(); ctx.fill();
      } else if (acc==='spark') {
        ctx.fillStyle = '#ffe37a';
        ctx.fillRect(-w*0.28, -h/2 -h*0.15, 5*u, 5*u);
        ctx.fillRect(w*0.18, -h/2 -h*0.28, 4*u, 4*u);
      } else if (acc==='hat') {
        ctx.fillStyle = '#c44a18';
        ctx.beginPath(); ctx.moveTo(-12*u, -h+8*u); ctx.lineTo(0, -h-6*u); ctx.lineTo(12*u, -h+8*u); ctx.fill();
      } else if (acc==='bow') {
        ctx.strokeStyle = '#5ad0ff'; ctx.lineWidth = 2*u;
        ctx.beginPath(); ctx.arc(0, -h+10*u, 11*u, 3.4, 6.0); ctx.stroke();
      }
    }
    ctx.restore();
    if (pose.glow) {
      ctx.save();
      ctx.globalAlpha = 0.45*pose.glow;
      const cx = bodyX, cy = bodyY - h/2;
      const grd = ctx.createRadialGradient(cx, cy, 4, cx, cy, 36*sx/2);
      grd.addColorStop(0, 'rgba(255,180,80,.9)');
      grd.addColorStop(1, 'rgba(255,180,80,0)');
      ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(cx, cy, 36*sx/2, 0, 7); ctx.fill();
      ctx.restore();
    }
    if (pose.swing) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255,230,140,'+(0.9-pose.swing*0.4)+')';
      ctx.lineWidth = 5*sx/2;
      ctx.beginPath();
      ctx.arc(bodyX+8*sx/2, bodyY - h/2, (22+pose.swing*16)*sx/2, -0.9, -0.9+1.8*pose.swing);
      ctx.stroke();
      ctx.restore();
    }
    return { feetX, feetY, bodyX, bodyY, w, h, hover };
  }

  // y-sort: lower on the screen (higher feet y) is drawn last (in front)
  function mobH(m) {
    let h = m.boss ? (m.type==='kingslime'? 200 : 160) : (m.elite? 110 : 92);
    if (m.type==='wolf' && !m.boss) h = 100;
    return h;
  }
  const drawUnits = [];
  for (const p of battle.party) {
    const pose = heroPose(p);
    drawUnits.push({ kind:'hero', u:p, pose, sortY: p.y });
  }
  for (const m of battle.mobs) {
    if (m.hp<=0 && m.dead>0.4) continue;
    const pose = mobPose(m);
    pose.scale = m.scale || pose.scale || 1;
    drawUnits.push({ kind:'mob', u:m, pose, sortY: m.y });
  }
  drawUnits.sort((a,b) => a.sortY - b.sortY);
  for (const item of drawUnits) {
    if (item.kind==='hero') {
      const p = item.u, pose = item.pose;
      const sprKey = spriteKeyFor(p.id);
      const img = imgs[sprKey];
      ctx.globalAlpha = p.down>0 ? 0.4 : 1;
      const sk = (p.id==='roro') ? null : equippedSkin(p.id);
      const sprH = (p.id==='tani' || (HEROES[p.id]&&HEROES[p.id].role==='방어')) ? 118 : 112;
      const laid = drawSprite(img, p.x, p.y, sprH, !!SPRITE_FLIP[p.id], !!pose.flash, sk && sk.tint, sk && sk.acc, pose);
      ctx.globalAlpha = 1;
      if (!laid) continue;
      const nx = laid.feetX;
      if (S.showNames && HEROES[p.id]) {
        const nm = HEROES[p.id].name;
        ctx.font = '600 '+Math.round(11*sx)+'px '+GAME_FONT;
        ctx.textAlign = 'center';
        const tw = ctx.measureText(nm).width;
        const ny = laid.bodyY - laid.h - 8;
        ctx.fillStyle = 'rgba(30,22,12,.78)';
        roundRect(ctx, nx-tw/2-7, ny-14, tw+14, 18, 9); ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.fillText(nm, nx, ny);
      }
      if (p.down<=0) {
        ctx.fillStyle = '#2a1a10'; ctx.fillRect(nx-28, laid.feetY+6, 56, 7);
        ctx.fillStyle = '#4cce63'; ctx.fillRect(nx-28, laid.feetY+6, 56*(p.hp/p.maxhp), 7);
      }
    } else {
      const m = item.u, pose = item.pose;
      const img = imgs[m.type] || imgs.slime;
      const h = mobH(m);
      const a = m.hp<=0 ? Math.max(0, 1-m.dead*2.5) : 1;
      ctx.globalAlpha = a;
      const laid = drawSprite(img, m.x, m.y, h, !!SPRITE_FLIP[m.type], m.hit>0, null, null, pose);
      ctx.globalAlpha = 1;
      if (m.hp>0 && laid) {
        const bw = (m.boss ? 90 : 48) * sx/2;
        const bx = laid.feetX, by = laid.bodyY - laid.h - 10;
        ctx.fillStyle = '#2a1a10'; ctx.fillRect(bx-bw/2, by, bw, 7);
        ctx.fillStyle = m.boss ? '#e14b4b' : '#4cce63';
        ctx.fillRect(bx-bw/2, by, bw*(m.hp/m.maxhp), 7);
        if (m.elite) {
          ctx.fillStyle = '#ffd76a'; ctx.font = '700 '+Math.round(12*sx/2)+'px '+GAME_FONT;
          ctx.textAlign='center'; ctx.strokeStyle='#3a2a10'; ctx.lineWidth=3;
          ctx.strokeText('엘리트', bx, by-8);
          ctx.fillText('엘리트', bx, by-8);
        }
      }
    }
  }
  // particles
  for (const p of battle.parts) {
    const k = p.t / p.life;
    if (p.typ==='dust') {
      ctx.fillStyle = `rgba(200,180,130,${1-k})`;
      ctx.beginPath(); ctx.ellipse(X(p.x+p.vx*p.t), Y(p.y+p.vy*p.t), (7+k*8)*sx/2, (3+k*3)*sx/2, 0, 0, 7); ctx.fill();
    } else if (p.typ==='trail') {
      ctx.fillStyle = `rgba(${p.col||'255,220,120'},${1-k})`;
      ctx.beginPath(); ctx.arc(X(p.x+p.vx*p.t), Y(p.y+p.vy*p.t), (5*(1-k)+2)*sx/2, 0, 7); ctx.fill();
    } else if (p.typ==='swing') {
      ctx.strokeStyle = `rgba(${p.col||'255,230,140'},${1-k})`;
      ctx.lineWidth = (6*(1-k)+2)*sx/2;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), (24+k*22)*sx/2, -0.8, 0.9); ctx.stroke();
    } else if (p.typ==='castglow') {
      ctx.fillStyle = `rgba(${p.col||'255,160,60'},${0.45*(1-k)})`;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), (18+k*28)*sx/2, 0, 7); ctx.fill();
    } else if (p.typ==='slash') {
      ctx.fillStyle = `rgba(255,226,122,${1-k})`;
      ctx.beginPath(); ctx.arc(X(p.x) + p.vx*p.t*sx/2, Y(p.y) + p.vy*p.t*sx/2, (6*(1-k)+3)*sx/2, 0, 7); ctx.fill();
    } else if (p.typ==='arc') {
      ctx.strokeStyle = `rgba(255,244,176,${1-k})`;
      ctx.lineWidth = 10*(1-k)+2;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), (40+k*80)*sx/2, -0.6, 0.8); ctx.stroke();
    } else if (p.typ==='fire') {
      ctx.fillStyle = `rgba(255,${80+Math.random()*80},20,${1-k})`;
      ctx.beginPath(); ctx.arc(X(p.x)+p.vx*p.t*sx, Y(p.y)+p.vy*p.t*sx, (7*(1-k)+2)*sx/2, 0, 7); ctx.fill();
    } else if (p.typ==='smash') {
      ctx.strokeStyle = `rgba(255,140,40,${1-k})`;
      ctx.lineWidth = 8;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), (20+k*70)*sx/2, 0, 7); ctx.stroke();
    } else if (p.typ==='bolt') {
      ctx.strokeStyle = `rgba(220,230,255,${1-k})`;
      ctx.lineWidth = 4;
      ctx.beginPath();
      let bx = X(p.x), by = 20*sx/2;
      ctx.moveTo(bx, by);
      while (by < Y(p.y)) {
        bx += (Math.random()-.5)*28;
        by += 18;
        ctx.lineTo(bx, by);
      }
      ctx.stroke();
      ctx.fillStyle = `rgba(255,255,180,${0.7-k*0.7})`;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), (16*(1-k)+6)*sx/2, 0, 7); ctx.fill();
    } else if (p.typ==='spark') {
      ctx.fillStyle = `rgba(255,255,255,${1-k})`;
      ctx.beginPath(); ctx.arc(X(p.x), Y(p.y), 5*sx/2, 0, 7); ctx.fill();
    } else if (p.typ==='slashwave') {
      const px = p.x + p.vx * p.t, py = p.y;
      const u = sx/2;
      const fade = k < 0.8 ? 1 : Math.max(0, 1 - (k-0.8)/0.2);
      ctx.save();
      ctx.translate(X(px), Y(py));
      ctx.rotate(-0.28);
      ctx.shadowColor = 'rgba(255,230,80,0.95)';
      ctx.shadowBlur = 18*u;
      for (let i=0;i<3;i++) {
        const a = fade * (1 - i*0.28);
        const rx = (34 + k*28 - i*10)*u, ry = (22 + k*8 - i*4)*u;
        ctx.fillStyle = `rgba(255,236,120,${0.28*a})`;
        ctx.strokeStyle = `rgba(255,250,200,${0.95*a})`;
        ctx.lineWidth = (7 - i*1.5)*u;
        ctx.beginPath();
        ctx.ellipse(-i*10*u, 0, rx, ry, 0, -1.05, 1.05);
        ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    } else if (p.typ==='shock') {
      const px = p.x + p.vx * p.t;
      const u = sx/2;
      const fade = k < 0.8 ? 1 : Math.max(0, 1 - (k-0.8)/0.2);
      ctx.save();
      for (let i=0;i<4;i++) {
        const back = i * 22;
        const a = fade * (1 - i*0.2);
        ctx.globalAlpha = a;
        ctx.fillStyle = `rgba(255,170,40,${0.28})`;
        ctx.strokeStyle = `rgba(255,220,120,${0.95})`;
        ctx.lineWidth = 5*u;
        ctx.shadowColor = 'rgba(255,140,30,0.8)';
        ctx.shadowBlur = 12*u;
        ctx.beginPath();
        ctx.ellipse(X(px - back), Y(p.y), (28+k*22-i*3)*u, (9+i*2)*u, 0, 0, 7);
        ctx.fill(); ctx.stroke();
      }
      ctx.globalAlpha = fade;
      ctx.fillStyle = 'rgba(255,240,180,0.85)';
      ctx.beginPath(); ctx.ellipse(X(px), Y(p.y), 10*u, 5*u, 0, 0, 7); ctx.fill();
      ctx.restore();
    } else if (p.typ==='mbolt') {
      const px = p.x0 + (p.x1-p.x0)*k, py = p.y0 + (p.y1-p.y0)*k;
      const u = sx/2;
      const fade = k < 0.8 ? 1 : Math.max(0, 1 - (k-0.8)/0.2);
      ctx.save();
      // trail
      for (let i=3;i>=1;i--) {
        const tk = Math.max(0, k - i*0.06);
        const tx = p.x0 + (p.x1-p.x0)*tk, ty = p.y0 + (p.y1-p.y0)*tk;
        ctx.fillStyle = `rgba(180,90,255,${fade*0.28})`;
        ctx.beginPath(); ctx.arc(X(tx), Y(ty), (10-i*2)*u, 0, 7); ctx.fill();
      }
      const rad = (10+Math.sin(p.t*28)*2)*u;
      const grd = ctx.createRadialGradient(X(px), Y(py), 1, X(px), Y(py), rad*2.4);
      grd.addColorStop(0, `rgba(255,245,200,${fade})`);
      grd.addColorStop(0.35, `rgba(210,90,255,${0.95*fade})`);
      grd.addColorStop(1, `rgba(80,20,180,0)`);
      ctx.fillStyle = grd;
      ctx.shadowColor = 'rgba(200,80,255,0.9)';
      ctx.shadowBlur = 16*u;
      ctx.beginPath(); ctx.arc(X(px), Y(py), rad*2.4, 0, 7); ctx.fill();
      ctx.restore();
    } else if (p.typ==='arrow') {
      const px = p.x0 + (p.x1-p.x0)*k, py = p.y0 + (p.y1-p.y0)*k;
      const ang = Math.atan2(p.y1-p.y0, p.x1-p.x0);
      const u = sx/2;
      const fade = k < 0.8 ? 1 : Math.max(0, 1 - (k-0.8)/0.2);
      ctx.save();
      ctx.translate(X(px), Y(py));
      ctx.rotate(ang);
      ctx.shadowColor = 'rgba(255,230,140,0.9)';
      ctx.shadowBlur = 10*u;
      // streak
      ctx.strokeStyle = `rgba(255,236,160,${0.55*fade})`;
      ctx.lineWidth = 3*u;
      ctx.beginPath(); ctx.moveTo(-22*u, 0); ctx.lineTo(6*u, 0); ctx.stroke();
      // shaft
      ctx.strokeStyle = `rgba(90,55,30,${0.95*fade})`;
      ctx.lineWidth = 3*u;
      ctx.beginPath(); ctx.moveTo(-16*u, 0); ctx.lineTo(10*u, 0); ctx.stroke();
      // head
      ctx.fillStyle = `rgba(255,245,200,${fade})`;
      ctx.beginPath(); ctx.moveTo(20*u, 0); ctx.lineTo(6*u, -6*u); ctx.lineTo(6*u, 6*u); ctx.closePath(); ctx.fill();
      // fletching
      ctx.fillStyle = `rgba(80,170,255,${0.9*fade})`;
      ctx.beginPath(); ctx.moveTo(-16*u, 0); ctx.lineTo(-22*u, -6*u); ctx.lineTo(-10*u, 0); ctx.lineTo(-22*u, 6*u); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  // floats
  for (const f of battle.floats) {
    const a = f.t<0.6 ? 1 : 1-(f.t-0.6)/0.3;
    ctx.globalAlpha = Math.max(0,a);
    ctx.textAlign = 'center';
    if (f.crit) {
      ctx.fillStyle = '#ff3b2e';
      ctx.font = '900 '+Math.round(22*sx)+'px '+GAME_FONT;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 5;
      ctx.strokeText(fmt(f.n)+'!', X(f.x), Y(f.y));
      ctx.fillText(fmt(f.n)+'!', X(f.x), Y(f.y));
      ctx.font = '700 '+Math.round(11*sx)+'px '+GAME_FONT;
      ctx.fillStyle = '#fff';
      ctx.fillText('치명타!', X(f.x), Y(f.y)-28);
    } else {
      ctx.fillStyle = '#fff8d0';
      ctx.font = '800 '+Math.round(16*sx)+'px '+GAME_FONT;
      ctx.strokeStyle = '#3a2a10'; ctx.lineWidth = 4;
      ctx.strokeText(fmt(f.n), X(f.x), Y(f.y));
      ctx.fillText(fmt(f.n), X(f.x), Y(f.y));
    }
    ctx.globalAlpha = 1;
  }

  // loot
  for (const l of battle.loots) {
    if (l.t < l.delay) continue;
    if (l.typ === 'gear') { drawGearLoot(ctx, l, X, Y, sx); continue; }
    const im = l.typ==='gold' ? imgs.gold : imgs.stone;
    if (im) ctx.drawImage(im, X(l.cx)-16, Y(l.cy)-16, 32*sx/2, 32*sx/2);
  }

  ctx.restore();
}

const GEAR_GLOW = [null, '#dfe8e2', '#5aa8ff', '#c070ff', '#ffd040'];
function drawGearLoot(ctx, l, X, Y, sx) {
  const it = l.item, col = GEAR_GLOW[it.grade];
  const held = Math.min(1, (l.t - l.delay) / Math.max(0.01, l.hold));
  const flying = l.t - l.delay > l.hold;
  const x = X(l.cx), y = Y(l.cy), u = sx / 2;
  if (!flying) {
    // light pillar: taller and brighter by grade; fades as the item lifts off
    const h = (130 + it.grade * 45) * u, w = (18 + it.grade * 7) * u;
    const a = Math.sin(Math.PI * Math.min(1, held * 1.1)) * (0.35 + it.grade * 0.13);
    const gr = ctx.createLinearGradient(0, y - h, 0, y + 8 * u);
    gr.addColorStop(0, col + '00'); gr.addColorStop(0.7, col); gr.addColorStop(1, col + '00');
    ctx.save();
    ctx.globalAlpha = Math.max(0, a);
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = gr;
    ctx.fillRect(x - w / 2, y - h, w, h + 8 * u);
    if (it.grade >= 3) {
      ctx.beginPath(); ctx.ellipse(x, y + 4 * u, w * 1.6, w * 0.45, 0, 0, Math.PI * 2);
      ctx.fillStyle = col; ctx.fill();
    }
    ctx.restore();
  }
  const bob = flying ? 0 : Math.sin(l.t * 6) * 3 * u - 18 * u * Math.min(1, held * 3);
  const r = 24 * u;
  ctx.save();
  ctx.shadowColor = col; ctx.shadowBlur = (6 + it.grade * 5) * u;
  ctx.beginPath(); ctx.arc(x, y + bob, r, 0, Math.PI * 2);
  ctx.fillStyle = '#fff8e8'; ctx.fill();
  ctx.lineWidth = 3 * u; ctx.strokeStyle = col; ctx.stroke();
  ctx.restore();
  const im = imgs[it.slot];
  if (im) ctx.drawImage(im, x - r * 0.8, y + bob - r * 0.8, r * 1.6, r * 1.6);
}

function skillIconSpec(id) {
  const h = HEROES[id] || {};
  const pal = { '빛':['#d9a01a','#fff2b0'], '불':['#e24a1a','#ffb060'], '얼음':['#2a6aa8','#c8e8ff'], '번개':['#3a3aa8','#c8d8ff'] };
  const [a,b] = pal[h.el] || ['#888','#eee'];
  const mot = h.motion || motionRoleOf(id);
  const d = (id==='roro' || (mot==='melee' && h.role==='공격')) ? 'slash'
          : (mot==='melee') ? 'hammer'
          : (mot==='ranged') ? 'bolt'
          : 'fire';
  return { a, b, d };
}
function paintSkillIcons() {
  const ids = ['roro', ...(S.party||[]).filter(x => x!=='roro')];
  const specs = [0,1,2,3].map(i => {
    const id = ids[i];
    const sp = id ? skillIconSpec(id) : { a:'#8a7a60', b:'#d8c8a8', d:'slash' };
    return { id:'sk'+i, ...sp };
  });
  for (const s of specs) {
    const el = document.getElementById(s.id);
    const c = document.createElement('canvas');
    c.width = 108; c.height = 108;
    const x = c.getContext('2d');
    const grd = x.createRadialGradient(40,30,8,54,54,54);
    grd.addColorStop(0, s.b); grd.addColorStop(1, s.a);
    x.fillStyle = grd; x.beginPath(); x.arc(54,54,54,0,7); x.fill();
    x.strokeStyle = 'rgba(255,255,255,.4)'; x.lineWidth=3; x.stroke();
    x.strokeStyle = '#fff8d0'; x.fillStyle = '#fff8d0'; x.lineWidth = 6; x.lineCap='round';
    if (s.d==='slash') {
      x.beginPath(); x.moveTo(28,78); x.quadraticCurveTo(70,20,90,30); x.stroke();
      x.beginPath(); x.moveTo(24,60); x.quadraticCurveTo(64,16,86,40); x.lineWidth=3; x.stroke();
    } else if (s.d==='fire') {
      for (let i=0;i<7;i++) {
        x.beginPath();
        const fx=30+i*8, fy=30+((i%3)*6);
        x.moveTo(fx, fy); x.lineTo(fx-4, fy+28); x.lineTo(fx+4, fy+28); x.closePath(); x.fill();
      }
    } else if (s.d==='hammer') {
      x.fillStyle='#efe0c0';
      x.save(); x.translate(54,70); x.rotate(-0.4);
      x.fillRect(-5,-28,10,46);
      x.fillStyle='#6a6a72'; x.fillRect(-18,-40,36,16);
      x.restore();
    } else {
      x.beginPath(); x.moveTo(60,18); x.lineTo(44,54); x.lineTo(58,54); x.lineTo(48,90); x.lineTo(78,48); x.lineTo(60,48); x.closePath(); x.fill();
    }
    el.style.backgroundImage = 'url('+c.toDataURL()+')';
    el.style.backgroundSize = 'cover';
    el.style.width='100%'; el.style.height='100%'; el.style.borderRadius='50%';
  }
}

/* ===== UI ===== */
function renderCurrencies() {
  for (const k of ['gold','stone','star']) {
    const el = document.querySelector('#cur-'+k+' span');
    if (!el) continue;
    const anim = curAnim[k];
    el.textContent = fmt(anim ? anim.shown : S[k]);
  }
}
function renderUI() {
  renderCurrencies();
  if (typeof renderMailBadge === 'function') renderMailBadge();
  document.getElementById('lv-text').textContent = 'Lv.' + S.level;
  const regionEl = document.getElementById('st-region');
  if (regionEl) regionEl.textContent = regionName(S.stage);
  document.getElementById('st-name').textContent = S.stage + '스테이지';
  document.getElementById('stage-count').textContent = S.step + ' / 20 단계';
  document.getElementById('st-fill').value = (S.step-1)*3 + S.wave-1;
  renderBattleStatus();

  const auto = document.getElementById('btn-auto');
  auto.classList.toggle('off', !S.auto);
  auto.setAttribute('aria-pressed', S.auto);
  auto.querySelector('.chk').textContent = S.auto ? '켜짐' : '꺼짐';

  const partyHealth = document.querySelectorAll('#battle-party-list li');
  S.party.forEach((id, i) => {
    const p = battle.party.find(member => member.id === id);
    if (!p) return;
    const down = p.down > 0;
    const pct = down ? 0 : Math.max(0, Math.min(100, Math.ceil(100 * p.hp / p.maxhp)));
    const health = partyHealth[i];
    if (health) {
      health.querySelector('meter').value = pct;
      health.querySelector('.health-value').textContent = down ? '회복 중' : pct + '%';
      health.classList.toggle('wounded', pct <= 25);
    }
    const skill = document.querySelector('.sk[data-hid="' + id + '"]');
    if (!skill) return;
    const remain = Math.max(0, p.skillCd);
    const hasTarget = remain === 0 && !p.mot && battle.phase === 'fight' && !!pickTarget(p);
    const ready = !down && !p.queued && hasTarget;
    let label = '대상 대기';
    if (down) label = '회복 중';
    else if (p.queued) label = '사용 예약';
    else if (remain > 0) label = (Math.ceil(remain * 10) / 10).toFixed(1) + '초';
    else if (p.mot) label = '공격 중';
    else if (ready) label = '사용 가능';
    skill.classList.toggle('ready', ready);
    skill.classList.toggle('queued', !down && !!p.queued);
    skill.querySelector('.skill-state').textContent = remain > 0 ? String(Math.ceil(remain)) : '';
    skill.setAttribute('aria-label', HEROES[id].name + ' 스킬, ' + label);
    skill.style.setProperty('--cooldown', Math.min(100, 100 * remain / skillDef(id).cd) + '%');
    skill.classList.toggle('cooling', remain > 0);
  });

  // Hidden panes skip their 15/s rebuild; setTab() calls renderUI() so a pane is fresh when it opens (#59 A-8).
  if (S.tab==='enhance' && !enhFx) renderEnhance();
  if (S.tab==='party' && !starFx) renderPartyPane();
  renderSummon();
  renderMission();
  renderDungeon();
  if (S.tab==='shop') renderShopSkins();
  if (S.tab==='skill' && !skillSheetOpen) { renderSkills(); renderJobs(); }
  if (S.tab==='train') renderTraining();
  updatePartyBadge();
  renderUnlocks();
  renderTutor();
  const jobNav = document.querySelector('.navbtn[data-tab=skill]');
  const jobReady = (S.job === 0 && reachedStageClear(10) && S.gold >= 2000) || (S.job === 1 && reachedStageClear(20) && S.gold >= 8000);
  jobNav.classList.toggle('job-ready', jobReady);
  document.getElementById('protect-n').textContent = S.protect;
  document.getElementById('restore-n').textContent = S.restore;
  document.getElementById('plus-n').textContent = S.plusTicket;
  // Restore items only matter for gear broken before #31 (breaking now resets to +1).
  const anyBroken = SLOTS.some(s => S.gear[s].broken);
  for (const k of ['restore', 'safeline']) document.querySelector('[data-buy="' + k + '"]').closest('.shop-item').hidden = !anyBroken;
}

function renderBattleStatus() {
  const boss = battle.bossActive ? battle.mobs.find(m => m.boss) : null;
  const bossBanner = document.getElementById('boss-banner');
  const waveTag = document.getElementById('wave-tag');
  bossBanner.hidden = !boss;
  waveTag.hidden = !!boss;
  if (boss) {
    const sec = Math.max(0, Math.ceil(battle.bossTimer));
    document.getElementById('boss-name').textContent = boss.name;
    document.getElementById('boss-time').textContent = battle.bossTicking ? '남은 시간 ' + sec + '초' : '접근 중';
    document.getElementById('boss-hp').value = Math.max(0, Math.ceil(100 * boss.hp / boss.maxhp));
    bossBanner.classList.toggle('urgent', battle.bossTicking && sec <= 10);
  } else {
    waveTag.textContent = '웨이브 ' + S.wave + ' / 3';
  }

  const bossAction = document.getElementById('boss-action');
  const challengeReady = !battle.dungeon && (S.pendingStage || S.farmBoss);
  bossAction.hidden = !challengeReady;
  if (challengeReady) {
    const target = S.pendingStage ? (S.stage === 20 ? '왕슬라임' : '스테이지 보스') : '중간 보스';
    const action = S.pendingStage ? '도전하기' : '재도전';
    document.getElementById('boss-action-title').textContent = target;
    document.getElementById('boss-action-detail').textContent = S.step + '단계 반복 사냥 중';
    const btn = document.getElementById('btn-boss-challenge');
    btn.textContent = action;
    btn.setAttribute('aria-label', target + ' ' + action);
  }

  const approaching = battle.phase === 'advance' || battle.mobs.some(m => m.hp>0 && !m.arrived);
  const bossStep = S.step <= 10 ? 10 : 20;
  const bossType = bossStep === 10 ? '중간 보스' : (S.stage === 20 ? '챕터 보스' : '스테이지 보스');
  const remaining = bossStep - S.step;
  let status = approaching ? '웨이브 준비 중' : '사냥 중';
  let goal = remaining ? `${bossType}까지 ${remaining}단계` : `${bossType} 도전`;
  let detail = '한 단계마다 웨이브가 세 번 이어집니다.';
  let mode = 'normal';
  if (challengeReady) {
    mode = 'farm';
    status = '반복 사냥 중';
    goal = '보스 도전 준비';
    detail = '사냥은 도전 버튼을 누를 때까지 계속됩니다.';
  } else if (battle.dungeon) {
    mode = 'boss';
    status = '일일 던전';
    goal = boss ? boss.name : '던전 입장 중';
    detail = '제한 ' + diffDef(battle.dungeon.diff).time + '초 안에 보스를 쓰러뜨리세요. 캠페인 진행은 그대로입니다.';
  } else if (boss) {
    mode = 'boss';
    status = battle.bossTicking ? '보스전' : '보스 접근 중';
    goal = boss.name;
    detail = '보스가 도착하면 제한 시간 30초가 시작됩니다.';
    if (battle.bossTicking) detail = '제한 시간 안에 보스를 쓰러뜨리세요.';
  }
  const battleStatus = document.getElementById('battle-status');
  battleStatus.textContent = status;
  battleStatus.dataset.mode = mode;
  document.getElementById('battle-goal').textContent = goal;
  document.getElementById('stage-goal').textContent = goal;
  document.getElementById('battle-detail').textContent = detail;
}

function renderEnhance() {
  for (const s of SLOTS) {
    const el = document.querySelector('.gslot[data-slot="'+s+'"]');
    el.classList.toggle('on', S.selSlot===s);
    el.setAttribute('aria-pressed', S.selSlot===s);
    el.classList.toggle('broken', S.gear[s].broken);
    el.querySelector('.plus').textContent = (S.gear[s].broken?'파손 ':'') + '+' + S.gear[s].lv;
    const it = S.gear[s].item;
    for (let g = 1; g <= 4; g++) el.classList.toggle('g' + g, !!it && it.grade === g);
    el.classList.toggle('has-new', gearNewCount(s) > 0);
    el.setAttribute('aria-label', SLOT_KR[s] + ' +' + S.gear[s].lv + (it ? ', ' + GEAR_GRADES[it.grade].name + ' 장비 Lv.' + it.ilv : '') + (gearNewCount(s) ? ', 새 장비 있음' : ''));
  }
  const worn = equippedItem(S.selSlot);
  document.getElementById('enh-item-name').textContent = worn ? gearItemName(worn) : '무광의 기본 ' + SLOT_KR[S.selSlot];
  document.getElementById('enh-item-name').className = worn ? 'g' + worn.grade : '';
  document.getElementById('enh-item-stat').textContent = worn ? SLOT_STAT_KR[S.selSlot] + ' +' + fmtSlotStat(S.selSlot, itemStat(worn)) + ' (강화와 별도)' : '사냥하면 장비가 떨어집니다';
  const bagBtn = document.getElementById('btn-gear-bag');
  bagBtn.querySelector('span').textContent = '장비 가방 ' + S.bag.length + '/' + GEAR_BAG_MAX;
  bagBtn.classList.toggle('dot', gearNewCount() > 0);
  const g = S.gear[S.selSlot];
  const lv = g.lv;
  const t = Math.min(25, lv+1);
  document.getElementById('enh-title').textContent = `${SLOT_KR[S.selSlot]} ${g.broken ? '파손 ' : ''}+${lv}` +
    (g.extra ? ` · 플러스권 추가 ${SLOT_STAT_KR[S.selSlot]} +${fmtSlotStat(S.selSlot, g.extra)}` : '');
  const plusBox = document.getElementById('use-plus');
  plusBox.disabled = !S.plusTicket;
  plusBox.checked = usePlus && S.plusTicket > 0;
  const btn = document.getElementById('btn-enh');
  const restore = document.getElementById('btn-restore');
  if (restore) { restore.disabled = !g.broken || S.restore <= 0; restore.hidden = !g.broken; } // only saves from before #31 can hold broken gear
  const row = ENHANCE[t];
  if (g.broken) {
    document.getElementById('enh-chance').textContent = '파손된 장비는 강화할 수 없습니다. 복원석으로 +'+lv+' 그대로 고치거나, 상점의 안전선 복구(+20으로 복구)를 쓰세요.';
    document.getElementById('enh-cost').textContent = '보유 복원석 ' + fmt(S.restore) + '개';
    btn.textContent = '장비 파손';
    btn.disabled = true;
  } else if (lv>=25) {
    document.getElementById('enh-chance').textContent = '이미 최고 단계입니다';
    document.getElementById('enh-cost').textContent = '';
    btn.textContent = g.broken ? '장비 파손' : '최고 강화 단계';
    btn.disabled = true;
  } else {
    const pity = PITY_N[t];
    const o = enhanceOdds(t, plusBox.checked);
    const pc = v => (Math.round(v*10)/10) + '%';
    let msg = '성공 확률 ' + pc(o.s + o.g);
    if (o.g) msg += '  ·  대성공 ' + pc(o.g);
    if (o.d||o.x) msg += '  ·  하락 ' + pc(o.d) + '  ·  파괴 ' + pc(o.x);
    if (pity) msg += '  ·  천장 ' + S.gear[S.selSlot].pity + '/' + pity;
    if (plusBox.checked) msg += '  ·  플러스권: 성공 시 ' + SLOT_STAT_KR[S.selSlot] + ' +' + fmtSlotStat(S.selSlot, plusGain(S.selSlot, lv, t)) + ' 추가';
    if (o.x) msg += '  ·  파괴되면 +1로 돌아가고 플러스권 추가 능력치도 사라집니다. 장비의 등급과 기본 능력치는 유지됩니다';
    document.getElementById('enh-chance').textContent = msg;
    document.getElementById('enh-cost').innerHTML =
      '<img alt=""> 샘빛돌 ' + fmt(row.stone) + '  +  <img alt=""> 골드 ' + fmt(row.gold);
    const imgsIn = document.querySelectorAll('#enh-cost img');
    if (imgs.stone) imgsIn[0].src = ART.stone;
    if (imgs.gold) imgsIn[1].src = ART.gold;
    const short = [];
    if (S.stone < row.stone) short.push(`샘빛돌 ${fmt(row.stone-S.stone)}`);
    if (S.gold < row.gold) short.push(`골드 ${fmt(row.gold-S.gold)}`);
    btn.textContent = g.broken ? '장비 파손' : short.length ? `${short.join(' · ')} 부족` : `+${t} 강화하기`;
    btn.disabled = g.broken || short.length > 0;
  }
}

function partySlotHtml(id, locked) {
  if (!id) {
    return `<div class="party-slot empty"><div class="ph">동료 뽑기로 채우세요</div></div>`;
  }
  const h = HEROES[id]; const o = S.owned[id]||{star:1,shards:0};
  const src = spriteFor(id)||'';
  const cs = heroCombatStats(id);
  return `<div class="party-slot${locked?' locked':''}" data-pid="${id}">
    <img src="${src}" alt="${h.name}">
    <div class="cn">${h.name}</div>
    <div class="meta">${h.el} · ${h.role}</div>
    ${starRowHtml(o.star||1)}
    <div class="meta">공격 ${fmt(cs.atk)} · 체력 ${fmt(cs.hp)}</div>
  </div>`;
}
function shardBarHtml(id) {
  const o = S.owned[id];
  if (!o) return '';
  if (o.star>=STAR_MAX) return '<div class="shard-bar"><div class="lab"><span>최대 성급</span><span>10성</span></div></div>';
  const need = shardNeed(id), have = o.shards||0;
  const pct = Math.min(100, 100*have/Math.max(1,need));
  const next = o.star+1;
  const lab = next<=5 ? (o.star+'→'+next+'성') : ('궁극 '+(next)+'성');
  return `<div class="shard-bar"><div class="lab"><span>${lab}</span><span>${have} / ${need} 조각</span></div>
    <div class="bar"><i style="width:${pct}%"></i></div></div>`;
}
function starBtnHtml(id) {
  const o = S.owned[id];
  if (!o || o.star>=STAR_MAX) return '';
  const ready = canStarUp(id);
  const ult = o.star>=5;
  const gold = ultGoldNeed(id);
  const label = ult ? '궁극 강화' : '성급 강화';
  const cost = gold ? ' · 골드 '+fmt(gold) : '';
  return `<button type="button" class="btn-starup${ready?' ready':''}${ult?' ult':''}" data-starup="${id}">${label}${ready?cost:''}</button>`;
}

const paneMarkup = new WeakMap();
function updatePaneMarkup(element, html) {
  // Background battles refresh the UI frequently. Keep unchanged controls focused and clickable.
  if (paneMarkup.get(element) === html) return false;
  element.innerHTML = html;
  paneMarkup.set(element, html);
  return true;
}

function renderPartyPane() {
  const row = document.getElementById('party-row');
  if (!row) return;
  const slots = [S.party[0]||'roro', S.party[1]||'', S.party[2]||'', S.party[3]||''];
  if (updatePaneMarkup(row, slots.map((id,i) => partySlotHtml(id, i===0)).join(''))) {
    row.querySelectorAll('.party-slot[data-pid]').forEach(el => {
      if (el.dataset.pid==='roro') return;
      el.onclick = () => toggleParty(el.dataset.pid);
    });
  }
  const synEl = document.getElementById('synergy-line') || (function(){
    const row = document.getElementById('party-row');
    if (!row) return null;
    let el = document.getElementById('synergy-line');
    if (!el) { el = document.createElement('div'); el.id='synergy-line'; row.insertAdjacentElement('afterend', el); }
    return el;
  })();
  if (synEl) {
    const bits = synergyInfo();
    synEl.innerHTML = bits.length
      ? bits.map(b => '<strong>'+b.el+' 속성 '+b.n+'명</strong> 시너지 · 해당 속성 공격력 +'+b.pct+'%').join('<br>')
      : '같은 속성 동료를 둘 이상 넣으면 공격력 시너지가 생깁니다.';
  }
  const roster = document.getElementById('roster-list');
  if (roster) {
    let filters = document.getElementById('roster-filters');
    if (!filters) {
      filters = document.createElement('div');
      filters.id = 'roster-filters';
      filters.setAttribute('role', 'group');
      filters.setAttribute('aria-label', '동료 속성');
      roster.parentNode.insertBefore(filters, roster);
    }
    const tabs = ['전체', ...EL_ORDER];
    if (!filters.children.length) {
      filters.innerHTML = tabs.map(t => '<button type="button" data-elf="'+t+'">'+t+'</button>').join('');
      filters.querySelectorAll('[data-elf]').forEach(b => b.onclick = () => { rosterFilter = b.dataset.elf; renderUI(); });
    }
    filters.querySelectorAll('[data-elf]').forEach(b => {
      const selected = b.dataset.elf === rosterFilter;
      b.classList.toggle('on', selected);
      b.setAttribute('aria-pressed', selected);
    });
    const shown = COMPANION_IDS.filter(id => rosterFilter==='전체' || (HEROES[id]&&HEROES[id].el===rosterFilter));
    const cards = shown.map(id => {
      const h = HEROES[id];
      const o = S.owned[id];
      if (!o) {
        return `<div class="roster-card sil"><img src="${ART[id]||''}" alt=""><div class="cn">${h.name}</div>
          <div class="meta">미보유</div>${starRowHtml(0)}<div class="meta">실루엣</div></div>`;
      }
      const cs = heroCombatStats(id);
      const sk = equippedSkin(id);
      const inP = S.party.includes(id);
      return `<div class="roster-card${inP?' in':''}" data-rid="${id}">
        <img src="${spriteFor(id)||''}" alt="${h.name}">
        <div class="cn">${h.name}</div>
        <div class="meta">${h.el} · ${h.role}${sk?' · '+sk.name:''}</div>
        ${starRowHtml(o.star||1)}
        <div class="meta">공격 ${fmt(cs.atk)} · 체력 ${fmt(cs.hp)} · 보정 ${starMulLabel(o.star)}</div>
        ${shardBarHtml(id)}
        ${starBtnHtml(id)}
        <div class="meta">${inP?'파티에서 빼기':'파티에 넣기'}</div>
      </div>`;
    }).join('');
    if (updatePaneMarkup(roster, cards)) {
      roster.querySelectorAll('.roster-card[data-rid]').forEach(el => {
        el.onclick = (e) => {
          if (e.target.closest('[data-starup]')) return;
          toggleParty(el.dataset.rid);
        };
      });
      roster.querySelectorAll('[data-starup]').forEach(b => b.onclick = (e) => { e.stopPropagation(); startStarUp(b.dataset.starup); });
    }
  }
  renderSkinPanel();
  renderShopSkins();
  updatePartyBadge();
}
function toggleParty(id) {
  if (id==='roro' || !S.owned[id]) return;
  const i = S.party.indexOf(id);
  if (i>=0) {
    S.party = S.party.filter(x => x!==id);
    if (!S.party.includes('roro')) S.party.unshift('roro');
    toast(josa(HEROES[id].name,'을','를')+' 파티에서 뺐습니다');
  } else {
    const comps = S.party.filter(x => x!=='roro');
    if (comps.length>=3) { toast('파티는 동료 세 명까지 넣을 수 있습니다'); return; }
    S.party = ['roro', ...comps, id];
    toast(josa(HEROES[id].name,'이','가')+' 파티에 합류했습니다');
  }
  syncPartyCombat();
  renderSkillBar();
  applyArt();
  save(); renderUI();
}

function trainNextGain(key) {
  const lv = S.train[key]||0;
  if (lv >= trainCapLevel(key)) return 0;
  if (key==='atk') {
    let g = trainAtkGain(lv);
    if (lv===49 || lv===99) g += 2;
    if (lv===149 || lv===199 || lv===249) g += 3;
    return g;
  }
  return TRAIN_DEFS[key].per;
}

function renderTraining() {
  const pow = document.getElementById('train-power');
  const track = document.getElementById('train-track');
  const list = document.getElementById('train-list');
  if (!pow || !list) return;
  ensureTrain();
  const pwr = combatPower();
  const tot = trainTotalLevel();
  const nextTrk = TRAIN_TRACK.find(x => tot < x) || TRAIN_TRACK[TRAIN_TRACK.length-1];
  const prevTrk = [...TRAIN_TRACK].reverse().find(x => tot >= x) || 0;
  const span = Math.max(1, nextTrk - prevTrk);
  const tPct = tot >= TRAIN_TRACK[TRAIN_TRACK.length-1] ? 100 : Math.min(100, 100*(tot-prevTrk)/span);
  pow.innerHTML = '<div class="lab">전투력</div><div class="num">'+fmt(pwr)+'</div>';
  track.innerHTML = '<div class="trk-lab"><span>훈련 합계 '+tot+'단계</span><span>전체 보정 '+fmtPct(trainTrackPct())+'</span></div>'+
    '<div class="bar"><i style="width:'+tPct+'%"></i></div>'+
    '<div class="marks">'+TRAIN_TRACK.map(x => '<span>'+x+'</span>').join('')+'</div>';
  document.querySelectorAll('#train-mult button').forEach(b => {
    const v = b.dataset.tm;
    const on = (v==='max' && (trainMult==='max'||trainMult===0)) || String(trainMult)===v;
    b.classList.toggle('on', on);
  });
  const rowsNeeded = TRAIN_KEYS.join(',');
  const existing = [...list.querySelectorAll('.train-row')].map(r => r.dataset.tk).join(',');
  if (existing !== rowsNeeded) {
    list.innerHTML = TRAIN_KEYS.map(key =>
      `<div class="train-row" data-tk="${key}">
        <div><div class="tn">${TRAIN_DEFS[key].name} <span class="meta lv"></span></div>
          <div class="tv"></div>
          <div class="meta next"></div>
          <div class="badges"></div></div>
        <button type="button" class="buy" data-train="${key}"></button>
      </div>`
    ).join('');
  }
  TRAIN_KEYS.forEach(key => {
    const d = TRAIN_DEFS[key];
    const lv = S.train[key]||0;
    const cap = trainCapLevel(key);
    const atCap = lv>=cap;
    const { n, cost } = trainBuyCount(key);
    const cur = trainRaw(key);
    const nextN = atCap ? 0 : (key==='atk' ? trainNextGain(key) * Math.max(1, n||1) : d.per * Math.min(n||1, cap-lv));
    const row = list.querySelector('.train-row[data-tk="'+key+'"]');
    if (!row) return;
    row.querySelector('.lv').textContent = 'Lv.'+lv;
    row.querySelector('.tv').textContent = fmtTrainVal(key, cur);
    const capTxt = d.cap!=null || key==='atk' ? ' · 상한 '+(key==='atk' ? '250단계' : fmtTrainVal(key, d.cap)) : '';
    row.querySelector('.next').textContent = atCap ? '최고 단계입니다' : ('다음 +'+fmtTrainVal(key, key==='atk' && n<=1 ? trainNextGain(key) : nextN))+capTxt;
    // Only milestones the stat can reach: crit, cdmg and aspd stop at 200, 166 and 166 levels (#59).
    const badgeHtml = TRAIN_MILE.filter(m => m <= trainCapLevel(key)).map(m => '<span class="badge'+(lv>=m?' on':'')+'">'+m+'</span>').join('');
    const badgeBox = row.querySelector('.badges');
    if (badgeBox.innerHTML !== badgeHtml) badgeBox.innerHTML = badgeHtml;
    const btn = row.querySelector('.buy');
    btn.textContent = atCap ? '최대' : (!n ? '골드 부족' : (n>1?n+'회 ':'')+fmt(cost)+' 골드');
    btn.disabled = !n || atCap;
  });
}

function clearTrainHold() {
  clearTimeout(trainHold); clearInterval(trainHold);
  trainHold = null;
}
// Cancels a press in progress (leaving the tab, pointercancel, window blur) without buying.
function stopTrainHold() {
  trainPress = null; trainHeld = false; clearTrainHold();
}
function bindTrainEvents() {
  const list = document.getElementById('train-list');
  if (!list || list._trainBound) return;
  list._trainBound = true;
  list.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-train]');
    if (!b || b.disabled || e.button) return;
    const key = b.dataset.train;
    trainHeld = false;
    trainPress = { key };
    clearTrainHold();
    trainHold = setTimeout(() => {
      if (!trainPress || trainPress.key !== key) return;
      trainHeld = true;
      if (!buyTrain(key)) { trainPress = null; return; }
      trainHold = setInterval(() => {
        if (!trainPress || !buyTrain(trainPress.key)) { clearTrainHold(); trainPress = null; }
      }, 110);
    }, 280);
  });
  const endPress = (e) => {
    if (!trainPress) return;
    const key = trainPress.key;
    const held = trainHeld;
    const origin = trainPress;
    trainPress = null;
    clearTrainHold();
    // A tap uses pointerup (click is unreliable because the list used to be rebuilt every frame,
    // and a leftover click after a hold would double-buy).
    if (!held && origin) buyTrain(key);
    trainHeld = false;
  };
  document.addEventListener('pointerup', endPress, true);
  document.addEventListener('pointercancel', stopTrainHold, true);
  window.addEventListener('blur', stopTrainHold);
}

function renderSkillBar() {
  const ids = ['roro', ...S.party.filter(x => x!=='roro')];
  document.querySelectorAll('.sk').forEach((el, i) => {
    const id = ids[i];
    el.dataset.hid = id || '';
    el.classList.toggle('empty', !id);
    el.classList.remove('ready', 'queued');
    el.disabled = !id;
    el.querySelector('.lab').textContent = id ? skillDef(id).name : '빈 자리';
    el.querySelector('.skill-state').textContent = '';
    el.style.removeProperty('--cooldown');
    el.classList.remove('cooling');
  });
  paintSkillIcons();
}

function skinEffText(s) {
  const bits = [];
  if (s.atk) bits.push('공격력 '+fmtPct(s.atk));
  if (s.hp) bits.push('체력 '+fmtPct(s.hp));
  if (s.crit) bits.push('치명타 '+fmtPct(s.crit));
  return bits.join(' · ') || '효과 없음';
}

function renderSkinPanel() {
  const bonus = document.getElementById('skin-bonus');
  const panel = document.getElementById('skin-panel');
  if (!bonus || !panel) return;
  const sb = skinBonus();
  bonus.innerHTML = '<div class="sum">보유 효과 합계</div>로로 적용 · 공격력 '+fmtPct(sb.atk)+' · 체력 '+fmtPct(sb.hp)+' · 치명타 '+fmtPct(sb.crit);
  const cards = ['miri','tani','haneul'].map(hero => {
    const set = SKIN_SET[hero];
    const complete = hasSkinSet(hero);
    const ownedEff = SKINS.filter(s => s.hero===hero && ownsSkin(s.id)).map(skinEffText).join(', ');
    const chips = SKINS.filter(s => s.hero===hero).map(s => {
      const owned = ownsSkin(s.id);
      const on = S.skinEq[hero]===s.id;
      const cls = 'skin-chip'+(s.tier==='희귀'?' rare':'')+(s.tier==='한정'?' lim':'')+(owned?'':' locked')+(on?' on':'');
      const st = owned ? (on ? '착용 중' : skinEffText(s)) : (s.star? '🔒 '+fmt(s.star)+'구슬' : '잠김');
      return `<button type="button" class="${cls}" data-skin="${s.id}"><div class="tier">${s.tier}</div><div class="sn">${s.name}</div><div class="st">${st}</div></button>`;
    }).join('');
    return `<div class="skin-hero"><div class="sh-top"><img src="${ART[hero]||''}" alt="">
      <div><div class="sh-name">${HEROES[hero].name}</div>
      <div class="sh-eff">보유 효과: ${ownedEff||'기본 스킨만'}</div>
      <div class="sh-set${complete?' on':''}">${complete?'세트 완성 · ':'세트 '}${set.name} (${skinEffText(set)})</div></div></div>
      <div class="skin-row">${chips}</div></div>`;
  }).join('');
  if (updatePaneMarkup(panel, cards)) {
    panel.querySelectorAll('[data-skin]').forEach(b => b.onclick = () => onSkinClick(b.dataset.skin));
  }
}

function renderShopSkins() {
  const box = document.getElementById('shop-skins');
  if (!box) return;
  const cards = SKINS.filter(s => s.tier!=='기본').map(s => {
    const owned = ownsSkin(s.id);
    const heroOwned = !!S.owned[s.hero];
    const hero = HEROES[s.hero].name;
    return `<div class="shop-skin${owned?' owned':''}">
      <div class="swatch" style="background-image:url('${ART[s.hero]||''}'); ${s.tint?'filter:saturate(1.4) hue-rotate(10deg);':''}"></div>
      <div class="info"><b>${hero} · ${s.tier} · ${s.name}</b>${heroOwned ? '' : '<span>동료 획득 시 구매 가능</span>'}<span>보유 효과 ${skinEffText(s)} · 착용하지 않아도 로로에게 적용됩니다.</span></div>
      <div class="buys">${owned ? '<div class="owned-lab">보유 중</div>' :
        '<button '+(!heroOwned?'disabled ':'')+'class="star" data-buyskin="'+s.id+'" data-pay="star">구슬 '+fmt(s.star)+'</button>'+
        '<button '+(!heroOwned?'disabled ':'')+'data-buyskin="'+s.id+'" data-pay="gold">골드 '+fmt(s.gold)+'</button>'}</div>
    </div>`;
  }).join('');
  if (updatePaneMarkup(box, cards)) {
    box.querySelectorAll('[data-buyskin]').forEach(b => b.onclick = () => buySkin(b.dataset.buyskin, b.dataset.pay));
  }
}

function onSkinClick(id) {
  const s = skinById(id);
  if (!s) return;
  if (ownsSkin(id)) {
    if (!S.owned[s.hero]) { toast('동료를 보유해야 스킨을 착용할 수 있습니다'); return; }
    S.skinEq[s.hero] = id;
    save(); renderUI();
    toast(josa(s.name,'을','를')+' 착용했습니다');
    return;
  }
  // locked: offer cheapest test path via a toast; shop also sells
  toast(s.name+'은(는) 상점에서 살 수 있습니다');
}

function buySkin(id, pay) {
  const s = skinById(id);
  if (!s || !S.owned[s.hero] || ownsSkin(id) || !s.star) return;
  if (pay==='star') {
    if (S.star < s.star) { toast('별 구슬이 부족합니다'); return; }
    S.star -= s.star;
  } else {
    if (S.gold < s.gold) { toast('골드가 부족합니다'); return; }
    S.gold -= s.gold;
  }
  S.skins[id] = true;
  if (S.owned[s.hero]) S.skinEq[s.hero] = id;
  save(); renderUI();
  toast(josa(s.name,'을','를')+' 얻었습니다. 보유 효과는 로로에게 적용됩니다.');
}


function renderJobs() {
  renderJobs.job = S.job;
  renderJobs.highest = S.highest;
  const need = [
    { job:0, title:'시작 · 샘의 견습', desc:'기본 스킬은 빛의 베기입니다. 검이 길게 빛나며 전방을 가로로 벱니다.', need:null },
    { job:1, title:'1차 전직 · 샘의 수호 검사', desc:'스테이지 10을 클리어하고 골드 2,000이 필요합니다. 파티 전체의 스킬 피해가 15% 오릅니다.', gold:2000, stg:10 },
    { job:2, title:'2차 전직 · 가지 선택', desc:'스테이지 20을 클리어하고 골드 8,000이 필요합니다. 빛의 검사(스킬 재사용 대기 -15%), 샘의 수호자(방어 +20%), 원소 검사(원소 시너지 +10%p) 가운데 하나를 고릅니다. 가지 전용 스킬과 궁극기는 다음 업데이트에서 전투에 들어갑니다.', gold:8000, stg:20 },
    { job:3, title:'3차 전직', desc:'광산 챕터(스테이지 40)에서 해금됩니다. 이 프로토타입에는 들어 있지 않습니다.', lock:true },
  ];
  const box = document.getElementById('job-list');
  const cards = need.map(j => {
    let can = false;
    if (j.job===1) can = S.job===0 && reachedStageClear(10);
    if (j.job===2) can = S.job===1 && reachedStageClear(20);
    let extra = '';
    const affordable = S.gold >= (j.gold || 0);
    if (j.job === S.job+1 && !j.lock && (!can || !affordable)) {
      const missing = [];
      if (!can) missing.push('스테이지 ' + j.stg + ' 클리어');
      if (!affordable) missing.push('골드 ' + fmt(j.gold - S.gold) + ' 부족');
      extra = '<p>필요: ' + missing.join(' · ') + '</p>';
    }
    if (j.job===2 && can && affordable) {
      extra = `<div class="branches">
        <button data-branch="light">빛의 검사</button>
        <button data-branch="guard">샘의 수호자</button>
        <button data-branch="elem">원소 검사</button>
      </div>`;
    } else if (can && affordable) extra = `<button data-job="${j.job}">전직하기 (${fmt(j.gold)}골드)</button>`;
    const branchTxt = S.branch==='light'?'빛의 검사': S.branch==='guard'?'샘의 수호자': S.branch==='elem'?'원소 검사': '';
    const status = S.job>j.job || (j.job===0 && S.job>=0) ? (j.job===2 && S.branch ? '선택함: '+branchTxt : (j.job===0||S.job>=j.job?'해금됨':'')) : '';
    const phase = j.job === S.job ? '현재 단계' : j.job === S.job + 1 ? '다음 단계' : j.job > S.job ? '잠김' : '완료';
    return `<div class="job-card ${(!can && j.job>S.job)?'locked':''}"><h4>${j.title} · ${phase}</h4><p>${j.desc}</p>${status?`<p><b>${status}</b></p>`:''}${S.job===j.job-1?extra:''}</div>`;
  }).join('');
  if (!updatePaneMarkup(box, cards)) return;
  box.querySelectorAll('[data-job]').forEach(b => b.onclick = () => doJob(+b.dataset.job, null));
  box.querySelectorAll('[data-branch]').forEach(b => b.onclick = () => doJob(2, b.dataset.branch));
}
function reachedStageClear(st) {
  return S.highest.stage > st || (S.highest.stage===st && S.highest.step>=20);
}
function doJob(job, branch) {
  const cost = job===1?2000:8000;
  if (S.gold < cost) { toast('골드가 부족합니다'); return; }
  S.gold -= cost; S.job = job; if (branch) S.branch = branch;
  toast(job===1?'1차 전직을 마쳤습니다!':'2차 전직을 마쳤습니다!');
  save(); renderUI();
}

const SLOT_STAT_KR = {helm:'체력', armor:'방어', weapon:'공격력', gloves:'치명타', boots:'공격 속도', cape:'스킬 피해'};
function fmtSlotStat(slot, v) {
  if (slot==='gloves' || slot==='boots' || slot==='cape') return (Math.round(v*10)/10) + '%';
  return String(Math.round(v));
}

function rollEnhance(forceResult) {
  const slot = S.selSlot;
  const g = S.gear[slot];
  if (g.broken || g.lv>=25) return null;
  const t = g.lv+1;
  const row = ENHANCE[t];
  if (!forceResult && (S.stone < row.stone || S.gold < row.gold)) { toast('재화가 부족합니다'); return null; }
  if (!forceResult) { S.stone -= row.stone; S.gold -= row.gold; }
  const useP = S.useProtect && t>=21 && S.protect>0;
  if (useP && !forceResult) S.protect--;
  const plus = usePlus && S.plusTicket > 0;
  if (plus) { S.plusTicket--; if (!S.plusTicket) usePlus = false; } // spent per attempt, whatever the result
  let result = forceResult || 'fail';
  if (!forceResult) {
    const pityNeed = PITY_N[t];
    if (pityNeed && g.pity+1 >= pityNeed) result = 'success';
    else result = rollOutcome(enhanceOdds(t, plus));
    if ((result==='drop' || result==='break') && useP) result = 'fail';
  }
  const beforeLv = g.lv;
  const extraBefore = g.extra || 0;
  let afterLv = beforeLv;
  if (result==='great') afterLv = Math.min(25, beforeLv+2);
  else if (result==='success') afterLv = beforeLv+1;
  else if (result==='drop') afterLv = Math.max(0, beforeLv-1);
  else if (result==='break') afterLv = 1; // #31: breaking resets the gear to a fresh +1, plus extra included
  const extra = plus && (result==='great' || result==='success') ? plusGain(slot, beforeLv, afterLv) : 0;
  return {
    slot, result, useP, plus, extra, beforeLv, afterLv, broken: result==='break',
    beforeStat: slotStat(slot, beforeLv) + extraBefore,
    afterStat: result==='break' ? slotStat(slot, 1) : slotStat(slot, afterLv) + extraBefore + extra,
  };
}

function startEnhanceFx(plan) {
  const high = plan.beforeLv >= 20;
  const dur = high ? 2.4 : 1.7;
  enhFx = {
    plan, high, dur,
    t0: performance.now(),
    phase: 'charge',
    hitsDone: 0,
    hits: high ? [0.45, 0.95, 1.45] : [0.4, 0.9],
  };
  const ov = document.getElementById('enh-overlay');
  ov.className = 'show charge' + (high ? ' high' : '');
  const img = ov.querySelector('#enh-zoom img');
  if (ART[plan.slot]) img.src = ART[plan.slot];
  ov.querySelector('#enh-zoom .plus').textContent = '+' + plan.beforeLv;
  document.getElementById('enh-gauge-i').style.width = '0%';
  document.getElementById('enh-hammer').classList.remove('hit');
  document.getElementById('enh-sparks').innerHTML = '';
  renderCurrencies();
}

function burstSparks() {
  const box = document.getElementById('enh-sparks');
  box.innerHTML = '';
  for (let i=0;i<12;i++) {
    const el = document.createElement('i');
    const ang = (Math.PI*2*i)/12, dist = 40+Math.random()*50;
    el.style.setProperty('--dx', Math.cos(ang)*dist + 'px');
    el.style.setProperty('--dy', Math.sin(ang)*dist + 'px');
    box.appendChild(el);
  }
}

function tickEnhance() {
  if (!enhFx) return;
  if (enhFx.phase === 'result') return;
  const t = (performance.now() - enhFx.t0) / 1000;
  const k = Math.min(1, t / enhFx.dur);
  document.getElementById('enh-gauge-i').style.width = (k*100) + '%';
  const ham = document.getElementById('enh-hammer');
  const next = enhFx.hits[enhFx.hitsDone];
  if (next != null && t >= next) {
    ham.classList.remove('hit'); void ham.offsetWidth; ham.classList.add('hit');
    burstSparks();
    enhFx.hitsDone++;
  }
  if (t >= enhFx.dur) showEnhanceResult();
}

function applyEnhancePlan(plan) {
  const g = S.gear[plan.slot];
  if (plan.result==='great' || plan.result==='success') { g.lv = plan.afterLv; g.pity=0; g.extra = (g.extra||0) + plan.extra; }
  else if (plan.result==='drop') { g.lv = plan.afterLv; g.pity++; }
  else if (plan.result==='break') { g.lv = 1; g.pity = 0; g.extra = 0; g.broken = false; }
  else g.pity++;
  save();
}

function showEnhanceResult() {
  if (!enhFx) return;
  const plan = enhFx.plan;
  applyEnhancePlan(plan);
  enhFx.phase = 'result';
  const ov = document.getElementById('enh-overlay');
  ov.className = 'show result ' + plan.result + (enhFx.high ? ' high' : '');
  const labels = { great:'대성공!', success:'성공!', fail:'강화 실패', drop:'하락', break:'파손' };
  document.getElementById('enh-outcome').textContent = labels[plan.result] || plan.result;
  const plus = document.getElementById('enh-plus');
  plus.style.display = '';
  if (plan.result==='success') plus.textContent = '+' + plan.afterLv;
  else if (plan.result==='great') plus.textContent = '+' + plan.afterLv;
  else if (plan.result==='drop') plus.textContent = '▼  -1';
  else if (plan.result==='break') plus.textContent = '+1';
  else plus.textContent = '';
  const down = plan.result==='drop' || plan.result==='break';
  const card = document.getElementById('enh-card');
  card.innerHTML =
    '<div style="font-weight:800;margin-bottom:6px">'+SLOT_KR[plan.slot]+'</div>' +
    '<div class="pair'+(down?' down':'')+'"><span>강화 단계</span><span>+'+plan.beforeLv+' → <b>+'+plan.afterLv+'</b></span></div>' +
    '<div class="pair'+(down?' down':'')+'"><span>'+SLOT_STAT_KR[plan.slot]+'</span><span>'+fmtSlotStat(plan.slot, plan.beforeStat)+' → <b>'+fmtSlotStat(plan.slot, plan.afterStat)+'</b></span></div>' +
    (plan.result === 'great' ? '<p>대성공: ' + (plan.afterLv - plan.beforeLv) + '단계 상승 · ' + SLOT_STAT_KR[plan.slot] + ' +' + fmtSlotStat(plan.slot, plan.afterStat - plan.beforeStat) + (MS_LV.some(lv => lv > plan.beforeLv && lv <= plan.afterLv) ? ' · 강화 마일스톤 달성!' : '') + '</p>' : '') +
    (plan.extra ? '<p>강화 플러스권 추가 ' + SLOT_STAT_KR[plan.slot] + ' +' + fmtSlotStat(plan.slot, plan.extra) + '</p>' : '') +
    (plan.result === 'break' ? '<p>장비가 파괴되어 +1로 돌아갔습니다. 플러스권 추가 능력치도 사라졌습니다. 장비의 등급과 기본 능력치는 유지됩니다.</p>' : '');
  const act = document.getElementById('enh-actions');
  act.innerHTML = '';
  const b = document.createElement('button');
  b.textContent = '확인';
  b.onclick = (e) => { e.stopPropagation(); closeEnhanceFx(); };
  act.append(b);
  renderUI();
}

function closeEnhanceFx() {
  enhFx = null;
  const ov = document.getElementById('enh-overlay');
  ov.className = '';
  renderUI();
}

function skipEnhance() {
  if (!enhFx) return;
  if (enhFx.phase === 'charge') showEnhanceResult();
  else closeEnhanceFx();
}

function doEnhance(forceResult) {
  if (enhFx) return;
  const plan = rollEnhance(forceResult || null);
  if (!plan) return;
  if (!forceResult) missionAdd('enhance', 1);   // a real roll that spent materials
  startEnhanceFx(plan);
}

/* ===== gear drops (#33) =====
 * Items carry a grade and an item level; enhancement stays on the slot (rules.js gearStatOf adds the item's base).
 * The odds dialog reads these tables, so the shown numbers match the code. */
const GEAR_DROP = { normal: 0.004, elite: 0.015, mini: 0.15, stage: 0.25, king: 0.40 };
const GEAR_GRADE_ODDS = { field: [70, 24, 5.5, 0.5], boss: [40, 40, 16, 4] };  // percent for grades 1..4
const GEAR_PITY = 40;            // after 40 drops below hero in a row, the next drop is hero or better
const GEAR_OFFLINE_RATE = 0.5;   // idle reward and chest: half the field rate of normal and elite kills, no bosses
const GEAR_MAIL_DAYS = 30;
// Salvage: stone per item, gold per item level.
const GEAR_SALVAGE = [null, { stone: 2, gold: 10 }, { stone: 6, gold: 30 }, { stone: 20, gold: 80 }, { stone: 60, gold: 200 }];
const GEAR_DROP_KR = { normal: '일반 몬스터', elite: '엘리트', mini: '중간 보스', stage: '스테이지 보스', king: '왕슬라임' };
let gearBagSlot = null;   // slot shown in the bag dialog

function gearItemName(it) { return GEAR_GRADES[it.grade].name + ' ' + SLOT_KR[it.slot] + ' Lv.' + it.ilv; }
function itemStat(it) { return it ? gearItemStat(it.slot, it.grade, it.ilv) : 0; }
function equippedItem(slot) { const it = S.gear[slot].item; return it ? { slot, grade: it.grade, ilv: it.ilv } : null; }
function bagFull() { return S.bag.length >= GEAR_BAG_MAX; }

// Repairs gear fields on load: unknown or malformed items are dropped, never guessed.
function ensureGear() {
  if (!Array.isArray(S.bag)) S.bag = [];
  S.bag = S.bag.filter(it => validGearItem(it) && SLOTS.includes(it.slot)).slice(0, GEAR_BAG_MAX);
  let seq = Math.max(0, Math.floor(+S.gearSeq) || 0);
  const seen = new Set();
  for (const it of S.bag) {
    if (!Number.isInteger(it.uid) || it.uid <= 0 || seen.has(it.uid)) it.uid = 0;
    else { seen.add(it.uid); seq = Math.max(seq, it.uid); }
    it.locked = !!it.locked; it.isNew = !!it.isNew;
  }
  for (const it of S.bag) if (!it.uid) { it.uid = ++seq; }
  S.gearSeq = seq;
  for (const s of SLOTS) {
    const it = S.gear[s].item;
    S.gear[s].item = validGearItem(it) ? { grade: it.grade, ilv: it.ilv } : null;
  }
  S.gearDropPity = Math.max(0, Math.min(GEAR_PITY, Math.floor(+S.gearDropPity) || 0));
  const o = S.gearOpt && typeof S.gearOpt === 'object' ? S.gearOpt : {};
  S.gearOpt = { autoEquip: o.autoEquip !== false, autoSalvage: [0, 1, 2].includes(o.autoSalvage) ? o.autoSalvage : 0 };
}

// Pure: grade for a uniform roll u in [0,1) from a percent table, restricted to grades >= lo.
function gearGradeFrom(odds, lo, u) {
  let total = 0;
  for (let g = lo; g <= 4; g++) total += odds[g - 1];
  let acc = 0;
  for (let g = lo; g <= 4; g++) { acc += odds[g - 1] / total; if (u < acc) return g; }
  return 4;
}
function rollGearGrade(table, minGrade, u = Math.random()) {
  let lo = minGrade || 1;
  if (S.gearDropPity >= GEAR_PITY) lo = Math.max(lo, 3);
  const grade = gearGradeFrom(GEAR_GRADE_ODDS[table], lo, u);
  S.gearDropPity = grade >= 3 ? 0 : S.gearDropPity + 1;
  return grade;
}
function rollGearItem(table, stage, minGrade) {
  return { slot: SLOTS[Math.floor(Math.random() * SLOTS.length)], grade: rollGearGrade(table, minGrade), ilv: Math.max(1, Math.min(GEAR_ILV_MAX, stage)) };
}
// One kill drops at most one item. The first kill of a region's king slime always drops rare or better.
function rollKillDrop(kind, stage, kingFirst) {
  if (kind === 'king' && kingFirst) return rollGearItem('boss', stage, 2);
  if (!(Math.random() < GEAR_DROP[kind])) return null;
  return rollGearItem(kind === 'normal' || kind === 'elite' ? 'field' : 'boss', stage, 1);
}

// Expected idle drops per farmed step, from the same wave sizes and elite odds the field uses.
function idleGearPerStep(stage, step) {
  const mix = mixFor(stage);
  let e = 0;
  for (let w = 1; w <= 3; w++) {
    let p = eliteChance(step, w);
    if (mix.eliteMix) p += (1 - p) * mix.eliteMix;
    if (stage <= 2) p = 0;
    e += waveCount(step, w) * ((1 - p) * GEAR_DROP.normal + p * GEAR_DROP.elite);
  }
  return e * GEAR_OFFLINE_RATE;
}
function rollIdleGear(hours, stage, step) {
  const mean = hours * OFFLINE_STEPS_PER_HOUR * idleGearPerStep(stage, step);
  const n = Math.min(200, Math.floor(mean) + (Math.random() < mean % 1 ? 1 : 0));
  const out = [];
  for (let i = 0; i < n; i++) out.push(rollGearItem('field', stage, 1));
  return out;
}

function salvageReward(it) { const t = GEAR_SALVAGE[it.grade]; return { stone: t.stone, gold: t.gold * it.ilv }; }
function addSalvage(sum, it) { const r = salvageReward(it); sum.gold += r.gold; sum.stone += r.stone; return sum; }
function bagPush(it, isNew) {
  const item = { uid: ++S.gearSeq, slot: it.slot, grade: it.grade, ilv: it.ilv, locked: false, isNew: !!isNew };
  S.bag.push(item);
  return item;
}
function mailGear(it) {
  ensureMail();
  const now = gameNow();
  S.mail.items.push({
    id: 'gear-' + (++S.gearSeq), title: '장비 보관', sender: '장비 가방',
    message: '가방이 가득 차서 이 장비를 우편함에 보관했습니다. 가방을 비운 뒤 받으세요.',
    rewards: [{ typ: 'gear', item: { slot: it.slot, grade: it.grade, ilv: it.ilv } }],
    createdAt: now, expireAt: now + GEAR_MAIL_DAYS * MAIL_DAY, claimed: false,
  });
}
// Stores a new item: auto-equip if better, then auto-salvage, the bag, or (bag full) salvage common/rare
// and mail hero/legend. Returns what happened; `salvage` is already paid out.
function storeGear(drop) {
  const res = { item: drop, equipped: false, salvage: { gold: 0, stone: 0 }, salvaged: 0, mailed: 0, bagged: 0 };
  let it = drop, isNew = true;
  if (S.gearOpt.autoEquip && itemStat(drop) > itemStat(equippedItem(drop.slot))) {
    const old = equippedItem(drop.slot);
    S.gear[drop.slot].item = { grade: drop.grade, ilv: drop.ilv };
    res.equipped = true;
    if (!old) return res;
    it = old; isNew = false;
  }
  if (it.grade <= S.gearOpt.autoSalvage) { addSalvage(res.salvage, it); res.salvaged++; }
  else if (!bagFull()) { bagPush(it, isNew); res.bagged++; }
  else if (it.grade <= 2) { addSalvage(res.salvage, it); res.salvaged++; }
  else { mailGear(it); res.mailed++; }
  S.gold += res.salvage.gold; S.stone += res.salvage.stone;
  return res;
}
function storeGearList(list) {
  const sum = { count: list.length, equipped: 0, salvaged: 0, mailed: 0, gold: 0, stone: 0, best: null, grades: [0, 0, 0, 0, 0] };
  for (const it of list) {
    const r = storeGear(it);
    sum.equipped += r.equipped ? 1 : 0; sum.salvaged += r.salvaged; sum.mailed += r.mailed;
    sum.gold += r.salvage.gold; sum.stone += r.salvage.stone; sum.grades[it.grade]++;
    if (!sum.best || it.grade > sum.best.grade || (it.grade === sum.best.grade && itemStat(it) > itemStat(sum.best))) sum.best = it;
  }
  return sum;
}
function gearSummaryText(sum) {
  if (!sum || !sum.count) return '';
  const bits = ['장비 ' + sum.count + '개'];
  if (sum.equipped) bits.push(sum.equipped + '개 자동 장착');
  if (sum.salvaged) bits.push(sum.salvaged + '개 분해');
  if (sum.mailed) bits.push(sum.mailed + '개 우편 보관');
  return bits.join(' · ');
}

function onGearDrop(drop, x, y) {
  const res = storeGear(drop);
  spawnLoot(x, y - 6, 'gear', 0, drop);
  if (drop.grade >= 3) battle.shake = Math.max(battle.shake, drop.grade >= 4 ? 0.45 : 0.25);
  gearNote(drop, res);
  save();
}
function gearNote(drop, res) {
  const box = document.getElementById('gear-notes');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'gear-note g' + drop.grade;
  const tail = res.equipped ? '자동 장착' : res.salvaged ? '분해됨' : res.mailed ? '우편 보관' : '획득';
  el.innerHTML = `<img src="${ART[drop.slot] || ''}" alt=""><span>${gearItemName(drop)}</span><b>${tail}</b>`;
  box.appendChild(el);
  while (box.childElementCount > 3) box.firstElementChild.remove();
  setTimeout(() => el.classList.add('out'), drop.grade >= 3 ? 3600 : 2200);
  setTimeout(() => el.remove(), drop.grade >= 3 ? 4000 : 2600);
}

function equipFromBag(uid) {
  const i = S.bag.findIndex(it => it.uid === uid);
  if (i < 0) return false;
  const it = S.bag[i];
  const old = equippedItem(it.slot);
  S.gear[it.slot].item = { grade: it.grade, ilv: it.ilv };
  S.bag.splice(i, 1);
  if (old) bagPush(old, false);
  save(); renderUI(); renderGearBag();
  return true;
}
function unequipGear(slot) {
  const old = equippedItem(slot);
  if (!old) return false;
  if (bagFull()) { toast('가방이 가득 찼습니다'); return false; }
  S.gear[slot].item = null;
  bagPush(old, false);
  save(); renderUI(); renderGearBag();
  return true;
}
function toggleGearLock(uid) {
  const it = S.bag.find(x => x.uid === uid);
  if (!it) return;
  it.locked = !it.locked;
  save(); renderGearBag();
}
function salvageItems(items) {
  const sum = { gold: 0, stone: 0 };
  const ids = new Set(items.filter(it => !it.locked).map(it => it.uid));
  if (!ids.size) return null;
  for (const it of S.bag) if (ids.has(it.uid)) addSalvage(sum, it);
  S.bag = S.bag.filter(it => !ids.has(it.uid));
  S.gold += sum.gold; S.stone += sum.stone;
  save();
  toast('장비 ' + ids.size + '개 분해: 골드 ' + fmt(sum.gold) + ' · 샘빛돌 ' + fmt(sum.stone));
  renderUI(); renderGearBag();
  return { n: ids.size, ...sum };
}
function salvageOne(uid) { const it = S.bag.find(x => x.uid === uid); return it ? salvageItems([it]) : null; }
function salvageUpTo(maxGrade) { return salvageItems(S.bag.filter(it => it.grade <= maxGrade && !it.locked)); }
function gearNewCount(slot) { return S.bag.filter(it => it.isNew && (!slot || it.slot === slot)).length; }

function fmtGearDelta(slot, d) {
  if (Math.abs(d) < 1e-9) return '<span class="gd same">같음</span>';
  return `<span class="gd ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${fmtSlotStat(slot, Math.abs(d))}</span>`;
}
function gearCardHtml(it, equipped) {
  const stat = itemStat(it);
  const d = equipped ? 0 : stat - itemStat(equippedItem(it.slot));
  const btns = equipped
    ? `<button type="button" data-unequip="${it.slot}">해제</button>`
    : `<button type="button" class="eq" data-equip="${it.uid}">장착</button><button type="button" data-lock="${it.uid}" aria-pressed="${it.locked}">${it.locked ? '잠금 해제' : '잠금'}</button><button type="button" data-salvage="${it.uid}"${it.locked ? ' disabled' : ''}>분해</button>`;
  return `<li class="gear-card g${it.grade}${equipped ? ' worn' : ''}">
    <span class="gico"><img src="${ART[it.slot] || ''}" alt="">${it.isNew && !equipped ? '<i class="gnew">NEW</i>' : ''}${it.locked ? '<i class="glock" aria-label="잠김"></i>' : ''}</span>
    <span class="ginfo"><b>${equipped ? '장착 중 · ' : ''}${gearItemName(it)}</b><small>${SLOT_STAT_KR[it.slot]} +${fmtSlotStat(it.slot, stat)} ${equipped ? '' : fmtGearDelta(it.slot, d)}</small></span>
    <span class="gbtn">${btns}</span>
  </li>`;
}
function renderGearBag() {
  const dlg = document.getElementById('gear-bag');
  if (!dlg || !dlg.open) return;
  const slot = gearBagSlot || S.selSlot;
  document.getElementById('gear-bag-count').textContent = S.bag.length + ' / ' + GEAR_BAG_MAX;
  document.querySelectorAll('#gear-bag-tabs button').forEach(b => {
    const on = b.dataset.gslot === slot;
    b.setAttribute('aria-selected', on); b.classList.toggle('on', on);
    b.classList.toggle('dot', gearNewCount(b.dataset.gslot) > 0);
  });
  const worn = equippedItem(slot);
  const items = S.bag.filter(it => it.slot === slot).sort((a, b) => itemStat(b) - itemStat(a) || b.uid - a.uid);
  const list = document.getElementById('gear-bag-list');
  list.innerHTML = (worn ? gearCardHtml(worn, true) : `<li class="gear-card worn base"><span class="gico"><img src="${ART[slot] || ''}" alt=""></span><span class="ginfo"><b>장착 중 · 무광의 기본 ${SLOT_KR[slot]}</b><small>기본 능력치 없음</small></span></li>`)
    + (items.length ? items.map(it => gearCardHtml(it, false)).join('') : `<li class="gear-empty">보유한 ${josa(SLOT_KR[slot], '이', '가')} 없습니다. 사냥하면 떨어집니다.</li>`);
  list.querySelectorAll('[data-equip]').forEach(b => b.onclick = () => equipFromBag(+b.dataset.equip));
  list.querySelectorAll('[data-unequip]').forEach(b => b.onclick = () => unequipGear(b.dataset.unequip));
  list.querySelectorAll('[data-lock]').forEach(b => b.onclick = () => toggleGearLock(+b.dataset.lock));
  list.querySelectorAll('[data-salvage]').forEach(b => b.onclick = () => salvageOne(+b.dataset.salvage));
  document.getElementById('gear-auto-equip').checked = S.gearOpt.autoEquip;
  document.getElementById('gear-auto-salvage').value = String(S.gearOpt.autoSalvage);
  document.getElementById('gear-pity').textContent = '영웅 이상 천장 ' + S.gearDropPity + '/' + GEAR_PITY;
}
function openGearBag(slot) {
  gearBagSlot = slot || S.selSlot;
  const dlg = document.getElementById('gear-bag');
  const odds = document.getElementById('gear-odds-body');
  if (!odds.childElementCount) odds.innerHTML = gearOddsHtml();
  if (!dlg.open) dlg.showModal();
  renderGearBag();
}
// Leaving the dialog (or switching its tab) marks what was seen as no longer new.
function seeGearSlot(slot) {
  let changed = false;
  for (const it of S.bag) if (it.slot === slot && it.isNew) { it.isNew = false; changed = true; }
  if (changed) save(false);
}
function closeGearBag() {
  const dlg = document.getElementById('gear-bag');
  seeGearSlot(gearBagSlot || S.selSlot);
  if (dlg.open) dlg.close();
  renderUI();
}
function gearOddsHtml() {
  const g = n => `<span class="rb r${n}">${GEAR_GRADES[n].name}</span>`;
  const pc = v => (Math.round(v * 100) / 100) + '%';
  return `<table class="odds"><thead><tr><th>처치 대상</th><th>드롭 확률</th></tr></thead><tbody>`
    + Object.keys(GEAR_DROP).map(k => `<tr><td>${GEAR_DROP_KR[k]}</td><td>${k === 'king' ? '첫 처치 100% (희귀 이상), 이후 ' + pc(GEAR_DROP[k] * 100) : pc(GEAR_DROP[k] * 100)}</td></tr>`).join('')
    + `</tbody></table><table class="odds"><thead><tr><th>등급</th><th>일반·엘리트</th><th>보스</th><th>능력치</th></tr></thead><tbody>`
    + [1, 2, 3, 4].map(n => `<tr><td>${g(n)}</td><td>${pc(GEAR_GRADE_ODDS.field[n - 1])}</td><td>${pc(GEAR_GRADE_ODDS.boss[n - 1])}</td><td>×${GEAR_GRADES[n].mul}</td></tr>`).join('')
    + `</tbody></table><ul class="odds-notes"><li>부위는 여섯 부위 중 하나가 같은 확률로 정해집니다.</li><li>영웅 이상이 아닌 장비가 ${GEAR_PITY}번 이어지면 다음 장비는 영웅 이상입니다.</li><li>자리 비움 보상과 방치 상자에서는 일반·엘리트 확률의 ${GEAR_OFFLINE_RATE * 100}%로 떨어지고, 2배 받기는 장비 개수에 적용되지 않습니다.</li><li>장비 레벨은 떨어진 스테이지 번호입니다. 강화 단계는 부위에 남아 장비를 바꿔도 그대로입니다.</li></ul>`;
}

function hasBatchim(word) {
  const c = word.charCodeAt(word.length-1);
  if (c < 0xAC00 || c > 0xD7A3) return false;
  return ((c - 0xAC00) % 28) !== 0;
}
// josa('미리','이','가') -> '미리가'
function josa(word, withBatchim, without) { return word + (hasBatchim(word) ? withBatchim : without); }
function skillList() {
  const lv = (id) => S.skillLv[id] || 1;
  return [
    { id:'roro-ult', name:'여신의 일격', size:'large', kind:'ultimate', kindKr:'궁극기',
      learned: S.job>=2, unlock:'2차 전직을 마치면 배웁니다 전투 사용은 다음 업데이트에서 열립니다.',
      dmg:'공격력 420%', cd:18, target:'전방 전체', desc:'여신의 빛을 모아 전방을 가르는 큰 일격입니다.' },
    { id:'roro-sig', name:'빛의 베기', size:'large', kind:'signature', kindKr:'전직 대표',
      learned: true, unlock:'기본으로 배웁니다.',
      dmg:'공격력 190%', cd:3.2, target:'전방 파동', desc:'검이 길게 빛나며 전방을 가로로 벱니다.' },
    { id:'miri-rain', name:'불꽃 비', size:'small', kind:'party', kindKr:'동료 스킬',
      learned: !!S.owned.miri, unlock:'미리가 파티에 합류하면 배웁니다.',
      dmg:'공격력 150%', cd:6.5, target:'밀집 범위', desc:'불꽃 탄환을 여럿 떨어뜨립니다.', heroId:'miri' },
    { id:'tani-hammer', name:'불꽃 망치', size:'small', kind:'party', kindKr:'동료 스킬',
      learned: !!S.owned.tani, unlock:'탄이가 파티에 합류하면 배웁니다.',
      dmg:'공격력 230%', cd:5.5, target:'전열 충격파', desc:'지면을 타고 가는 충격파를 보냅니다.', heroId:'tani' },
    { id:'haneul-spear', name:'번개 창', size:'small', kind:'party', kindKr:'동료 스킬',
      learned: !!S.owned.haneul, unlock:'하늘이 파티에 합류하면 배웁니다.',
      dmg:'공격력 280%', cd:8.1, target:'체력이 낮은 적', desc:'번개가 실린 화살로 약해진 적을 노립니다.', heroId:'haneul' },
    ...GACHA_POOL.filter(g => !['miri','tani','haneul'].includes(g.id)).map(g => {
      const h = HEROES[g.id];
      const def = skillDef(g.id);
      return {
        id: g.id+'-sig', name: h.skill, size:'small', kind:'party', kindKr:'동료 스킬',
        learned: !!S.owned[g.id], unlock: h.name+(hasBatchim(h.name)?'이':'가')+' 파티에 합류하면 배웁니다.',
        dmg:'공격력 '+Math.round(def.mul*100)+'%', cd: h.cd, target: TARGET_KR[h.target]||'전열',
        desc: (h.concept||h.name)+'의 대표 기술입니다. 속성은 '+h.el+'입니다.',
        heroId: g.id
      };
    }),
    { id:'job-light', name:'빛의 검무', size:'small', kind:'job', kindKr:'전직 가지',
      learned: S.branch==='light', unlock:'2차 전직에서 빛의 검사를 고르면 배웁니다 전투 사용은 다음 업데이트에서 열립니다.',
      dmg:'공격력 260%', cd:7, target:'전방 연속', desc:'빛이 감긴 검무로 앞줄을 여러 번 벤다.' },
    { id:'job-guard', name:'샘의 가호', size:'small', kind:'job', kindKr:'전직 가지',
      learned: S.branch==='guard', unlock:'2차 전직에서 샘의 수호자를 고르면 배웁니다 전투 사용은 다음 업데이트에서 열립니다.',
      dmg:'방어 강화', cd:12, target:'아군 전체', desc:'샘의 빛으로 파티의 방어를 잠시 올립니다.' },
    { id:'job-elem', name:'원소 연쇄', size:'small', kind:'job', kindKr:'전직 가지',
      learned: S.branch==='elem', unlock:'2차 전직에서 원소 검사를 고르면 배웁니다 전투 사용은 다음 업데이트에서 열립니다.',
      dmg:'공격력 240%', cd:8, target:'범위', desc:'불, 번개, 빛이 차례로 퍼집니다.' },
  ].map(s => {
    const hid = heroOfSkill(s.id);
    if (hid) s.dmg = '공격력 ' + Math.round(skillDef(hid).mul*100) + '%';
    // job/ultimate skills are not cast in battle yet, so they cannot be levelled
    return Object.assign(s, { level: lv(s.id), cost: 600 * (lv(s.id) + 1), upgradable: !!hid });
  });
}

function renderSkills() {
  const box = document.getElementById('skill-bento');
  if (!box) return;
  const cards = skillList().filter(s => s.kind !== 'party').map(s => {
    const cls = 'sk-tile '+s.size+(s.learned?'':' locked')+(s.kind==='ultimate'?' ultimate':'')+(s.kind==='signature'?' signature':'');
    return `<button type="button" class="${cls}" data-skid="${s.id}">
      ${s.learned?'':'<span class="lock">🔒</span>'}
      <div class="sk-kind">${s.kindKr}</div>
      <div class="sk-name">${s.name}</div>
      <div class="sk-meta">${s.learned ? ('Lv.'+s.level+' · '+s.cd+'초 · '+s.target) : ''}</div>
      ${s.learned?'':'<div class="sk-cond">'+s.unlock+'</div>'}
    </button>`;
  }).join('');
  if (updatePaneMarkup(box, cards)) {
    box.querySelectorAll('[data-skid]').forEach(b => b.onclick = () => openSkillSheet(b.dataset.skid));
  }
}

function openSkillSheet(id) {
  const s = skillList().find(x => x.id===id);
  if (!s) return;
  skillSheetOpen = true; skillSheetId = id;
  const sheet = document.getElementById('skill-sheet');
  if (sheet.showModal && !sheet.open) sheet.showModal();
  else sheet.classList.add('show');
  document.getElementById('sheet-name').textContent = s.name;
  document.getElementById('sheet-tag').textContent = s.kindKr + (s.learned ? ' · 배움' : ' · 미습득');
  document.getElementById('sheet-ico').textContent = s.name[0];
  document.getElementById('sheet-stats').innerHTML =
    `<li>피해량 ${s.dmg}</li><li>재사용 대기 ${s.cd}초</li>`+
    `<li>대상 ${s.target}</li><li>레벨 ${s.level}</li>`;
  const hid = s.heroId || (s.id.startsWith('miri')?'miri': s.id.startsWith('tani')?'tani': s.id.startsWith('haneul')?'haneul': null);
  let extra = '';
  if (hid && skillStarNotes(hid)) {
    const notes = skillStarNotes(hid);
    const rankStar = [3,5,8,10];
    const cur = (S.owned[hid]&&S.owned[hid].star)||0;
    extra = '<ul id="sheet-starups">'+rankStar.map(st => {
      const on = cur>=st;
      return '<li class="'+(on?'on':'lock')+'">'+(on?'✓ ':'잠김 ')+st+'성 · '+notes[st]+'</li>';
    }).join('')+'</ul>';
  }
  const un = document.getElementById('sheet-unlock');
  un.innerHTML = (s.learned ? s.desc : s.unlock) + extra;
  const def = hid ? skillDef(hid) : null;
  if (def && s.learned && hid && hid!=='roro') {
    document.getElementById('sheet-stats').innerHTML =
      `<li>피해량 공격력 ${Math.round(def.mul*100)}%</li><li>재사용 대기 ${Math.round(def.cd*10)/10}초</li>`+
      `<li>대상 ${s.target}</li><li>타격 ${def.hits}회</li>`;
  }
  const up = document.getElementById('sheet-up');
  if (!s.learned) {
    up.disabled = true;
    up.textContent = '아직 배우지 못했습니다';
  } else {
    if (!s.upgradable) { up.disabled = true; up.textContent = '아직 전투에 나오지 않는 스킬입니다'; }
    else if (s.level >= SKILL_LV_MAX) { up.disabled = true; up.textContent = '최고 레벨'; }
    else {
      up.disabled = S.gold < s.cost;
      up.textContent = '골드로 레벨 올리기 ('+fmt(s.cost)+')';
    }
  }
  startSkillPreview(s);
}

function closeSkillSheet() {
  skillSheetOpen = false; skillSheetId = null;
  const sheet = document.getElementById('skill-sheet');
  if (sheet.close && sheet.open) sheet.close();
  else sheet.classList.remove('show');
}

function levelSkill() {
  const s = skillList().find(x => x.id===skillSheetId);
  if (!s || !s.learned || !s.upgradable) return;
  if (s.level >= SKILL_LV_MAX) { toast('이미 최고 레벨입니다'); return; }
  if (S.gold < s.cost) { toast('골드가 부족합니다'); return; }
  S.gold -= s.cost;
  S.skillLv[s.id] = (S.skillLv[s.id]||1) + 1;
  save(); renderUI(); openSkillSheet(s.id);
  toast(s.name+' 레벨이 올랐습니다 (Lv.'+S.skillLv[s.id]+')');
}

function startSkillPreview(s) {
  const c = document.getElementById('sheet-preview');
  if (!c) return;
  const ctx = c.getContext('2d');
  const typ = s.id.includes('tani') ? 'shock' : s.id.includes('miri') || s.id.includes('elem') ? 'mbolt'
    : s.id.includes('haneul') ? 'arrow' : 'slashwave';
  skillPreviewTimer++;
  const gen = skillPreviewTimer;
  let t0 = performance.now();
  function frame(now) {
    if (gen !== skillPreviewTimer || !skillSheetOpen) return;
    const t = ((now - t0) / 1000) % 1.2;
    const W = c.width, H = c.height;
    ctx.fillStyle = '#4a8a4a'; ctx.fillRect(0,0,W,H);
    ctx.fillStyle = 'rgba(0,40,10,0.2)'; ctx.fillRect(0, H*0.7, W, H*0.3);
    ctx.fillStyle = '#3a2a16';
    ctx.beginPath(); ctx.ellipse(70, 86, 16, 6, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#7a5a30'; ctx.fillRect(62, 50, 16, 36);
    const k = t / 1.2;
    if (typ==='slashwave') {
      const x = 90 + k*220;
      ctx.strokeStyle = 'rgba(255,236,140,0.95)'; ctx.lineWidth=6;
      ctx.beginPath(); ctx.ellipse(x, 70, 28+k*16, 16, -0.3, -1, 1); ctx.stroke();
    } else if (typ==='shock') {
      const x = 90 + k*220;
      ctx.strokeStyle = 'rgba(255,180,60,0.95)'; ctx.lineWidth=5;
      for (let i=0;i<3;i++) { ctx.beginPath(); ctx.ellipse(x-i*18, 92, 22-i*3, 7+i, 0, 0, 7); ctx.stroke(); }
    } else if (typ==='mbolt') {
      const x = 90 + k*200, y = 70 + Math.sin(k*8)*6;
      const g = ctx.createRadialGradient(x,y,2,x,y,18);
      g.addColorStop(0,'#fff4c0'); g.addColorStop(0.4,'#c060ff'); g.addColorStop(1,'rgba(80,20,180,0)');
      ctx.fillStyle=g; ctx.beginPath(); ctx.arc(x,y,18,0,7); ctx.fill();
    } else {
      const x = 90 + k*210, y = 58 + k*20;
      ctx.save(); ctx.translate(x,y); ctx.rotate(0.15);
      ctx.fillStyle='#fff4c0'; ctx.beginPath(); ctx.moveTo(16,0); ctx.lineTo(0,-5); ctx.lineTo(0,5); ctx.fill();
      ctx.strokeStyle='#5a3a16'; ctx.beginPath(); ctx.moveTo(-12,0); ctx.lineTo(8,0); ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle='#e8f0d8'; ctx.font='12px '+GAME_FONT; ctx.fillText(s.name, 12, 18);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}


// Grade odds (percent) for the next roll when `pity` non-legend rolls have happened since the last legend.
function gachaOdds(pity) {
  const n = (pity||0) + 1;
  const legend = n > PITY_SOFT ? Math.min(100, GACHA_RATE[4] + PITY_STEP * (n - PITY_SOFT)) : GACHA_RATE[4];
  const k = (100 - legend) / (100 - GACHA_RATE[4]);   // other grades keep 58:30:10
  return { 1: GACHA_RATE[1]*k, 2: GACHA_RATE[2]*k, 3: GACHA_RATE[3]*k, 4: legend };
}
function pickFromGrade(rare) {
  const pool = GACHA_POOL.filter(x => x.rare===rare);
  return { ...(pool[Math.floor(Math.random()*pool.length)] || GACHA_POOL[0]) };
}
function rollGachaUnit() {
  const odds = gachaOdds(S.gachaPity);
  let r = Math.random()*100, rare = 1; // float leftover falls to the commonest grade
  for (const g of [4,3,2,1]) { if (r < odds[g]) { rare = g; break; } r -= odds[g]; }
  S.gachaPity = rare===4 ? 0 : (S.gachaPity||0) + 1;
  return pickFromGrade(rare);
}
function applyPullUnit(unit) {
  const res = { id: unit.id, name: unit.name, rare: unit.rare, isNew: false, shard: 0, star:1, starBefore:0 };
  if (!S.owned[unit.id]) {
    S.owned[unit.id] = { star:1, shards:(S.shardBank && S.shardBank[unit.id]) || 0 };
    if (S.shardBank) delete S.shardBank[unit.id];
    res.isNew = true;
    res.star = 1;
    if (S.owned[unit.id] && skinById(unit.id+'-base')) S.skins[unit.id+'-base'] = true;
    const comps = S.party.filter(x => x!=='roro');
    if (comps.length<3 && !S.party.includes(unit.id)) {
      S.party = ['roro', ...comps, unit.id];
      res.joined = true;
    }
  } else {
    const sh = DUP_SHARDS[unit.rare] || 1;
    S.owned[unit.id].shards = (S.owned[unit.id].shards||0)+sh;
    res.shard = sh;
    res.star = S.owned[unit.id].star;
    res.starBefore = S.owned[unit.id].star;
  }
  return res;
}
function pull(n, forced, free) {
  const cost = n===10?1000:100;
  if (free) {
    if (!freeSummonReady()) { toast('오늘 무료 소환은 이미 사용했습니다'); return null; }
    S.gachaFreeDay = seoulDay();
  } else if (!forced && S.star < cost) { toast('별 구슬이 부족합니다'); return null; }
  if (!forced && !free) S.star -= cost;
  if (!forced) missionAdd('summon', n);
  const units = [];
  for (let i=0;i<n;i++) {
    if (forced && forced[i]) units.push({ ...GACHA_POOL.find(x=>x.id===forced[i]) });
    else units.push(rollGachaUnit());
  }
  // 10-pull guarantee: hero or better. Does not touch the legend pity counter.
  if (n===10 && !forced && !units.some(u => u.rare>=3)) units[9] = pickFromGrade(3);
  const got = units.map(applyPullUnit);
  const joins = got.filter(g => g.joined);
  showGachaResult(got);
  if (joins.length) {
    const last = joins[joins.length-1];
    syncPartyCombat(last.id);
    renderSkillBar();
    applyArt();
  } else {
    syncPartyCombat();
  }
  save(); renderUI();
  return got;
}
function showGachaResult(got) {
  const box = document.getElementById('gacha-cards');
  // Lower grades flip first; hero and legend wait an extra beat (legend longest).
  const order = got.map((u,i) => i).sort((a,b) => got[a].rare - got[b].rare || a - b);
  box.innerHTML = got.map((u,i) => {
    const delay = (0.08 + order.indexOf(i)*0.11 + (u.rare>=3 ? 0.25 : 0) + (u.rare===4 ? 0.35 : 0)).toFixed(2);
    const cls = 'rcard r'+u.rare+(u.isNew?' is-new':' is-star')+(u.rare===4?' reveal-legend':u.rare===3?' reveal-hero':'');
    const res = u.isNew ? '신규 획득' : '+조각 x'+u.shard;
    const h = HEROES[u.id] || {};
    const el = h.el || '';
    const elMark = { '빛':'✦', '불':'🔥', '얼음':'❄', '번개':'⚡' }[el] || '•';
    return `<div class="${cls}"><div class="flip" style="animation-delay:${delay}s">
      <div class="back"></div>
      <div class="face">
        <div class="art"><img src="${spriteFor(u.id)||''}" alt="${u.name}"></div>
        <div class="cn">${u.name}</div>
        <div class="elr"><span class="el">${elMark} ${el}</span><span class="rb">${RARE_KR[u.rare]}</span></div>
        ${starRowHtml(u.star)}
        <div class="res">${res}</div>
      </div>
    </div></div>`;
  }).join('');
  const sum = document.getElementById('gacha-summary');
  if (sum) {
    const nw = got.filter(g=>g.isNew).map(g=>g.name);
    const sh = got.filter(g=>g.shard).length;
    const shTotal = got.reduce((t,g) => t + (g.shard||0), 0);
    const bits = [];
    if (nw.length) bits.push(josa(nw.join(', '),'이','가')+' 새로 합류했습니다.');
    if (sh) bits.push('중복 '+sh+'장은 조각 '+shTotal+'개로 들어갔습니다.');
    sum.textContent = bits.join(' ') || '소원 우물 결과입니다.';
  }
  document.getElementById('gacha-result').showModal();
  renderSummon();
}
// Daily free summon resets at midnight Asia/Seoul.
const SEOUL_DAY = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit' });
function seoulDay(now) { return SEOUL_DAY.format(now == null ? gameNow() : now); }
function freeSummonReady() { return S.gachaFreeDay !== seoulDay(); }
function renderSummonBadge() {
  const badge = document.getElementById('summon-badge');
  const btn = document.getElementById('btn-summon');
  if (!badge || !btn) return;
  const ready = freeSummonReady();
  badge.hidden = !ready;
  btn.setAttribute('aria-label', ready ? '소환, 오늘 무료 소환 가능' : '소환');
}
function renderSummon() {
  renderSummonBadge();
  if (!summonOpen) return;
  document.getElementById('summon-star-n').textContent = fmt(S.star);
  const free = document.getElementById('btn-pull-free');
  const ready = freeSummonReady();
  free.disabled = !ready;
  free.textContent = ready ? '무료 1회 소환 (0/1)' : '무료 소환 1/1 사용 · 내일 다시';
  renderGachaPity();
}
let summonOpen = false;
function openSummon() {
  if (typeof closeMail === 'function') closeMail();
  if (missionOpen) closeMission();
  summonOpen = true;
  const ov = document.getElementById('summon-overlay');
  const show = document.getElementById('summon-showcase');
  if (!show.childElementCount) {
    const isWide = window.innerWidth >= 600;
    const img = document.createElement('img');
    img.className = 'summon-bg';
    img.src = isWide ? ART.summonBgWide : ART.summonBgPortrait;
    img.alt = '';
    show.appendChild(img);
  }
  updateSummonBackground();
  ov.hidden = false;
  document.getElementById('phone').classList.add('summon-open');
  document.getElementById('btn-summon').setAttribute('aria-expanded', 'true');
  renderSummon();
  document.getElementById('summon-close').focus({ preventScroll: true });
}
function updateSummonBackground() {
  const show = document.getElementById('summon-showcase');
  const img = show.querySelector('.summon-bg');
  if (!img) return;
  const src = window.innerWidth >= 600 ? ART.summonBgWide : ART.summonBgPortrait;
  if (img.src !== src) img.src = src;
  show.style.setProperty('--summon-image', `url("${src}")`);
}
function closeSummon() {
  const res = document.getElementById('gacha-result');
  if (res.open) { res.close(); return; }   // close the result first, then the screen
  const odds = document.getElementById('gacha-odds');
  if (odds.open) odds.close();
  summonOpen = false;
  document.getElementById('summon-overlay').hidden = true;
  document.getElementById('phone').classList.remove('summon-open');
  const btn = document.getElementById('btn-summon');
  btn.setAttribute('aria-expanded', 'false');
  btn.focus({ preventScroll: true });
}
function renderGachaPity() {
  const el = document.getElementById('gacha-pity');
  if (!el) return;
  const pity = S.gachaPity||0;
  el.textContent = '전설 천장 ' + pity + '/' + PITY_HARD + (pity >= PITY_SOFT ? ' · 전설 확률이 높아지는 구간입니다' : '');
  el.classList.toggle('soft', pity >= PITY_SOFT);
  const op = document.getElementById('odds-pity');
  if (op) op.textContent = '현재 ' + el.textContent;
}
function fmtRate(v) { return (Math.round(v*10)/10) + '%'; }
function openGachaOdds() {
  const names = g => GACHA_POOL.filter(x => x.rare===g).map(x => x.name).join(', ');
  const rows = [1,2,3,4].map(g => `<tr><th scope="row"><span class="rb r${g}">${RARE_KR[g]}</span></th><td>${fmtRate(GACHA_RATE[g])}</td><td>${fmtRate(GACHA_RATE[g]/GACHA_POOL.filter(x=>x.rare===g).length)}</td><td>${DUP_SHARDS[g]}개</td></tr>`).join('');
  const soft = [PITY_SOFT+1, PITY_SOFT+2, PITY_HARD-1].map(n => n+'회 '+fmtRate(gachaOdds(n-1)[4])).join(' · ');
  document.getElementById('gacha-odds-body').innerHTML =
    `<table class="odds"><thead><tr><th>등급</th><th>확률</th><th>1명당</th><th>중복 조각</th></tr></thead><tbody>${rows}</tbody></table>
     <ul class="odds-notes">
       <li>1회 별 구슬 100개, 10회 1,000개입니다. 등급을 먼저 고른 뒤 그 등급 안에서 똑같은 확률로 한 명이 나옵니다.</li>
       <li>전설 천장: 전설이 아닌 뽑기가 ${PITY_SOFT}회를 넘으면 회차마다 전설 확률이 ${PITY_STEP}%p씩 오릅니다 (${soft}). ${PITY_HARD}회째는 전설이 확정됩니다. 전설이 나오면 0회부터 다시 셉니다. 나머지 등급은 ${GACHA_RATE[1]}:${GACHA_RATE[2]}:${GACHA_RATE[3]} 비율로 줄어듭니다.</li>
       <li>10회 뽑기에서 영웅 이상이 한 장도 없으면 마지막 장이 영웅으로 바뀝니다. 이 보정은 전설 천장 횟수를 바꾸지 않습니다.</li>
     </ul>
     <p class="odds-pool">${[1,2,3,4].map(g => '<b>'+RARE_KR[g]+'</b> '+names(g)).join('<br>')}</p>`;
  renderGachaPity();
  document.getElementById('gacha-odds').showModal();
}

function startStarUp(id) {
  if (starFx) return;
  if (!canStarUp(id)) {
    const o = S.owned[id];
    if (!o) return;
    if (o.star>=STAR_MAX) toast('이미 최대 성급입니다');
    else if (o.star>=5 && S.gold < ultGoldNeed(id)) toast('골드가 부족합니다');
    else toast('조각이 부족합니다');
    return;
  }
  const o = S.owned[id];
  const from = o.star, to = from+1;
  const need = shardNeed(id), gold = ultGoldNeed(id);
  const before = { star: from, atk: heroCombatStats(id).atk, hp: heroCombatStats(id).hp, mul: heroStarMul(id) };
  o.shards -= need;
  if (gold) S.gold -= gold;
  o.star = to;
  const after = { star: to, atk: heroCombatStats(id).atk, hp: heroCombatStats(id).hp, mul: heroStarMul(id) };
  const skillNote = SKILL_STAR_NOTES[id] && SKILL_STAR_NOTES[id][to];
  starFx = { id, from, to, ult: to>=6, before, after, skillNote, t0: performance.now(), phase:'charge', lit:0, cracked:false };
  const ov = document.getElementById('star-overlay');
  ov.className = 'show charge'+(starFx.ult?' ult':'');
  const img = document.getElementById('star-hero');
  const src = spriteFor(id);
  if (src && img) img.src = src;
  document.getElementById('star-name').textContent = HEROES[id].name + (starFx.ult?' 궁극 강화':' 성급 강화');
  document.getElementById('star-row-live').innerHTML = starRowHtml(from);
  document.getElementById('star-flare').className = '';
  document.getElementById('star-result').style.display = '';
  renderCurrencies();
}
function tickStarUp() {
  if (!starFx || starFx.phase!=='charge') return;
  const t = (performance.now()-starFx.t0)/1000;
  const dur = starFx.ult ? 2.1 : 1.5;
  const steps = starFx.ult ? 5 : Math.min(5, starFx.to);
  const stepT = (starFx.ult?1.1:0.9)/Math.max(1,steps);
  const n = Math.min(steps, Math.floor(t/stepT)+1);
  if (n !== starFx.lit) {
    starFx.lit = n;
    if (starFx.ult) {
      document.getElementById('star-row-live').innerHTML = starRowHtml(starFx.from);
      const sts = document.querySelectorAll('#star-row-live .st');
      const idx = starFx.to-6;
      if (sts[idx] && t > 0.7) {
        sts[idx].classList.add('crack');
        starFx.cracked = true;
      }
    } else {
      document.getElementById('star-row-live').innerHTML = starRowHtml(Math.min(starFx.to, n));
    }
  }
  if (t >= (starFx.ult?1.15:0.85) && !starFx.flared) {
    starFx.flared = true;
    const fl = document.getElementById('star-flare');
    fl.classList.remove('boom'); void fl.offsetWidth; fl.classList.add('boom');
  }
  if (t >= dur) showStarResult();
}
function showStarResult() {
  if (!starFx) return;
  starFx.phase = 'result';
  syncPartyCombat();
  const ov = document.getElementById('star-overlay');
  ov.className = 'show result'+(starFx.ult?' ult':'');
  document.getElementById('star-outcome').textContent = starFx.ult ? '궁극 강화!' : '성급 강화!';
  document.getElementById('star-row-done').innerHTML = starRowHtml(starFx.to);
  const b = starFx.before, a = starFx.after;
  document.getElementById('star-card').innerHTML =
    '<div class="pair"><span>성급</span><span>'+b.star+'성 → <b>'+a.star+'성</b></span></div>'+
    '<div class="pair"><span>전투 보정</span><span>'+starMulLabel(b.star)+' → <b>'+starMulLabel(a.star)+'</b></span></div>'+
    '<div class="pair"><span>공격력</span><span>'+fmt(b.atk)+' → <b>'+fmt(a.atk)+'</b></span></div>'+
    '<div class="pair"><span>체력</span><span>'+fmt(b.hp)+' → <b>'+fmt(a.hp)+'</b></span></div>'+
    (starFx.skillNote ? '<div class="skill-up">대표 스킬: '+starFx.skillNote+'</div>' : '');
  save(); renderUI();
}
function closeStarFx() {
  starFx = null;
  const ov = document.getElementById('star-overlay');
  if (ov) ov.className = '';
  renderUI();
}
function skipStarUp() {
  if (!starFx) return;
  if (starFx.phase==='charge') showStarResult();
  else closeStarFx();
}

function buy(what) {
  if (what==='plus') {
    if (S.stone<PLUS_PRICE.stone || S.gold<PLUS_PRICE.gold) { toast('재화가 부족합니다'); return; }
    S.stone-=PLUS_PRICE.stone; S.gold-=PLUS_PRICE.gold; S.plusTicket++; toast('강화 플러스권을 샀습니다');
  } else if (what==='protect') {
    if (S.stone<50 || S.gold<1500) { toast('재화가 부족합니다'); return; }
    S.stone-=50; S.gold-=1500; S.protect++; toast('보호 주문서를 샀습니다');
  } else if (what==='restore') {
    if (S.stone<150 || S.gold<5000) { toast('재화가 부족합니다'); return; }
    S.stone-=150; S.gold-=5000; S.restore++; toast('복원석을 샀습니다');
  } else if (what==='safeline') {
    const broken = SLOTS.filter(s=>S.gear[s].broken);
    if (!broken.length) { toast('파손된 장비가 없습니다'); return; }
    if (S.safeTicket > 0) S.safeTicket--;   // monthly attendance voucher pays for it
    else if (S.stone<40 || S.gold<1000) { toast('재화가 부족합니다'); return; }
    else { S.stone-=40; S.gold-=1000; }
    const s = S.selSlot && S.gear[S.selSlot].broken ? S.selSlot : broken[0];
    S.gear[s].broken=false; S.gear[s].lv=Math.min(S.gear[s].lv,20);
    toast(josa(SLOT_KR[s],'을','를')+' 안전선으로 복구했습니다');
  }
  save(); renderUI();
}

function useRestore() {
  const s = S.selSlot;
  if (!S.gear[s].broken) { toast('파손된 부위가 아닙니다'); return; }
  if (S.restore<=0) { toast('복원석이 없습니다'); return; }
  S.restore--; S.gear[s].broken=false;
  toast(josa(SLOT_KR[s],'을','를')+' 복원했습니다');
  save(); renderUI();
}

// #59 C-4: tabs open with progress (highest cleared step); the guide walks a new player through each one.
const TAB_LABEL = { battle:'전투', enhance:'강화', train:'훈련', party:'동료', skill:'전직', shop:'상점' };
const UNLOCKS = {
  train: { stage:1, step:5, when:'1-5를 지나면', opened:'훈련 탭이 열렸습니다' },
  party: { stage:3, step:0, when:'3스테이지에 도착하면', opened:'동료 탭과 소환이 열렸습니다' },
  shop:  { stage:5, step:0, when:'5스테이지에 도착하면', opened:'상점 탭이 열렸습니다' },
  skill: { stage:10, step:0, when:'10스테이지에 도착하면', opened:'전직 탭이 열렸습니다' },
};
function tabOpen(tab) {
  const u = UNLOCKS[tab];
  return !u || S.tutorial < 0 || S.highest.stage > u.stage || (S.highest.stage === u.stage && S.highest.step >= u.step);
}
let openTabs = null;
function renderUnlocks() {
  const open = Object.keys(UNLOCKS).filter(tabOpen);
  const fresh = openTabs ? open.find(t => !openTabs.includes(t)) : null;
  if (fresh) toast(UNLOCKS[fresh].opened);
  openTabs = open;
  document.querySelectorAll('.navbtn').forEach(b => {
    const on = tabOpen(b.dataset.tab);
    b.classList.toggle('locked', !on);
    if (on) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true');
  });
  document.getElementById('btn-summon').hidden = !tabOpen('party');
}

// Action steps point at the tab first when the player is elsewhere; wait steps only show on their own tab.
const TUTORIAL = [
  { tab:'enhance', at:'#btn-enh', say:'강화를 눌러 장비를 강해지게 해 보세요.', done: () => SLOTS.some(s => S.gear[s].lv >= 1) },
  { tab:'battle', wait:true, at:'#stagebar', say:'좋아요! 로로는 자동으로 싸웁니다. 1-5를 지나면 훈련이 열립니다.', done: () => tabOpen('train') },
  { tab:'train', at:'[data-train=atk]', say:'공격력 훈련을 한 번 올려 보세요.', done: () => S.train.atk >= 1 },
  { tab:'battle', wait:true, at:'#stagebar', say:'3스테이지에 도착하면 동료를 소환할 수 있습니다.', done: () => tabOpen('party') },
  { at: () => summonOpen ? '#btn-pull-free' : '#btn-summon', say: () => summonOpen ? '무료 1회 소환으로 첫 동료를 만나 보세요.' : '소환을 눌러 보세요.', done: () => Object.keys(S.owned).length >= 2 },
  { tab:'party', at:'#roster-list', say:'새 동료를 눌러 파티에 넣어 보세요.', done: () => S.party.length >= 2 },
  { tab:'battle', wait:true, at:'#stagebar', say:'5스테이지에서 상점이, 10스테이지에서 전직이 열립니다.', done: () => tabOpen('skill') },
  { tab:'skill', ack:true, at:'#pane-skill .sec-title', say:'전직 조건을 확인해 보세요. 안내는 여기까지입니다.', done: () => false },
];
function endTutorial() { S.tutorial = TUTORIAL.length; save(); renderTutor(); }
function renderTutor() {
  const box = document.getElementById('tutor');
  let moved = false;
  while (S.tutorial >= 0 && S.tutorial < TUTORIAL.length && TUTORIAL[S.tutorial].done()) { S.tutorial++; moved = true; }
  if (moved) save();
  const step = S.tutorial >= 0 && TUTORIAL[S.tutorial];
  const away = step && step.tab && S.tab !== step.tab;
  const sel = step && (away ? (step.wait ? null : '.navbtn[data-tab=' + step.tab + ']') : (typeof step.at === 'function' ? step.at() : step.at));
  const el = sel && document.querySelector(sel);
  const r = el && el.getBoundingClientRect();
  // Hide when the target is covered (another overlay, scrolled out of its pane) rather than pointing at nothing.
  const hit = r && r.width && document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 20));
  if (!hit || !(el === hit || el.contains(hit))) { box.hidden = true; return; }
  const say = away ? TAB_LABEL[step.tab] + ' 탭을 눌러 보세요.' : (typeof step.say === 'function' ? step.say() : step.say);
  const text = document.getElementById('tutor-text');
  if (text.textContent !== say) text.textContent = say;
  document.getElementById('tutor-ok').hidden = !(step.ack && !away);
  box.hidden = false;
  const ph = document.getElementById('phone').getBoundingClientRect();
  const ring = document.getElementById('tutor-ring'), bub = document.getElementById('tutor-bubble');
  Object.assign(ring.style, { left: r.left - ph.left - 4 + 'px', top: r.top - ph.top - 4 + 'px', width: r.width + 8 + 'px', height: Math.min(r.height, 120) + 8 + 'px' });
  const bw = bub.offsetWidth, bh = bub.offsetHeight;
  const below = r.top - ph.top < ph.height / 2;
  bub.style.left = Math.max(8, Math.min(ph.width - bw - 8, r.left - ph.left + r.width / 2 - bw / 2)) + 'px';
  bub.style.top = (below ? r.top - ph.top + Math.min(r.height, 120) + 12 : r.top - ph.top - bh - 12) + 'px';
}

function setTab(tab, focusContent = false) {
  if (!tabOpen(tab)) { toast(TAB_LABEL[tab] + ' 탭은 ' + UNLOCKS[tab].when + ' 열립니다'); return; }
  if (S.tab === 'train' && tab !== 'train') stopTrainHold();
  S.tab = tab;
  if (tab === 'skill' && !S.jobIntroSeen) {
    S.jobIntroSeen = true;
    toast('전직 화면에서 로로의 다음 목표와 필요한 조건을 확인하세요.');
    save();
  }
  document.querySelectorAll('.navbtn').forEach(b => {
    const selected = b.dataset.tab === tab;
    b.classList.toggle('on', selected);
    if (selected) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  const panel = document.getElementById('panel');
  const fw = document.getElementById('field-wrap');
  const battleTab = tab === 'battle';
  const pane = battleTab ? null : document.getElementById('pane-' + tab);
  document.querySelectorAll('#panel .pane').forEach(p => p.classList.toggle('on', p === pane));
  panel.classList.toggle('battle-mode', battleTab);
  fw.classList.toggle('compact', !battleTab);
  if (tab==='skill' && skillSheetOpen) closeSkillSheet();
  renderUI();
  const main = document.getElementById('game-main');
  main.classList.toggle('pane-mode', !battleTab);
  main.scrollTop = 0;
  if (pane) pane.scrollTop = 0;
  if (focusContent) (pane || fw).focus({ preventScroll: true });
}

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

function farmStepForOffline() {
  // already cleared steps only, no boss
  let stage = S.stage, step = S.step;
  if (!S.farmBoss && !S.pendingStage) {
    if (step===1 && stage>1) { stage -= 1; step = 20; }
    else if (step>1) step -= 1;
  }
  if (step===10 || step===20) step -= 1;   // never farm a boss step
  return { stage, step };
}

const OFFLINE_MIN_MS = 2 * 60000;
const OFFLINE_STEPS_PER_HOUR = 100;
const OFFLINE_STAR_PER_HOUR = 15;
const CHEST_FILL_MS = 30 * 60000;
const CHEST_MAX = 4;
// Rewards for farming already-cleared normal steps for `hours` (offline popup and idle chest share this).
function idleReward(hours, stage, step) {
  const steps = hours * OFFLINE_STEPS_PER_HOUR;
  return {
    hours, stage, step,
    gold: Math.floor(steps * 110 * stage),
    stone: Math.floor(steps * (1 + Math.floor((stage-1)/10))),
    exp: Math.floor(steps * (8+stage)),
    star: Math.floor(hours * OFFLINE_STAR_PER_HOUR),
    doubled: false,
  };
}
function grantIdle(r) {
  S.gold += r.gold; S.stone += r.stone; S.star += r.star;
  addExp(r.exp);
  return storeGearList(Array.isArray(r.gear) ? r.gear.filter(it => validGearItem(it) && SLOTS.includes(it.slot)) : []);
}
function grantOffline() {
  if (S.pendingOffline) { showOfflineModal(); return; }
  const now = gameNow();
  const last = S.lastSeen || now;
  if (now < last) return;   // clock rolled back: no reward and lastSeen stays put
  // Never pay more than the server saw pass since its last save (a forwarded device clock or edited lastSeen).
  const ms = Math.min(now - last, window.__serverSavedAt ? Math.max(0, now - window.__serverSavedAt) : Infinity);
  if (ms < OFFLINE_MIN_MS) return;
  const hours = Math.min(S.offlineCapHours || 8, ms / 3600000);
  const { stage, step } = farmStepForOffline();
  S.pendingOffline = idleReward(hours, stage, step);
  // Rolled once and saved with the reward, so reopening the popup never changes the result (#33).
  S.pendingOffline.gear = rollIdleGear(hours, stage, step);
  save();
  showOfflineModal();
}
function idleRewardHtml(r) {
  const row = (art, label, v) => `<li><img src="${ART[art]||''}" alt=""><span>${label}</span><b>${fmt(v)}</b></li>`;
  const gear = Array.isArray(r.gear) ? r.gear : [];
  let gearRow = '';
  if (gear.length) {
    const best = gear.reduce((a, b) => b.grade > a.grade ? b : a);
    const counts = [4, 3, 2, 1].filter(g => gear.some(it => it.grade === g)).map(g => GEAR_GRADES[g].name + ' ' + gear.filter(it => it.grade === g).length).join(' · ');
    gearRow = `<li class="idle-gear g${best.grade}"><img src="${ART[best.slot]||''}" alt=""><span>획득 장비<small>${counts}</small></span><b>${gear.length}개</b></li>`;
  }
  return `<ul class="idle-rewards">${row('gold','골드',r.gold)}${row('stone','샘빛돌',r.stone)}${row('star','별 구슬',r.star)}${row('exp','경험치',r.exp)}${gearRow}</ul>`;
}
function showOfflineModal() {
  const r = S.pendingOffline;
  if (!r) return;
  const h = Math.floor(r.hours), m = Math.floor((r.hours-h)*60);
  document.getElementById('offline-body').innerHTML =
    `<p>이미 클리어한 ${r.stage}-${r.step} 스텝을 약 ${h}시간 ${m}분 동안 반복 사냥한 보상입니다. 보스는 포함되지 않습니다.${r.doubled ? ' <b>2배 적용됨</b>' : ''}</p>` + idleRewardHtml(r);
  document.getElementById('offline-double').hidden = !!r.doubled;
  const dlg = document.getElementById('offline-modal');
  if (!dlg.open) dlg.showModal();
}
function claimOffline() {
  const r = S.pendingOffline;
  if (!r) return;
  const gear = grantIdle(r);
  S.pendingOffline = null;
  S.lastSeen = gameNow();
  save();
  document.getElementById('offline-modal').close();
  toast('자리 비움 보상을 받았습니다' + (gear.count ? ' · ' + gearSummaryText(gear) : ''));
  renderUI();
}
// Ad slot only: no SDK yet. Succeeds instantly in ?test builds.
function watchRewardedAd(cb) {
  if (TEST_MODE) cb();
  else toast('광고 준비 중입니다');
}
function doubleOffline() {
  const r = S.pendingOffline;
  if (!r || r.doubled) return;
  watchRewardedAd(() => {
    if (!S.pendingOffline || S.pendingOffline.doubled) return;
    for (const k of ['gold','stone','star','exp']) r[k] *= 2;
    r.doubled = true;
    save();
    showOfflineModal();
  });
}

// Idle chest: fills while the page is alive. Each tick adds at most CHEST_TICK_CAP so time spent
// frozen/closed is paid only by the offline popup, never twice.
const CHEST_TICK_CAP = 65000;
let chestLastTick = Date.now();
function tickChest(now) {
  now = now == null ? Date.now() : now;
  const dt = Math.max(0, Math.min(CHEST_TICK_CAP, now - chestLastTick));
  chestLastTick = now;
  addChestTime(dt);
}
function addChestTime(dt) {
  if (S.chestStored >= CHEST_MAX) { S.chestAccMs = 0; return; }
  S.chestAccMs = (S.chestAccMs||0) + dt;
  while (S.chestAccMs >= CHEST_FILL_MS && S.chestStored < CHEST_MAX) { S.chestAccMs -= CHEST_FILL_MS; S.chestStored++; }
  if (S.chestStored >= CHEST_MAX) S.chestAccMs = 0;
  renderChest();
}
function renderChest() {
  const btn = document.getElementById('idle-chest');
  if (!btn) return;
  const full = S.chestStored >= CHEST_MAX;
  const pct = full ? 100 : Math.floor(100 * (S.chestAccMs||0) / CHEST_FILL_MS);
  btn.style.setProperty('--fill', pct + '%');
  btn.classList.toggle('ready', S.chestStored > 0);
  btn.classList.toggle('full', full);
  document.getElementById('idle-chest-n').textContent = full ? '가득' : S.chestStored + '/' + CHEST_MAX;
  const left = Math.ceil((CHEST_FILL_MS - (S.chestAccMs||0)) / 60000);
  btn.setAttribute('aria-label', '방치 상자, ' + S.chestStored + '회분 쌓임' + (full ? ', 가득 참' : ', 다음까지 ' + left + '분'));
}
function claimChest() {
  const n = S.chestStored;
  if (!n) { toast('상자가 아직 차지 않았습니다 · 30분마다 1회분'); return; }
  const { stage, step } = farmStepForOffline();
  const r = idleReward(0.5 * n, stage, step);
  r.star = n * Math.floor(0.5 * OFFLINE_STAR_PER_HOUR);   // 7 per charge, as the spec rounds per 30 min
  r.gear = rollIdleGear(r.hours, stage, step);
  const gear = grantIdle(r);
  S.chestStored = 0;
  save();
  renderChest();
  toast('방치 상자 ' + n + '회분: 골드 ' + fmt(r.gold) + ' · 샘빛돌 ' + fmt(r.stone) + ' · 별 구슬 ' + r.star + (gear.count ? ' · ' + gearSummaryText(gear) : ''));
  renderUI();
}


const MAIL_REWARD_KR = { gold:'골드', stone:'샘빛돌', star:'별 구슬' };
const MAIL_DAY = 86400000;

function makeSeedMails(now) {
  now = now || gameNow();
  return [
    {
      id: 'open-gold', title: '오픈 기념 선물', sender: '운영팀',
      message: '여신의 샘이 문을 열었습니다. 모험의 시작을 응원하며 골드를 보냅니다.',
      rewards: [{ typ:'gold', amount:100000 }],
      createdAt: now, expireAt: now + 7*MAIL_DAY, claimed: false
    },
    {
      id: 'login-gold', title: '접속 감사 선물', sender: '운영팀',
      message: '오늘도 찾아 주셔서 고맙습니다. 작은 골드를 보냅니다.',
      rewards: [{ typ:'gold', amount:50000 }],
      createdAt: now, expireAt: now + 5*MAIL_DAY, claimed: false
    },
    {
      id: 'week-gold', title: '주간 보상', sender: '운영팀',
      message: '이번 주 모험을 응원하며 골드를 보냅니다.',
      rewards: [{ typ:'gold', amount:30000 }],
      createdAt: now, expireAt: now + 3*MAIL_DAY, claimed: false
    },
    {
      id: 'enhance-stone', title: '강화 지원', sender: '운영팀',
      message: '장비 강화를 돕기 위해 샘빛돌을 보냅니다.',
      rewards: [{ typ:'stone', amount:500 }],
      createdAt: now, expireAt: now + 7*MAIL_DAY, claimed: false
    },
    {
      id: 'wish-star', title: '소원 우물 지원', sender: '운영팀',
      message: '새로운 동료를 만날 수 있도록 별 구슬을 보냅니다.',
      rewards: [{ typ:'star', amount:300 }],
      createdAt: now, expireAt: now + 7*MAIL_DAY, claimed: false
    }
  ];
}

function ensureMail() {
  if (!S.mail || typeof S.mail !== 'object') S.mail = { items: [], seeded: false };
  if (!Array.isArray(S.mail.items)) S.mail.items = [];
  if (!S.mail.seeded) {
    S.mail.items = makeSeedMails();
    S.mail.seeded = true;
  }
}

function reseedMail() {
  ensureMail();
  S.mail.items = makeSeedMails();
  S.mail.seeded = true;
  save();
  renderMailBadge();
  if (document.getElementById('phone').classList.contains('mail-open')) renderMailList();
  toast('테스트 우편을 다시 넣었습니다.');
}

function mailUnclaimedCount(now) {
  ensureMail();
  now = now || gameNow();
  return S.mail.items.filter(m => !m.claimed && (m.expireAt||0) > now).length;
}

function renderMailBadge() {
  const badge = document.getElementById('mail-badge');
  const btn = document.getElementById('btn-mail');
  if (!badge || !btn) return;
  const n = mailUnclaimedCount();
  if (n <= 0) {
    badge.hidden = true;
    badge.textContent = '0';
    btn.setAttribute('aria-label', '우편함');
  } else {
    badge.hidden = false;
    badge.textContent = n > 9 ? '9+' : String(n);
    btn.setAttribute('aria-label', '우편함, 받지 않은 우편 ' + n + '통');
  }
}

function mailExpiryText(m, now) {
  if (m.claimed) return '수령 완료';
  const left = (m.expireAt||0) - now;
  if (left <= 0) return '기간 만료';
  const days = Math.ceil(left / MAIL_DAY);
  if (days >= 1) return days + '일 남음';
  const hours = Math.max(1, Math.ceil(left / 3600000));
  return hours + '시간 남음';
}

function mailRewardLabel(r) {
  if (r.typ === 'gear') return r.item ? gearItemName(r.item) : '장비';
  const name = MAIL_REWARD_KR[r.typ] || r.typ;
  const n = (r.amount||0).toLocaleString('ko-KR');
  return name + ' ' + n;
}

function formatMailToast(got) {
  const parts = [];
  if (got.gold) parts.push('골드 ' + got.gold.toLocaleString('ko-KR'));
  if (got.stone) parts.push('샘빛돌 ' + got.stone.toLocaleString('ko-KR') + '개');
  if (got.star) parts.push('별 구슬 ' + got.star.toLocaleString('ko-KR') + '개');
  if (!parts.length) return '보상을 받았습니다.';
  const last = parts[parts.length-1];
  const ch = last.charAt(last.length-1);
  const code = ch.charCodeAt(0);
  const particle = (code >= 0xAC00 && code <= 0xD7A3)
    ? (hasBatchim(ch) ? '을' : '를')
    : '을';
  return parts.join(', ') + particle + ' 받았습니다.';
}

function layoutMailOverlay() {
  const hud = document.getElementById('hud');
  const phone = document.getElementById('phone');
  if (!hud || !phone) return;
  const pr = phone.getBoundingClientRect();
  const hr = hud.getBoundingClientRect();
  const top = Math.max(0, Math.round(hr.bottom - pr.top + 6));
  phone.style.setProperty('--mail-top', top + 'px');
}

function openMail() {
  ensureMail();
  const phone = document.getElementById('phone');
  const ov = document.getElementById('mail-overlay');
  const btn = document.getElementById('btn-mail');
  layoutMailOverlay();
  renderMailList();
  ov.hidden = false;
  phone.classList.add('mail-open');
  if (btn) btn.setAttribute('aria-expanded', 'true');
}

function closeMail() {
  const phone = document.getElementById('phone');
  const ov = document.getElementById('mail-overlay');
  const btn = document.getElementById('btn-mail');
  phone.classList.remove('mail-open');
  ov.hidden = true;
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

// Leaderboard (#34): cloud builds only (window.__cloudRank comes from cloud-runtime.js).
let rankBoard = 'stage';
let rankSeq = 0;
function openRank() {
  if (!window.__cloudRank) return;
  if (document.getElementById('phone').classList.contains('mail-open')) closeMail();
  layoutMailOverlay();
  document.getElementById('rank-overlay').hidden = false;
  document.getElementById('phone').classList.add('rank-open');
  document.getElementById('btn-rank').setAttribute('aria-expanded', 'true');
  renderRank();
}
function closeRank() {
  document.getElementById('phone').classList.remove('rank-open');
  document.getElementById('rank-overlay').hidden = true;
  document.getElementById('btn-rank').setAttribute('aria-expanded', 'false');
}
function rankScoreText(row) {
  if (rankBoard === 'stage') return row.detail ? `${row.detail.stage}-${row.detail.step}` : '';
  return fmt(Number(row.score));
}
function rankRow(row, mine) {
  const li = document.createElement('li');
  li.className = 'rank-row' + (row.rank <= 3 ? ' r' + row.rank : '') + (mine ? ' mine' : '');
  const no = document.createElement('span'); no.className = 'rank-no';
  if (row.rank === 1 && ART.hudRank) { const img = document.createElement('img'); img.src = ART.hudRank; img.alt = '1위'; no.append(img); }
  else no.textContent = row.rank;
  const name = document.createElement('span'); name.className = 'rank-name'; name.textContent = row.nickname;
  const score = document.createElement('span'); score.className = 'rank-score'; score.textContent = rankScoreText(row);
  li.append(no, name, score);
  return li;
}
async function renderRank() {
  const seq = ++rankSeq;
  const list = document.getElementById('rank-list');
  const meBox = document.getElementById('rank-me');
  document.querySelectorAll('#rank-tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.board === rankBoard)));
  list.innerHTML = '<li class="rank-empty">불러오는 중…</li>';
  meBox.textContent = '';
  let data;
  try { data = await window.__cloudRank.leaderboard(rankBoard); }
  catch { if (seq === rankSeq) list.innerHTML = '<li class="rank-empty">랭킹을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</li>'; return; }
  if (seq !== rankSeq) return; // a newer tab request won
  const me = data.me || {};
  list.replaceChildren(...(data.top || []).map(row => rankRow(row, me.nickname && row.nickname === me.nickname)));
  if (!list.children.length) list.innerHTML = '<li class="rank-empty">아직 순위에 오른 모험가가 없습니다.</li>';
  if (data.guest) {
    meBox.textContent = '게스트 계정은 랭킹에 오르지 않습니다. 설정에서 Google이나 이메일 계정을 연결하면 참여할 수 있습니다.';
  } else if (!me.nickname) {
    meBox.innerHTML = '랭킹에 표시할 닉네임을 정해 주세요. 한글은 2~10자, 영문·숫자는 4~16자입니다.' +
      '<form id="rank-nick-form"><input id="rank-nick" maxlength="16" autocomplete="off" aria-label="닉네임"><button type="submit">등록</button></form><p class="err" id="rank-nick-err" role="alert"></p>';
    document.getElementById('rank-nick-form').onsubmit = submitNickname;
  } else if (me.rank == null) {
    meBox.innerHTML = '<b></b> · 아직 기록이 없습니다. 다음 클라우드 저장 때 반영됩니다.';
    meBox.querySelector('b').textContent = me.nickname;
  } else {
    meBox.innerHTML = '내 순위 <b></b>위 · <span></span> · ';
    meBox.querySelector('b').textContent = me.rank;
    meBox.querySelector('span').textContent = rankScoreText(me);
    meBox.append(me.nickname);
  }
}
async function submitNickname(e) {
  e.preventDefault();
  const input = document.getElementById('rank-nick');
  const err = document.getElementById('rank-nick-err');
  const name = input.value.trim();
  const problem = nicknameError(name);
  if (problem) { err.textContent = problem; return; }
  const btn = e.target.querySelector('button'); btn.disabled = true; err.textContent = '';
  let result;
  try { result = await window.__cloudRank.setNickname(name); } catch { result = { error: 'network' }; }
  btn.disabled = false;
  const messages = { nickname_taken: '이미 쓰는 닉네임입니다.', guest_not_allowed: '게스트 계정은 닉네임을 정할 수 없습니다.', invalid_nickname: result.message };
  if (result.error) { err.textContent = messages[result.error] || '등록하지 못했습니다. 잠시 후 다시 시도해 주세요.'; return; }
  toast('닉네임을 등록했습니다');
  renderRank();
}

function renderMailList() {
  ensureMail();
  const now = gameNow();
  const list = document.getElementById('mail-list');
  const allBtn = document.getElementById('mail-claim-all');
  const items = S.mail.items.slice().sort((a,b) => {
    const ac = a.claimed || (a.expireAt||0) <= now ? 1 : 0;
    const bc = b.claimed || (b.expireAt||0) <= now ? 1 : 0;
    if (ac !== bc) return ac - bc;
    return (b.createdAt||0) - (a.createdAt||0);
  });
  list.innerHTML = items.map(m => {
    const expired = !m.claimed && (m.expireAt||0) <= now;
    const cls = 'mail-row' + (m.claimed ? ' claimed' : '') + (expired ? ' expired' : '');
    const first = m.rewards && m.rewards[0];
    const primary = (first && first.typ) || 'gold';
    const ico = ART[primary === 'gear' && first.item ? first.item.slot : primary] || '';
    const chips = (m.rewards||[]).map(r =>
      `<span class="mail-chip${r.typ === 'gear' && r.item ? ' g' + r.item.grade : ''}"><img src="${ART[r.typ === 'gear' && r.item ? r.item.slot : r.typ]||''}" alt="">${mailRewardLabel(r)}</span>`
    ).join('');
    const btnLab = m.claimed ? '수령 완료' : (expired ? '기간 만료' : '받기');
    const dis = (m.claimed || expired) ? ' disabled' : '';
    return `<article class="${cls}" data-id="${m.id}">
      <div class="mail-ico"><img src="${ico}" alt=""></div>
      <div class="mail-body">
        <div class="mail-title-row"><b>${m.title}</b><span class="mail-exp">${mailExpiryText(m, now)}</span></div>
        <div class="mail-sender">${m.sender||'운영팀'}</div>
        <p class="mail-msg">${m.message||''}</p>
        <div class="mail-chips">${chips}</div>
      </div>
      <button type="button" class="mail-claim"${dis}>${btnLab}</button>
    </article>`;
  }).join('');
  const n = mailUnclaimedCount(now);
  if (allBtn) {
    allBtn.disabled = n <= 0;
    allBtn.textContent = n <= 0 ? '모두 받기' : '모두 받기';
  }
  renderMailBadge();
}

function startCurTick(typ, from, to) {
  curAnim[typ] = { from, to, shown: from, t0: performance.now(), dur: 800 };
}

function tickCurrencies() {
  const now = performance.now();
  for (const k of ['gold','stone','star']) {
    const a = curAnim[k];
    if (!a) continue;
    const p = Math.min(1, (now - a.t0) / a.dur);
    const ease = 1 - Math.pow(1 - p, 3);
    a.shown = a.from + (a.to - a.from) * ease;
    const el = document.querySelector('#cur-'+k+' span');
    if (el) el.textContent = fmt(a.shown);
    if (p >= 1) curAnim[k] = null;
  }
}

function flyIcons(typ, fromRect, count) {
  const phone = document.getElementById('phone');
  const dest = document.getElementById('cur-'+typ);
  if (!phone || !dest || !fromRect) return;
  const pr = phone.getBoundingClientRect();
  const dr = dest.getBoundingClientRect();
  const src = ART[typ] || '';
  const x1 = fromRect.left + fromRect.width/2 - pr.left;
  const y1 = fromRect.top + fromRect.height/2 - pr.top;
  const x2 = dr.left + 14 - pr.left;
  const y2 = dr.top + dr.height/2 - pr.top;
  const n = Math.max(4, Math.min(8, count||6));
  for (let i=0;i<n;i++) {
    const el = document.createElement('img');
    el.className = 'mail-fly';
    el.src = src;
    el.alt = '';
    const jx = (Math.random()-0.5)*28;
    const jy = (Math.random()-0.5)*18;
    el.style.left = (x1 - 11 + jx) + 'px';
    el.style.top = (y1 - 11 + jy) + 'px';
    phone.appendChild(el);
    const delay = 35*i;
    const dur = 620 + i*25;
    setTimeout(() => {
      el.style.transform = 'translate('+(x2-x1-jx)+'px,'+(y2-y1-jy)+'px) scale(.65)';
      el.style.opacity = '0';
    }, 16+delay);
    setTimeout(() => el.remove(), 16+delay+dur+100);
  }
}

function claimMails(ids) {
  ensureMail();
  const now = gameNow();
  const got = { gold:0, stone:0, star:0 };
  const claimed = [];
  let gearGot = 0, gearWaiting = 0;
  for (const id of ids) {
    const m = S.mail.items.find(x => x.id === id);
    if (!m || m.claimed || (m.expireAt||0) <= now) continue;
    // Stored gear (#33) needs bag room; without it the mail stays unclaimed.
    const gearIn = (m.rewards||[]).filter(r => r.typ === 'gear' && validGearItem(r.item) && SLOTS.includes(r.item.slot));
    if (gearIn.length && S.bag.length + gearIn.length > GEAR_BAG_MAX) { gearWaiting++; continue; }
    for (const r of gearIn) { bagPush(r.item, true); gearGot++; }
    m.claimed = true;
    m.claimedAt = now;
    for (const r of (m.rewards||[])) {
      if (r.typ === 'gold' || r.typ === 'stone' || r.typ === 'star') got[r.typ] += (r.amount||0);
    }
    claimed.push(m);
  }
  if (!claimed.length) { toast(gearWaiting ? '가방이 가득 차서 장비를 받을 수 없습니다. 가방을 비워 주세요.' : '받을 우편이 없습니다.'); return false; }
  missionAdd('mail', 1);
  const from = { gold:S.gold, stone:S.stone, star:S.star };
  const origins = {};
  for (const typ of ['gold','stone','star']) {
    if (!got[typ]) continue;
    const srcMail = claimed.find(m => (m.rewards||[]).some(r => r.typ===typ));
    const row = srcMail ? document.querySelector('.mail-row[data-id="'+srcMail.id+'"] .mail-chip') : null;
    origins[typ] = (row || document.getElementById('mail-claim-all') || document.getElementById('btn-mail')).getBoundingClientRect();
  }
  S.gold += got.gold; S.stone += got.stone; S.star += got.star;
  save();
  for (const typ of ['gold','stone','star']) {
    if (!got[typ]) continue;
    flyIcons(typ, origins[typ], 6);
    startCurTick(typ, from[typ], S[typ]);
  }
  toast(got.gold || got.stone || got.star || !gearGot ? formatMailToast(got) + (gearGot ? ' 장비 ' + gearGot + '개는 가방에 넣었습니다.' : '') : '장비 ' + gearGot + '개를 가방에 넣었습니다.');
  if (gearWaiting) setTimeout(() => toast('가방이 가득 차서 장비 우편 ' + gearWaiting + '통은 남겨 두었습니다.'), 1600);
  renderMailList();
  renderMailBadge();
  return true;
}

function claimMail(id) { return claimMails([id]); }

function claimAllMail() {
  ensureMail();
  const now = gameNow();
  return claimMails(S.mail.items.filter(m => !m.claimed && (m.expireAt||0) > now).map(m => m.id));
}

/* ===== missions and attendance (issue #15). Days reset at 00:00 Asia/Seoul, weeks on Monday. ===== */
const DAILY_MISSIONS = [
  { id:'kill',    name:'몬스터 처치',      goal:100, reward:{ gold:5000 }, pt:20 },
  { id:'enhance', name:'장비 강화 시도',   goal:5,   reward:{ stone:20 },  pt:20 },
  { id:'train',   name:'훈련 레벨 구매',   goal:10,  reward:{ gold:3000 }, pt:20 },
  { id:'summon',  name:'소원 우물 소환',   goal:1,   reward:{ star:30 },   pt:30 },
  { id:'step',    name:'스텝 클리어',      goal:10,  reward:{ gold:8000 }, pt:20 },
  { id:'mail',    name:'우편 받기',        goal:1,   reward:{ gold:2000 }, pt:10 },
];
const DAILY_CHESTS = [
  { pt:50,  reward:{ gold:10000, stone:30 } },
  { pt:100, reward:{ star:50 } },
  { pt:120, reward:{ star:80, protect:1 } },
];
const WEEKLY_MISSIONS = [
  { id:'kill',    name:'몬스터 처치',      goal:1000, reward:{ gold:30000 }, pt:20 },
  { id:'enhance', name:'장비 강화 시도',   goal:30,   reward:{ stone:80 },   pt:20 },
  { id:'train',   name:'훈련 레벨 구매',   goal:50,   reward:{ gold:20000 }, pt:20 },
  { id:'summon',  name:'소원 우물 소환',   goal:15,   reward:{ star:100 },   pt:30 },
  { id:'step',    name:'스텝 클리어',      goal:80,   reward:{ gold:40000 }, pt:20 },
  { id:'attend',  name:'출석하기',         goal:5,    reward:{ stone:50 },   pt:20, unit:'일' },
];
const WEEKLY_CHESTS = [
  { pt:50,  reward:{ gold:50000, stone:80 } },
  { pt:100, reward:{ star:150 } },
  { pt:130, reward:{ star:200, restore:1 } },
];
const ATTEND_7 = [
  { star:80 }, { star:80 }, { star:100, gold:5000 }, { star:100 },
  { star:120, stone:20 }, { star:150 }, { star:200, protect:1 },
];
const ATTEND_MONTH = [
  { days:7,  reward:{ gold:30000, star:100 } },
  { days:14, reward:{ stone:80, star:150 } },
  { days:21, reward:{ star:200, protect:1 } },
  { days:28, reward:{ star:400, restore:1, safeTicket:1 } },
];
const REWARD_KR = { gold:'골드', stone:'샘빛돌', star:'별 구슬', protect:'보호 주문서', restore:'복원석', safeTicket:'안전선 복구권' };
function rewardText(r) { return Object.keys(r).map(k => REWARD_KR[k] + ' ' + fmt(r[k])).join(' · '); }
function grantReward(r) { for (const k of Object.keys(r)) S[k] = (S[k]||0) + r[k]; }

function dayShift(day, n) { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function weekKeyOf(day) { const dow = (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7; return dayShift(day, -dow); }   // Monday
function emptyBoard(defs) { const tasks = {}; for (const d of defs) tasks[d.id] = { p:0, c:false }; return { tasks, points:0, chests:[] }; }
function ensureMissions() {
  const today = seoulDay(), week = weekKeyOf(today), month = today.slice(0, 7);
  if (!S.mission || typeof S.mission !== 'object') S.mission = {};
  if (!S.attend || typeof S.attend !== 'object') S.attend = {};
  const m = S.mission, a = S.attend;
  // A key only resets once real today passes it, so a rolled-back clock never re-opens rewards.
  if (!m.dayKey || today > m.dayKey || !m.daily) { m.dayKey = today; m.daily = emptyBoard(DAILY_MISSIONS); }
  if (!m.weekKey || week > m.weekKey || !m.weekly) { m.weekKey = week; m.weekly = emptyBoard(WEEKLY_MISSIONS); }
  if (!a.monthKey || month > a.monthKey) { a.monthKey = month; a.monthDays = []; a.monthChests = []; }
  if (!Array.isArray(a.monthDays)) a.monthDays = [];
  if (!Array.isArray(a.monthChests)) a.monthChests = [];
  a.streak = a.streak|0;
  return today;
}
// Live play only: offline settlement and the idle chest never call this.
function missionAdd(id, n) {
  ensureMissions();
  for (const [board, defs] of [[S.mission.daily, DAILY_MISSIONS], [S.mission.weekly, WEEKLY_MISSIONS]]) {
    const d = defs.find(x => x.id === id);
    if (!d) continue;
    const t = board.tasks[d.id];
    t.p = Math.min(d.goal, t.p + n);
  }
}
function claimMission(kind, id) {
  ensureMissions();
  const board = S.mission[kind], defs = kind === 'daily' ? DAILY_MISSIONS : WEEKLY_MISSIONS;
  const d = defs.find(x => x.id === id), t = d && board.tasks[id];
  if (!t || t.c || t.p < d.goal) return false;
  t.c = true;
  board.points += d.pt;
  grantReward(d.reward);
  save(); toast(d.name + ' 완료: ' + rewardText(d.reward) + ' · ' + d.pt + '포인트'); renderUI();
  return true;
}
function claimMissionChest(kind, pt) {
  ensureMissions();
  const board = S.mission[kind], c = (kind === 'daily' ? DAILY_CHESTS : WEEKLY_CHESTS).find(x => x.pt === pt);
  if (!c || board.points < pt || board.chests.includes(pt)) return false;
  board.chests.push(pt);
  grantReward(c.reward);
  save(); toast(pt + '포인트 상자: ' + rewardText(c.reward)); renderUI();
  return true;
}
function canAttend() { const today = ensureMissions(); return !S.attend.lastDay || today > S.attend.lastDay; }
function nextStreak(today) { const a = S.attend; return a.lastDay === dayShift(today, -1) ? (a.streak % 7) + 1 : 1; }
function attendToday() {
  const today = ensureMissions(), a = S.attend;
  if (a.lastDay && today <= a.lastDay) { toast('오늘은 이미 출석했습니다'); return false; }
  a.streak = nextStreak(today);
  a.lastDay = today;
  if (!a.monthDays.includes(today)) a.monthDays.push(today);
  const r = ATTEND_7[a.streak - 1];
  grantReward(r);
  missionAdd('attend', 1);
  save(); toast('출석 ' + a.streak + '일째: ' + rewardText(r)); renderUI();
  return true;
}
function claimMonthChest(days) {
  ensureMissions();
  const a = S.attend, c = ATTEND_MONTH.find(x => x.days === days);
  if (!c || a.monthDays.length < days || a.monthChests.includes(days)) return false;
  a.monthChests.push(days);
  grantReward(c.reward);
  save(); toast('이번 달 ' + days + '일 출석 상자: ' + rewardText(c.reward)); renderUI();
  return true;
}
function boardClaimable(kind) {
  const board = S.mission[kind], defs = kind === 'daily' ? DAILY_MISSIONS : WEEKLY_MISSIONS, chests = kind === 'daily' ? DAILY_CHESTS : WEEKLY_CHESTS;
  return defs.some(d => !board.tasks[d.id].c && board.tasks[d.id].p >= d.goal) || chests.some(c => board.points >= c.pt && !board.chests.includes(c.pt));
}
function attendClaimable() { return canAttend() || ATTEND_MONTH.some(c => S.attend.monthDays.length >= c.days && !S.attend.monthChests.includes(c.days)); }
let missionOpen = false, missionTab = 'daily';
function renderMissionBadge() {
  const badge = document.getElementById('mission-badge');
  if (!badge) return;
  ensureMissions();
  const any = boardClaimable('daily') || boardClaimable('weekly') || attendClaimable();
  badge.hidden = !any;
  document.getElementById('btn-mission').setAttribute('aria-label', any ? '미션, 받을 보상 있음' : '미션');
}
function boardHtml(kind) {
  const board = S.mission[kind], defs = kind === 'daily' ? DAILY_MISSIONS : WEEKLY_MISSIONS, chests = kind === 'daily' ? DAILY_CHESTS : WEEKLY_CHESTS;
  const max = chests[chests.length - 1].pt;
  const chestBtns = chests.map(c => {
    const got = board.chests.includes(c.pt), ok = board.points >= c.pt && !got;
    return `<button type="button" class="m-chest${ok ? ' ready' : ''}${got ? ' got' : ''}" data-chest="${c.pt}" ${ok ? '' : 'disabled'} aria-label="${c.pt}포인트 상자, ${rewardText(c.reward)}${got ? ', 받음' : ''}"><b>${got ? '✓ ' : ''}${c.pt}P</b><small>${rewardText(c.reward)}</small></button>`;
  }).join('');
  const rows = defs.map(d => {
    const t = board.tasks[d.id], done = t.p >= d.goal;
    const btn = t.c ? '<button type="button" class="m-claim" disabled>완료</button>'
      : `<button type="button" class="m-claim" data-claim="${d.id}" ${done ? '' : 'disabled'}>받기</button>`;
    return `<li class="m-row${t.c ? ' claimed' : ''}"><div class="m-main"><div class="m-name">${d.name}<span class="m-pt">+${d.pt}</span></div>
      <div class="m-bar"><i style="width:${Math.min(100, 100 * t.p / d.goal)}%"></i></div>
      <div class="m-sub"><span>${fmt(t.p)}/${fmt(d.goal)}${d.unit || ''}</span><span>${rewardText(d.reward)}</span></div></div>${btn}</li>`;
  }).join('');
  const reset = kind === 'daily' ? '매일 0시(서울)에 초기화' : '매주 월요일 0시(서울)에 초기화';
  return `<div class="m-points"><div class="m-points-head"><b>${kind === 'daily' ? '일일' : '주간'} 포인트 ${board.points}</b><small>${reset}</small></div>
    <div class="m-track"><i style="width:${Math.min(100, 100 * board.points / max)}%"></i></div><div class="m-chests">${chestBtns}</div></div><ul class="m-list">${rows}</ul>`;
}
function attendHtml() {
  const a = S.attend, today = seoulDay(), can = canAttend(), next = can ? nextStreak(today) : 0;
  const cells = ATTEND_7.map((r, i) => {
    const day = i + 1, got = can ? day < next : day <= a.streak;
    return `<li class="a-cell${got ? ' got' : ''}${day === next ? ' next' : ''}"><b>${day}일</b><span>${rewardText(r)}</span></li>`;
  }).join('');
  const n = a.monthDays.length;
  const month = ATTEND_MONTH.map(c => {
    const got = a.monthChests.includes(c.days), ok = n >= c.days && !got;
    return `<li class="a-month${got ? ' got' : ''}"><div><b>${c.days}일</b><span>${rewardText(c.reward)}</span></div><button type="button" class="m-claim" data-month="${c.days}" ${ok ? '' : 'disabled'}>${got ? '완료' : '받기'}</button></li>`;
  }).join('');
  return `<div class="a-head"><b>7일 연속 출석</b><small>하루를 놓치면 1일째부터 다시 시작합니다</small></div>
    <ol class="a-week">${cells}</ol>
    <button type="button" id="btn-attend" ${can ? '' : 'disabled'}>${can ? '오늘 출석하기 (' + next + '일째)' : '오늘 출석 완료'}</button>
    <div class="a-head"><b>이번 달 출석 ${n}일</b><small>매월 1일 0시(서울)에 초기화 · 연속이 아니어도 됩니다</small></div>
    <ul class="a-months">${month}</ul>`;
}
function renderMission() {
  renderMissionBadge();
  if (!missionOpen) return;
  ensureMissions();
  document.querySelectorAll('#mission-tabs button').forEach(b => {
    const k = b.dataset.mtab, on = k === missionTab;
    b.classList.toggle('on', on); b.setAttribute('aria-selected', on);
    b.classList.toggle('dot', k === 'attend' ? attendClaimable() : boardClaimable(k));
  });
  const body = document.getElementById('mission-body');
  if (!updatePaneMarkup(body, missionTab === 'attend' ? attendHtml() : boardHtml(missionTab))) return;
  body.querySelectorAll('[data-claim]').forEach(b => b.onclick = () => claimMission(missionTab, b.dataset.claim));
  body.querySelectorAll('[data-chest]').forEach(b => b.onclick = () => claimMissionChest(missionTab, +b.dataset.chest));
  body.querySelectorAll('[data-month]').forEach(b => b.onclick = () => claimMonthChest(+b.dataset.month));
  const att = document.getElementById('btn-attend');
  if (att) att.onclick = attendToday;
}
function openMission(tab) {
  if (summonOpen) closeSummon();
  if (typeof closeMail === 'function') closeMail();
  missionOpen = true;
  if (tab) missionTab = tab;
  document.getElementById('mission-overlay').hidden = false;
  document.getElementById('phone').classList.add('mission-open');
  document.getElementById('btn-mission').setAttribute('aria-expanded', 'true');
  renderMission();
  document.getElementById('mission-close').focus({ preventScroll: true });
}
function closeMission() {
  missionOpen = false;
  document.getElementById('mission-overlay').hidden = true;
  document.getElementById('phone').classList.remove('mission-open');
  const btn = document.getElementById('btn-mission');
  btn.setAttribute('aria-expanded', 'false');
  btn.focus({ preventScroll: true });
}

/* ===== daily boss dungeons (issue #16). Tickets refill at 00:00 Asia/Seoul. ===== */
const DUNGEON_TICKETS = 2;
const DUNGEONS = [
  { id:'gold',  name:'골드 던전',     desc:'골드를 많이 얻는 보스 도전입니다.' },
  { id:'stone', name:'샘빛돌 던전',   desc:'강화 재료 샘빛돌을 얻습니다.' },
  { id:'shard', name:'동료 조각 던전', desc:'동료 조각을 얻습니다. 아직 없는 동료의 조각은 모아 두었다가 합류할 때 들어갑니다.' },
];
const DUNGEON_DIFFS = [
  { id:'easy',   name:'초급',   need:0,  ref:5,  time:45, gold:8000,  stone:40,  shard:[[1,2]] },
  { id:'normal', name:'중급',   need:10, ref:15, time:45, gold:20000, stone:80,  shard:[[2,2]] },
  { id:'hard',   name:'고급',   need:20, ref:25, time:50, gold:40000, stone:140, shard:[[3,1]] },
  { id:'master', name:'최상급', need:40, ref:45, time:60, gold:80000, stone:240, shard:[[3,2]], legendChance:0.10 },
];
let dungeonOpen = false;
const dungeonSel = { gold:'easy', stone:'easy', shard:'easy' };
function ensureDungeon() {
  const today = seoulDay();
  if (!S.dungeon || typeof S.dungeon !== 'object') S.dungeon = {};
  const d = S.dungeon;
  if (!d.cleared || typeof d.cleared !== 'object') d.cleared = {};
  for (const x of DUNGEONS) if (!Array.isArray(d.cleared[x.id])) d.cleared[x.id] = [];
  // Refill only when real today passes the stored key (a rolled-back clock never refills).
  if (!d.dayKey || today > d.dayKey || !d.tickets) {
    d.dayKey = today;
    d.tickets = { gold:DUNGEON_TICKETS, stone:DUNGEON_TICKETS, shard:DUNGEON_TICKETS };
  }
  if (!S.shardBank || typeof S.shardBank !== 'object') S.shardBank = {};
  return d;
}
function diffDef(id) { return DUNGEON_DIFFS.find(x => x.id === id); }
function diffUnlocked(diff) { return !diff.need || !!(S.clearedStage && S.clearedStage[diff.need]); }
function dungeonBossHp(diff) { return mobHp('kingslime', false, 'stage', diff.ref, 20); }
// Same attack rule as campaign stage bosses so difficulty matches the campaign (see PR note).
function dungeonBossAtk(diff) { return mobAtkValue(false, true, 'stage', diff.ref, 20); }
function addShards(id, n) {
  if (S.owned[id]) S.owned[id].shards = (S.owned[id].shards||0) + n;
  else S.shardBank[id] = (S.shardBank[id]||0) + n;   // not joined yet: kept until the companion joins
}
function rollDungeonReward(kind, diff) {
  if (kind === 'gold') return { gold: diff.gold };
  if (kind === 'stone') return { stone: diff.stone };
  const shards = [];
  const picks = diff.shard.slice();
  if (diff.legendChance && Math.random() < diff.legendChance) picks.push([4,1]);
  for (const [rare, n] of picks) shards.push({ id: pickFromGrade(rare).id, n, rare });
  return { shards };
}
function grantDungeonReward(r) {
  if (r.gold) S.gold += r.gold;
  if (r.stone) S.stone += r.stone;
  for (const s of (r.shards||[])) addShards(s.id, s.n);
}
function dungeonRewardText(r) {
  if (r.gold) return '골드 ' + fmt(r.gold);
  if (r.stone) return '샘빛돌 ' + fmt(r.stone);
  return r.shards.map(s => HEROES[s.id].name + '(' + RARE_KR[s.rare] + ') 조각 ' + s.n + '개').join(', ');
}
function diffRewardLabel(kind, diff) {
  if (kind === 'gold') return '골드 ' + fmt(diff.gold);
  if (kind === 'stone') return '샘빛돌 ' + fmt(diff.stone);
  return diff.shard.map(([r, n]) => RARE_KR[r] + ' 조각 ' + n).join(', ') + (diff.legendChance ? ', 전설 조각 1 (' + Math.round(diff.legendChance*100) + '%)' : '');
}
function canEnterDungeon(kind, diffId, sweep) {
  const d = ensureDungeon(), diff = diffDef(diffId);
  if (battle.dungeon) return '던전 전투 중입니다';
  if (!diff || !diffUnlocked(diff)) return '아직 잠긴 난이도입니다';
  if ((d.tickets[kind]||0) <= 0) return '오늘 입장권을 모두 썼습니다';
  if (sweep && !d.cleared[kind].includes(diffId)) return '한 번 클리어한 난이도만 소탕할 수 있습니다';
  return '';
}
function startDungeon(kind, diffId) {
  const why = canEnterDungeon(kind, diffId, false);
  if (why) { toast(why); return false; }
  const diff = diffDef(diffId);
  S.dungeon.tickets[kind]--;              // spent at start; defeat or giving up does not refund
  save();
  battle.dungeon = { kind, diff: diffId, time: diff.time };
  if (dungeonOpen) closeDungeon(true);
  resetPartyCombat();
  battle.bossActive = false;
  beginAdvance(0.4);
  renderUI();
  return true;
}
function spawnDungeonBoss() {
  const dg = battle.dungeon, diff = diffDef(dg.diff), def = DUNGEONS.find(x => x.id === dg.kind);
  const hp = dungeonBossHp(diff);
  battle.mobs = [makeMob({ type:'kingslime', elite:false, boss:true, name: def.name + ' ' + diff.name,
    hp, maxhp: hp, atk: dungeonBossAtk(diff), homeX: 338, y: groundY(0.58), scale: depthScale(0.58), groundT: 0.58, atkCd: 1.2, speed: 110 })];
  battle.bossTimer = diff.time;
  battle.bossActive = true;
  battle.bossTicking = false;
  battle.phase = 'fight';
}
function finishDungeon(won) {
  const dg = battle.dungeon;
  if (!dg) return;
  battle.dungeon = null;
  battle.bossActive = false;
  let msg;
  if (won) {
    const diff = diffDef(dg.diff), r = rollDungeonReward(dg.kind, diff);
    grantDungeonReward(r);
    if (!S.dungeon.cleared[dg.kind].includes(dg.diff)) S.dungeon.cleared[dg.kind].push(dg.diff);
    msg = { title:'던전 클리어', body:'<p>' + DUNGEONS.find(x => x.id === dg.kind).name + ' ' + diff.name + '을 클리어했습니다.</p><p><b>' + dungeonRewardText(r) + '</b></p><p>이제 이 난이도는 소탕할 수 있습니다.</p>' };
  } else {
    msg = { title:'던전 실패', body:'<p>' + (dg.gaveUp ? '도전을 포기했습니다.' : '제한 시간 안에 보스를 쓰러뜨리지 못했습니다.') + ' 입장권은 돌아오지 않습니다.</p>' };
  }
  save();
  resetPartyCombat();
  beginAdvance(0.6);            // campaign resumes at the same stage/step/wave
  showDungeonResult(msg);
  renderUI();
}
let giveUpArmed = 0;
function giveUpDungeon() {
  if (!battle.dungeon) return;
  const btn = document.getElementById('dungeon-giveup');
  if (Date.now() - giveUpArmed > 3000) {  // ask once more instead of a blocking confirm()
    giveUpArmed = Date.now();
    btn.textContent = '한 번 더 누르면 포기';
    return;
  }
  giveUpArmed = 0;
  battle.dungeon.gaveUp = true;
  finishDungeon(false);
}
function sweepDungeon(kind, diffId) {
  const why = canEnterDungeon(kind, diffId, true);
  if (why) { toast(why); return null; }
  S.dungeon.tickets[kind]--;
  const r = rollDungeonReward(kind, diffDef(diffId));
  grantDungeonReward(r);
  save();
  showDungeonResult({ title:'소탕 완료', body:'<p><b>' + dungeonRewardText(r) + '</b></p>' });
  renderUI();
  return r;
}
function showDungeonResult(msg) {
  document.getElementById('dungeon-result-title').textContent = msg.title;
  document.getElementById('dungeon-result-body').innerHTML = msg.body;
  const dlg = document.getElementById('dungeon-result');
  if (!dlg.open) dlg.showModal();
}
function dungeonHtml() {
  const d = ensureDungeon();
  const busy = !!battle.dungeon;
  return (busy ? '<p class="dg-busy">던전 전투가 진행 중입니다. 끝난 뒤에 다시 도전할 수 있습니다.</p>' : '') + DUNGEONS.map(x => {
    const sel = diffDef(dungeonSel[x.id]);
    const diffs = DUNGEON_DIFFS.map(df => {
      const open = diffUnlocked(df), on = df.id === sel.id;
      return `<button type="button" class="dg-diff${on ? ' on' : ''}" data-kind="${x.id}" data-diff="${df.id}" ${open ? '' : 'disabled'} aria-pressed="${on}">${df.name}${open ? (d.cleared[x.id].includes(df.id) ? '<small>클리어</small>' : '') : '<small>스테이지 ' + df.need + ' 클리어</small>'}</button>`;
    }).join('');
    const t = d.tickets[x.id], cleared = d.cleared[x.id].includes(sel.id);
    const canGo = !busy && t > 0 && diffUnlocked(sel);
    return `<section class="dg-card" data-card="${x.id}">
      <div class="dg-head"><h3>${x.name}</h3><span class="dg-ticket">입장권 ${t}/${DUNGEON_TICKETS}</span></div>
      <p class="dg-desc">${x.desc}</p>
      <div class="dg-diffs">${diffs}</div>
      <p class="dg-info">보스 체력 ${fmt(dungeonBossHp(sel))} · 제한 ${sel.time}초 · 보상 ${diffRewardLabel(x.id, sel)}</p>
      <div class="dg-btns">
        <button type="button" class="dg-go" data-go="${x.id}" ${canGo ? '' : 'disabled'}>도전</button>
        <button type="button" class="dg-sweep" data-sweep="${x.id}" ${canGo && cleared ? '' : 'disabled'}>소탕</button>
      </div></section>`;
  }).join('');
}
function renderDungeon() {
  const gu = document.getElementById('dungeon-giveup');
  if (gu) { gu.hidden = !battle.dungeon; if (!giveUpArmed || Date.now() - giveUpArmed > 3000) { giveUpArmed = 0; gu.textContent = '던전 포기'; } }
  if (!dungeonOpen) return;
  const body = document.getElementById('dungeon-body');
  if (!updatePaneMarkup(body, dungeonHtml())) return;
  body.querySelectorAll('[data-diff]').forEach(b => b.onclick = () => { dungeonSel[b.dataset.kind] = b.dataset.diff; renderDungeon(); });
  body.querySelectorAll('[data-go]').forEach(b => b.onclick = () => startDungeon(b.dataset.go, dungeonSel[b.dataset.go]));
  body.querySelectorAll('[data-sweep]').forEach(b => b.onclick = () => sweepDungeon(b.dataset.sweep, dungeonSel[b.dataset.sweep]));
}
function openDungeon() {
  if (missionOpen) closeMission();
  if (summonOpen) closeSummon();
  dungeonOpen = true;
  ensureDungeon();
  document.getElementById('dungeon-overlay').hidden = false;
  document.getElementById('phone').classList.add('dungeon-open');
  renderDungeon();
  document.getElementById('dungeon-close').focus({ preventScroll: true });
}
function closeDungeon(silent) {
  dungeonOpen = false;
  document.getElementById('dungeon-overlay').hidden = true;
  document.getElementById('phone').classList.remove('dungeon-open');
  if (!silent) document.getElementById('btn-mission').focus({ preventScroll: true });
}

function bind() {
  document.querySelectorAll('.navbtn').forEach(b => b.onclick = e => setTab(b.dataset.tab === S.tab && S.tab !== 'battle' ? 'battle' : b.dataset.tab, e.detail === 0));
  document.getElementById('tutor-skip').onclick = endTutorial;
  document.getElementById('tutor-ok').onclick = endTutorial;
  document.querySelectorAll('[data-shop-tab]').forEach(b => b.onclick = () => {
    const skins = b.dataset.shopTab === 'skins';
    document.getElementById('shop-general').hidden = skins;
    document.getElementById('shop-skins').hidden = !skins;
    document.querySelectorAll('[data-shop-tab]').forEach(x => x.setAttribute('aria-selected', x === b));
  });
  document.getElementById('btn-auto').onclick = () => { S.auto = !S.auto; renderUI(); };
  document.getElementById('btn-boss-challenge').onclick = e => {
    if (S.pendingStage) tryStage();
    else if (S.farmBoss) tryBoss();
    else return;
    setTab('battle', e.detail === 0);
  };
  // Speed selection is hidden until the future entitlement is implemented.
  document.querySelectorAll('.gslot').forEach(el => el.onclick = () => { S.selSlot = el.dataset.slot; renderEnhance(); });
  document.getElementById('btn-enh').onclick = () => doEnhance();
  document.getElementById('btn-gear-bag').onclick = () => openGearBag(S.selSlot);
  document.getElementById('gear-bag-close').onclick = closeGearBag;
  document.getElementById('gear-bag').addEventListener('cancel', e => { e.preventDefault(); closeGearBag(); });
  document.querySelectorAll('#gear-bag-tabs button').forEach(b => b.onclick = () => { seeGearSlot(gearBagSlot); gearBagSlot = b.dataset.gslot; renderGearBag(); });
  document.getElementById('gear-auto-equip').onchange = e => { S.gearOpt.autoEquip = e.target.checked; save(false); };
  document.getElementById('gear-auto-salvage').onchange = e => { S.gearOpt.autoSalvage = +e.target.value; save(false); };
  document.querySelectorAll('[data-bulk]').forEach(b => b.onclick = () => { if (!salvageUpTo(+b.dataset.bulk)) toast('분해할 장비가 없습니다 · 잠근 장비는 분해되지 않습니다'); });

  document.getElementById('use-protect').onchange = (e) => { S.useProtect = e.target.checked; };
  document.getElementById('use-protect').checked = !!S.useProtect;
  document.getElementById('use-plus').onchange = (e) => { usePlus = e.target.checked; renderEnhance(); };
  document.getElementById('btn-pull1').onclick = () => pull(1);
  document.getElementById('btn-pull10').onclick = () => pull(10);
  document.getElementById('btn-pull-free').onclick = () => pull(1, null, true);
  document.getElementById('btn-summon').onclick = (e) => { e.stopPropagation(); showSettings(false); summonOpen ? closeSummon() : openSummon(); };
  document.getElementById('summon-back').onclick = closeSummon;
  document.getElementById('btn-mission').onclick = (e) => { e.stopPropagation(); showSettings(false); missionOpen ? closeMission() : openMission(); };
  document.getElementById('mission-back').onclick = closeMission;
  document.getElementById('btn-dungeon').onclick = openDungeon;
  document.getElementById('dungeon-back').onclick = () => closeDungeon();
  document.getElementById('dungeon-close').onclick = () => closeDungeon();
  document.getElementById('dungeon-overlay').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closeDungeon(); } });
  document.getElementById('dungeon-giveup').onclick = giveUpDungeon;
  document.getElementById('dungeon-result-ok').onclick = () => document.getElementById('dungeon-result').close();
  document.getElementById('mission-close').onclick = closeMission;
  document.getElementById('mission-overlay').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closeMission(); } });
  document.querySelectorAll('#mission-tabs button').forEach(b => b.onclick = () => { missionTab = b.dataset.mtab; renderMission(); });
  document.getElementById('summon-close').onclick = closeSummon;
  document.getElementById('summon-overlay').addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); closeSummon(); } });
  document.getElementById('gacha-ok').onclick = () => document.getElementById('gacha-result').close();
  document.getElementById('btn-gacha-odds').onclick = openGachaOdds;
  document.getElementById('gacha-odds-ok').onclick = () => document.getElementById('gacha-odds').close();
  document.getElementById('offline-ok').onclick = claimOffline;
  document.getElementById('offline-double').onclick = doubleOffline;
  document.getElementById('idle-chest').onclick = claimChest;
  document.querySelectorAll('.shop-item button').forEach(b => b.onclick = () => {
    if (b.dataset.buy==='restore' && S.gear[S.selSlot].broken && S.restore>0) { useRestore(); return; }
    buy(b.dataset.buy);
  });
  document.querySelectorAll('.sk').forEach(b => b.onclick = () => {
    const id = b.dataset.hid;
    const p = battle.party.find(member => member.id === id);
    if (!p) return;
    if (p.skillCd <= 0 && castSkill(id)) {
      p.skillCd = skillDef(id).cd;
      p.queued = false;
    } else {
      p.queued = true;
    }
  });
  document.getElementById('btn-restore').onclick = useRestore;
  const setBtn = document.getElementById('btn-settings');
  const setPop = document.getElementById('settings-pop');
  const nameOpt = document.getElementById('opt-names');
  nameOpt.checked = !!S.showNames;
  function showSettings(open) {
    setPop.classList.toggle('show', open);
    setBtn.setAttribute('aria-expanded', open);
    if (open && typeof renderBalanceDebug === 'function') renderBalanceDebug();
  }
  setBtn.onclick = () => showSettings(!setPop.classList.contains('show'));
  setPop.onkeydown = e => {
    if (e.key === 'Escape') { showSettings(false); setBtn.focus(); }
  };
  nameOpt.onchange = () => { S.showNames = nameOpt.checked; save(); };
  document.getElementById('btn-test-wealth').onclick = (e) => {
    e.stopPropagation();
    applyTestWealth(true);
    save(); renderUI();
    toast('테스트 재화를 충전했습니다');
  };
  document.getElementById('btn-reset-party').onclick = (e) => {
    e.stopPropagation();
    resetCompanions(false);
    toast('동료를 초기화했습니다. 로로만 파티에 남아 있습니다.');
  };
  document.getElementById('btn-reseed-mail').onclick = (e) => {
    e.stopPropagation();
    reseedMail();
  };
  document.getElementById('btn-mail').onclick = (e) => {
    e.stopPropagation();
    showSettings(false);
    if (document.getElementById('phone').classList.contains('rank-open')) closeRank();
    if (document.getElementById('phone').classList.contains('mail-open')) closeMail();
    else openMail();
  };
  document.getElementById('mail-close').onclick = (e) => { e.stopPropagation(); closeMail(); };
  const rankBtn = document.getElementById('btn-rank');
  rankBtn.hidden = !window.__cloudRank;
  rankBtn.onclick = (e) => { e.stopPropagation(); showSettings(false); document.getElementById('phone').classList.contains('rank-open') ? closeRank() : openRank(); };
  document.getElementById('rank-close').onclick = (e) => { e.stopPropagation(); closeRank(); };
  document.getElementById('rank-tabs').onclick = (e) => { const b = e.target.closest('[data-board]'); if (b && b.dataset.board !== rankBoard) { rankBoard = b.dataset.board; renderRank(); } };
  document.getElementById('rank-overlay').addEventListener('click', (e) => { if (e.target.id === 'rank-overlay') closeRank(); });
  document.getElementById('mail-claim-all').onclick = (e) => { e.stopPropagation(); claimAllMail(); };
  document.getElementById('mail-list').onclick = (e) => {
    const btn = e.target.closest('.mail-claim');
    if (!btn || btn.disabled) return;
    const row = btn.closest('.mail-row');
    if (row && row.dataset.id) claimMail(row.dataset.id);
  };
  document.getElementById('mail-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'mail-overlay') closeMail();
  });
  window.addEventListener('resize', () => {
    updateSummonBackground();
    if (document.getElementById('phone').classList.contains('mail-open') || document.getElementById('phone').classList.contains('rank-open')) layoutMailOverlay();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.getElementById('phone').classList.contains('mail-open')) closeMail();
    if (e.key === 'Escape' && document.getElementById('phone').classList.contains('rank-open')) closeRank();
  });
  document.querySelectorAll('#train-mult button').forEach(b => b.onclick = () => {
    trainMult = b.dataset.tm==='max' ? 'max' : +b.dataset.tm;
    renderTraining();
  });
  bindTrainEvents();
  const starOv = document.getElementById('star-overlay');
  if (starOv) starOv.addEventListener('click', (e) => {
    if (e.target && e.target.id==='star-ok') { e.stopPropagation(); closeStarFx(); return; }
    skipStarUp();
  });
  document.getElementById('enh-overlay').addEventListener('click', skipEnhance);
  document.getElementById('skill-sheet-close').onclick = closeSkillSheet;
  document.getElementById('sheet-up').onclick = levelSkill;
  const skillSheet = document.getElementById('skill-sheet');
  skillSheet.addEventListener('close', () => { skillSheetOpen = false; skillSheetId = null; });
  const mailBtn = document.getElementById('btn-mail');
  document.getElementById('phone').addEventListener('click', (e) => {
    if (!setPop.contains(e.target) && !setBtn.contains(e.target) && e.target !== mailBtn && !mailBtn.contains(e.target)) showSettings(false);
  });
}

function applyArt() {
  renderSkillBar();
  document.getElementById('battle-party-list').innerHTML = S.party.map(id => {
    const name = HEROES[id].name;
    return `<li>
      <img src="${spriteFor(id)}" alt="">
      <div class="health-name"><span>${name}</span><span class="health-value">100%</span></div>
      <meter min="0" max="100" value="100" aria-label="${name} 체력"></meter>
    </li>`;
  }).join('');

  if (ART.avatar) document.getElementById('avatar').src = ART.avatar;
  if (ART.gold) document.querySelector('#cur-gold img').src = ART.gold;
  if (ART.stone) document.querySelector('#cur-stone img').src = ART.stone;
  if (ART.star) document.querySelector('#cur-star img').src = ART.star;
  document.querySelectorAll('img[data-art]').forEach(img => { if (ART[img.dataset.art]) img.src = ART[img.dataset.art]; });
  if (ART.roro) document.querySelector('#enh-char img').src = ART.roro;
  const map = {helm:'helm',armor:'armor',weapon:'weapon',gloves:'gloves',boots:'boots',cape:'cape'};
  for (const s of SLOTS) {
    const im = document.querySelector('.gslot[data-slot="'+s+'"] img');
    if (im && ART[s]) im.src = ART[s];
  }
}

function loop(prev) {
  function frame(t) {
    const dt = Math.min(0.05, (t-prev)/1000);
    prev = t;
    updateBattle(dt);
    tickEnhance();
    tickStarUp();
    tickCurrencies();
    draw();
    if ((frame._n=(frame._n||0)+1) % 4 === 0) renderUI();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// ===== App updates (#37) =====
// The build injects window.__APP_VERSION from package.json; version.json on the site root says what is deployed.
// Forced updates show a notice and reload once the current bout or reveal ends and saves succeed.
// Other updates wait for a return from the background (or the next visit) and never interrupt play.
const APP_VERSION = typeof window.__APP_VERSION === 'string' && parseVersion(window.__APP_VERSION) ? window.__APP_VERSION : null;
const UPDATE_CHECK_MS = 5 * 60 * 1000;
const UPDATE_RELOAD_KEY = 'goddess-spring-update-reload';
const appUpdate = { kind: 'none', target: null, minClient: null, checking: false, failed: false, applying: false, toasted: false };
// A reveal or result the player is looking at; the notice waits so it never covers them.
function updateUiBusy() {
  return !!(enhFx || starFx || document.getElementById('gacha-result').open);
}
// A bout whose result would be cut off by a reload: boss or dungeon fight, or a wave still on the field.
function updateBattleBusy() {
  return !!(battle.bossActive || battle.dungeon || battle.hitstop > 0 || (battle.phase === 'fight' && battle.mobs.some(m => m.hp > 0)));
}
function updateLabel() {
  return appUpdate.target ? '새 버전 ' + appUpdate.target : '새 버전';
}
function updateStatus(text, buttonText, enabled) {
  document.getElementById('update-status').textContent = text;
  const btn = document.getElementById('update-now');
  btn.textContent = buttonText;
  btn.disabled = !enabled;
}
function showUpdateNotice() {
  const dlg = document.getElementById('update-modal');
  document.getElementById('update-version').textContent = (APP_VERSION ? '지금 ' + APP_VERSION + ' → ' : '') + updateLabel();
  if (dlg.open) return;
  if (updateUiBusy()) {
    if (!appUpdate.toasted) { appUpdate.toasted = true; toast('새 버전이 나왔어요. 연출이 끝나면 다시 시작합니다.'); }
    return;
  }
  dlg.showModal();
}
function recentlyReloadedFor(target) {
  try {
    const r = JSON.parse(sessionStorage.getItem(UPDATE_RELOAD_KEY) || 'null');
    return !!r && r.target === target && Date.now() - r.at < 120000;
  } catch { return false; }
}
// Local save first, then the cloud save when signed in; true only when both are confirmed.
async function saveBeforeUpdate() {
  if (loadFailed) return false;
  save(true);
  try { if (localStorage.getItem(SAVE_KEY) !== JSON.stringify(S)) return false; } catch { return false; }
  if (!window.__cloudFlushForUpdate) return true;
  try { return await window.__cloudFlushForUpdate(); } catch { return false; }
}
const updateSleep = ms => new Promise(r => setTimeout(r, ms));
async function applyUpdate() {
  if (appUpdate.applying) return;
  appUpdate.applying = true;
  const forced = () => appUpdate.kind === 'force';
  const target = appUpdate.target || 'min:' + appUpdate.minClient;
  try {
    // The reload already happened for this version but the old build came back (stale cache or CDN lag):
    // stop reloading on our own and leave a manual retry.
    if (recentlyReloadedFor(target)) {
      if (forced()) updateStatus('새 버전을 아직 받지 못했습니다. 잠시 뒤 다시 시작을 눌러 주세요.', '다시 시작', true);
      return;
    }
    for (let round = 0; round < 20; round++) {
      while (updateBattleBusy() || updateUiBusy()) {
        if (!forced() && document.hidden) return;   // quiet updates retry on the next return
        if (forced()) { showUpdateNotice(); updateStatus('지금 하던 전투나 연출이 끝나면 진행을 저장하고 다시 시작합니다.', '잠시만요', false); }
        await updateSleep(200);
      }
      if (forced()) { showUpdateNotice(); updateStatus('진행을 저장하는 중입니다…', '저장 중', false); }
      if (!await saveBeforeUpdate()) {
        if (forced()) updateStatus('저장하지 못해서 다시 시작하지 않았습니다. 진행은 이 기기에 그대로 있습니다. 연결을 확인하고 다시 시도해 주세요.', '다시 시도', true);
        return;
      }
      // Saving can take seconds; if a new bout started meanwhile, let it finish and save again.
      if (updateBattleBusy() || updateUiBusy()) continue;
      if (forced()) updateStatus('저장했습니다. 새 버전으로 다시 시작합니다.', '다시 시작 중', false);
      try { sessionStorage.setItem(UPDATE_RELOAD_KEY, JSON.stringify({ target, at: Date.now() })); } catch { /* the guard is best effort */ }
      location.reload();
      return;
    }
    if (forced()) updateStatus('전투가 계속 이어져 다시 시작하지 못했습니다. 다시 시작을 눌러 주세요.', '다시 시작', true);
  } finally { appUpdate.applying = false; }
}
function requireUpdate() {
  appUpdate.kind = 'force';
  showUpdateNotice();
  applyUpdate();
}
async function checkForUpdate(reason) {
  if (!APP_VERSION || !/^https?:$/.test(location.protocol) || appUpdate.checking) return;
  appUpdate.checking = true;
  try {
    const r = await fetch(new URL('version.json', location.href), { cache: 'no-store' });
    if (!r.ok) throw new Error('version ' + r.status);
    const manifest = await r.json();
    appUpdate.failed = false;
    const kind = updateKind(APP_VERSION, manifest);
    if (kind === 'none') return;
    appUpdate.target = manifest.version;
    if (kind === 'force') requireUpdate();
    else if (appUpdate.kind !== 'force') {
      appUpdate.kind = 'soft';
      if (reason === 'resume') applyUpdate();
    }
  } catch {
    // Offline or a bad response: stay quiet and check again once the connection returns.
    appUpdate.failed = true;
  } finally { appUpdate.checking = false; }
}
function startUpdateWatch() {
  const label = document.getElementById('app-version');
  if (label && APP_VERSION) { label.textContent = '버전 ' + APP_VERSION; label.hidden = false; }
  const dlg = document.getElementById('update-modal');
  dlg.addEventListener('cancel', e => e.preventDefault());   // a forced update cannot be dismissed
  document.getElementById('update-now').onclick = () => {
    try { sessionStorage.removeItem(UPDATE_RELOAD_KEY); } catch { /* ignore */ }
    applyUpdate();
  };
  // The server refused this build's save (cloud-runtime.js): same notice as a forced update.
  window.__appUpdate = {
    serverRejected(minClientVersion) {
      appUpdate.minClient = minClientVersion || null;
      requireUpdate();
      checkForUpdate('server');
    },
  };
  // A reveal held back the notice: show it as soon as the player closes the result.
  document.getElementById('gacha-result').addEventListener('close', () => { if (appUpdate.kind === 'force') showUpdateNotice(); });
  checkForUpdate('start');
  setInterval(() => { if (!document.hidden) checkForUpdate('timer'); }, UPDATE_CHECK_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkForUpdate('resume'); });
  window.addEventListener('online', () => { if (appUpdate.failed) checkForUpdate('online'); });
}

window.__gs = {
  state: () => S,
  go(stage, step, wave) {
    S.stage = stage; S.step = step; S.wave = wave||1; S.farmBoss=false; S.pendingStage=false;
    if (S.highest.stage < stage || (S.highest.stage===stage && S.highest.step<step-1))
      S.highest = { stage, step: Math.max(0, step-1) };
    resetPartyCombat();
    battle.bossActive=false; beginAdvance(0.25);
    renderUI();
  },
  farmStage() {
    S.stage = 1; S.step = 19; S.wave = 1; S.pendingStage = true; S.farmBoss = false;
    S.highest = { stage: 1, step: 19 };
    resetPartyCombat(); beginAdvance(0.25); renderUI();
  },
  tab: setTab,
  wealth(g,s,st) { if(g!=null)S.gold=g; if(s!=null)S.stone=s; if(st!=null)S.star=st; renderUI(); },
  gear(lv) { for (const k of SLOTS) S.gear[k].lv = lv; renderUI(); },
  gearGradeFrom, rollKillDrop, rollIdleGear, idleGearPerStep, storeGear, equipFromBag, unequipGear, salvageUpTo, salvageOne,
  toggleGearLock, openGearBag, closeGearBag, gearDrop(drop) { const m = battle.mobs.find(x => x.hp > 0) || { x: 330, y: groundY(0.58) }; onGearDrop(drop, m.x, m.y); renderUI(); },
  GEAR_DROP, GEAR_GRADE_ODDS, GEAR_PITY, GEAR_SALVAGE,
  playEnhance(result) { closeEnhanceFx(); doEnhance(result); },
  enhanceOdds, rollOutcome, setPlus(on) { usePlus = !!on; renderEnhance(); }, usingPlus: () => usePlus,
  skipEnhance, closeEnhanceFx,
  enhPhase: () => enhFx ? enhFx.phase : null,
  openSkill: openSkillSheet,
  buySkin, equipSkin: (hero, id) => { if (S.owned[hero]) { S.skinEq[hero]=id; save(); renderUI(); } },
  save, toast,
  setNames(on) { S.showNames = !!on; const el=document.getElementById('opt-names'); if (el) el.checked=S.showNames; save(); },
  waves() { return battle.parts.filter(p => p.typ==='slashwave' || p.typ==='shock').map(p => ({ from: p.x, end: p.x + p.vx * p.life })); },
  flying() { return battle.parts.filter(p => ['slashwave','shock','mbolt','arrow'].includes(p.typ)).length; },
  approaching() { return battle.mobs.filter(m => m.hp>0 && !m.arrived).length; },
  arrived() { return battle.mobs.filter(m => m.hp>0 && m.arrived).length; },
  resetCompanions: () => resetCompanions(false),
  pull, pullForced: (arr) => pull(arr.length, arr), gachaOdds, openGachaOdds,
  openDungeon, closeDungeon, startDungeon, sweepDungeon, giveUpDungeon,
  dungeon: () => battle.dungeon, winDungeon() { for (const m of battle.mobs) if (m.boss) { m.hp = 0; m.dead = 1; } },
  openSummon, closeSummon, openMission, closeMission, missionAdd, claimMission, claimMissionChest, attendToday, claimMonthChest,
  away(ms) { S.pendingOffline = null; S.lastSeen = gameNow() - ms; grantOffline(); return S.pendingOffline; },
  addChestTime, claimChest, claimOffline, doubleOffline, tickChest, idleReward, pullFree: () => pull(1, null, true), seoulDay,
  spriteKeyFor,
  grant(id, star, shards) {
    S.owned[id] = { star: star||1, shards: shards||0 };
    if (S.skins) S.skins[id+'-base']=true;
    if (!S.party.includes(id) && S.party.filter(x=>x!=='roro').length<3) S.party = ['roro', ...S.party.filter(x=>x!=='roro'), id];
    syncPartyCombat(id); renderSkillBar(); applyArt(); save(); renderUI();
  },
  startStarUp, skipStarUp, closeStarFx,
  starPhase: () => starFx ? starFx.phase : null,
  buyTrain, power: combatPower, skillMul: (id) => skillDef(id).mul,
  heroStats: heroCombatStats,
  setTrain(k,v) { ensureTrain(); if (k in S.train) S.train[k]=v; syncPartyCombat(); renderUI(); },
  previewBg(name) {
    battle.bgOverride = name || null;
    const el = document.getElementById('st-region');
    if (el) {
      el.textContent = name==='mine' ? '화덕 마을 광산' : name==='sky' ? '구름성' : regionName(S.stage);
    }
  },
  layout: partyLayout,
  openMail, closeMail, reseedMail, claimMail, claimAllMail,
  mobHp, mobAtkValue, mobScale, mobGrowth, trainAtkValue, trainBonus,
  balanceDebug: () => balanceDebugInfo(),
  updateBusy: () => updateBattleBusy() || updateUiBusy(),
};


function initializeStoredGame() {
  SAVE_KEY = window.__CLOUD_SAVE_KEY || SAVE_KEY;
  load();
  ensureSkins();
  ensureMail();
  applyTestWealth(false);
}
if (!window.__startGate) initializeStoredGame();
Promise.all([loadImages(), window.__startGate || Promise.resolve()]).then(() => {
  if (window.__startGate) initializeStoredGame();
  if (window.__startGate) window.__persistGame = save;
  window.__haltGameSaves = () => { savesHalted = true; };
  applyArt();
  bind();
  setTab('battle');
  resetPartyCombat();
  beginAdvance(0.45);
  grantOffline();
  if (saveTooNew) toast('새 버전의 저장입니다. 최신 버전으로 새로고침해 주세요.');
  else if (corruptRecovered) toast('저장 데이터를 읽지 못해 새로 시작합니다. 기존 데이터는 따로 보관했습니다.');
  else if (loadFailed) toast('저장 데이터를 백업하지 못해 저장이 중지되었습니다.');
  renderUI();
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
  loop(performance.now());
  setInterval(() => save(false), 5000);
  renderChest();
  setInterval(() => tickChest(), 1000);
  // Returning to a tab the browser froze: settle the gap like a fresh boot.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { chestLastTick = Date.now(); grantOffline(); } });
  startUpdateWatch();
});
