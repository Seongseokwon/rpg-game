/* ===== daily boss dungeons (issue #16). Tickets refill at 00:00 Asia/Seoul. ===== */
const DUNGEONS = [
  { id:'gold',  name:'골드 던전',     desc:'골드를 많이 얻는 보스 도전입니다.' },
  { id:'stone', name:'샘빛돌 던전',   desc:'강화 재료 샘빛돌을 얻습니다.' },
  { id:'shard', name:'동료 조각 던전', desc:'동료 조각을 얻습니다. 아직 없는 동료의 조각은 모아 두었다가 합류할 때 들어갑니다.' },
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
  return r.shards.map(s => uiIcon('shard-g' + s.rare) + HEROES[s.id].name + '(' + RARE_KR[s.rare] + ') 조각 ' + s.n + '개').join(', ');
}
function diffRewardLabel(kind, diff) {
  if (kind === 'gold') return '골드 ' + fmt(diff.gold);
  if (kind === 'stone') return '샘빛돌 ' + fmt(diff.stone);
  return diff.shard.map(([r, n]) => uiIcon('shard-g' + r) + RARE_KR[r] + ' 조각 ' + n).join(', ') + (diff.legendChance ? ', ' + uiIcon('shard-g4') + '전설 조각 1 (' + Math.round(diff.legendChance*100) + '%)' : '');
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
  clearMineStory();
  if (dungeonOpen) closeDungeon(true);
  resetPartyCombat();
  battle.bossActive = false;
  beginAdvance(0.4);
  setTab('battle');
  return true;
}
function spawnDungeonBoss() {
  const dg = battle.dungeon, diff = diffDef(dg.diff), def = DUNGEONS.find(x => x.id === dg.kind);
  const hp = dungeonBossHp(diff);
  battle.mobs = [makeMob({ type:'kingslime', elite:false, boss:true, name: def.name + ' ' + diff.name,
    hp, maxhp: hp, atk: dungeonBossAtk(diff), homeX: 338, y: groundY(0.58), scale: depthScale(0.58), groundT: 0.58, atkCd: 1.2, speed: 110 })];
  battle.bossTimer = diff.time;
  battle.bossActive = true;
  sfx('bossAppear');
  battle.bossTicking = false;
  battle.phase = 'fight';
}
function finishDungeon(won) {
  const dg = battle.dungeon;
  if (!dg) return;
  battle.dungeon = null;
  battle.bossActive = false;
  sfx(won ? 'bossClear' : 'bossFail');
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
  sfx('reward');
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
      <div class="dg-head"><h3>${x.name}</h3><span class="dg-ticket">${uiIcon('ticket-' + x.id, '', 'ticket-icon')}입장권 ${t}/${DUNGEON_TICKETS}</span></div>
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

