function bind() {
  document.querySelectorAll('button[data-tab]').forEach(b => b.onclick = e => {
    const prev = S.tab;
    setTab(b.dataset.tab === prev && prev !== 'battle' ? 'battle' : b.dataset.tab, e.detail === 0);
    if (window.__FUNNEL_EVENTS_V2 === true && prev !== S.tab && Object.hasOwn(TAB_LABEL, S.tab)) {
      track('tab_view', { tab: S.tab });
    }
  });
  document.getElementById('tutor-skip').onclick = () => endTutorial(true);
  document.getElementById('tutor-ok').onclick = () => endTutorial(false);
  document.getElementById('intro-next').onclick = nextIntro;
  document.getElementById('intro-skip').onclick = endIntro;
  document.querySelectorAll('[data-shop-tab]').forEach(b => b.onclick = () => showShopTab(b.dataset.shopTab === 'skins'));
  if (TEST_MODE) document.querySelectorAll('[data-unavailable-preview]').forEach(node => { node.hidden = false; });
  renderShopPacks();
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

  document.getElementById('use-protect').onchange = (e) => { S.useProtect = e.target.checked; renderEnhance(); };
  document.getElementById('use-plus').onchange = (e) => { usePlus = e.target.checked; renderEnhance(); };
  document.getElementById('btn-pull1').onclick = () => pull(1);
  document.getElementById('btn-pull10').onclick = () => pull(10);
  document.getElementById('btn-pull-free').onclick = () => pull(1, null, true);
  document.getElementById('btn-summon').onclick = () => { summonOpen ? closeSummon() : openSummon(); };
  document.getElementById('summon-back').onclick = closeSummon;
  document.getElementById('btn-mission').onclick = () => { missionOpen ? closeMission() : openMission(); };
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
  document.getElementById('gacha-ok').onclick = closeGachaResult;
  document.getElementById('btn-gacha-odds').onclick = openGachaOdds;
  document.getElementById('gacha-odds-ok').onclick = () => document.getElementById('gacha-odds').close();
  document.getElementById('offline-ok').onclick = claimOffline;
  document.getElementById('offline-double').onclick = doubleOffline;
  document.getElementById('idle-chest').onclick = claimChest;
  document.querySelectorAll('.shop-item button[data-buy]').forEach(b => b.onclick = () => {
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
  const setBtn = document.getElementById('btn-settings');
  const settings = document.getElementById('settings-pop');
  const settingsBody = document.getElementById('settings-body');
  const testStatus = document.getElementById('settings-test-status');
  const phone = document.getElementById('phone');
  const nameOpt = document.getElementById('opt-names');
  nameOpt.checked = !!S.showNames;
  setBtn.onclick = () => {
    if (settings.open) return;
    if (TEST_MODE) {
      renderBalanceDebug();
      testStatus.textContent = '';
    }
    settings.showModal();
    settingsBody.scrollTop = 0;
    setBtn.setAttribute('aria-expanded', 'true');
    phone.classList.add('settings-open');
  };
  document.getElementById('settings-close').onclick = () => settings.close();
  document.getElementById('opt-intro').onclick = () => { settings.close(); showIntro(); }; // #194
  settings.addEventListener('close', () => {
    if (settings.open) return;
    setBtn.setAttribute('aria-expanded', 'false');
    phone.classList.remove('settings-open');
    if (document.activeElement === document.body) setBtn.focus();
  });
  function isSettingsBackdrop(e) {
    if (e.target !== settings) return false;
    const rect = settings.getBoundingClientRect();
    return e.clientX < rect.left || e.clientX >= rect.right || e.clientY < rect.top || e.clientY >= rect.bottom;
  }
  let pressedBackdrop = false;
  settings.addEventListener('pointerdown', e => { pressedBackdrop = isSettingsBackdrop(e); });
  settings.addEventListener('click', e => {
    if (pressedBackdrop && isSettingsBackdrop(e)) settings.close();
    pressedBackdrop = false;
  });
  nameOpt.onchange = () => { S.showNames = nameOpt.checked; save(); };
  // #74: sound and vibration switches are kept per device by src/sfx.js, not in the save.
  const soundOpt = document.getElementById('opt-sound'), vibOpt = document.getElementById('opt-vibrate');
  if (window.Sfx) {
    soundOpt.checked = Sfx.sound;
    soundOpt.onchange = () => Sfx.setSound(soundOpt.checked);
    vibOpt.checked = Sfx.vibrate;
    vibOpt.onchange = () => Sfx.setVibrate(vibOpt.checked);
    document.getElementById('opt-vibrate-row').hidden = !Sfx.canVibrate;  // e.g. iOS Safari has no vibration
  }
  // #67: test tools only in ?test pages. Re-seeding mail paid real currency on every press in live builds.
  if (TEST_MODE) {
    document.getElementById('settings-test-tools').hidden = false;
    document.getElementById('btn-test-wealth').onclick = () => {
      applyTestWealth(true);
      save(); renderUI();
      testStatus.textContent = '테스트 재화를 충전했습니다.';
    };
    document.getElementById('btn-reset-party').onclick = () => {
      resetCompanions(false);
      testStatus.textContent = '동료를 초기화했습니다. 로로만 파티에 남아 있습니다.';
    };
    document.getElementById('btn-reseed-mail').onclick = () => {
      reseedMail();
      testStatus.textContent = '테스트 우편을 다시 넣었습니다.';
    };
  }
  document.getElementById('btn-mail').onclick = (e) => {
    e.stopPropagation();
    if (document.getElementById('phone').classList.contains('rank-open')) closeRank();
    if (document.getElementById('phone').classList.contains('mail-open')) closeMail();
    else openMail();
  };
  document.getElementById('mail-close').onclick = (e) => { e.stopPropagation(); closeMail(); };
  const rankBtn = document.getElementById('btn-rank');
  rankBtn.hidden = !window.__cloudRank;
  rankBtn.onclick = (e) => { e.stopPropagation(); phone.classList.contains('rank-open') ? closeRank() : openRank(); };
  document.getElementById('rank-close').onclick = (e) => { e.stopPropagation(); closeRank(); };
  document.getElementById('nick-form').onsubmit = submitNickGuide;
  document.getElementById('nick-later').onclick = () => { document.getElementById('nick-modal').close(); toast('닉네임은 트로피 버튼의 랭킹 화면에서 정할 수 있어요'); };
  document.getElementById('nick-link-later').onclick = () => document.getElementById('nick-modal').close();
  document.getElementById('nick-link-go').onclick = () => { document.getElementById('nick-modal').close(); if (window.__openAccountLink) window.__openAccountLink(); };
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
    if (e.key !== 'Escape' || settings.open) return;
    if (phone.classList.contains('mail-open')) closeMail();
    if (phone.classList.contains('rank-open')) closeRank();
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
}

function applyArt() {
  renderSkillBar();
  document.getElementById('battle-party-list').innerHTML = S.party.map(id => {
    const name = HEROES[id].name;
    return `<li>
      <img ${artAttrs(spriteKeyFor(id))} alt="">
      <div class="health-name"><span>${name}</span><span class="health-value">100%</span></div>
      <meter min="0" max="100" value="100" aria-label="${name} 체력"></meter>
    </li>`;
  }).join('');

  document.querySelectorAll('img[data-art]').forEach(img => setArt(img, img.dataset.art, false));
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

