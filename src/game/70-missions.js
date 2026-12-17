/* ===== missions and attendance (issue #15). Days reset at 00:00 Asia/Seoul, weeks on Monday. ===== */
const REWARD_KR = { gold:'골드', stone:'샘빛돌', star:'별 구슬', protect:'보호 주문서', restore:'복원석', safeTicket:'안전선 복구권' };
function rewardText(r) { return Object.keys(r).map(k => REWARD_KR[k] + ' ' + fmt(r[k])).join(' · '); }
function grantReward(r) { sfx('reward'); for (const k of Object.keys(r)) S[k] = (S[k]||0) + r[k]; }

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
  if (window.__FUNNEL_EVENTS_V2 === true) track('mission_claim', { board: kind });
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
  const cue = dungeonCue();
  setHidden(badge, !any && !cue);
  setAttr(document.getElementById('btn-mission'), 'aria-label', any ? '미션, 받을 보상 있음' : cue ? '미션, 일일 던전 열림' : '미션');
  const dg = document.getElementById('dungeon-new');
  if (dg) setHidden(dg, !cue);
}
function boardHtml(kind) {
  const board = S.mission[kind], defs = kind === 'daily' ? DAILY_MISSIONS : WEEKLY_MISSIONS, chests = kind === 'daily' ? DAILY_CHESTS : WEEKLY_CHESTS;
  const max = chests[chests.length - 1].pt;
  const chestBtns = chests.map((c, i) => {
    const got = board.chests.includes(c.pt), ok = board.points >= c.pt && !got;
    return `<button type="button" class="m-chest${ok ? ' ready' : ''}${got ? ' got' : ''}" data-chest="${c.pt}" ${ok ? '' : 'disabled'} aria-label="${c.pt}포인트 상자, ${rewardText(c.reward)}${got ? ', 받음' : ''}">${uiIcon('chest-mission-' + (i + 1), '', 'reward-icon')}<b>${got ? '✓ ' : ''}${c.pt}P</b><small>${rewardText(c.reward)}</small></button>`;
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
  const month = ATTEND_MONTH.map((c, i) => {
    const got = a.monthChests.includes(c.days), ok = n >= c.days && !got;
    return `<li class="a-month${got ? ' got' : ''}"><div class="a-month-reward">${uiIcon('chest-month-' + (i + 1), '', 'reward-icon')}<div><b>${c.days}일</b><span>${rewardText(c.reward)}</span></div></div><button type="button" class="m-claim" data-month="${c.days}" ${ok ? '' : 'disabled'}>${got ? '완료' : '받기'}</button></li>`;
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
    b.classList.toggle('on', on); setAttr(b, 'aria-selected', on);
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

