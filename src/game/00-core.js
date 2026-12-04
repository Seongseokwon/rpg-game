'use strict';

let SAVE_KEY = 'goddess-spring-v03';
const GAME_FONT = 'Jua, "Noto Sans CJK KR", sans-serif';
const SLOT_KR = {helm:'투구', armor:'갑옷', weapon:'무기', gloves:'장갑', boots:'신발', cape:'망토'};
const GACHA_POOL = Object.keys(HEROES).filter(id => id!=='roro').map(id => {
  const h = HEROES[id];
  return { id, name:h.name, rare:h.rare, el:h.el, role:h.role };
});
const COMPANION_IDS = GACHA_POOL.map(x => x.id);
const EL_ORDER = ['빛','불','얼음','번개'];
const TARGET_KR = { nearest:'가장 가까운 적', front:'전열', lowhp:'체력이 낮은 적', cluster:'밀집 범위', party:'아군 전체' };
const SKILL_STAR_NOTES = {
  miri:   { 3:'메테오 충돌 피해가 강해집니다.', 5:'메테오 충돌 피해가 더 커집니다.', 8:'충돌 피해가 한 단계 더 증가합니다.', 10:'폭발 범위와 충돌 피해가 커집니다.' },
  tani:   { 3:'충격파가 더 멀리 나갑니다.', 5:'충격파가 전열을 넓게 덮습니다.', 8:'피해와 범위가 한 단계 더 커집니다.', 10:'지면이 한 번 더 갈라집니다.' },
  haneul: { 3:'화살이 하나 더 날아갑니다.', 5:'기본 공격이 적 2명을 맞힙니다.', 8:'기본 공격이 적 3명을 맞힙니다.', 10:'큰 번개가 한 줄기를 더 내리칩니다.' },
};
function defaultStarNotes(h) {
  const mot = (h && h.motion) || 'melee';
  if (h && h.role==='지원') return { 3:'효과가 커집니다.', 5:'효과가 한 단계 더 커집니다.', 8:'효과가 크게 늘어납니다.', 10:'효과가 최대가 됩니다.' };
  if (mot==='caster') return { 3:'탄환이 하나 더 나갑니다.', 5:'폭발 범위가 넓어집니다.', 8:'탄환이 늘고 피해가 커집니다.', 10:'큰 마법이 한 번 더 퍼집니다.' };
  if (mot==='ranged') return { 3:'투사체가 하나 더 날아갑니다.', 5:'기본 공격이 적 2명을 맞힙니다.', 8:'기본 공격이 적 3명을 맞힙니다.', 10:'큰 일격이 한 줄기 더 나갑니다.' };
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

let usePlus = false; // per session on purpose: a forgotten toggle would burn tickets
// enhanceOdds, rollOutcome and plusGain live in src/domain/enhance.js (GS-060).
// Per-sprite horizontal flip so the party looks right (toward monsters)
// and monsters look left (toward the party).
// Roro, Miri, Tani, and Haneul already face the party's attack direction.
// slime, mushroom, kingslime: frontal. No flip.
// wolf: already faces left toward the party. No flip.
const SPRITE_FLIP = {
  roro: false,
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
const artRequests = new Map();
const BATTLE_HUD_ART = ['avatar', 'gold', 'stone', 'star', 'navBattle', 'navEnhance',
  'hudMail', 'hudRank', 'hudSettings', 'navTrain', 'navParty', 'navSkill', 'navShop'];

function loadArt(key, priority = 'auto') {
  if (!Object.hasOwn(ART, key)) return Promise.resolve();
  if (artRequests.has(key)) return artRequests.get(key);
  const request = new Promise(resolve => {
    const im = new Image();
    im.fetchPriority = priority;
    im.onload = () => {
      imgs[key] = im;
      document.querySelectorAll(`img[data-art="${CSS.escape(key)}"]`).forEach(img => setArt(img, key));
      if (key.startsWith('chest-idle-')) renderChest();
      if (key === 'summonBgWide' || key === 'summonBgPortrait') updateSummonBackground();
      resolve();
    };
    im.onerror = () => resolve();
    im.src = ART[key];
  });
  artRequests.set(key, request);
  return request;
}

function getArt(key) {
  if (imgs[key]) return imgs[key];
  if (!artRequests.has(key) && Object.hasOwn(ART, key)) loadArt(key);
}

function artAttrs(key) {
  if (!Object.hasOwn(ART, key)) return '';
  const src = getArt(key)?.src;
  return `data-art="${key}"${src ? ' src="' + src + '"' : ''}`;
}

function setArt(img, key, eager = true) {
  if (img.dataset.art !== key) img.dataset.art = key;
  const src = (eager ? getArt(key) : imgs[key])?.src;
  if (src) {
    if (img.src !== src) img.src = src;
  } else if (img.hasAttribute('src')) {
    img.removeAttribute('src');
  }
}

function initialArtKeys() {
  const {stage, step, wave} = S;
  const forest = EARLY_FOREST_STAGES[stage];
  const boss = isBossStep(stage, step) && wave === 3;
  const bossType = boss ? (step === stageMidBossStep(stage) && forest?.miniBoss?.type || bossTypeAt(stage, step)) : null;
  const lineup = forest?.waves[wave - 1] || Object.keys(mixFor(stage));
  const backdrop = backgroundArtKey(stage);
  const keys = [
    backdrop, ...(backdrop === FOREST_KING_BACKDROP ? [FOREST_KING_GROUND] : []), ...S.party.map(spriteKeyFor),
    ...(bossType ? [preferredMobArtKey({type:bossType, boss:true}), bossType] : []),
    ...lineup, ...BATTLE_HUD_ART,
  ];
  return [...new Set(keys)].filter(key => Object.hasOwn(ART, key)).slice(0, 10);
}

let partyAnimationLoadingReady = false;
function loadPartyAnimationArt() {
  if (!partyAnimationLoadingReady) return;
  for (const id of S.party) {
    const sprite = spriteKeyFor(id), key = 'anim/' + sprite;
    if (Object.hasOwn(ART, key)) loadArt(key, 'low');
    for (const clip of Object.values(window.__HERO_ANIM?.[sprite]?.anims || {})) {
      if (clip.sheet && Object.hasOwn(ART, clip.sheet)) loadArt(clip.sheet, 'low');
    }
  }
}

async function loadInitialArt() {
  // A stalled image should never leave the game unplayable.
  let timer;
  await Promise.race([
    Promise.all(initialArtKeys().map(key => loadArt(key, 'high'))),
    new Promise(resolve => { timer = setTimeout(resolve, 2500); }),
  ]);
  clearTimeout(timer);
}

async function loadBackgroundArt() {
  const keys = [...new Set([...BATTLE_HUD_ART, ...Object.keys(ART)])]
    .filter(key => !artRequests.has(key) && !MINE_ON_DEMAND_ART.has(key) && !key.startsWith('anim/'));
  let next = 0;
  await Promise.all(Array.from({length:4}, async () => {
    while (next < keys.length) await loadArt(keys[next++], 'low');
  }));
}

function uiIcon(key, fallback = '', size = '') {
  if (!Object.hasOwn(ART, key)) return fallback;
  return `<img class="ui-icon${size ? ' ' + size : ''}" ${artAttrs(key)} alt="">` +
    (fallback ? `<span class="ui-icon-fallback" aria-hidden="true">${fallback}</span>` : '');
}

const ELEMENT_ART = { 빛:'el-light', 불:'el-fire', 얼음:'el-ice', 번개:'el-thunder' };
const ELEMENT_MARK = { 빛:'✦', 불:'🔥', 얼음:'❄', 번개:'⚡' };
const ROLE_ART = { 공격:'role-atk', 방어:'role-def', 지원:'role-sup' };
function elementLabel(element, showFallback = false) {
  const fallback = showFallback ? (ELEMENT_MARK[element] || '•') + ' ' : '';
  return uiIcon(ELEMENT_ART[element], fallback) + element;
}
function roleLabel(role) {
  return uiIcon(ROLE_ART[role]) + role;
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
function deviceNow() { return Date.now() + (window.__clockOffset || 0); }
// GS-005: after a server contact (__serverClock) the game clock cannot outrun the page's monotonic clock, so forwarding
// the device clock while offline gains nothing. shortcut: a reload drops the anchor until the next server contact,
// and device mode has none; the server's economy check (GS-006) is the backstop.
function gameNow() {
  const a = window.__serverClock;
  return a ? Math.min(deviceNow(), a.at + performance.now() - a.perf) : deviceNow();
}

function defaultState() {
  const gear = {};
  for (const s of SLOTS) gear[s] = { lv: 0, broken: false, pity: 0, extra: 0, item: null };
  return {
    gold: 0, stone: 0, star: 0, protect: 0, restore: 0, plusTicket: 0,
    level: 1, exp: 0,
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
    strategy: { towerBest:0, trials:[] },
    stageBlessing: null,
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

let savesHalted = false;   // the account was deleted or a restore is writing the save; nothing may write it back before the reload

// #103/#241: every uncaught error lands here. Saving stops only when the state no longer passes the save bounds
// check (validGameData, the same check the save server applies): then the last good save stays on the device and
// the server, and a banner that stays up asks for a reload. A state that still checks out keeps saving, so one
// stray error (a render glitch, a failed request) no longer stops every save until the page is reloaded.
// ?test pages also show the error itself.
let gameErrors = 0;
// GS-070: cloud builds send a short summary of each uncaught error to the save server (client_errors table).
// The same error (message, first stack lines, app version) goes once per device; a page sends at most 3.
const ERROR_REPORT_KEY = 'goddess-spring-reported-errors';
let errorReports = 0;
function errorSignature(text) {
  let a = 0x811c9dc5, b = 0x01000193;   // two FNV-1a style hashes, 16 hex characters together
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}
function reportGameError(err) {
  try {
    if (typeof window.__cloudReportError !== 'function' || errorReports >= 3) return;
    const message = String((err && err.message) ? (err.name ? err.name + ': ' : '') + err.message : (err || 'unknown')).slice(0, 500);
    const stack = (err && typeof err.stack === 'string') ? err.stack.split('\n').slice(0, 12).join('\n').slice(0, 2000) : null;
    const appVersion = typeof window.__APP_VERSION === 'string' ? window.__APP_VERSION.slice(0, 32) : null;
    const signature = errorSignature([message, (stack || '').split('\n').slice(0, 3).join('\n'), appVersion].join('|'));
    let sent = [];
    try { sent = JSON.parse(localStorage.getItem(ERROR_REPORT_KEY) || '[]'); } catch (e) {}
    if (!Array.isArray(sent)) sent = [];
    if (sent.includes(signature)) return;
    errorReports++;
    const screen = String((S && S.tab) || 'start').slice(0, 32);
    Promise.resolve(window.__cloudReportError({ signature, message, stack, app_version: appVersion, screen, user_agent: String(navigator.userAgent || '').slice(0, 256) }))
      .then(done => {
        if (!done) return;
        let now = [];
        try { now = JSON.parse(localStorage.getItem(ERROR_REPORT_KEY) || '[]'); } catch (e) {}
        if (!Array.isArray(now)) now = [];
        if (!now.includes(signature)) now.push(signature);
        try { localStorage.setItem(ERROR_REPORT_KEY, JSON.stringify(now.slice(-50))); } catch (e) {}
      }, () => {});   // offline: the error is sent again the next time it happens
  } catch (e) {}
}
// GS-071: behaviour events for the MVP funnel. Cloud builds send them in batches to the save server (game_events
// table, account id only); device-only and ?test builds collect nothing. Unsent events wait in memory (at most 100).
let gameEvents = [];
let eventsSending = false;
function track(name, detail) {
  if (TEST_MODE || typeof window.__cloudTrack !== 'function') return;
  gameEvents.push({ name, detail: detail || {}, at: new Date(gameNow()).toISOString() });
  if (gameEvents.length > 100) gameEvents.splice(0, gameEvents.length - 100);
}
// #240: the cloud runtime (loaded before this script) reports save failures through this; `now` sends at once,
// for a conflict that reloads the page right after.
window.__trackGameEvent = (name, detail, now = false) => { track(name, detail); if (now) flushEvents(); };
// Failures the runtime saw before this script loaded (#278 review).
for (const [name, detail] of (window.__pendingGameEvents || []).splice(0)) track(name, detail);
function flushEvents() {
  if (eventsSending || !gameEvents.length || typeof window.__cloudTrack !== 'function') return;
  const batch = gameEvents.splice(0, 50);
  eventsSending = true;
  const appVersion = typeof window.__APP_VERSION === 'string' ? window.__APP_VERSION.slice(0, 32) : null;
  Promise.resolve(window.__cloudTrack({ app_version: appVersion, events: batch }))
    .then(done => { if (!done) gameEvents.unshift(...batch); }, () => { gameEvents.unshift(...batch); })   // offline: next flush
    .finally(() => { eventsSending = false; });
}
function stateSound() {
  try {
    return !!S && typeof S === 'object' && !!S.owned && typeof S.owned === 'object' && Array.isArray(S.party)
      && S.party.length > 0 && validGameData(S);
  } catch (e) { return false; }
}
function showSaveHalt() {
  const bar = document.getElementById('save-halt');
  if (!bar || !bar.hidden) return;
  bar.hidden = false;
  const btn = document.getElementById('save-halt-reload');
  if (btn) btn.onclick = () => location.reload();
}
function onGameError(err) {
  console.error('[game] uncaught error', err);
  reportGameError(err);
  const sound = stateSound();
  if (!sound) { savesHalted = true; showSaveHalt(); }
  if (gameErrors++) return;   // one notice is enough; later errors usually follow from the first (the halt banner still shows)
  if (sound) { try { toast('일시적인 문제가 생겼습니다. 진행은 계속 저장됩니다.'); } catch (e) {} }
  if (TEST_MODE) {
    const box = document.createElement('pre');
    box.id = 'error-log';
    box.style.cssText = 'position:fixed;left:8px;right:8px;bottom:8px;z-index:9999;max-height:40vh;overflow:auto;margin:0;padding:8px;background:#300;color:#fdd;font:11px/1.4 monospace;white-space:pre-wrap;border-radius:6px';
    box.textContent = String((err && err.stack) || err);
    document.body.appendChild(box);
  }
}
window.addEventListener('error', e => {
  // Cross-origin scripts (browser extensions) arrive muted ("Script error.", no error object) or from another
  // origin; they are not the game's. Console and same-page code may have no file name and still count.
  if (!e.error || (e.filename && !e.filename.startsWith(location.origin))) return;
  onGameError(e.error || e.message);
});
window.addEventListener('unhandledrejection', e => onGameError(e.reason));
let hideStamped = false;
function save(urgent = true) {
  if (loadFailed || savesHalted) return;
  const now = gameNow();
  // Frozen while an offline reward is unclaimed; never moves backwards when the clock is rolled back.
  // GS-004: a hidden tab keeps saving on desktop; only the first save after hiding stamps the time, so the
  // hidden stretch is settled as offline time on return (as it is on phones, where the page freezes).
  if (!S.pendingOffline && now >= (S.lastSeen || 0) && !(document.hidden && hideStamped)) {
    S.lastSeen = now;
    hideStamped = document.hidden;
  }
  // GS-001: a full or blocked storage must not fail silently, and must not stop the cloud copy either.
  let ok = true;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) { ok = false; }
  const warn = document.getElementById('save-warn');
  if (warn) warn.hidden = ok;
  try { if (window.__cloudStage) window.__cloudStage(S, urgent); } catch (e) {}
}
function load() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return;
    S = window.__saveMigrations.migrateSave(JSON.parse(raw), defaultState());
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
    ensureGear(); // saves from before #33 wear the plain starter piece on every slot
    ensureTrain();
    ensureSkins();
    for (const skin of SKINS) if (!S.owned[skin.hero]) {
      delete S.skins[skin.id];
      if (S.skinEq[skin.hero] === skin.id) delete S.skinEq[skin.hero];
    }
    applyTestWealth(false);
    ensureMail();
  } catch (e) {
    if (e instanceof window.__saveMigrations.FutureSaveError) saveTooNew = true;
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
        const corruptPrefix = SAVE_KEY + '-corrupt-';
        localStorage.setItem(corruptPrefix + Date.now(), raw);
        // Keep only the newest 3 backups (GS-010); pruned after the new one is written so it is never lost.
        Object.keys(localStorage).filter(k => k.startsWith(corruptPrefix))
          .sort((a, b) => b.slice(corruptPrefix.length) - a.slice(corruptPrefix.length))
          .slice(3).forEach(k => localStorage.removeItem(k));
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

// GS-048: the UI refreshes about 15 times a second, mostly with the values already shown. These write the DOM only
// when the value changes, so unchanged text, flags and attributes cost no mutation, style recalc or screen-reader noise.
function setText(el, v) {
  if (!el) return;
  v = String(v);
  const f = el.firstChild;
  if (f ? (f === el.lastChild && f.nodeType === 3 && f.data === v) : v === '') return;
  el.textContent = v;
}
function setHidden(el, hidden) { if (el && el.hidden !== !!hidden) el.hidden = !!hidden; }
function setAttr(el, name, v) { v = String(v); if (el && el.getAttribute(name) !== v) el.setAttribute(name, v); }
function setProp(el, name, v) { if (el && el[name] !== v) el[name] = v; }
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

// Field tables are in src/game-data.js (MOB_MIX, WAVE_COUNTS, ELITE_CHANCE).
function mixFor(stage) {
  return MOB_MIX.find(r => stage <= r.maxStage).mix;
}
function waveCount(step, wave, stage = S.stage) {
  let row = WAVE_COUNTS.find(r => canonicalStep(stage, step) <= r.maxStep);
  if (wave === 3 && !isBossStep(stage, step) && row.base[2] === 0) row = WAVE_COUNTS[WAVE_COUNTS.indexOf(row) - 1];
  const roll = row.roll && row.roll[wave];
  return roll ? (Math.random() < 0.5 ? roll[0] : roll[1]) : row.base[wave-1];
}
function eliteChance(step, wave, stage = S.stage) {
  if (stage <= ELITE_FREE_STAGE) return 0;
  return ELITE_CHANCE.find(r => canonicalStep(stage, step) <= r.maxStep).waves[wave-1];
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
  return ULT_GOLD_BASE * step * step;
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
  return skillRankOfStar(S.owned[id] && S.owned[id].star);
}
function starRowHtml(star, cls) {
  star = Math.max(0, Math.min(STAR_MAX, star||0));
  let h = '<span class="star-row'+(cls?(' '+cls):'')+'" aria-label="'+star+'성">';
  for (let i=0;i<5;i++) {
    let k = 'off';
    if (star<=5) k = i<star ? 'yl' : 'off';
    else k = i < (star-5) ? 'rd' : 'yl';
    const key = k === 'rd' ? 'star-red' : k === 'yl' ? 'star-yellow' : 'star-empty';
    h += '<span class="st '+k+'" aria-hidden="true">'+uiIcon(key, '★')+'</span>';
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
  if (!dot) { dot = document.createElement('span'); dot.className='tab-dot'; setAttr(dot, 'aria-hidden','true'); btn.appendChild(dot); }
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

