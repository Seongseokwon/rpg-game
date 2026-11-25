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
    offlineCapHours: OFFLINE_CAP_HOURS,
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
    if (!(S.offlineCapHours > 0)) S.offlineCapHours = OFFLINE_CAP_HOURS;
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

