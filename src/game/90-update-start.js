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
  return !!(battle.bossActive || battle.dungeon || (battle.phase === 'fight' && battle.mobs.some(m => m.hp > 0)));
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
    S.stage = 1; S.step = stageStepCount(1) - 1; S.wave = 1; S.pendingStage = true; S.farmBoss = false;
    S.highest = { stage: 1, step: stageStepCount(1) - 1 };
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
  addChestTime, claimChest, claimOffline, doubleOffline, tickChest, idleReward, chestReward, pullFree: () => pull(1, null, true), seoulDay,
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
  if (!localStorage.getItem(SAVE_KEY)) track('first_run');   // cloud runtime has already put a server save here
  load();
  ensureSkins();
  ensureMail();
  if (window.__cloudLinked) grantLinkMail();   // set by the cloud runtime for non-guest accounts
  applyTestWealth(false);
}
async function startGame() {
  await window.__startGate;
  initializeStoredGame();
  await loadInitialArt();
  partyAnimationLoadingReady = true;
  loadPartyAnimationArt();
  installAnimationDebug();
  if (window.__startGate) window.__persistGame = save;
  window.__haltGameSaves = (halt = true) => { savesHalted = halt; };
  applyArt();
  bind();
  setTab('battle');
  resetPartyCombat();
  showMineStory('stage', S.stage);
  spawnWave();
  // The opening encounter is already entering the field on the first frame.
  battle.mobs.forEach((mob, i) => { mob.x = Math.max(mob.homeX, 390 + i * 20); });
  grantOffline();
  if (saveTooNew) toast('새 버전의 저장입니다. 최신 버전으로 새로고침해 주세요.');
  else if (corruptRecovered) toast('저장 데이터를 읽지 못해 새로 시작합니다. 기존 데이터는 따로 보관했습니다.');
  else if (loadFailed) toast('저장 데이터를 백업하지 못해 저장이 중지되었습니다.');
  renderUI();
  resizeCanvas();
  draw();
  const startPanel = document.getElementById('cloud-start');
  if (startPanel) startPanel.hidden = true;
  if (introDue()) showIntro();
  window.addEventListener('resize', resizeCanvas);
  loop(performance.now());
  setInterval(() => save(false), 5000);
  renderChest();
  setInterval(() => { if (!document.hidden) tickChest(); }, 1000);   // hidden time is paid as offline reward instead (GS-004)
  // Returning settles the hidden gap like a fresh boot, whether or not the browser froze the tab (GS-004: save()
  // stops moving lastSeen once hidden). No save on hide here: it would also run on unload and overwrite saves that
  // restore flows write just before reloading; the cloud runtime already saves on hide.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { chestLastTick = Date.now(); grantOffline(); syncPurchaseMail(); } });
  syncPurchaseMail();
  // GS-071: a session is one visible stretch of the page; hiding (including closing) ends it and sends the batch.
  let sessionAt = Date.now();
  track('session_start', { stage: S.highest.stage });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { track('session_end', { sec: Math.round((Date.now() - sessionAt) / 1000) }); flushEvents(); }
    else { sessionAt = Date.now(); track('session_start', { stage: S.highest.stage }); }
  });
  setInterval(flushEvents, 30000);
  startUpdateWatch();
  requestAnimationFrame(() => requestAnimationFrame(loadBackgroundArt));
}
startGame();
