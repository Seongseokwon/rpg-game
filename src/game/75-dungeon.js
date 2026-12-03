/* ===== daily boss dungeons (issue #16). Tickets refill at 00:00 Asia/Seoul. ===== */
const DUNGEONS = [
  { id:'gold',  name:'골드 던전',     desc:'골드를 많이 얻는 보스 도전입니다.' },
  { id:'stone', name:'샘빛돌 던전',   desc:'강화 재료 샘빛돌을 얻습니다.' },
  { id:'shard', name:'동료 조각 던전', desc:'동료 조각을 얻습니다. 아직 없는 동료의 조각은 모아 두었다가 합류할 때 들어갑니다.' },
];
let dungeonOpen = false;
const dungeonSel = { gold:0, stone:0, shard:'easy' };   // 0: the next level to clear (dungeonPick)
// Gold and stone dungeons use levels 1-100 (DUNGEON_LEVEL_MAX); the shard dungeon keeps DUNGEON_DIFFS.
const LEVEL_KINDS = ['gold', 'stone'];
// Saves from before the levels: an old tier clear counts as the level whose boss is that tier's boss stage.
const LEGACY_LEVEL = { easy:8, normal:25, hard:42, master:75 };
function ensureDungeon() {
  const today = seoulDay();
  if (!S.dungeon || typeof S.dungeon !== 'object') S.dungeon = {};
  const d = S.dungeon;
  if (!d.cleared || typeof d.cleared !== 'object') d.cleared = {};
  for (const x of DUNGEONS) if (!Array.isArray(d.cleared[x.id])) d.cleared[x.id] = [];
  if (!d.best || typeof d.best !== 'object') d.best = {};
  for (const k of LEVEL_KINDS) {
    const b = d.best[k];
    if (!Number.isInteger(b) || b < 0 || b > DUNGEON_LEVEL_MAX) d.best[k] = Math.max(0, ...d.cleared[k].map(id => LEGACY_LEVEL[id] || 0));
  }
  // Refill only when real today passes the stored key (a rolled-back clock never refills).
  if (!d.dayKey || today > d.dayKey || !d.tickets) {
    d.dayKey = today;
    d.tickets = { gold:DUNGEON_TICKETS, stone:DUNGEON_TICKETS, shard:DUNGEON_TICKETS };
  }
  if (!S.shardBank || typeof S.shardBank !== 'object') S.shardBank = {};
  return d;
}
// #228: until the first entry the mission button and its dungeon button carry a dot, so the dungeon opened at
// stage 5 is easy to find again. Read-only: it never creates or refills S.dungeon.
function dungeonNeverEntered() {
  const d = S.dungeon;
  if (!d || typeof d !== 'object') return true;
  // Tickets refill every day and a loss leaves best at 0, so the entry itself is recorded (PR #268 review).
  // The guess below stays for saves from before the flag.
  if (d.entered) return false;
  const best = d.best || {}, cleared = d.cleared || {}, tickets = d.tickets || {};
  return !(best.gold > 0 || best.stone > 0) && !Object.values(cleared).some(x => Array.isArray(x) && x.length)
    && DUNGEONS.every(x => tickets[x.id] == null || tickets[x.id] >= DUNGEON_TICKETS);
}
function dungeonCue() { return tabOpen('dungeon') && dungeonNeverEntered(); }
function diffDef(id) { return DUNGEON_DIFFS.find(x => x.id === id); }
// One difficulty of a dungeon: a level (gold, stone) or a tier (shard). id is the level number or tier id.
function dungeonDef(kind, id) {
  if (!LEVEL_KINDS.includes(kind)) return diffDef(id);
  const n = Number(id);
  if (!Number.isInteger(n) || n < 1 || n > DUNGEON_LEVEL_MAX) return null;
  return { id: n, name: n + '단계', ref: dungeonLevelStage(n), time: dungeonLevelTime(n) };
}
function dungeonBest(kind) { return ensureDungeon().best[kind]; }
function dungeonPick(kind) { return dungeonSel[kind] || Math.min(DUNGEON_LEVEL_MAX, dungeonBest(kind) + 1); }
function diffUnlocked(diff, kind) {
  if (LEVEL_KINDS.includes(kind)) return diff.id <= dungeonBest(kind) + 1;
  return !diff.need || !!(S.clearedStage && S.clearedStage[diff.need]);
}
function diffCleared(kind, diff) {
  return LEVEL_KINDS.includes(kind) ? diff.id <= dungeonBest(kind) : ensureDungeon().cleared[kind].includes(diff.id);
}
// #228: the stone dungeon reuses the forest stage-boss shields (#221) so the party is a choice there: odd levels
// want two companions of one element, even levels a guard or support skill. Gold and shard dungeons stay plain.
// Levels 1-2 have none (PR #268 review): at stage 5 a party of one or two may not meet either condition yet.
const DUNGEON_SHIELD_FROM = 3;
function dungeonShield(kind, level) {
  if (kind !== 'stone' || !Number.isInteger(level) || level < DUNGEON_SHIELD_FROM) return null;
  return STAGE_BOSS_PATTERNS[level % 2 ? 5 : 10];
}
// The last run of each level, in memory only (no save change): the result compares a new lineup with it.
const dungeonRuns = {};
function dungeonRunKey(kind, diffId) { return kind + ':' + diffId; }
function partyChanges(before, after) {
  const gone = before.filter(id => !after.includes(id)), came = after.filter(id => !before.includes(id));
  return { gone, came, count: Math.max(gone.length, came.length) };
}
function dungeonRunHtml(dg, won) {
  const now = { won, sec: won ? dg.clearSec : null, broken: !!dg.shieldBroken, shield: !!dg.shieldUp, party: dg.party };
  const key = dungeonRunKey(dg.kind, dg.diff), last = dungeonRuns[key];
  dungeonRuns[key] = now;
  const lines = [];
  if (won && now.sec != null) lines.push('클리어 시간 <b>' + now.sec.toFixed(1) + '초</b>');
  if (dg.shield) lines.push(now.broken ? '보호막 <b>파괴</b>' : now.shield ? '보호막을 깨지 못함' : '보호막 전에 종료');
  let compare = '';
  if (last) {
    const change = partyChanges(last.party, now.party);
    const lineup = change.count ? '편성 ' + change.count + '자리 변경(' + [...change.gone.map(id => '−' + HEROES[id].name), ...change.came.map(id => '+' + HEROES[id].name)].join(' ') + ')' : '같은 편성';
    let diffText = '';
    if (won && last.won && last.sec != null) {
      const d = last.sec - now.sec;
      diffText = Math.abs(d) < 0.05 ? '지난 도전과 같은 시간' : '지난 도전보다 ' + Math.abs(d).toFixed(1) + '초 ' + (d > 0 ? '빠름' : '느림');
    } else if (won && !last.won) diffText = '지난 도전은 실패';
    else if (!won && last.won) diffText = '지난 도전은 ' + (last.sec != null ? last.sec.toFixed(1) + '초에 ' : '') + '클리어';
    if (dg.shield && last.broken !== now.broken) diffText += (diffText ? ' · ' : '') + (now.broken ? '이번에는 보호막을 깼습니다' : '지난번에는 보호막을 깼습니다');
    compare = '<p class="dg-compare">' + lineup + (diffText ? ' · ' + diffText : '') + '</p>';
  }
  return (lines.length ? '<p class="dg-run">' + lines.join(' · ') + '</p>' : '') + compare;
}
function dungeonShieldHint(kind, level) {
  const p = dungeonShield(kind, level);
  return p ? '<p class="dg-info dg-hint">보스 보호막: ' + p.name + ' · ' + p.tip + '</p>' : '';
}
function dungeonBossHp(diff) { return mobHp('kingslime', false, 'stage', diff.ref, 20); }
// Same attack rule as campaign stage bosses so difficulty matches the campaign (see PR note).
function dungeonBossAtk(diff) { return mobAtkValue(false, true, 'stage', diff.ref, 20); }
function addShards(id, n) {
  if (S.owned[id]) S.owned[id].shards = (S.owned[id].shards||0) + n;
  else S.shardBank[id] = (S.shardBank[id]||0) + n;   // not joined yet: kept until the companion joins
}
function rollDungeonReward(kind, diff) {
  if (kind === 'gold') return { gold: dungeonLevelReward('gold', diff.id) };
  if (kind === 'stone') return { stone: dungeonLevelReward('stone', diff.id) };
  const shards = [];
  for (const [rare, n] of diff.shard) shards.push({ id: pickFromGrade(rare).id, n, rare });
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
  return r.shards.map(s => uiIcon('shard-g' + s.rare) + HEROES[s.id].name + '(' + RARE_KR[s.rare] + ') 조각 ' + s.n + '개').join(', ');
}
function diffRewardLabel(kind, diff) {
  if (kind === 'gold') return '골드 ' + fmt(dungeonLevelReward('gold', diff.id));
  if (kind === 'stone') return '샘빛돌 ' + fmt(dungeonLevelReward('stone', diff.id));
  return diff.shard.map(([r, n]) => uiIcon('shard-g' + r) + RARE_KR[r] + ' 조각 ' + n).join(', ');
}
function canEnterDungeon(kind, diffId, sweep) {
  const d = ensureDungeon(), diff = dungeonDef(kind, diffId);
  if (battle.dungeon) return '던전 전투 중입니다';
  if (!diff || !diffUnlocked(diff, kind)) return '아직 잠긴 난이도입니다';
  if ((d.tickets[kind]||0) <= 0) return '오늘 입장권을 모두 썼습니다';
  if (sweep && !diffCleared(kind, diff)) return '한 번 클리어한 난이도만 소탕할 수 있습니다';
  return '';
}
function shardTicketUnavailable(d) {
  if (S.gear.weapon.lv < SHARD_TICKET_WEAPON_LV) return '무기를 +' + SHARD_TICKET_WEAPON_LV + '까지 강화하면 열립니다.';
  if (d.shardTicketDay === d.dayKey) return '오늘은 추가 입장권을 구매했습니다.';
  if (d.tickets.shard > 0) return '무료 입장권을 모두 쓰면 구매할 수 있습니다.';
  if (battle.dungeon) return '던전 전투가 끝나면 구매할 수 있습니다.';
  if (!canBuyShardTicket(S.gear.weapon.lv, S.stone)) return '샘빛돌이 부족합니다.';
  return '';
}
function buyShardTicket() {
  const d = ensureDungeon(), why = shardTicketUnavailable(d);
  if (why) { toast(why); return false; }
  S.stone -= SHARD_TICKET_PRICE;
  d.tickets.shard = 1;
  d.shardTicketDay = d.dayKey;
  save();
  toast('동료 조각 던전 추가 입장권을 구매했습니다.');
  renderUI();
  return true;
}
function startDungeon(kind, diffId) {
  const why = canEnterDungeon(kind, diffId, false);
  if (why) { toast(why); return false; }
  const diff = dungeonDef(kind, diffId);
  S.dungeon.tickets[kind]--;              // spent at start; defeat or giving up does not refund
  S.dungeon.entered = true;               // #228: ends the first-entry cue for good
  track('dungeon_enter', { kind, diff: diff.id });   // #228: the third funnel step (first summon, boss, dungeon)
  save();
  battle.dungeon = { kind, diff: diff.id, time: diff.time, party: S.party.slice(), shield: !!dungeonShield(kind, diff.id) };
  clearMineStory();
  if (dungeonOpen) closeDungeon(true);
  resetPartyCombat();
  battle.bossActive = false;
  beginAdvance(0.4);
  setTab('battle');
  return true;
}
function spawnDungeonBoss() {
  if (battle.dungeon?.kind === 'strategy') { spawnStrategyBoss(); return; }
  const dg = battle.dungeon, diff = dungeonDef(dg.kind, dg.diff), def = DUNGEONS.find(x => x.id === dg.kind);
  const hp = dungeonBossHp(diff);
  battle.mobs = [makeMob({ type:'kingslime', elite:false, boss:true, name: def.name + ' ' + diff.name,
    hp, maxhp: hp, atk: dungeonBossAtk(diff), homeX: 338, y: groundY(0.58), scale: depthScale(0.58), groundT: 0.58, atkCd: 1.2, speed: 110,
    pattern: dungeonShield(dg.kind, diff.id) })];
  battle.bossTimer = diff.time;
  battle.bossActive = true;
  sfx('bossAppear');
  battle.bossTicking = false;
  battle.phase = 'fight';
}
function finishDungeon(won) {
  if (battle.dungeon?.kind === 'strategy') { finishStrategy(won); return; }
  const dg = battle.dungeon;
  if (!dg) return;
  battle.dungeon = null;
  battle.bossActive = false;
  sfx(won ? 'bossClear' : 'bossFail');
  let msg;
  if (won) {
    const diff = dungeonDef(dg.kind, dg.diff), r = rollDungeonReward(dg.kind, diff);
    grantDungeonReward(r);
    const level = LEVEL_KINDS.includes(dg.kind), first = !diffCleared(dg.kind, diff);
    if (level) { if (first) S.dungeon.best[dg.kind] = diff.id; dungeonSel[dg.kind] = 0; }
    else if (first) S.dungeon.cleared[dg.kind].push(dg.diff);
    const next = level && first && diff.id < DUNGEON_LEVEL_MAX ? ' 다음 ' + (diff.id + 1) + '단계가 열렸습니다.' : '';
    msg = { title:'던전 클리어', body:'<p>' + DUNGEONS.find(x => x.id === dg.kind).name + ' ' + josa(diff.name, '을', '를') + ' 클리어했습니다.</p><p><b>' + dungeonRewardText(r) + '</b></p>' + dungeonRunHtml(dg, true) + '<p>이제 이 ' + (level ? '단계' : '난이도') + '는 소탕할 수 있습니다.' + next + '</p>' };
  } else {
    const hint = !dg.gaveUp && dg.shield && !dg.shieldBroken ? '<p class="dg-hint">' + dungeonShield(dg.kind, dg.diff).tip + '</p>' : '';
    msg = { title:'던전 실패', body:'<p>' + (dg.gaveUp ? '도전을 포기했습니다.' : '제한 시간 안에 보스를 쓰러뜨리지 못했습니다.') + ' 입장권은 돌아오지 않습니다.</p>' + (dg.gaveUp ? '' : dungeonRunHtml(dg, false)) + hint };
  }
  msg.actions = dungeonResultActions(dg.kind, dg.diff);
  track('dungeon_result', { kind: dg.kind, diff: dg.diff, won, shield: !!dg.shield, broken: !!dg.shieldBroken,
    sec: won && dg.clearSec != null ? Math.round(dg.clearSec) : null, gaveUp: !!dg.gaveUp });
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
  const r = rollDungeonReward(kind, dungeonDef(kind, diffId));
  grantDungeonReward(r);
  sfx('reward');
  save();
  showDungeonResult({ title:'소탕 완료', body:'<p><b>' + dungeonRewardText(r) + '</b></p>', actions: dungeonResultActions(kind, diffId) });
  renderUI();
  return r;
}
// #228: the result leads to the next try without going back through the mission screen.
function dungeonResultActions(kind, diffId) {
  const acts = [], level = LEVEL_KINDS.includes(kind);
  const nextId = level ? Number(diffId) + 1 : null;
  if (level && nextId <= DUNGEON_LEVEL_MAX && diffUnlocked(dungeonDef(kind, nextId), kind) && !canEnterDungeon(kind, nextId, false))
    acts.push({ id:'next', label: nextId + '단계 도전', run: () => startDungeon(kind, nextId) });
  if (!canEnterDungeon(kind, diffId, false)) acts.push({ id:'retry', label:'다시 도전', run: () => startDungeon(kind, diffId) });
  if (!canEnterDungeon(kind, diffId, true)) acts.push({ id:'sweep', label:'소탕', run: () => sweepDungeon(kind, diffId) });
  acts.push({ id:'list', label:'던전 목록', run: () => openDungeon() });
  return acts;
}
function showDungeonResult(msg) {
  document.getElementById('dungeon-result-title').textContent = msg.title;
  document.getElementById('dungeon-result-body').innerHTML = msg.body;
  const box = document.getElementById('dungeon-result-actions');
  box.replaceChildren();
  for (const act of msg.actions || []) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.act = act.id; b.textContent = act.label;
    b.onclick = () => { document.getElementById('dungeon-result').close(); act.run(); };
    box.append(b);
  }
  setHidden(box, !msg.actions?.length);
  const dlg = document.getElementById('dungeon-result');
  if (!dlg.open) dlg.showModal();
}
function dungeonHtml() {
  const d = ensureDungeon();
  const busy = !!battle.dungeon;
  return (busy ? '<p class="dg-busy">던전 전투가 진행 중입니다. 끝난 뒤에 다시 도전할 수 있습니다.</p>' : '') + DUNGEONS.map(x => {
    const level = LEVEL_KINDS.includes(x.id);
    const sel = level ? dungeonDef(x.id, dungeonPick(x.id)) : diffDef(dungeonSel[x.id]);
    const best = level ? d.best[x.id] : 0, top = Math.min(DUNGEON_LEVEL_MAX, best + 1);
    const diffs = level
      ? `<div class="dg-level" data-kind="${x.id}">
        ${[-10, -1].map(k => `<button type="button" class="dg-step" data-step="${k}" ${sel.id + k >= 1 ? '' : 'disabled'} aria-label="${-k}단계 아래">${k === -1 ? '◀' : '−10'}</button>`).join('')}
        <span class="dg-lv"><b>${sel.name}</b><small>${best ? '최고 ' + best + '단계 클리어' : '첫 도전'}</small></span>
        ${[1, 10].map(k => `<button type="button" class="dg-step" data-step="${k}" ${sel.id < top ? '' : 'disabled'} aria-label="${k}단계 위">${k === 1 ? '▶' : '+10'}</button>`).join('')}
      </div>`
      : DUNGEON_DIFFS.map(df => {
        const open = diffUnlocked(df, x.id), on = df.id === sel.id;
        return `<button type="button" class="dg-diff${on ? ' on' : ''}" data-kind="${x.id}" data-diff="${df.id}" ${open ? '' : 'disabled'} aria-pressed="${on}">${df.name}${open ? (d.cleared[x.id].includes(df.id) ? '<small>클리어</small>' : '') : '<small>스테이지 ' + df.need + ' 클리어</small>'}</button>`;
      }).join('');
    const t = d.tickets[x.id], cleared = diffCleared(x.id, sel);
    const canGo = !busy && t > 0 && diffUnlocked(sel, x.id);
    const extraWhy = x.id === 'shard' ? shardTicketUnavailable(d) : '';
    return `<section class="dg-card" data-card="${x.id}">
      <div class="dg-head"><h3>${x.name}</h3><span class="dg-ticket">${uiIcon('ticket-' + x.id, '', 'ticket-icon')}입장권 ${t}/${DUNGEON_TICKETS}</span></div>
      <p class="dg-desc">${x.desc}</p>
      <div class="dg-diffs">${diffs}</div>
      <p class="dg-info">보스 체력 ${fmt(dungeonBossHp(sel))} · 제한 ${sel.time}초 · 보상 ${diffRewardLabel(x.id, sel)}</p>
      ${dungeonShieldHint(x.id, sel.id)}
      <div class="dg-btns">
        <button type="button" class="dg-go" data-go="${x.id}" ${canGo ? '' : 'disabled'}>도전</button>
        <button type="button" class="dg-sweep" data-sweep="${x.id}" ${canGo && cleared ? '' : 'disabled'}>소탕</button>
      </div>
      ${x.id === 'shard' ? `<div class="dg-extra">
        <button type="button" class="dg-sweep" data-buy-shard-ticket ${extraWhy ? 'disabled' : ''}>추가 입장권 · 샘빛돌 ${fmt(SHARD_TICKET_PRICE)}</button>
        <p class="dg-desc">${extraWhy || '하루에 한 장 구매할 수 있습니다.'}</p>
      </div>` : ''}</section>`;
  }).join('') + strategyCards(busy);
}
function renderDungeon() {
  const gu = document.getElementById('dungeon-giveup');
  if (gu) { setHidden(gu, !battle.dungeon); if (!giveUpArmed || Date.now() - giveUpArmed > 3000) { giveUpArmed = 0; setText(gu, '던전 포기'); } }
  if (!dungeonOpen) return;
  const body = document.getElementById('dungeon-body');
  if (!updatePaneMarkup(body, dungeonHtml())) return;
  body.querySelectorAll('[data-diff]').forEach(b => b.onclick = () => { dungeonSel[b.dataset.kind] = b.dataset.diff; renderDungeon(); });
  body.querySelectorAll('[data-step]').forEach(b => b.onclick = () => {
    const kind = b.closest('[data-kind]').dataset.kind, top = Math.min(DUNGEON_LEVEL_MAX, dungeonBest(kind) + 1);
    dungeonSel[kind] = Math.max(1, Math.min(top, dungeonPick(kind) + Number(b.dataset.step)));
    renderDungeon();
  });
  const pick = kind => LEVEL_KINDS.includes(kind) ? dungeonPick(kind) : dungeonSel[kind];
  body.querySelectorAll('[data-go]').forEach(b => b.onclick = () => startDungeon(b.dataset.go, pick(b.dataset.go)));
  body.querySelectorAll('[data-sweep]').forEach(b => b.onclick = () => sweepDungeon(b.dataset.sweep, pick(b.dataset.sweep)));
  body.querySelectorAll('[data-strategy]').forEach(b => b.onclick = () => startStrategy(b.dataset.strategy));
  const buy = body.querySelector('[data-buy-shard-ticket]');
  if (buy) buy.onclick = buyShardTicket;
}
function openDungeon() {
  if (!tabOpen('dungeon')) { toast('일일 던전은 ' + UNLOCKS.dungeon.when + ' 열립니다'); return; }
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

