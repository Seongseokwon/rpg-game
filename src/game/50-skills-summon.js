function hasBatchim(word) {
  const c = word.charCodeAt(word.length-1);
  if (c < 0xAC00 || c > 0xD7A3) return false;
  return ((c - 0xAC00) % 28) !== 0;
}
// josa('미리','이','가') -> '미리가'
function josa(word, withBatchim, without) { return word + (hasBatchim(word) ? withBatchim : without); }
// #95: what the skill tab says a skill hits.
function skillTargetText(def, h) {
  if (def.heal) return '체력이 가장 낮은 아군';
  if (def.buff || def.defBuff) return '아군 전체';
  if (!def.aoe) return TARGET_KR[h.target] || '전열';
  if (def.pick === 'random') return '무작위 최대 ' + MAX_TARGETS + '명';
  if (def.typ === 'mbolt' && def.pick !== 'nearest') return '밀집 범위 · 최대 ' + MAX_TARGETS + '명';
  return '가까운 적 ' + MAX_TARGETS + '명';
}
function skillDamageText(def) {
  if (def.heal) return '최대 체력 ' + Math.round(def.heal * 100) + '% 회복';
  if (def.buff) return '공격력 +' + Math.round(def.buff * 100) + '% · ' + def.sec + '초';
  if (def.defBuff) return '방어력 +' + Math.round(def.defBuff * 100) + '% · ' + def.sec + '초';
  const multiplier = def.effect === 'meteor' ? def.mul * def.hits : def.mul;
  return '공격력 ' + Math.round(multiplier * 100) + '%';
}
function roroSkillCard(id, kind, kindKr, size, unlock, desc) {
  const def = skillDef('roro', id);
  return {
    id, name:def.name, size, kind, kindKr, desc, unlock,
    learned: roroSkillLearned(S, id), cd:Math.round(def.cd * 100) / 100,
    dmg:skillDamageText(def), dmgLabel:def.defBuff ? '효과' : '피해량',
    target:skillTargetText(def, HEROES.roro),
  };
}
function skillList() {
  const lv = (id) => S.skillLv[id] || 1;
  const branchUnlock = (id, title) => '계정 Lv.' + RORO_SKILLS[id].level + ' 달성 · 2차 전직에서 ' + title + ' 선택';
  return [
    roroSkillCard('roro-ult', 'ultimate', '궁극기', 'large', '계정 Lv.' + RORO_SKILLS['roro-ult'].level + '에 배웁니다.',
      '여신의 빛을 모아 가까운 적을 강하게 벱니다.'),
    roroSkillCard('roro-sig', 'signature', '전직 대표', 'large', '기본으로 배웁니다.',
      '검이 길게 빛나며 가장 가까운 적 3명을 벱니다.'),
    { id:'miri-rain', name:skillDef('miri').name, size:'small', kind:'party', kindKr:'동료 스킬',
      learned: !!S.owned.miri, unlock:'미리를 획득해 파티에 편성하면 전투에서 사용합니다. 이 화면에서 연출을 미리 볼 수 있습니다.',
      cd:skillDef('miri').cd, target:'밀집 범위 · 최대 3명', desc:'하늘에서 메테오를 떨어뜨려 낙하지점 주변의 적에게 충돌 피해를 줍니다.', heroId:'miri' },
    { id:'tani-hammer', name:'불꽃 망치', size:'small', kind:'party', kindKr:'동료 스킬',
      learned: !!S.owned.tani, unlock:'탄이가 파티에 합류하면 배웁니다.',
      dmg:'공격력 230%', cd:5.5, target:'전열 충격파', desc:'지면을 타고 가는 충격파를 보냅니다.', heroId:'tani' },
    { id:'haneul-spear', name:'번개 창', size:'small', kind:'party', kindKr:'동료 스킬',
      learned: !!S.owned.haneul, unlock:'하늘이 파티에 합류하면 배웁니다.',
      dmg:'공격력 280%', cd:8.1, target:'무작위 최대 3명', desc:'번개가 실린 화살을 적 여럿에게 던집니다.', heroId:'haneul' },
    ...GACHA_POOL.filter(g => !['miri','tani','haneul'].includes(g.id)).map(g => {
      const h = HEROES[g.id];
      const def = skillDef(g.id);
      return {
        id: g.id+'-sig', name: h.skill, size:'small', kind:'party', kindKr:'동료 스킬',
        learned: !!S.owned[g.id], unlock: h.name+(hasBatchim(h.name)?'이':'가')+' 파티에 합류하면 배웁니다.',
        dmg:'공격력 '+Math.round(def.mul*100)+'%', cd: h.cd, target: skillTargetText(def, h),
        desc: (h.concept||h.name)+'의 대표 기술입니다. 속성은 '+h.el+'입니다.',
        heroId: g.id
      };
    }),
    roroSkillCard('job-light', 'job', '전직 가지', 'small', branchUnlock('job-light', '빛의 검사'),
      '빛을 두른 검으로 가까운 적을 벱니다.'),
    roroSkillCard('job-guard', 'job', '전직 가지', 'small', branchUnlock('job-guard', '샘의 수호자'),
      '샘의 빛으로 파티의 방어력을 잠시 올립니다.'),
    roroSkillCard('job-elem', 'job', '전직 가지', 'small', branchUnlock('job-elem', '원소 검사'),
      '원소의 힘을 모아 가까운 적들을 공격합니다.'),
  ].map(s => {
    const hid = heroOfSkill(s.id);
    if (hid) {
      const d = skillDef(hid);
      s.dmg = skillDamageText(d);
      if (d.heal || d.buff) s.dmgLabel = '효과';
    }
    return Object.assign(s, { level: lv(s.id), cost: 600 * (lv(s.id) + 1), upgradable: !!hid });
  });
}

function renderSkills() {
  const box = document.getElementById('skill-bento');
  if (!box) return;
  const cards = skillList().filter(s => s.kind !== 'party' || s.heroId === 'miri').map(s => {
    const meteor = s.heroId === 'miri';
    const locked = !s.learned && !meteor;
    const cls = 'sk-tile '+s.size+(locked?' locked':'')+(meteor?' meteor':'')+(s.kind==='ultimate'?' ultimate':'')+(s.kind==='signature'?' signature':'');
    return `<button type="button" class="${cls}" data-skid="${s.id}">
      ${locked?'<img class="lock" '+artAttrs('iconLock')+' alt="잠김">':''}
      <div class="sk-kind">${s.kindKr}</div>
      <div class="sk-name">${s.name}</div>
      <div class="sk-meta">${s.learned ? ((s.upgradable ? 'Lv.'+s.level+' · ' : '')+s.cd+'초 · '+s.target) : ''}</div>
      ${s.learned?'':'<div class="sk-cond">'+(meteor ? '연출 미리보기' : s.unlock)+'</div>'}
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
    `<li>${s.dmgLabel || '피해량'} ${s.dmg}</li><li>재사용 대기 ${s.cd}초</li>`+
    `<li>대상 ${s.target}</li>` + (s.upgradable ? `<li>레벨 ${s.level}</li>` : '');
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
      `<li>${def.heal || def.buff ? '효과' : '피해량'} ${skillDamageText(def)}</li><li>재사용 대기 ${Math.round(def.cd*10)/10}초</li>`+
      `<li>대상 ${s.target}</li>` + (def.hits ? `<li>타격 ${def.effect === 'meteor' ? 1 : def.hits}회</li>` : '');
  }
  const up = document.getElementById('sheet-up');
  if (!s.learned) {
    up.disabled = true;
    up.textContent = '아직 배우지 못했습니다';
  } else {
    if (!s.upgradable) { up.disabled = true; up.textContent = '스킬 레벨 강화 대상이 아닙니다'; }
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
  const typ = s.heroId === 'miri' ? 'meteor' : s.id.includes('tani') ? 'shock' : s.id.includes('elem') ? 'mbolt'
    : s.id.includes('haneul') ? 'arrow' : 'slashwave';
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const duration = typ === 'meteor' ? 2 : 1.2;
  skillPreviewTimer++;
  const gen = skillPreviewTimer;
  let t0 = performance.now();
  function frame(now) {
    if (gen !== skillPreviewTimer || !skillSheetOpen) return;
    const t = ((now - t0) / 1000) % duration;
    const W = c.width, H = c.height;
    ctx.fillStyle = '#4a8a4a'; ctx.fillRect(0,0,W,H);
    ctx.fillStyle = 'rgba(0,40,10,0.2)'; ctx.fillRect(0, H*0.7, W, H*0.3);
    ctx.fillStyle = '#3a2a16';
    ctx.beginPath(); ctx.ellipse(70, 86, 16, 6, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#7a5a30'; ctx.fillRect(62, 50, 16, 36);
    const k = t / 1.2;
    if (typ === 'meteor') {
      drawMeteorPreview(ctx, t, reduced);
    } else if (typ==='slashwave') {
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
  const cost = n * SUMMON_PRICE;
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
  if (!forced) track('summon', { count: n, free: !!free, best: Math.max(...got.map(u => u.rare || 1)) });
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
  sfx('summon' + Math.max(1, ...got.map(u => u.rare || 1)));
  const box = document.getElementById('gacha-cards');
  // Lower grades flip first; hero and legend wait an extra beat (legend longest).
  const order = got.map((u,i) => i).sort((a,b) => got[a].rare - got[b].rare || a - b);
  box.innerHTML = got.map((u,i) => {
    const delay = (0.08 + order.indexOf(i)*0.11 + (u.rare>=3 ? 0.25 : 0) + (u.rare===4 ? 0.35 : 0)).toFixed(2);
    const cls = 'rcard r'+u.rare+(u.isNew?' is-new':' is-star')+(u.rare===4?' reveal-legend':u.rare===3?' reveal-hero':'');
    const res = u.isNew ? '신규 획득' : uiIcon('shard-g' + u.rare) + '+조각 x'+u.shard;
    const h = HEROES[u.id] || {};
    const el = h.el || '';
    return `<div class="${cls}"><div class="flip" style="animation-delay:${delay}s">
      <div class="back"></div>
      <div class="face">
        <div class="art"><img ${artAttrs(u.id)} alt="${u.name}"></div>
        <div class="cn">${u.name}</div>
        <div class="elr"><span class="el">${elementLabel(el, true)} · ${roleLabel(h.role || '')}</span><span class="rb">${RARE_KR[u.rare]}</span></div>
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
  document.querySelector('#btn-pull1 small').textContent = '별 구슬 ' + fmt(SUMMON_PRICE);
  document.querySelector('#btn-pull10 small').textContent = '별 구슬 ' + fmt(10 * SUMMON_PRICE);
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
    const img = document.createElement('img');
    img.className = 'summon-bg';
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
  setArt(img, window.innerWidth >= 600 ? 'summonBgWide' : 'summonBgPortrait');
  if (img.hasAttribute('src')) show.style.setProperty('--summon-image', `url("${img.src}")`);
  else show.style.removeProperty('--summon-image');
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
  setArt(img, spriteKeyFor(id));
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
    '<div class="pair"><span>'+uiIcon('stat-atk')+'공격력</span><span>'+fmt(b.atk)+' → <b>'+fmt(a.atk)+'</b></span></div>'+
    '<div class="pair"><span>'+uiIcon('stat-hp')+'체력</span><span>'+fmt(b.hp)+' → <b>'+fmt(a.hp)+'</b></span></div>'+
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

