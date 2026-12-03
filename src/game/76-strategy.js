/* Strategy challenges share the battle scene, but have no entry costs. */
function strategyProgress() {
  if (!S.strategy || typeof S.strategy !== 'object' || Array.isArray(S.strategy)) S.strategy = {};
  if (!Number.isInteger(S.strategy.towerBest) || S.strategy.towerBest < 0 || S.strategy.towerBest > TOWER_MAX_FLOOR) S.strategy.towerBest = 0;
  if (!Array.isArray(S.strategy.trials)) S.strategy.trials = [];
  S.strategy.trials = S.strategy.trials.filter(id => GUARDIAN_TRIALS.some(t => t.id === id));
  return S.strategy;
}
function strategyCards(busy) {
  const progress = strategyProgress();
  const floor = nextTowerFloor(progress.towerBest);
  const rule = floor && towerFloor(floor);
  const earned = towerTitles(progress.towerBest).map(t => t.name);
  const nextTitle = TOWER_TITLES.find(t => t.floor > progress.towerBest);
  const disabled = busy ? 'disabled' : '';
  const tower = `<section class="dg-card"><div class="dg-head"><h3>도전의 탑</h3></div>
    <p class="dg-desc">입장권 없이 다시 도전할 수 있습니다. 최고 ${progress.towerBest}층</p>
    <p class="dg-desc">획득 칭호: ${earned.length ? earned.join(' · ') : '아직 없음'}${nextTitle ? ` · 다음 ${nextTitle.floor}층: ${nextTitle.name}` : ''}</p>
    <p class="dg-info">${rule ? `다음 ${floor}층 · ${rule.shield.name} · ${rule.shield.tip}` : '모든 층을 완료했습니다.'}</p>
    <button type="button" class="dg-go" data-strategy="tower" ${busy || !rule ? 'disabled' : ''}>${floor || TOWER_MAX_FLOOR}층 도전</button></section>`;
  const trials = GUARDIAN_TRIALS.map(t => `<button type="button" class="dg-diff" data-strategy="${t.id}" ${disabled}>${t.name}<small>${t.shield.tip}${progress.trials.includes(t.id) ? ' · 완료' : ''}</small></button>`).join('');
  return tower + `<section class="dg-card"><div class="dg-head"><h3>수호자의 시험</h3></div><p class="dg-desc">대응할 보호막을 골라 직접 스킬을 사용하세요. 실패해도 무료로 다시 도전합니다.</p><div class="dg-diffs">${trials}</div></section>`;
}
function startStrategy(id) {
  if (battle.dungeon) return false;
  const progress = strategyProgress();
  const floor = id === 'tower' ? nextTowerFloor(progress.towerBest) : null;
  const floorDef = floor && towerFloor(floor);
  const trial = GUARDIAN_TRIALS.find(t => t.id === id);
  if (!floorDef && !trial) return false;
  const shield = { ...(floorDef ? floorDef.shield : { ...trial.shield, thresholds:[0.5], damageMul:0.2 }), seconds:Infinity };
  battle.dungeon = {kind:'strategy', mode:id, floor, shield, referenceStage: floorDef?.referenceStage || Math.max(1, Math.min(40, S.stage)), time:45, manual:!!trial};
  clearMineStory();
  if (dungeonOpen) closeDungeon(true);
  resetPartyCombat(); battle.bossActive = false; beginAdvance(0.4); setTab('battle');
  return true;
}
function spawnStrategyBoss() {
  const dg = battle.dungeon;
  const hp = mobHp('kingslime', false, 'stage', dg.referenceStage, 20);
  const name = dg.mode === 'tower' ? `도전의 탑 ${dg.floor}층` : GUARDIAN_TRIALS.find(t => t.id === dg.mode).name;
  battle.mobs = [makeMob({ type:'kingslime', boss:true, elite:false, name, hp, maxhp:hp,
    atk:mobAtkValue(false, true, 'stage', dg.referenceStage, 20), homeX:338, y:groundY(0.58),
    scale:depthScale(0.58), groundT:0.58, atkCd:1.2, speed:110, pattern:dg.shield, strategyChallenge:true })];
  battle.bossTimer = dg.time; battle.bossActive = true; battle.bossTicking = false; battle.phase = 'fight';
  sfx('bossAppear');
}
function finishStrategy(won) {
  const dg = battle.dungeon;
  if (!dg || dg.kind !== 'strategy') return;
  battle.dungeon = null; battle.bossActive = false;
  const progress = strategyProgress();
  let award = '';
  if (won && dg.mode === 'tower' && dg.floor === progress.towerBest + 1) {
    progress.towerBest = dg.floor;
    const title = TOWER_TITLES.find(t => t.floor === dg.floor);
    if (title) award = `<p>칭호 획득: <b>${title.name}</b></p>`;
  }
  if (won && dg.mode !== 'tower' && !progress.trials.includes(dg.mode)) progress.trials.push(dg.mode);
  save(); sfx(won ? 'bossClear' : 'bossFail'); resetPartyCombat(); beginAdvance(0.6);
  showDungeonResult({title:won ? '도전 성공' : '도전 종료', body:won ? '<p>도전 기록을 저장했습니다.</p>' + award : '<p>입장권 소모 없이 다시 도전할 수 있습니다.</p>'});
  renderUI();
}
