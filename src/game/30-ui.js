/* ===== UI ===== */
function renderCurrencies() {
  for (const k of ['gold','stone','star']) {
    const el = document.querySelector('#cur-'+k+' span');
    if (!el) continue;
    const anim = curAnim[k];
    setText(el, fmt(anim ? anim.shown : S[k]));
  }
}
function renderStageHeading() {
  const fromStage = battle.stageClear?.fromStage;
  const stage = fromStage ?? S.stage;
  const step = fromStage == null ? S.step : stageStepCount(stage);
  const regionEl = document.getElementById('st-region');
  if (regionEl) {
    const location = battle.dungeon ? null : campaignLocation(stage);
    setText(regionEl, location?.name ?? regionName(stage));
  }
  setText(document.getElementById('st-name'), stage + '스테이지');
  // #225: the blessing picked for this stage stays visible after the choice closes.
  const badge = document.getElementById('stage-blessing-badge'), blessing = !battle.dungeon && fromStage == null && activeBlessing(stage, S.stageBlessing);
  setHidden(badge, !blessing);
  if (blessing) { setText(badge, '축복 · ' + blessing.name); setAttr(badge, 'title', blessing.description); }
  setText(document.getElementById('stage-count'), step + ' / ' + stageStepCount(stage) + ' 단계');
  setProp(document.getElementById('st-fill'), 'max', stageStepCount(stage) * 3);
  setProp(document.getElementById('st-fill'), 'value', fromStage == null ? (step-1)*3 + S.wave-1 : stageStepCount(stage) * 3);
  renderStagePower(stage);
}
// #193: recommended power (the §13 build, interpolated by stage) next to the party's own.
let stagePowerKey = '', growthHintShown = false; // in memory only: the hint shows once per session
function renderStagePower(stage) {
  const el = document.getElementById('stage-power');
  if (battle.dungeon) { if (stagePowerKey) { stagePowerKey = ''; setText(el, '스테이지 진행'); el.classList.remove('low'); } return; }
  const key = stage + '|' + S.step + '|' + S.party.join() + '|' + S.tab;
  if (key === stagePowerKey) return;
  stagePowerKey = key;
  const rec = recommendedPower(stage), mine = combatPower();
  setText(el, '권장 전투력 ' + fmt(rec) + ' · 내 ' + fmt(mine));
  el.classList.toggle('low', mine < rec);
  if (mine < rec * 0.6) showGrowthHint();
}
function showGrowthHint() {
  if (growthHintShown) return;
  growthHintShown = true;
  toast('전투력이 권장보다 낮아요 · 강화, 훈련, 동료로 전투력을 올려 보세요');
}
function renderUI() {
  renderCurrencies();
  if (typeof renderMailBadge === 'function') renderMailBadge();
  setText(document.getElementById('lv-text'), 'Lv.' + S.level);
  const nextExp = expToNext(S.level);
  setText(document.getElementById('player-level'), '로로 Lv.' + S.level);
  setProp(document.getElementById('player-exp'), 'max', nextExp);
  setProp(document.getElementById('player-exp'), 'value', S.exp);
  setText(document.getElementById('player-exp-text'), fmt(S.exp) + ' / ' + fmt(nextExp));
  renderStageHeading();
  renderBattleStatus();

  const auto = document.getElementById('btn-auto');
  const manualTrial = !!battle.dungeon?.manual;
  auto.classList.toggle('off', !S.auto || manualTrial);
  auto.disabled = manualTrial;
  setAttr(auto, 'aria-pressed', S.auto && !manualTrial);
  setText(auto.querySelector('.chk'), manualTrial ? '수동' : S.auto ? '켜짐' : '꺼짐');

  const partyHealth = document.querySelectorAll('#battle-party-list li');
  S.party.forEach((id, i) => {
    const p = battle.party.find(member => member.id === id);
    if (!p) return;
    const down = p.down > 0;
    const pct = down ? 0 : Math.max(0, Math.min(100, Math.ceil(100 * p.hp / p.maxhp)));
    const health = partyHealth[i];
    if (health) {
      setProp(health.querySelector('meter'), 'value', pct);
      setText(health.querySelector('.health-value'), down ? '회복 중' : pct + '%');
      health.classList.toggle('wounded', pct <= 25);
    }
    const skill = document.querySelector('.sk[data-hid="' + id + '"]');
    if (!skill) return;
    const remain = Math.max(0, p.skillCd);
    const seconds = Math.ceil(remain);
    const hasTarget = remain === 0 && !p.mot && battle.phase === 'fight' && !!pickTarget(p);
    const ready = !down && !p.queued && hasTarget;
    let label = '대상 대기';
    if (down) label = '회복 중';
    else if (p.queued) label = '사용 예약';
    else if (remain > 0) label = seconds + '초';
    else if (p.mot) label = '공격 중';
    else if (ready) label = '사용 가능';
    skill.classList.toggle('ready', ready);
    skill.classList.toggle('queued', !down && !!p.queued);
    setText(skill.querySelector('.skill-state'), seconds > 0 ? String(seconds) : '');
    setAttr(skill, 'aria-label', HEROES[id].name + ' 스킬, ' + label);
    // A short progress step is enough at icon size. Avoid restyling the ring every frame.
    const progress = Math.ceil(20 * Math.min(1, remain / skillDef(id).cd)) * 5 + '%';
    if (skill.style.getPropertyValue('--cooldown') !== progress) skill.style.setProperty('--cooldown', progress);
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
  const jobReady = [1, 2].some(job => S.job === job - 1 && reachedStageClear(JOB_REQUIREMENTS[job].stage) && S.gold >= JOB_REQUIREMENTS[job].gold);
  jobNav.classList.toggle('job-ready', jobReady);
  // Safe-line recovery is a service on broken gear; restore stones can be stocked ahead of a break (GS-021).
  setHidden(document.querySelector('[data-buy="safeline"]').closest('.shop-item'), !SLOTS.some(s => S.gear[s].broken));
}

const CAMPAIGN_BOSS_NAMES = {
  'mine-boss-golem': '큰 골렘', 'mine-king': '바위왕',
  'sky-boss-wingwolf': '우두머리 날개 늑대', 'sky-king': '흰날개',
};
function displayBossName(boss) {
  if (battle.dungeon) return boss.name;
  const key = preferredMobArtKey(boss);
  const forestName = key.startsWith('forest-boss-') ? FOREST_BOSS_NAMES[boss.type] : null;
  return CAMPAIGN_BOSS_NAMES[key] || forestName || boss.name;
}

function renderBattleStatus() {
  const boss = battle.bossActive ? battle.mobs.find(m => m.boss) : null;
  const bossName = boss ? displayBossName(boss) : '';
  const clearing = battle.stageClear?.fromStage != null;
  const bossBanner = document.getElementById('boss-banner');
  const waveTag = document.getElementById('wave-tag');
  setHidden(bossBanner, !boss);
  setHidden(waveTag, !!boss || clearing);
  if (boss) {
    const sec = Math.max(0, Math.ceil(battle.bossTimer));
    setText(document.getElementById('boss-name'), bossName);
    setText(document.getElementById('boss-time'), battle.bossTicking ? '남은 시간 ' + sec + '초' : '접근 중');
    setProp(document.getElementById('boss-hp'), 'value', Math.max(0, Math.ceil(100 * boss.hp / boss.maxhp)));
    setHidden(document.getElementById('boss-armor'), boss.mineRole !== 'king' || boss.hp <= boss.maxhp * MINE_KING_ARMOR_HP);
    const pattern = document.getElementById('boss-pattern');
    const hint = bossBarrierHint(boss);
    setHidden(pattern, !hint);
    if (hint) setText(pattern, hint);
    bossBanner.classList.toggle('urgent', battle.bossTicking && sec <= 10);
  } else {
    setText(waveTag, '웨이브 ' + S.wave + ' / 3');
  }

  const challengeButton = document.getElementById('btn-boss-challenge');
  const challengeReady = !battle.dungeon && (S.pendingStage || S.farmBoss);
  // Phones hide the whole field on other tabs; wide screens keep it, so the button stays reachable there.
  setHidden(challengeButton, !challengeReady);
  const navStatus = document.getElementById('nav-battle-status');
  const navMessage = S.tab === 'battle' ? '' : boss ? '보스전 중' : challengeReady ? '도전 가능' : '';
  if (navStatus.textContent !== navMessage) setText(navStatus, navMessage);
  setHidden(navStatus, !navMessage);
  navStatus.parentElement.classList.toggle('ready', navMessage === '도전 가능');
  if (!challengeButton.hidden) {
    let target = S.pendingStage ? '스테이지 보스' : '중간 보스';
    if (S.pendingStage && isRegionBossStage(S.stage)) {
      target = displayBossName({ type: bossTypeAt(S.stage, stageStepCount(S.stage)), boss: true, name: '왕슬라임' });
    }
    const action = S.pendingStage ? '도전하기' : '재도전';
    const label = challengeButton.querySelector('span');
    if (label.textContent !== action) setText(label, action);
    setAttr(challengeButton, 'aria-label', target + ' ' + action);
  }

  const approaching = battle.phase === 'advance' || battle.mobs.some(m => m.hp>0 && !m.arrived);
  const bossStep = S.step <= stageMidBossStep(S.stage) ? stageMidBossStep(S.stage) : stageStepCount(S.stage);
  const bossType = bossStep === stageMidBossStep(S.stage) ? '중간 보스' : (isRegionBossStage(S.stage) ? '챕터 보스' : '스테이지 보스');
  const remaining = bossStep - S.step;
  let status = approaching ? '웨이브 준비 중' : '사냥 중';
  let goal = remaining ? `${bossType}까지 ${remaining}단계` : `${bossType} 도전`;
  let detail = '한 단계마다 웨이브가 세 번 이어집니다.';
  let mode = 'normal';
  if (clearing) {
    status = '스테이지 클리어';
    goal = '다음 스테이지로 이동';
    detail = '';
  } else if (challengeReady && S.pendingStage && S.stage >= STAGE_OPEN && S.clearedStage && S.clearedStage[S.stage]) {
    // GS-022: the end of the open campaign.
    mode = 'farm';
    status = '다음 지역 준비 중';
    goal = '열린 스테이지 모두 클리어';
    detail = '다시 도전할 수 있지만, 이미 잡은 보스는 일반 보상만 줍니다.';
  } else if (challengeReady) {
    mode = 'farm';
    status = '반복 사냥 중';
    goal = '보스 도전 준비';
    detail = '사냥은 도전 버튼을 누를 때까지 계속됩니다.';
    const pattern = S.pendingStage && !bossRepeatAt(S.stage, stageStepCount(S.stage), S.clearedStage) && regionBossPattern(S.stage, stageStepCount(S.stage));
    if (pattern?.tip) detail = `${pattern.name} · ${pattern.tip}. ` + detail;
  } else if (battle.dungeon) {
    mode = 'boss';
    status = '일일 던전';
    goal = bossName || '던전 입장 중';
    detail = '제한 ' + battle.dungeon.time + '초 안에 보스를 쓰러뜨리세요. 캠페인 진행은 그대로입니다.';
  } else if (boss) {
    mode = 'boss';
    status = battle.bossTicking ? '보스전' : '보스 접근 중';
    goal = bossName;
    detail = '보스가 도착하면 제한 시간 ' + bossTimeLimit(S.stage, S.step) + '초가 시작됩니다.';
    if (battle.bossTicking) detail = '제한 시간 안에 보스를 쓰러뜨리세요.';
  }
  const battleStatus = document.getElementById('battle-status');
  setText(battleStatus, status);
  if (battleStatus.dataset.mode !== mode) battleStatus.dataset.mode = mode;
  setText(document.getElementById('battle-goal'), goal);
  setText(document.getElementById('stage-goal'), goal);
  setText(document.getElementById('battle-detail'), detail);
}

function enhanceItems(target) {
  const canProtect = target >= PROTECT_FROM && S.protect > 0;
  const canPlus = S.plusTicket > 0;
  return { canProtect, canPlus, protect: canProtect && S.useProtect, plus: canPlus && usePlus };
}

function renderEnhanceItems(target, available, items) {
  setHidden(document.getElementById('enh-opts'), !available);
  const protect = document.getElementById('use-protect');
  const plus = document.getElementById('use-plus');
  setProp(protect, 'disabled', !available || !items.canProtect);
  setProp(protect, 'checked', available && !!items.protect);
  setProp(plus, 'disabled', !available || !items.canPlus);
  setProp(plus, 'checked', !!(available && items.plus));
  setText(document.getElementById('protect-n'), `보유 ${fmt(S.protect)}장`);
  setText(document.getElementById('plus-n'), `보유 ${fmt(S.plusTicket)}장`);
  setText(document.getElementById('enh-protect-note'), target < PROTECT_FROM ? `+${PROTECT_FROM} 강화부터`
    : !items.canProtect ? '주문서 없음' : items.protect ? '1장 사용 · 하락·파손 방지' : '하락·파손 방지');
  setText(document.getElementById('enh-ticket-note'), !items.canPlus ? '플러스권 없음'
    : items.plus ? '1장 사용 · 성공 확률 감소' : '추가 능력치 · 성공 확률 감소');
}

function renderEnhance() {
  for (const s of SLOTS) {
    const el = document.querySelector('.gslot[data-slot="'+s+'"]');
    el.classList.toggle('on', S.selSlot===s);
    setAttr(el, 'aria-pressed', S.selSlot===s);
    el.classList.toggle('broken', S.gear[s].broken);
    setText(el.querySelector('.plus'), (S.gear[s].broken?'파손 ':'') + '+' + S.gear[s].lv);
    const it = S.gear[s].item;
    const img = el.querySelector('img');
    setArt(img, gearItemArtKey(it, s));
    for (let g = 1; g <= 4; g++) el.classList.toggle('g' + g, !!it && it.grade === g);
    el.classList.toggle('has-new', gearNewCount(s) > 0);
    setAttr(el, 'aria-label', SLOT_KR[s] + ' +' + S.gear[s].lv + (it ? ', ' + gearItemName(it, s) : '') + (gearNewCount(s) ? ', 새 장비 있음' : ''));
  }
  const worn = equippedItem(S.selSlot);
  setText(document.getElementById('enh-item-name'), worn ? gearItemName(worn) : '무광의 기본 ' + SLOT_KR[S.selSlot]);
  setProp(document.getElementById('enh-item-name'), 'className', worn ? 'g' + worn.grade : '');
  const itemStatLabel = worn ? slotStatLabel(S.selSlot) + ' +' + fmtSlotStat(S.selSlot, itemStat(worn)) + ' (강화와 별도)' : '사냥하면 장비가 떨어집니다';
  updatePaneMarkup(document.getElementById('enh-item-stat'), itemStatLabel);
  const bagBtn = document.getElementById('btn-gear-bag');
  setText(bagBtn.querySelector('span'), '장비 가방 ' + S.bag.length + '/' + GEAR_BAG_MAX);
  bagBtn.classList.toggle('dot', gearNewCount() > 0);
  const g = S.gear[S.selSlot];
  const lv = g.lv;
  const t = Math.min(25, lv+1);
  setText(document.getElementById('enh-title'), `${SLOT_KR[S.selSlot]} ${g.broken ? '파손 ' : ''}+${lv}` +
    (g.extra ? ` · 플러스권 추가 ${SLOT_STAT_KR[S.selSlot]} +${fmtSlotStat(S.selSlot, g.extra)}` : ''));
  const items = enhanceItems(t);
  renderEnhanceItems(t, !g.broken && lv < 25, items);
  setHidden(document.getElementById('enh-risk'), g.broken || lv >= 25 || !ENHANCE[t].x || items.protect);
  const btn = document.getElementById('btn-enh');
  renderBrokenChoices(document.getElementById('enh-broken'), S.selSlot);
  const row = ENHANCE[t];
  if (g.broken) {
    setText(document.getElementById('enh-chance'), '파손된 장비는 강화할 수 없고, 강화 능력치도 적용되지 않습니다. 아래에서 복구 방법을 고르세요.');
    setText(document.getElementById('enh-cost'), '');
    setText(btn, '장비 파손');
    setProp(btn, 'disabled', true);
  } else if (lv>=25) {
    setText(document.getElementById('enh-chance'), '이미 최고 단계입니다');
    setText(document.getElementById('enh-cost'), '');
    setText(btn, g.broken ? '장비 파손' : '최고 강화 단계');
    setProp(btn, 'disabled', true);
  } else {
    const pity = PITY_N[t];
    const o = enhanceOdds(t, items.plus);
    const pc = v => (Math.round(v*10)/10) + '%';
    let msg = '성공 확률 ' + pc(o.s + o.g);
    if (o.g) msg += '  ·  대성공 ' + pc(o.g);
    if (o.d||o.x) msg += items.protect ? '  ·  하락·파손 방지' : '  ·  하락 ' + pc(o.d) + '  ·  파손 ' + pc(o.x);
    if (pity) msg += '  ·  천장 ' + S.gear[S.selSlot].pity + '/' + pity;
    if (items.plus) msg += '  ·  성공 시 ' + SLOT_STAT_KR[S.selSlot] + ' +' + fmtSlotStat(S.selSlot, plusGain(S.selSlot, lv, t)) + ' 추가';
    setText(document.getElementById('enh-chance'), msg);
    document.getElementById('enh-cost').innerHTML =
      `<img ${artAttrs('stone')} alt=""> 샘빛돌 ${fmt(row.stone)}  +  <img ${artAttrs('gold')} alt=""> 골드 ${fmt(row.gold)}`;
    const short = [];
    if (S.stone < row.stone) short.push(`샘빛돌 ${fmt(row.stone-S.stone)}`);
    if (S.gold < row.gold) short.push(`골드 ${fmt(row.gold-S.gold)}`);
    setText(btn, g.broken ? '장비 파손' : short.length ? `${short.join(' · ')} 부족` : `+${t} 강화하기`);
    setProp(btn, 'disabled', g.broken || short.length > 0);
  }
}

function partySlotHtml(id, locked) {
  if (!id) {
    return `<div class="party-slot empty"><div class="ph">동료 뽑기로 채우세요</div></div>`;
  }
  const h = HEROES[id]; const o = S.owned[id]||{star:1,shards:0};
  const cs = heroCombatStats(id);
  return `<div class="party-slot${locked?' locked':''}" data-pid="${id}">
    <img ${artAttrs(spriteKeyFor(id))} alt="${h.name}">
    <div class="cn">${h.name}</div>
    <div class="meta">${elementLabel(h.el)} · ${roleLabel(h.role)}</div>
    ${starRowHtml(o.star||1)}
    <div class="meta">${uiIcon('stat-atk')}공격 ${fmt(cs.atk)} · ${uiIcon('stat-hp')}체력 ${fmt(cs.hp)}</div>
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
  return `<div class="shard-bar"><div class="lab"><span>${lab}</span><span>${uiIcon('shard-g' + HEROES[id].rare)}${have} / ${need} 조각</span></div>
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
    updatePaneMarkup(synEl, bits.length
      ? bits.map(b => '<strong>'+b.el+' 속성 '+b.n+'명</strong> 시너지 · 해당 속성 공격력 +'+b.pct+'%').join('<br>')
      : '같은 속성 동료를 둘 이상 넣으면 공격력 시너지가 생깁니다.');
  }
  const roster = document.getElementById('roster-list');
  if (roster) {
    let filters = document.getElementById('roster-filters');
    if (!filters) {
      filters = document.createElement('div');
      filters.id = 'roster-filters';
      setAttr(filters, 'role', 'group');
      setAttr(filters, 'aria-label', '동료 속성');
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
      setAttr(b, 'aria-pressed', selected);
    });
    const shown = COMPANION_IDS.filter(id => rosterFilter==='전체' || (HEROES[id]&&HEROES[id].el===rosterFilter));
    const cards = shown.map(id => {
      const h = HEROES[id];
      const o = S.owned[id];
      if (!o) {
        return `<div class="roster-card sil"><img ${artAttrs(id)} alt=""><div class="cn">${h.name}</div>
          <div class="meta">미보유</div>${starRowHtml(0)}<div class="meta">실루엣</div></div>`;
      }
      const cs = heroCombatStats(id);
      const sk = equippedSkin(id);
      const inP = S.party.includes(id);
      return `<div class="roster-card${inP?' in':''}" data-rid="${id}">
        <img ${artAttrs(spriteKeyFor(id))} alt="${h.name}">
        <div class="cn">${h.name}</div>
        <div class="meta">${elementLabel(h.el)} · ${roleLabel(h.role)}${sk?' · '+sk.name:''}</div>
        ${starRowHtml(o.star||1)}
        <div class="meta">${uiIcon('stat-atk')}공격 ${fmt(cs.atk)} · ${uiIcon('stat-hp')}체력 ${fmt(cs.hp)} · 보정 ${starMulLabel(o.star)}</div>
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
  updatePaneMarkup(pow, '<div class="lab">'+uiIcon('stat-power')+'전투력</div><div class="num">'+fmt(pwr)+'</div>');
  updatePaneMarkup(track, '<div class="trk-lab"><span>훈련 합계 '+tot+'단계</span><span>전체 보정 '+fmtPct(trainTrackPct())+'</span></div>'+
    '<div class="bar"><i style="width:'+tPct+'%"></i></div>'+
    '<div class="marks">'+TRAIN_TRACK.map(x => '<span>'+x+'</span>').join('')+'</div>');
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
        <div><div class="tn">${uiIcon('stat-' + key)}${TRAIN_DEFS[key].name} <span class="meta lv"></span></div>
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
    setText(row.querySelector('.lv'), 'Lv.'+lv);
    setText(row.querySelector('.tv'), fmtTrainVal(key, cur));
    const capTxt = d.cap!=null || key==='atk' ? ' · 상한 '+(key==='atk' ? '250단계' : fmtTrainVal(key, d.cap)) : '';
    setText(row.querySelector('.next'), atCap ? '최고 단계입니다' : ('다음 +'+fmtTrainVal(key, key==='atk' && n<=1 ? trainNextGain(key) : nextN))+capTxt);
    // Only milestones the stat can reach: crit, cdmg and aspd stop at 200, 166 and 166 levels (#59).
    const badgeHtml = TRAIN_MILE.filter(m => m <= trainCapLevel(key)).map(m => '<span class="badge'+(lv>=m?' on':'')+'">'+m+'</span>').join('');
    const badgeBox = row.querySelector('.badges');
    if (badgeBox.innerHTML !== badgeHtml) badgeBox.innerHTML = badgeHtml;
    const btn = row.querySelector('.buy');
    setText(btn, atCap ? '최대' : (!n ? '골드 부족' : (n>1?n+'회 ':'')+fmt(cost)+' 골드'));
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
  updatePaneMarkup(bonus, '<div class="sum">보유 효과 합계</div>로로 적용 · 공격력 '+fmtPct(sb.atk)+' · 체력 '+fmtPct(sb.hp)+' · 치명타 '+fmtPct(sb.crit));
  const cards = ['miri','tani','haneul'].map(hero => {
    const set = SKIN_SET[hero];
    const complete = hasSkinSet(hero);
    const ownedEff = SKINS.filter(s => s.hero===hero && ownsSkin(s.id)).map(skinEffText).join(', ');
    const chips = SKINS.filter(s => s.hero===hero).map(s => {
      const owned = ownsSkin(s.id);
      const on = S.skinEq[hero]===s.id;
      const cls = 'skin-chip'+(s.tier==='희귀'?' rare':'')+(s.tier==='한정'?' lim':'')+(owned?'':' locked')+(on?' on':'');
    const st = owned ? (on ? '착용 중' : skinEffText(s)) : (s.star? '<img class="lock-ico" '+artAttrs('iconLock')+' alt="">'+fmt(s.star)+'구슬' : '잠김');
      return `<button type="button" class="${cls}" data-skin="${s.id}"><div class="tier">${s.tier}</div><div class="sn">${s.name}</div><div class="st">${st}</div></button>`;
    }).join('');
    return `<div class="skin-hero"><div class="sh-top"><img ${artAttrs(hero)} alt="">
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
      <div class="swatch" style="${s.tint?'filter:saturate(1.4) hue-rotate(10deg);':''}"><img ${artAttrs(s.hero)} alt=""></div>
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
    { job:0, title:'시작 · 샘의 견습', desc:'기본 스킬은 빛의 베기입니다. 검이 길게 빛나며 가장 가까운 적 3명을 벱니다.', need:null },
    { job:1, title:'1차 전직 · 샘의 수호 검사', desc:'스테이지 '+JOB_REQUIREMENTS[1].stage+'을 클리어하고 골드 '+fmt(JOB_REQUIREMENTS[1].gold)+'이 필요합니다. 파티 전체의 스킬 피해가 15% 오릅니다.', gold:JOB_REQUIREMENTS[1].gold, stg:JOB_REQUIREMENTS[1].stage },
    { job:2, title:'2차 전직 · 가지 선택', desc:'스테이지 '+JOB_REQUIREMENTS[2].stage+'을 클리어하고 골드 '+fmt(JOB_REQUIREMENTS[2].gold)+'이 필요합니다. 빛의 검사(스킬 재사용 대기 -15%), 샘의 수호자(일격과 방어 +20%), 원소 검사(원소 시너지 +10%p) 가운데 하나를 고릅니다. 계정 Lv.20부터 선택한 가지의 스킬을 쓰고, 계정 Lv.40에 여신의 일격을 배웁니다.', gold:JOB_REQUIREMENTS[2].gold, stg:JOB_REQUIREMENTS[2].stage },
    { job:3, title:'3차 전직', desc:'광산 챕터(스테이지 40)에서 해금됩니다. 이 프로토타입에는 들어 있지 않습니다.', lock:true },
  ];
  const box = document.getElementById('job-list');
  const cards = need.map(j => {
    let can = false;
    if (j.job===1) can = S.job===0 && reachedStageClear(j.stg);
    if (j.job===2) can = S.job===1 && reachedStageClear(j.stg);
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
  return S.highest.stage > st || (S.highest.stage===st && S.highest.step>=stageStepCount(st));
}
function doJob(job, branch) {
  const cost = JOB_REQUIREMENTS[job].gold;
  if (S.gold < cost) { toast('골드가 부족합니다'); return; }
  const previous = { level:S.level, job:S.job, branch:S.branch };
  S.gold -= cost; S.job = job; if (branch) S.branch = branch;
  const learned = newRoroSkillsText(previous);
  toast(learned ? '2차 전직 완료 · ' + learned : (job===1?'1차 전직을 마쳤습니다!':'2차 전직을 마쳤습니다!'));
  sfx('levelUp');
  // #198: say once, on the job screen, what the new job changed (same wording as the job cards).
  const done = document.getElementById('job-done');
  done.innerHTML = '<strong>' + (job === 1 ? '1차 전직 완료 · 샘의 수호 검사' : '2차 전직 완료 · ' + JOB_BRANCH[branch].name) + '</strong>'
    + (job === 1 ? '파티 전체의 스킬 피해가 15% 오릅니다.' : JOB_BRANCH[branch].effect + (learned ? ' · ' + learned : ''));
  done.hidden = false;
  clearTimeout(doJob.timer);
  doJob.timer = setTimeout(() => { done.hidden = true; }, 8000);
  save(); renderUI();
}
const JOB_BRANCH = { light: { name: '빛의 검사', effect: '스킬 재사용 대기 -15%' }, guard: { name: '샘의 수호자', effect: '일격과 방어 +20%' }, elem: { name: '원소 검사', effect: '원소 시너지 +10%p' } };

const SLOT_STAT_KR = {helm:'체력', armor:'방어', weapon:'공격력', gloves:'치명타', boots:'공격 속도', cape:'스킬 피해'};
const SLOT_STAT_ART = {helm:'hp', armor:'def', weapon:'atk', gloves:'crit', boots:'aspd', cape:'skill'};
function slotStatLabel(slot) {
  return uiIcon('stat-' + SLOT_STAT_ART[slot]) + SLOT_STAT_KR[slot];
}
function fmtSlotStat(slot, v) {
  if (slot==='gloves' || slot==='boots' || slot==='cape') return (Math.round(v*10)/10) + '%';
  return String(Math.round(v));
}

function rollEnhance(forceResult) {
  const slot = S.selSlot;
  const g = S.gear[slot];
  if (g.broken || g.lv>=ENHANCE_MAX) return null;
  const t = g.lv+1;
  const row = ENHANCE[t];
  if (!forceResult && (S.stone < row.stone || S.gold < row.gold)) { toast('재화가 부족합니다'); return null; }
  if (!forceResult) { S.stone -= row.stone; S.gold -= row.gold; }
  const { protect: useP, plus } = enhanceItems(t);
  if (useP && !forceResult) S.protect--;
  if (plus) { S.plusTicket--; if (!S.plusTicket) usePlus = false; } // spent per attempt, whatever the result
  // GS-060: the roll and its outcome are pure (src/domain/enhance.js); this function pays and keeps the session state.
  return rollEnhancePlan(slot, g, { protect: useP, plus, forced: forceResult || null });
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
  setArt(img, gearItemArtKey(S.gear[plan.slot].item, plan.slot));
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
  Object.assign(S.gear[plan.slot], enhancedGear(S.gear[plan.slot], plan));
  save();
}

function showEnhanceResult() {
  if (!enhFx) return;
  const plan = enhFx.plan;
  applyEnhancePlan(plan);
  sfx({ great:'enhGreat', success:'enhSuccess', fail:'enhFail', drop:'enhDrop', break:'enhBreak' }[plan.result]);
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
  else plus.textContent = '';
  const down = plan.result==='drop' || plan.result==='break';
  const card = document.getElementById('enh-card');
  card.innerHTML =
    '<div style="font-weight:800;margin-bottom:6px">'+SLOT_KR[plan.slot]+'</div>' +
    '<div class="pair'+(down?' down':'')+'"><span>강화 단계</span><span>+'+plan.beforeLv+' → <b>'+(plan.broken?'파손 ':'')+'+'+plan.afterLv+'</b></span></div>' +
    '<div class="pair'+(down?' down':'')+'"><span>'+slotStatLabel(plan.slot)+'</span><span>'+fmtSlotStat(plan.slot, plan.beforeStat)+' → <b>'+fmtSlotStat(plan.slot, plan.afterStat)+'</b></span></div>' +
    (plan.result === 'great' ? '<p>대성공: ' + (plan.afterLv - plan.beforeLv) + '단계 상승 · ' + SLOT_STAT_KR[plan.slot] + ' +' + fmtSlotStat(plan.slot, plan.afterStat - plan.beforeStat) + (MS_LV.some(lv => lv > plan.beforeLv && lv <= plan.afterLv) ? ' · 강화 마일스톤 달성!' : '') + '</p>' : '') +
    (plan.extra ? '<p>강화 플러스권 추가 ' + SLOT_STAT_KR[plan.slot] + ' +' + fmtSlotStat(plan.slot, plan.extra) + '</p>' : '') +
    (plan.broken ? '<p>장비가 파괴되었습니다. 복구 방법을 고르세요. 닫아도 강화 탭에서 이어서 고를 수 있습니다. 장비의 등급과 기본 능력치는 유지됩니다.</p>' : '');
  const act = document.getElementById('enh-actions');
  act.innerHTML = '';
  if (plan.broken) renderBrokenChoices(act, plan.slot, closeEnhanceFx);
  else {
    const b = document.createElement('button');
    b.textContent = '확인';
    b.onclick = (e) => { e.stopPropagation(); closeEnhanceFx(); };
    act.append(b);
  }
  renderUI();
}

// GS-021: the three ways out of a broken slot, shared by the result card and the enhance pane.
function renderBrokenChoices(box, slot, done) {
  const g = S.gear[slot];
  setHidden(box, !g.broken);
  if (!g.broken) { box.innerHTML = ''; return; }
  const r = SHOP_PRICES.restore, l = SHOP_PRICES.safeline;
  const cost = p => '샘빛돌 ' + fmt(p.stone) + ' · 골드 ' + fmt(p.gold);
  const can = p => S.stone >= p.stone && S.gold >= p.gold;
  const choices = [
    ['복원석: +' + g.lv + ' 그대로 (' + (S.restore > 0 ? '보유 ' + S.restore + '개' : cost(r)) + ')', S.restore > 0 || can(r), () => useRestore(slot)],
    ['안전선 복구: +' + Math.min(g.lv, 20) + ' (' + (S.safeTicket > 0 ? '복구권 ' + S.safeTicket + '장' : cost(l)) + ')', S.safeTicket > 0 || can(l), () => useSafeline(slot)],
    ['포기: +1로 초기화', true, () => giveUpBroken(slot)],
  ];
  box.innerHTML = '';
  for (const [text, ok, run] of choices) {
    const b = document.createElement('button');
    b.type = 'button'; setText(b, text); b.disabled = !ok;
    b.onclick = (e) => { e.stopPropagation(); if (run() && done) done(); };
    box.append(b);
  }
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

