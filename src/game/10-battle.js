/* ===== battle runtime ===== */
const ENGAGE_X = 318;
const combatMotion = matchMedia('(prefers-reduced-motion: reduce)');
const MOB_HIT_FLASH_SEC = 0.15;
const HERO_RECOIL_SEC = 0.18;
const HERO_DOWN_SEC = 8;
const battle = {
  phase: 'advance',
  advanceT: 0,
  bgx: 0,
  time: 0,
  party: [],
  mobs: [],
  parts: [],
  floats: [],
  loots: [],
  bossTimer: 0,
  bossActive: false,
  pendingAdvance: false,
  defenseBuffUntil: 0,
  pace: null,       // #220: WAVE_PACE row of the wave on the field
  merged: false,    // #220: this wave holds waves 1 and 2 of the step
  stepStart: 0,     // battle.time the current step began (STEP_MIN_SEC)
};

const GROUND_TOP = 0.62;
const GROUND_BOT = 0.84;
function groundY(t) {
  if (typeof resizeCanvas === 'function') resizeCanvas();
  const { sx, yOff } = world();
  const viewH = battle.viewH || 240;
  const viewW = Math.max(1, battle.viewW || 430);
  const yCss = viewH * (GROUND_TOP + Math.max(0, Math.min(1, t)) * (GROUND_BOT - GROUND_TOP));
  const dpr = (canvas() && battle.viewW) ? (canvas().width / viewW) : 2;
  return yCss * dpr / sx - yOff;
}
function depthScale(t) {
  return 0.88 + Math.max(0, Math.min(1, t)) * 0.20;
}
function isFlying(id) {
  return !!(HEROES[id] && HEROES[id].fly);
}
function partyLayout() {
  // Slot-based shallow depth on the walkable ground band (dirt/grass, ~62–84% of the field).
  // Back row slightly higher and smaller; front row lower and larger. 로로 always front-leftish.
  // Stay on the open left lawn, not over corner bushes, trees, or the fountain.
  const backL  = { x: 88,  t: 0.18 };
  const backR  = { x: 122, t: 0.40 };
  const frontL = { x: 156, t: 0.66 };
  const frontR = { x: 200, t: 0.90 };
  const out = [{
    id:'roro', x: frontL.x, y: groundY(frontL.t), scale: depthScale(frontL.t), fly:false, groundT: frontL.t
  }];
  // Melee and defense take the open front slot; ranged and support stand in the back row.
  // Extra frontliners overflow to the back (backR first, nearer the enemy); with no frontliner,
  // a third back-liner takes the front slot. Output keeps S.party order.
  const comps = (S.party||[]).filter(id => id!=='roro');
  const front = comps.filter(isFrontliner);
  const back = comps.filter(id => !isFrontliner(id));
  const slotOf = new Map();
  if (front.length) slotOf.set(front.shift(), frontR);
  const rest = [...back, ...front];
  const backSlots = rest.length >= 2 ? [backL, backR] : [backR];
  rest.forEach((id, i) => slotOf.set(id, backSlots[i] || frontR));
  comps.forEach(id => {
    const sl = slotOf.get(id);
    out.push({
      id, x: sl.x, y: groundY(sl.t), scale: depthScale(sl.t), fly: isFlying(id), groundT: sl.t
    });
  });
  return out;
}
function isFrontliner(id) {
  const h = HEROES[id];
  return !!h && (h.motion === 'melee' || h.role === '방어');
}
function resetPartyCombat(keepRoroSkills = false) {
  const roro = keepRoroSkills && battle.party.find(p => p.id === 'roro');
  if (!keepRoroSkills) battle.defenseBuffUntil = 0;
  battle.party = [];
  syncPartyCombat();
  if (roro) {
    const next = battle.party.find(p => p.id === 'roro');
    next.skillCd = roro.skillCd;
    next.roroSkillCd = roro.roroSkillCd;
  }
}
function syncPartyCombat(joinId) {
  loadPartyAnimationArt();
  const keep = new Map((battle.party||[]).map(p => [p.id, p]));
  battle.party = partyLayout().filter(p => S.party.includes(p.id)).map(slot => {
    const st = heroCombatStats(slot.id);
    const old = keep.get(slot.id);
    if (old) {
      const ratio = old.maxhp ? Math.max(0, old.hp/old.maxhp) : 1;
      old.x = slot.x; old.y = slot.y;
      old.maxhp = st.hp;
      old.hp = old.down>0 ? 0 : Math.max(1, Math.min(st.hp, Math.round(st.hp * ratio)));
      return old;
    }
    return {
      ...slot, hp: st.hp, maxhp: st.hp,
      atkCd: 0.15+Math.random()*(atkPeriodOf(slot.id))*0.5,
      skillCd: 0.6 + Math.random()*0.8, down: 0, recoil: 0,
      ...(slot.id === 'roro' ? { roroSkillCd: {} } : {}),
      bob: Math.random()*6, target: null, mot: null,
      joinT: joinId===slot.id ? 0.85 : 0,
    };
  });
}

// #220: the dead time between waves shrinks as the party outgrows the stage. Only new progress speeds up:
// dungeons and the farm loop before a boss (S.pendingStage / S.farmBoss, also the open end) keep the base pace.
function currentWavePace() {
  const base = WAVE_PACE[WAVE_PACE.length - 1];
  return battle.dungeon || S.pendingStage || S.farmBoss ? base : wavePaceOf(combatPower() / recommendedPower(S.stage));
}

function spawnWave() {
  battle.pace = currentWavePace();
  battle.merged = false;
  if (battle.dungeon) { spawnDungeonBoss(); return; }
  offerStageBlessing();
  const stage = S.stage, step = S.step, wave = S.wave;
  const forestStage = EARLY_FOREST_STAGES[stage];
  const lineupOf = w => forestStage?.waves[w - 1];
  const lineup = lineupOf(wave);
  const mix = mixFor(stage);
  const monsterAt = (index, list = lineup) => list ? list[(step - 1 + index) % list.length] : pickType(mix);
  const isBossWave = isBossStep(stage, step) && wave === 3;
  const mobs = [];
  if (isBossWave) {
    const kind = bossKindAt(stage, step);
    const miniBoss = kind === 'mini' ? forestStage?.miniBoss : null;
    const type = miniBoss?.type ?? bossTypeAt(stage, step);
    const mineBossName = stage >= 21 && stage <= 40 ? (kind === 'king' ? '바위왕' : '큰 골렘') : null;
    const name = miniBoss?.name ?? mineBossName ?? (kind === 'king' ? '왕슬라임' : (kind === 'mini' ? '중간 보스' : '스테이지 보스'));
    const hp = bossHpAt(stage, step);
    mobs.push(makeMob({
      type, elite: false, boss: true, kind, name,
      hp, maxhp: hp, homeX: 338, y: groundY(0.58), scale: depthScale(0.58), groundT: 0.58, atkCd: 1.2, speed: 110,
      pattern: bossRepeat() ? null : regionBossPattern(stage, step),
    }));
    const adds = 1 + (Math.random() < 0.5 ? 1 : 0);
    for (let i = 0; i < adds; i++) {
      const typ = monsterAt(i);
      const eh = mobHp(typ, false, 'normal', stage, step) * 0.7;
      const t = 0.22 + i * 0.40;
      mobs.push(makeMob({ type:typ, elite:false, boss:false, name:'', hp:eh, maxhp:eh,
        homeX: ENGAGE_X + 8 + i*30, y: groundY(t), scale: depthScale(t), groundT: t, atkCd: 1+Math.random(), speed: MOB_WALK_SPEED }));
    }
    battle.bossTimer = bossTimeLimit(stage, step) + blessingExtraSeconds(stage, S.stageBlessing);
    battle.bossActive = true;
    sfx('bossAppear');
    showMineStory('boss', stage, kind);
    battle.bossTicking = false;
  } else {
    // #220: far ahead of the stage, waves 1 and 2 of a normal step walk in together (same monsters, one walk).
    battle.merged = battle.pace.merge && wave === 1 && !isBossStep(stage, step);
    const n1 = waveCount(step, wave);
    const n = battle.merged ? n1 + waveCount(step, 2) : n1;
    for (let i = 0; i < n; i++) {
      const w = i < n1 ? wave : 2;
      const type = monsterAt(i < n1 ? i : i - n1, lineupOf(w));
      const elP = eliteChance(step, w);
      let elite = Math.random() < elP || (mix.eliteMix && Math.random() < mix.eliteMix);
      if (stage <= 2) elite = false;
      const hp = mobHp(type, elite, 'normal', stage, step);
      const col = i % 3;
      const t = n<=1 ? 0.55 : (0.14 + i * (0.72 / Math.max(1, n-1)));
      mobs.push(makeMob({
        type, elite, boss:false, name: elite ? '엘리트' : '',
        hp, maxhp: hp,
        homeX: ENGAGE_X + col*30 + Math.random()*6,
        y: groundY(t), scale: depthScale(t), groundT: t,
        atkCd: 0.8+Math.random(), speed: MOB_WALK_SPEED,
      }));
    }
    battle.bossActive = false;
    battle.bossTicking = false;
  }
  battle.mobs = mobs;
  battle.phase = 'fight';
}

let _mobSeq = 1;

function makeMob(o) {
  const startX = (o.boss ? MOB_START_X : (battle.pace?.startX ?? MOB_START_X)) + Math.random()*MOB_START_JITTER;
  const mine = !battle.dungeon && S.stage >= 21 && S.stage <= 40;
  const mineRole = mine && !o.boss ? {slime:'bat', mushroom:'goblin', wolf:'golem'}[o.type]
    : (mine && S.stage === 40 && S.step === 20 && o.boss && o.kind === 'king' ? 'king' : null);
  const speedMul = mineRole === 'bat' ? MINE_BAT_SPEED_MUL : mineRole === 'golem' ? MINE_GOLEM_SPEED_MUL : 1;
  return {
    bob: Math.random()*6, hit: 0, dead: 0, arrived: false,
    ...o,
    _id: _mobSeq++,
    x: startX,
    homeX: o.homeX,
    speed: (o.speed || MOB_WALK_SPEED) * speedMul, mineRole,
  };
}

function dmgToMob(base, isSkill, isCrit, hid) {
  const st = hid ? heroCombatStats(hid) : playerStats();
  let d = base * (isSkill ? (1.35 + st.sk) : 1);
  if (!battle.dungeon && hid && HEROES[hid]) d *= blessingAttackMultiplier(S.stage, S.stageBlessing, HEROES[hid].el);
  if (isCrit) d *= (st.cdmg || 1.8);
  if (battle.buff && battle.buff.t > 0) d *= 1 + battle.buff.pct;   // #76 support attack buff
  return Math.max(1, Math.floor(d * (0.9 + Math.random()*0.2)));
}

// #74: sound and vibration live in src/sfx.js; game code only names the moment.
function sfx(name) { if (window.Sfx) window.Sfx.play(name); }

function activeBossBarrier(m) {
  return m.barrier && m.hp > 0 && battle.time < m.barrier.until ? m.barrier : null;
}

function updateBossBarrier(m) {
  if (!m.pattern || m.hp <= 0) return;
  const phase = regionBossPhase(m.pattern, m.hp / m.maxhp);
  if (phase <= (m.barrierPhase || 0)) return;
  m.barrierPhase = phase;
  m.barrier = { until: battle.time + m.pattern.seconds, actions: new Set() };
  if (battle.dungeon) battle.dungeon.shieldUp = true;   // #228: the dungeon result says what the shield did
}

function counterBossBarrier(hid, skill, targets) {
  if (!battle.bossActive) return;
  const boss = battle.mobs.find(m => m.boss && m.hp > 0 && activeBossBarrier(m));
  if (!boss || (targets && !targets.includes(boss))) return;
  const action = regionBossSkillAction(boss.pattern, S, hid, skill);
  if (!action) return;
  boss.barrier.actions.add(action);
  if (!boss.pattern.any && !boss.pattern.actions.every(required => boss.barrier.actions.has(required))) return;
  boss.barrier = null;
  if (boss.strategyChallenge) boss.strategyCountered = true;
  if (battle.dungeon) battle.dungeon.shieldBroken = true;
  battle.floats.push({x:boss.x, y:boss.y - 65, text:'보호막 파괴!', t:0, vy:-28});
  sfx('armorBreak');
}

function bossBarrierHint(m) {
  const barrier = activeBossBarrier(m);
  if (!barrier) return '';
  if (m.pattern.actions.includes('element')) return (m.pattern.name || '분열 보호막') + ' · 같은 속성 2명 편성 후 공격 스킬';
  if (m.pattern.any) return m.pattern.name + ' · 방어나 지원 스킬로 해제';
  if (m.pattern.actions.includes('ranged')) return '돌풍 보호막 · 궁수의 스킬로 해제';
  const missing = m.pattern.actions.filter(action => !barrier.actions.has(action));
  const skills = missing.map(action => action === 'guard' ? '방어' : '지원').join('·');
  return `광맥 장벽 · ${skills} 스킬 필요`;
}

function shakeBattle(amp, dur) {
  if (combatMotion.matches) return;
  if (!battle.shake || battle.shake.t >= battle.shake.dur || amp > battle.shake.amp)
    battle.shake = { amp, t:0, dur };
}
function hitSpark(x, y, crit, owner) {
  addPart({ typ:'hitSpark', x, y, crit, col: owner ? elemColor(owner)[0] : '255,255,255', t:0, life:0.18 });
}
function hitMob(m, dmg, crit, owner) {
  sfx(crit ? 'crit' : 'hit');
  const armored = m.mineRole === 'king' && m.hp > m.maxhp * MINE_KING_ARMOR_HP;
  const armorMul = armored ? MINE_KING_DAMAGE_MUL : m.mineRole === 'golem' ? MINE_GOLEM_DAMAGE_MUL : 1;
  const damageMul = armorMul * (activeBossBarrier(m) ? m.pattern.damageMul : 1);
  if (damageMul < 1) dmg = Math.max(1, Math.floor(dmg * damageMul));
  m.hp -= dmg;
  // Strategy encounters require the player to answer the shield at least once;
  // an overpowered party must not defeat the boss before the mechanic appears.
  if (m.strategyChallenge && !m.strategyCountered && m.hp <= 0) m.hp = 1;
  updateBossBarrier(m);
  m.hit = MOB_HIT_FLASH_SEC;
  const recoil = m.boss ? (crit ? 6 : 4) : (crit ? 12 : 8);
  m.kb = Math.max(m.kb || 0, recoil);
  addFloat(m.x, m.y - 28, dmg, crit, m);
  hitSpark(m.x, m.y - 28, crit, owner);
  if (!combatMotion.matches) {
    const freeze = m.hp <= 0 ? 0.12 : crit ? 0.08 : 0.04;
    m.freeze = Math.max(m.freeze || 0, freeze);
    const attacker = battle.party.find(p => p.id === owner && p.mot);
    if (attacker) { attacker.poseFreeze = freeze; attacker.poseTime = attacker.mot.t; }
  }
  if (m.hp <= 0 && m.boss) shakeBattle(6, 0.3);
  else if (crit) shakeBattle(2, 0.12);
  else if (m.boss) shakeBattle(1.5, 0.12);
  if (armored && m.hp > 0 && m.hp <= m.maxhp * MINE_KING_ARMOR_HP) {
    addFloat(m.x, m.y - 65, 0, false);
    battle.floats[battle.floats.length - 1].text = '외피 파괴!';
    sfx('armorBreak');
  }
  if (m.hp <= 0) {
    m.hp = 0;
    m.dead = 0.01;
    if (m.boss && battle.dungeon && battle.dungeon.clearSec == null) battle.dungeon.clearSec = Math.max(0, battle.dungeon.time - battle.bossTimer);
    for (let i=0; i<6; i++) addPart({typ:'dust', x:m.x, y:m.y, vx:(Math.random()-.5)*80, vy:-Math.random()*40, t:0, life:0.35});
    onKill(m);
  } else if (m.boss && m.type === 'kingslime' && isForestKingWave()) {
    cueForestKingSplit(m);
  }
}

function onKill(m) {
  // These challenges can be retried without tickets, so their enemies cannot
  // pay campaign kill rewards or advance kill missions.
  if (battle.dungeon?.kind === 'strategy') return;
  if (!m.boss) sfx('kill');
  missionAdd('kill', 1);
  // GS-060 (#148): what a kill, a step clear and a boss pay are pure functions in src/domain/battle-reward.js.
  const { gold: g, stone } = killReward(S.stage);
  S.gold += g;
  spawnLoot(m.x, m.y, 'gold', g);
  if (stone) {
    S.stone += stone;
    spawnLoot(m.x + 10, m.y - 8, 'stone', stone);
  }
  if (!battle.dungeon) {   // dungeon bosses do not drop gear (#33)
    const kind = m.boss ? (bossRepeat() ? 'elite' : m.kind) : (m.elite ? 'elite' : 'normal');   // GS-022: a repeat boss drops like an elite
    const drop = rollKillDrop(kind, S.stage, kind === 'king' && !(S.clearedStage && S.clearedStage[S.stage]));
    if (drop) onGearDrop(drop, m.x, m.y);
  }
}

function addFloat(x, y, n, crit, target, hurt = false) {
  const recent = target ? battle.floats.filter(f => f.target === target && f.t < 0.3) : [];
  const used = new Set(recent.map(f => f.slot));
  let slot = 0;
  while (slot < 8 && used.has(slot)) slot++;
  const dx = [0, -40, 40][slot % 3];
  const center = target ? Math.max(70, Math.min(360, x)) : x;
  battle.floats.push({ x:center + dx, y:y - Math.floor(slot/3)*20, n, crit, target, slot, hurt, t:0, vy:-28, angle:(Math.random()-.5)*0.21 });
}
function spawnLoot(x, y, typ, amt, item) {
  // Gear stands in a grade-coloured light pillar before it flies to the enhance tab.
  battle.loots.push({ x, y, typ, amt, item, t: 0, delay: Math.random()*0.15, hold: typ === 'gear' ? 1.2 : 0 });
}
function addPart(p) {
  // Projectiles and other gameplay-bearing effects must never be dropped.
  if (battle.parts.length >= 60 && ['trail', 'dust', 'swing', 'castglow', 'hitSpark'].includes(p.typ)) return;
  battle.parts.push(p);
}

// Skills that are cast in battle, keyed by skillList id -> hero id.
const SKILL_HERO = { 'roro-sig':'roro', 'miri-rain':'miri', 'tani-hammer':'tani', 'haneul-spear':'haneul' };
function heroOfSkill(sid) {
  if (SKILL_HERO[sid]) return SKILL_HERO[sid];
  const h = sid.endsWith('-sig') && sid.slice(0, -4);
  return h && HEROES[h] && !Object.values(SKILL_HERO).includes(h) ? h : null;
}
function skillIdOf(hid) {
  return Object.keys(SKILL_HERO).find(k => SKILL_HERO[k]===hid) || hid+'-sig';
}
function skillDef(id, skillId = skillIdOf(id)) {
  const d = id === 'roro'
    ? { cd:HEROES.roro.cd, ...RORO_SKILLS[skillId], aoe:true, pick:'nearest' }
    : baseSkillDef(id);
  const lvMul = 1 + SKILL_LV_BONUS * ((S.skillLv[skillId] || 1) - 1);
  if (id !== 'roro' || skillId === 'roro-sig') {
    for (const k of ['mul', 'heal', 'buff']) if (d[k]) d[k] *= lvMul;
  }
  d.cd = skillCooldownOf(S, d.cd);
  return d;
}
function baseSkillDef(id) {
  return heroSkillDef(id, HEROES[id], (HEROES[id] && HEROES[id].motion) || motionRoleOf(id), skillRank(id));
}

function punchRecoil(p) { p.recoil = HERO_RECOIL_SEC; }

let trainMult = 1;
let trainHold = null;
let trainHeld = false;
let trainPress = null;

function ensureTrain() {
  if (!S.train || typeof S.train !== 'object' || Array.isArray(S.train))
    S.train = { atk:0, hp:0, crit:0, cdmg:0, aspd:0 };
  for (const k of TRAIN_KEYS) {
    const v = S.train[k];
    if (typeof v !== 'number' || !isFinite(v) || v < 0) S.train[k] = 0;
    else S.train[k] = Math.floor(v);
  }
}
function trainRaw(key) { return trainRawOf(S, key); }
function trainMilestonePct(key) { return trainMilestonePctOf(S, key); }
function trainTotalLevel() {
  ensureTrain();
  return TRAIN_KEYS.reduce((s,k)=>s+(S.train[k]||0),0);
}
function trainTrackPct() { ensureTrain(); return trainTrackPctOf(S); }
function trainBonus() { ensureTrain(); return trainBonusOf(S); }

function balanceDebugInfo() {
  const stage = S.stage, step = S.step;
  const st = playerStats();
  const roro = heroCombatStats('roro');
  const hpN = mobHp('slime', false, 'normal', stage, step);
  const hpMini = mobHp('slime', false, 'mini', stage, 10);
  const hpStage = mobHp('slime', false, 'stage', stage, 20);
  const hpKing = mobHp('slime', false, 'king', stage, 20);
  const atkN = mobAtkValue(false, false, 'normal', stage, step);
  return {
    stage, step,
    growth: mobGrowth(stage),
    scale: mobScale(stage, step),
    wall: (stage>=41?MOB_WALL_21*MOB_WALL_41: stage>=21?MOB_WALL_21:1),
    mobHp: hpN, mobAtk: atkN,
    miniHp: hpMini, stageHp: hpStage, regionHp: hpKing,
    gearAtk: st.gearAtk, trainAtk: st.trainAtk, roroAtk: roro.atk,
    train: { ...S.train },
    power: combatPower(),
  };
}
function renderBalanceDebug() {
  const el = document.getElementById('balance-debug');
  if (!el) return;
  const i = balanceDebugInfo();
  el.innerHTML = '<div class="set-title">몬스터 스케일링</div>'+
    '<p>스테이지 '+i.stage+'-'+i.step+' · 성장 ×'+i.growth.toFixed(2)+' · 장벽 ×'+i.wall.toFixed(2)+'</p>'+
    '<p>일반 HP '+fmt(i.mobHp)+' · 공격 '+fmt(i.mobAtk)+'</p>'+
    '<p>중간 보스 HP '+fmt(i.miniHp)+' · 스테이지 보스 '+fmt(i.stageHp)+' · 지역 보스 '+fmt(i.regionHp)+'</p>'+
    '<p>로로 장비 공격 '+fmt(i.gearAtk)+' + 훈련 '+fmt(i.trainAtk)+' = '+fmt(i.roroAtk)+' · 전투력 '+fmt(i.power)+'</p>';
}

function fmtTrainVal(key, v) {
  const d = TRAIN_DEFS[key];
  if (d.kind==='pct') return (Math.round(v*10)/10) + '%';
  return fmt(Math.round(v));
}
function trainBuyCount(key) {
  const lv = S.train[key]||0;
  const cap = trainCapLevel(key);
  const left = Math.max(0, cap - lv);
  if (trainMult === 'max' || trainMult === 0) {
    let n=0, cost=0;
    while (n<left && n<500) {
      const c = trainCost(key, lv+n);
      if (cost+c > S.gold) break;
      cost += c; n++;
    }
    return { n, cost };
  }
  const want = Math.min(left, +trainMult || 1);
  let cost=0, n=0;
  for (let i=0;i<want;i++) {
    const c = trainCost(key, lv+i);
    if (cost+c > S.gold) break;
    cost += c; n++;
  }
  return { n, cost };
}
function buyTrain(key) {
  ensureTrain();
  const d = TRAIN_DEFS[key];
  const before = combatPower();
  const beforeV = trainRaw(key);
  const { n, cost } = trainBuyCount(key);
  if (!n) {
    if ((S.train[key]||0) >= trainCapLevel(key)) toast('이미 최대 단계입니다');
    else toast('골드가 부족합니다');
    return false;
  }
  const crossed = [];
  const tBefore = trainTotalLevel();
  S.gold -= cost;
  missionAdd('train', n);
  for (let i=0;i<n;i++) {
    const lv = ++S.train[key];
    if (TRAIN_MILE.includes(lv)) crossed.push(d.name+' '+lv+'단계 달성');
  }
  const tAfter = trainTotalLevel();
  for (const mk of TRAIN_TRACK) if (tBefore < mk && tAfter >= mk) crossed.push('훈련 합계 '+mk+'단계 보상');
  syncPartyCombat();
  save();
  const after = combatPower();
  showPowerPop(d.name, beforeV, trainRaw(key), before, after, n);
  if (crossed.length) toast(crossed[0] + (crossed.length>1 ? ' 외 '+ (crossed.length-1)+'개' : ''));
  if (Array.isArray(window.__trainLog)) window.__trainLog.push({ key, n, cost, gold: S.gold, lv: S.train[key] });
  renderUI();
  return true;
}
function showPowerPop(statName, v0, v1, p0, p1, n) {
  const el = document.getElementById('power-pop');
  if (!el) return;
  const dv = v1-v0, dp = p1-p0;
  el.innerHTML = '<div class="delta">'+statName+' +'+fmtTrainValFromDelta(statName, dv)+'</div>'+
    '<div class="sub">전투력 '+fmt(p0)+' → '+fmt(p1)+(dp?'  (+'+fmt(dp)+')':'')+'</div>';
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}
function fmtTrainValFromDelta(name, dv) {
  if (name.indexOf('확률')>=0 || name.indexOf('피해')>=0 || name.indexOf('속도')>=0)
    return (Math.round(dv*10)/10)+'%';
  return fmt(Math.round(dv));
}

function easeOutCubic(k){ k=Math.max(0,Math.min(1,k)); return 1-Math.pow(1-k,3); }
function easeInCubic(k){ k=Math.max(0,Math.min(1,k)); return k*k*k; }
function easeOutBack(k){ k=Math.max(0,Math.min(1,k)); const c=1.70158; const x=k-1; return 1+x*x*((c+1)*x+c); }
function easeInOutSine(k){ k=Math.max(0,Math.min(1,k)); return 0.5-0.5*Math.cos(Math.PI*k); }

function motionRoleOf(id) {
  const h = HEROES[id];
  if (h && h.motion) return h.motion;
  if (id==='roro' || id==='tani') return 'melee';
  if (id==='miri') return 'caster';
  if (id==='haneul') return 'ranged';
  if (!h) return 'melee';
  if (h.role==='지원') return 'caster';
  if (h.el==='번개' || h.el==='바람' || h.el==='얼음') return 'ranged';
  return 'melee';
}
function elemColor(id) {
  const el = (HEROES[id]&&HEROES[id].el) || '';
  if (el==='불') return ['255,120,40','255,200,80'];
  if (el==='번개') return ['120,200,255','230,245,255'];
  if (el==='빛') return ['255,220,100','255,245,200'];
  if (el==='얼음') return ['140,210,255','230,250,255'];
  return ['200,200,200','255,255,255'];
}
const MOTION_TUNING = { melee:{ ant:0.15, rel:0.06, rec:0.19 }, ranged:{ ant:0.12, rel:0.05, rec:0.23 }, caster:{ ant:0.20, rel:0.07, rec:0.13 } };

function startAttackMotion(p, kind, skillId) {
  p.poseFreeze = 0;
  const role = motionRoleOf(p.id);
  const reach = role === 'melee' && p.target ? Math.max(0, (p.target.x - 36 - p.x) * 0.6) : 0;
  const hasSecondAttack = kind === 'basic' && !!window.__HERO_ANIM?.[spriteKeyFor(p.id)]?.anims?.atk2;
  const clip = hasSecondAttack && p.animNextAttack2 ? 'atk2' : 'atk1';
  if (hasSecondAttack) p.animNextAttack2 = !p.animNextAttack2;
  p.mot = { kind, skillId, role, reach, clip, t: 0, fired: false };
}
function tickHeroMotion(p, dt) {
  if (p.joinT > 0) p.joinT = Math.max(0, p.joinT - dt);
  if (!p.mot) return;
  if (p.poseFreeze > 0) p.poseFreeze = Math.max(0, p.poseFreeze - dt);
  p.mot.t += dt;
  const timing = MOTION_TUNING[p.mot.role];
  const fireAt = p.mot.kind === 'basic' && p.mot.role === 'melee' ? timing.ant + timing.rel * 0.8 : timing.ant;
  if (!p.mot.fired && p.mot.t >= fireAt) {
    p.mot.fired = true;
    if (p.mot.kind==='skill') fireSkill(p, p.mot.skillId);
    else fireBasic(p);
    spawnAttackTrail(p);
  }
  if (p.mot.t >= timing.ant+timing.rel+timing.rec) p.mot = null;
}
function spawnAttackTrail(p) {
  const [a,b] = elemColor(p.id);
  const role = motionRoleOf(p.id);
  for (let i=0;i<6;i++) {
    addPart({ typ:'trail', x:p.x+10, y:p.y-6, vx: 40+Math.random()*80, vy:(Math.random()-.5)*40,
      t:0, life:0.28+Math.random()*0.12, col: i%2?a:b });
  }

  if (role==='caster') addPart({ typ:'castglow', x:p.x, y:p.y-8, t:0, life:0.3, col:a });
}
function heroPose(p) {
  const pose = { sx:1, sy:1, rot:0, ox:0, oy:0, shadow:1, flash:0, glow:0, swing:0, draw:0, scale: p.scale||1, hover:0 };
  const ph = battle.time * 2.05 + (p.bob||0);
  const walk = battle.phase === 'advance';
  if (p.fly) {
    pose.hover = 16 + Math.sin(ph) * 3;
    pose.shadow = 0.72 + Math.sin(ph) * 0.06;
  }
  if (p.joinT > 0) {
    const k = 1 - p.joinT/0.85;
    const e = easeOutBack(k);
    pose.sy = 0.2 + 0.8*e; pose.sx = 0.4 + 0.6*e;
    pose.oy = (1-e)*-40; pose.glow = 1-k;
  }
  const role = (p.mot && p.mot.role) || motionRoleOf(p.id);
  const ranged = role==='ranged';
  const rotCap = ranged ? 0.07 : 0.20; // ranged lean capped at ~4°
  if (p.mot) {
    const t = p.poseFreeze > 0 && !combatMotion.matches ? p.poseTime : p.mot.t;
    const { ant:MOT_ANT, rel:MOT_REL, rec:MOT_REC } = MOTION_TUNING[role];
    const distance = role === 'melee' ? Math.min(combatMotion.matches ? 20 : 90, p.mot.reach) : 0;
    if (t < MOT_ANT) {
      const k = easeInCubic(t/MOT_ANT);
      pose.ox = role === 'melee' ? -10*k : 0; pose.oy = role === 'caster' ? -4*k : 2*k;
      pose.sx = 1+0.12*k; pose.sy = 1-0.14*k;
      pose.rot = Math.max(-rotCap, -0.18*k);
      pose.draw = k; pose.glow = p.mot.role==='caster' ? k : 0;
    } else if (t < MOT_ANT+MOT_REL) {
      const k = easeOutBack((t-MOT_ANT)/MOT_REL);
      pose.ox = role === 'melee' ? -10 + (distance+10)*Math.min(1,k) : role === 'ranged' ? -4*Math.min(1,k) : 0; pose.oy = 2-4*k;
      pose.sx = 1.12-0.28*k; pose.sy = 0.86+0.28*k;
      pose.rot = Math.max(-rotCap, Math.min(rotCap, -0.18 + 0.42*k));
      pose.swing = k; pose.flash = k > 0.2 && k < 0.85 ? 1 : 0;
      pose.glow = p.mot.role==='caster' ? 1-k : 0;
    } else {
      // Start and finish the return at zero velocity so the lunge doesn't snap back.
      const u = Math.max(0, Math.min(1, (t-MOT_ANT-MOT_REL)/MOT_REC));
      const k = u*u*(3-2*u);
      pose.ox = (role === 'melee' ? distance : role === 'ranged' ? -4 : 0)*(1-k); pose.oy = 0;
      pose.sx = 1; pose.sy = 1; pose.rot = Math.min(rotCap, 0.24*(1-k));
    }
  } else if (walk && p.down<=0) {
    const step = battle.time * 3.15 * Math.PI + (p.bob||0);
    const bob = Math.sin(step);
    pose.oy = -Math.abs(bob)*2.6;
    pose.rot = ranged ? bob*0.07 : (0.08 + bob*0.06);
    pose.sx = 1 - bob*0.03; pose.sy = 1 + bob*0.04;
    pose.ox = 1.4;
    pose.shadow = 1 + bob*0.18;
  } else if (p.down<=0) {
    const breath = Math.sin(ph);
    pose.sy = 1 + breath*0.035; pose.sx = 1 - breath*0.028;
    pose.rot = 0; // idle stands upright
    pose.oy = breath*1.15;
    pose.shadow = 1 - breath*0.08;
  } else {
    const fall = Math.min(1, (HERO_DOWN_SEC-p.down)/0.4);
    pose.sy = 1-0.15*fall; pose.rot = -0.9*fall; pose.oy = 4*fall;
  }
  if (p.reviveT > 0 && p.down <= 0) {
    const k = easeOutBack(1-p.reviveT/0.3);
    pose.rot = -0.9*(1-k); pose.sy = 0.85+0.15*k; pose.oy = 4*(1-k); pose.flash = p.reviveT/0.3;
  }
  if (p.recoil > 0) {
    const amount = p.recoil / HERO_RECOIL_SEC;
    pose.flash = Math.max(pose.flash, 0.25 * amount);
    if (!combatMotion.matches) pose.ox -= 6 * amount;
  }
  return pose;
}
function mobPose(m) {
  // Keep the hit displacement in the sprite pose so range and targeting use the original position.
  const flash = Math.max(0, m.hit || 0) / MOB_HIT_FLASH_SEC * (combatMotion.matches ? 0.20 : 0.48);
  const pose = { sx:1, sy:1, rot:0, ox:combatMotion.matches ? 0 : m.kb || 0, oy:0, shadow:1, flash };
  if (m.mot && !m.mot.fired) {
    const k = easeInCubic(Math.min(1, m.mot.t/0.22));
    pose.ox -= (combatMotion.matches ? 0 : Math.min(50, Math.max(0, m.x - (m.mot.tgt?.x || m.x) - 36)))*k; pose.sx += 0.1*k; pose.sy -= 0.1*k; pose.rot = 0.2*k;
  } else if (m.mot && m.mot.fired) {
    const k = easeOutBack(Math.min(1, (m.mot.t-0.22)/0.16));
    pose.ox -= (combatMotion.matches ? 0 : Math.min(50, Math.max(0, m.x - (m.mot.tgt?.x || m.x) - 36)))*(1-k); pose.rot = 0.2-0.45*k;
  } else if (!m.arrived) {
    const step = battle.time * 3.4 * Math.PI + (m.bob||0);
    const bob = Math.sin(step);
    pose.oy = -Math.abs(bob)*3;
    pose.rot = -0.10 + bob*0.10;
    pose.shadow = 1+bob*0.16;
  } else {
    const w = Math.sin(battle.time*1.8 + (m.bob||0));
    pose.sy = 1 + w*0.04; pose.sx = 1 - w*0.03;
    pose.rot = w*0.05; pose.oy = w*1.2;
    pose.shadow = 1-w*0.08;
  }
  if (m.boss && !m.mot && m.atkCd > 0 && m.atkCd < 0.3) { const k = 1-m.atkCd/0.3; pose.sx += 0.12*k; pose.sy -= 0.12*k; pose.warning = 0.3*k; }
  if (m.hit > 0) { const k = Math.max(0, 1 - easeOutBack(1-Math.min(1, m.hit/MOB_HIT_FLASH_SEC))); pose.sx += 0.15*k; pose.sy -= 0.15*k; if (!m.boss && !combatMotion.matches) { pose.oy -= 6*k; pose.rot -= 0.12*k; } }
  if (m.hp <= 0) { const k = Math.min(1, m.dead/(m.boss ? 0.6 : 0.25)); const size = k < 0.35 ? 1 + 0.25*k/0.35 : 1.25*(1-k)/0.65; pose.sx *= size; pose.sy *= size; pose.rot += 0.3*k; pose.flash = Math.max(pose.flash, 1-k); }
  if (m.mineRole === 'bat') pose.hover = 7 + Math.sin(battle.time * 4 + (m.bob || 0)) * 2;
  if (m.kind === 'king') {
    const split = battle.parts.find(part => part.typ === 'king-split' && part.boss === m);
    if (split && !split.reduced && split.t < KING_SPLIT_WINDUP) {
      const swell = Math.sin(Math.PI * split.t / KING_SPLIT_WINDUP);
      pose.sx *= 1 + 0.24 * swell;
      pose.sy *= 1 + 0.13 * swell;
    }
  }
  return pose;
}

function maybeWalkDust(dt) {
  if (battle.phase !== 'advance' && !battle.mobs.some(m => m.hp>0 && !m.arrived)) return;
  battle._dustT = (battle._dustT||0) + dt;
  if (battle._dustT < 0.16) return;
  battle._dustT = 0;
  const walkers = battle.phase==='advance' ? battle.party.filter(p=>p.down<=0)
    : battle.mobs.filter(m=>m.hp>0 && !m.arrived);
  for (const u of walkers) {
    addPart({ typ:'dust', x:u.x + (u.id? -6: 8), y:u.y, t:0, life:0.35, vx:(Math.random()-.3)*12, vy:-6 });
  }
}

function atkPeriodOf(id) { return (HEROES[id] && HEROES[id].period) || ATK_PERIOD[id] || 1; }
function atkRangeOf(id) { return (HEROES[id] && HEROES[id].range) || ATK_RANGE[id] || 360; }

function atkPeriod(p) {
  const st = playerStats();
  const base = atkPeriodOf(p.id);
  const jitter = 0.92 + Math.random() * 0.16;
  return Math.max(0.28, base * (1 - st.aspd) * jitter);
}
function mobsInRange(p) {
  const reach = atkRangeOf(p.id);
  return battle.mobs.filter(m => m.hp > 0 && m.x <= reach && m.x >= p.x + 24);
}
// GS-060 (#148): who an attack hits is a pure function in src/domain/targeting.js (pickFrom, densestCluster,
// nearestMobs, mobsAround, randomMobs). What is in range stays here, since it reads `battle`.
// #95 target picking: every multi-target attack stops at MAX_TARGETS.
function pickTarget(p) {
  return pickFrom(mobsInRange(p), (HEROES[p.id] && HEROES[p.id].target) || 'front');
}
// Archer basic attack: 1 enemy below 5 stars, more at the RANGED_BASIC_TARGETS thresholds.
function rangedBasicTargets(id) {
  const star = (S.owned[id] && S.owned[id].star) || 1;
  let n = 1;
  for (const k of Object.keys(RANGED_BASIC_TARGETS)) if (star >= Number(k)) n = Math.max(n, RANGED_BASIC_TARGETS[k]);
  return Math.min(MAX_TARGETS, n);
}

function launchAimed(typ, from, to, dmg, crit, life, extra) {
  addPart(Object.assign({
    typ, x0: from.x + 18, y0: from.y - 36, x1: to.x, y1: to.y - 18,
    t: 0, life: life || 0.32, dmg, crit, target: to, hitDone: false,
    owner: from.id,
  }, extra || {}));
}

function launchWave(typ, from, y, vx, life, shots) {
  // mobsInRange() targets up to atkRangeOf(); the wave must fly at least that far or back-row attacks whiff.
  life = Math.max(life, (atkRangeOf(from.id) - from.x - 22) / vx);
  addPart({
    typ, x: from.x + 22, y, vx, t: 0, life, shots: shots || [],
    owner: from.id, hitIds: {}, lastX: from.x + 22,
  });
}

function applyShot(shot) {
  if (shot.hitDone) return;
  const m = shot.target;
  if (m && m.hp > 0) hitMob(m, shot.dmg, shot.crit, shot.owner);
  shot.hitDone = true;
}

// #95: a wave hits only the enemies it was aimed at (wave.shots), once each, when it reaches them.
// Anything else on its way is left alone, so a basic attack is single-target and a skill stops at MAX_TARGETS.
function applyWaveHits(wave, prevX, curX) {
  for (const shot of wave.shots) {
    const m = shot.target;
    if (!m || m.hp <= 0 || wave.hitIds[m._id]) continue;
    const crossed = (prevX <= m.x && curX >= m.x - 8) || (curX > m.x - 20 && curX < m.x + 24);
    if (!crossed) continue;
    hitMob(m, shot.dmg, shot.crit, wave.owner);
    wave.hitIds[m._id] = true;
  }
}


function readyMobs() {
  return battle.mobs.filter(m => m.hp > 0 && m.x < 450);
}

function castSkill(hid, skillId = skillIdOf(hid)) {
  const caster = battle.party.find(p => p.id===hid && p.down<=0);
  if (!caster || caster.mot) return false;
  if (hid === 'roro' && !roroSkillLearned(S, skillId)) return false;
  if (!pickTarget(caster)) return false;
  if (skillDef(hid, skillId).heal && !healTarget()) return false;   // nobody hurt: hold the heal
  startAttackMotion(caster, 'skill', skillId);
  return true;
}

function tryPrimarySkill(p) {
  if (p.skillCd > 0 || p.mot || ((!S.auto || battle.dungeon?.manual) && !p.queued)) return;
  if (castSkill(p.id)) {
    p.skillCd = skillDef(p.id).cd;
    p.queued = false;
  } else {
    p.skillCd = 0.12;
  }
}

function tickRoroSkills(p, dt) {
  for (const id of RORO_EXTRA_SKILLS) {
    if (!roroSkillLearned(S, id)) continue;
    const remaining = Math.max(0, (p.roroSkillCd[id] || 0) - dt);
    p.roroSkillCd[id] = remaining;
    if (remaining === 0 && S.auto && !battle.dungeon?.manual && castSkill('roro', id)) {
      p.roroSkillCd[id] = skillDef('roro', id).cd;
    }
  }
}

function newRoroSkillsText(previous) {
  const learned = RORO_EXTRA_SKILLS.filter(id => !roroSkillLearned(previous, id) && roroSkillLearned(S, id));
  return learned.length ? '새 스킬 습득 · ' + learned.map(id => RORO_SKILLS[id].name).join(', ') : '';
}
// #95: who a skill hits. Single-target skills hit the main target; every multi-target skill stops at MAX_TARGETS.
function skillTargets(caster, def, main) {
  if (!def.aoe) return [main];
  const inR = mobsInRange(caster);
  if (def.pick === 'nearest') return nearestMobs(caster, inR, MAX_TARGETS);
  if (def.pick === 'random') return randomMobs(inR, MAX_TARGETS);      // archers: random, no repeats
  if (def.typ === 'mbolt') return mobsAround(main, inR, MAX_TARGETS, Math.max(70, def.splash || 0)); // mages: around the main target
  return nearestMobs(caster, inR, MAX_TARGETS);                        // Roro and warriors: the nearest
}
// #76: the standing, hurt ally with the lowest HP ratio.
function healTarget() {
  return battle.party.filter(p => p.down<=0 && p.hp < p.maxhp)
    .reduce((a, b) => !a || b.hp/b.maxhp < a.hp/a.maxhp ? b : a, null);
}
function fireSupport(caster, def) {
  sfx('skill');
  if (def.heal) {
    const t = healTarget();
    if (!t) return false;
    const n = Math.min(t.maxhp - t.hp, Math.round(t.maxhp * def.heal));
    t.hp += n;
    battle.floats.push({ x: t.x, y: t.y-30, n, heal: true, t: 0, vy: -28 });
    return true;
  }
  const b = battle.buff;
  const on = b && b.t > 0;
  battle.buff = { pct: on ? Math.max(b.pct, def.buff) : def.buff, t: Math.max(on ? b.t : 0, def.sec) };
  battle.floats.push({ x: caster.x, y: caster.y-40, text: '공격력 +'+Math.round(def.buff*100)+'%', t: 0, vy: -28 });
  return true;
}
function fireSkill(caster, skillId = skillIdOf(caster.id)) {
  const hid = caster.id;
  const def = skillDef(hid, skillId);
  if (def.heal || def.buff) {
    const cast = fireSupport(caster, def);
    if (cast) counterBossBarrier(hid, def);
    return cast;
  }
  if (def.defBuff) {
    sfx('skill');
    battle.defenseBuffUntil = battle.time + def.sec;
    battle.floats.push({ x:caster.x, y:caster.y-40, text:def.name, t:0, vy:-28 });
    counterBossBarrier(hid, def);
    if (!def.mul || !pickTarget(caster)) return true;   // #223: 샘의 가호 also strikes when an enemy is in reach
  }
  const main = pickTarget(caster);
  if (!main) return false;
  const st = heroCombatStats(hid);
  if (hid === 'roro' && skillId !== 'roro-sig' && !def.defBuff) {
    battle.floats.push({ x:caster.x, y:caster.y-40, text:def.name, t:0, vy:-28 });
  }
  sfx(def.effect === 'meteor' ? 'meteorCast' : 'skill');
  const targets = skillTargets(caster, def, main);
  counterBossBarrier(hid, def, targets);
  const shots = targets.map(m => {
    const crit = Math.random() < st.crit;
    return { target: m, dmg: dmgToMob(st.atk * def.mul, true, crit, hid), crit };
  });
  if (def.effect === 'meteor') {
    launchMeteor(main, shots, def);
    return true;
  }
  if (hid==='roro' && def.typ==='slashwave') {
    const ultimate = skillId === 'roro-ult';
    launchWave('slashwave', caster, caster.y, ultimate ? 340 : 280, 0.7, shots);
    addPart({ typ:'arc', x: caster.x+30, y: caster.y, t:0, life:ultimate ? 0.5 : 0.35 });
  } else if (hid==='tani' || def.typ==='shock') {
    const times = def.hits || 1;
    for (let i=0;i<times;i++) launchWave('shock', caster, caster.y, def.wave||300, 0.75+0.08*i, shots);
  } else if (def.typ==='mbolt') {
    const hits = def.hits || 1;
    for (let i=0;i<hits;i++) {
      for (const s of shots) {
        launchAimed('mbolt', caster, s.target, s.dmg, s.crit, 0.42 + i*0.08 + Math.random()*0.06);
      }
    }
  } else if (def.typ==='slashwave') {
    launchWave('slashwave', caster, caster.y - 8, 260, 0.55, shots);
  } else {
    // archers: every picked target takes at least one arrow; extra arrows from star rank go round again
    const hits = Math.max(def.hits || 1, shots.length);
    for (let i=0;i<hits;i++) {
      const s = shots[i % shots.length];
      launchAimed(def.typ||'arrow', caster, s.target, s.dmg, s.crit, 0.36 + i*0.08);
    }
  }
  return true;
}

const METEOR_WARNING = 0.25;
const METEOR_DROP = 0.58;
const METEOR_BLAST = 0.8;

function launchMeteor(main, shots, def) {
  addPart({
    typ:'meteor', t:0, life:METEOR_DROP, shots, hits:def.hits,
    x: main.arrived ? main.x : Math.min(main.x, main.homeX),
    groundT: main.groundT ?? 0.58, radius: Math.max(70, def.splash),
    reduced: combatMotion.matches,
  });
}

function impactMeteor(drop) {
  if (drop.hitDone) return;
  drop.hitDone = true;
  // The old volley rolled one damage value per target and reused it across the star-rank hits.
  // Resolve those hits together for one impact and one readable damage number per enemy.
  for (const shot of drop.shots) {
    if (shot.target.hp > 0 && battle.mobs.includes(shot.target)) {
      hitMob(shot.target, shot.dmg * drop.hits, shot.crit);
    }
  }
  shakeBattle(4, 0.2);
  sfx('meteorImpact');
  addPart({
    typ:'meteor-impact', t:0, life:METEOR_BLAST, x:drop.x, groundT:drop.groundT,
    radius:drop.radius, reduced:drop.reduced,
  });
}

function basicAttack(p) {
  if (p.mot) return false;
  if (!pickTarget(p)) return false;
  startAttackMotion(p, 'basic');
  return true;
}
// #95: warriors (and Roro) hit one enemy; archers hit 1-3 random enemies by star; mages hit up to
// MAX_TARGETS around their target for CASTER_BASIC_MUL of a single hit each.
function fireBasic(p) {
  const st = heroCombatStats(p.id);
  const m = pickTarget(p);
  if (!m) return false;
  p.target = m;
  const typ = (skillDef(p.id).typ) || 'arrow';
  const base = st.atk * (p.id==='tani'?0.85:1);
  const shotAt = (t, mul) => { const crit = Math.random() < st.crit; return { target: t, dmg: dmgToMob(base * mul, false, crit, p.id), crit }; };
  let shots;
  if (motionRoleOf(p.id) === 'melee') {
    const shot = shotAt(m, 1);
    hitMob(m, shot.dmg, shot.crit, p.id);
    addPart({ typ:'swing', x:m.x-14, y:m.y-30, t:0, life:0.22, col:elemColor(p.id)[0], angle:(Math.random()-.5)*0.7 });
  } else if (p.id==='roro' || typ==='slashwave') {
    shots = [shotAt(m, 1)];
    launchWave('slashwave', p, p.y - 8, 260, 0.55, shots);
  } else if (p.id==='tani' || typ==='shock') {
    shots = [shotAt(m, 1)];
    launchWave('shock', p, p.y, 280, 0.55, shots);
  } else if (p.id==='miri' || typ==='mbolt') {
    shots = mobsAround(m, mobsInRange(p), MAX_TARGETS, CASTER_BASIC_RADIUS).map(t => shotAt(t, CASTER_BASIC_MUL));
    shots.forEach((s, i) => launchAimed('mbolt', p, s.target, s.dmg, s.crit, 0.45 + i*0.04));
  } else {
    const n = rangedBasicTargets(p.id);
    shots = (n > 1 ? randomMobs(mobsInRange(p), n) : [m]).map(t => shotAt(t, 1));
    shots.forEach((s, i) => launchAimed(typ, p, s.target, s.dmg, s.crit, 0.38 + i*0.04));
  }
  return true;
}

function payStepClear() {
  missionAdd('step', 1);
  const r = stepClearReward(S.stage);
  S.gold += r.gold; S.stone += r.stone;
  return addExp(r.exp, { announce:false });
}
let levelUpTimer;
function addExp(n, { announce = true } = {}) {
  const previousLevel = S.level;
  Object.assign(S, levelAfterExp(S.level, S.exp, n));
  if (S.level === previousLevel) return '';
  const hero = battle.party.find(member => member.id === 'roro');
  if (hero) battle.floats.push({x: hero.x, y: hero.y - 85, text: `레벨 업! Lv.${S.level}`, t: 0, vy: -28});
  const avatar = document.getElementById('avatar-wrap');
  avatar.classList.remove('level-up');
  void avatar.offsetWidth;
  avatar.classList.add('level-up');
  clearTimeout(levelUpTimer);
  levelUpTimer = setTimeout(() => avatar.classList.remove('level-up'), 1600);
  sfx('levelUp');
  const learned = newRoroSkillsText({ level:previousLevel, job:S.job, branch:S.branch });
  if (learned && announce) toast(learned);
  return learned;
}

// GS-022: a boss beaten again on a stage already cleared (the last open stage's loop) pays no boss bonus.
function bossRepeat() { return bossRepeatAt(S.stage, S.step, S.clearedStage); }
function payBossClear() {
  const r = bossClearReward(S.stage, S.step, S.clearedStage);
  if (r) { S.gold += r.gold; S.stone += r.stone; S.star += r.star; }
}
function stageFirstClearReward(stage) {
  if (!S.clearedStage) S.clearedStage = {};
  // Documented first-clear reward (80 x stage gold, 5 star), plus the early-stage bonus (GS-024).
  const r = firstClearReward(stage, S.clearedStage);
  if (!r) return;
  S.clearedStage[stage] = true;
  S.gold += r.gold; S.stone += r.stone; S.star += r.star;
  return true; // #198: the clear result card lists it (it replaced the first-clear toast)
}

function markHighest() {
  if (S.stage > S.highest.stage) track('stage_reach', { stage: S.stage });
  S.highest = highestAfter(S.highest, S.stage, S.step);
}

function advanceStep() {
  const previousStage = S.stage;
  const previousScroll = battle.bgx;
  const before = { gold: S.gold, stone: S.stone, star: S.star }; // #198: everything this clear pays goes on the result card
  let firstClear = false;
  const learned = payStepClear();
  const isLastStageClear = S.step === stageStepCount(S.stage) && S.stage >= STAGE_OPEN;
  if (isLastStageClear) {
    // GS-022: the first clear opens nothing new; beating the boss again pays only the step reward.
    const msg = bossRepeat() ? '다음 지역 준비 중 · 다시 잡은 보스는 일반 보상만 줍니다' : '열린 스테이지를 모두 클리어했습니다! · 다음 지역은 준비 중입니다';
    toast(learned ? msg + ' · ' + learned : msg);
  } else if (learned) {
    toast(learned);
  }
  const wasBoss = isBossStep(S.stage, S.step);
  if (wasBoss) { payBossClear(); sfx('bossClear'); }
  if (S.step === stageStepCount(S.stage)) {
    S.pendingStage = false;
    S.farmBoss = false;
    firstClear = !!stageFirstClearReward(S.stage);
    if (S.stage < STAGE_OPEN) {
      const location = campaignLocation(S.stage);
      S.stage++; S.step = 1; S.wave = 1;
      if (campaignLocation(S.stage) !== location) {
        battle.bgx = 0;
        getArt(backgroundArtKey(S.stage));
      }
    } else {
      S.step = stageStepCount(S.stage) - 1; S.wave = 1; S.pendingStage = true;
    }
  } else if (S.step === stageStepCount(S.stage) - 1) {
    const arriving = !S.pendingStage;   // the farm loop clears this step again and again
    S.pendingStage = true;
    S.farmBoss = false;
    S.wave = 1;
    markHighest();
    save(false);
    // #221: name the lineup a shielded stage boss wants before the player taps the challenge button.
    const pattern = regionBossPattern(S.stage, stageStepCount(S.stage));
    if (arriving && pattern?.tip && !bossRepeatAt(S.stage, stageStepCount(S.stage), S.clearedStage)) toast(`다음 보스: ${pattern.name} · ${pattern.tip}`);
    beginAdvance(0.75);
    battle.stepStart = battle.time;
    battle.bossActive = false;
    return;
  } else {
    S.step++; S.wave = 1; S.farmBoss = false; S.pendingStage = false;
  }
  markHighest();
  save(wasBoss);
  const changedStage = previousStage !== S.stage;
  // #198: chapter bosses (20, 40) get the bigger clear; 40 is the open end, so it plays even without a stage change.
  const chapter = firstClear && isRegionBossStage(previousStage);
  beginAdvance(changedStage ? 0.25 : (battle.pace?.stepAdvance ?? STEP_ADVANCE_SEC));
  battle.stepStart = battle.time;
  if (changedStage || chapter) {
    battle.parts = battle.parts.filter(part => part.typ !== 'meteor-impact');
    startStageClear(previousStage, previousScroll, chapter,
      { gold: S.gold - before.gold, stone: S.stone - before.stone, star: S.star - before.star, firstClear });
  }
}

function failBoss() {
  sfx('bossFail');
  track('boss_fail', { stage: S.stage, step: S.step });
  const boss = battle.mobs.find(m => m.boss);
  const hint = boss && bossBarrierHint(boss);
  toast(hint ? '보스 실패 · ' + hint : S.step===stageMidBossStep(S.stage) ? '중간 보스에 실패했습니다' : '스테이지 보스에 실패했습니다');
  if (S.step === stageStepCount(S.stage)) {
    S.pendingStage = true;
    S.farmBoss = false;
    S.step = stageStepCount(S.stage) - 1;
  } else {
    S.farmBoss = true;
    S.pendingStage = false;
    S.step = stageMidBossStep(S.stage) - 1;
  }
  S.wave = 1;
  battle.bossActive = false;
  beginAdvance(0.5);
  save();
  renderUI();
}

function tryBoss() {
  if (!S.farmBoss || battle.dungeon) return;
  S.farmBoss = false;
  S.step = stageMidBossStep(S.stage);
  S.wave = 1;
  beginAdvance(0.35);
  battle.bossActive = false;
  renderUI();
}

function tryStage() {
  if (!S.pendingStage || battle.dungeon) return;
  S.pendingStage = false;
  S.farmBoss = false;
  S.step = stageStepCount(S.stage);
  S.wave = 1;
  if (S.stage === 20) {
    getArt(FOREST_KING_BACKDROP);
    getArt(FOREST_KING_GROUND);
  }
  beginAdvance(0.35);
  battle.bossActive = false;
  renderUI();
}

function wipeOrTimer() {
  if (battle.dungeon) { finishDungeon(false); return; }
  if (battle.bossActive) failBoss();
  else {
    // restart wave 1 of same step
    S.wave = 1;
    resetPartyCombat();
    beginAdvance(0.6);
    // #193: say so instead of silently rewinding the waves; a second wipe on the same step points at growth.
    const key = S.stage + '-' + S.step;
    battle.wipes = battle.wipeKey === key ? battle.wipes + 1 : 1;
    battle.wipeKey = key;
    if (battle.wipes >= 2 && !growthHintShown) showGrowthHint();
    else toast('파티가 쓰러졌습니다 · 이 단계를 처음부터 다시 시작합니다');
  }
}

function beginAdvance(sec) {
  if (battle.stageClear) finishStageClear();
  // #198: the next wave walking in does not cut the clear result card short; a dungeon still does.
  if (battle.dungeon || (!isStoryStage(S.stage) && !document.getElementById('mine-story').classList.contains('clear'))) clearMineStory();
  // A cast aimed at the departing wave cannot land on the next wave or a dungeon.
  battle.parts = battle.parts.filter(part => part.typ !== 'meteor' && part.typ !== 'king-split');
  if (isForestKingWave()) battle.bgx = 0;
  battle.phase = 'advance';
  battle.advanceT = sec;
  battle.mobs = [];
  battle.bossActive = battle.bossActive && false;
}

const STAGE_CLEAR_HOLD = 0.45;
const STAGE_CLEAR_DARK = 0.7;
const STAGE_CLEAR_END = 1.12;

function startStageClear(fromStage, fromScroll, chapter = false, result = null) {
  const overlay = document.getElementById('stage-clear');
  const label = document.getElementById('stage-clear-label');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  battle.stageClear = {fromStage, fromScroll, elapsed:0, reduced, overlay, label, result, cleared: fromStage};
  overlay.style.setProperty('--stage-dark', '.18');
  overlay.classList.toggle('chapter', chapter);
  setText(label, chapter ? 'CHAPTER CLEAR' : 'CLEAR');
  setAttr(label, 'aria-label', chapter ? '챕터 클리어' : '스테이지 클리어');
  label.hidden = false;
  overlay.hidden = false;
}

function finishStageClear() {
  const { result, cleared } = battle.stageClear;
  battle.stageClear.overlay.hidden = true;
  battle.stageClear = null;
  renderStageHeading();
  if (result) showClearResult(cleared, result);
  else showMineStory('stage', S.stage);
}

function tickStageClear(dt) {
  const fx = battle.stageClear;
  fx.elapsed += dt;
  if (fx.elapsed >= (fx.reduced ? STAGE_CLEAR_HOLD : STAGE_CLEAR_END)) {
    finishStageClear();
    return;
  }
  if (fx.reduced || fx.elapsed < STAGE_CLEAR_HOLD) return;
  if (fx.elapsed < STAGE_CLEAR_DARK) {
    const progress = (fx.elapsed - STAGE_CLEAR_HOLD) / (STAGE_CLEAR_DARK - STAGE_CLEAR_HOLD);
    fx.overlay.style.setProperty('--stage-dark', 0.18 + 0.82 * progress);
    return;
  }
  if (fx.fromStage !== null) {
    // Switch the location and HUD while the field is fully covered.
    fx.fromStage = null;
    fx.label.hidden = true;
    fx.overlay.style.setProperty('--stage-dark', '1');
    renderStageHeading();
    return;
  }
  fx.overlay.style.setProperty('--stage-dark', 1 - (fx.elapsed - STAGE_CLEAR_DARK) / (STAGE_CLEAR_END - STAGE_CLEAR_DARK));
}

function updateBattle(dt) {
  if (battle.stageClear) {
    tickStageClear(dt);
    return;
  }
  battle.time += dt;
  if (battle.shake) battle.shake.t += dt;
  maybeWalkDust(dt);

  if (battle.phase === 'advance') {
    battle.bgx += 120 * dt;
    battle.advanceT -= dt;
    if (battle.advanceT <= 0) spawnWave();
  } else {
    // monsters walk in from the right to the engagement line
    // Back-row homes (up to ~384) lie past melee reach (350-365); a monster no living hero can reach keeps walking,
    // or a short-range party (Roro alone) waits forever on the last back-row monster.
    const reach = Math.max(0, ...battle.party.filter(p => p.down <= 0).map(p => atkRangeOf(p.id)));
    for (const m of battle.mobs) {
      if (m.hp<=0) continue;
      if (!m._id) m._id = _mobSeq++;
      const stop = reach ? Math.min(m.homeX, reach - 4) : m.homeX;
      if (m.arrived && m.x > stop) m.arrived = false;
      if (!m.arrived) {
        m.x -= (m.speed || MOB_WALK_SPEED) * dt;
        if (m.x <= stop) { m.x = stop; m.arrived = true; }
      }
    }
    // skills / attacks from fixed slots, staggered cadence
    for (const p of battle.party) {
      if (p.reviveT > 0) p.reviveT = Math.max(0, p.reviveT-dt);
      if (p.recoil > 0) p.recoil = Math.max(0, p.recoil - dt);
      if (p.down > 0) {
        p.down -= dt;
        if (p.down <= 0) { p.hp = p.maxhp * 0.3; p.reviveT = 0.3; }
        p.target = null;
        continue;
      }
      tickHeroMotion(p, dt);
      p.target = pickTarget(p);
      p.atkCd -= dt;
      p.skillCd -= dt;
      if (p.id === 'roro') {
        tickRoroSkills(p, dt);
        tryPrimarySkill(p);
      }
      if (p.atkCd <= 0 && !p.mot) {
        if (p.target && basicAttack(p)) p.atkCd = atkPeriod(p);
        else p.atkCd = 0.12;
      }
      if (p.id !== 'roro') tryPrimarySkill(p);
    }
    // mob attacks only after they stop at the line
    const aliveP = battle.party.filter(p=>p.down<=0);
    for (const m of battle.mobs) {
      if (m.freeze > 0 && !combatMotion.matches) m.freeze = Math.max(0, m.freeze-dt);
      else { if (m.hit > 0) m.hit = Math.max(0, m.hit-dt); if (m.kb > 0) m.kb = Math.max(0, m.kb-80*dt); }
      if (m.hp<=0) { if (m.dead>=0) m.dead += dt; continue; }
      if (m.mot) {
        m.mot.t += dt;
        if (!m.mot.fired && m.mot.t >= 0.22) {
          m.mot.fired = true;
          const tgt = m.mot.tgt && m.mot.tgt.down<=0 ? m.mot.tgt : (aliveP[0]||null);
          if (tgt) {
            const bonus = battle.time < battle.defenseBuffUntil ? RORO_SKILLS['job-guard'].defBuff : 0;
            const defense = playerStats().def * (1 + bonus);
            const dmg = Math.max(1, Math.floor(m.mot.rawD * (100 / (100 + defense))));
            tgt.hp -= dmg;
            sfx('hurt');
            punchRecoil(tgt);
            addFloat(tgt.x, tgt.y-30, dmg, false, tgt, true);
            hitSpark(tgt.x, tgt.y-30, false);
            shakeBattle(2, 0.12);
            if (tgt.hp<=0) { tgt.hp=0; tgt.down=HERO_DOWN_SEC; }
          }
        }
        if (m.mot.t >= 0.42) { m.mot = null; m.atkCd = m.boss ? 1.6 : m.mineRole === 'goblin' ? MINE_GOBLIN_ATTACK_SEC : 2.1; }
        continue;
      }
      if (!m.arrived) continue;
      m.atkCd -= dt;
      if (m.atkCd<=0 && aliveP.length) {
        const guards = aliveP.filter(p => HEROES[p.id] && HEROES[p.id].role==='방어');   // #76 taunt
        const pool = guards.length && Math.random() < TAUNT_CHANCE ? guards : aliveP;
        const tgt = pool[Math.floor(Math.random()*pool.length)];
        const kind = m.boss ? (isRegionBossStage(S.stage) && S.step===stageStepCount(S.stage) ? 'king' : (S.step===stageStepCount(S.stage) ? 'stage' : 'mini')) : 'normal';
        const rawD = m.atk != null ? m.atk : mobAtkValue(!!m.elite, !!m.boss, kind, S.stage, S.step);
        m.mot = { kind:'atk', t:0, fired:false, tgt, rawD };
      }
    }
    if (battle.bossActive) {
      const boss = battle.mobs.find(mm => mm.boss);
      if (boss && boss.arrived) battle.bossTicking = true;
      if (battle.bossTicking) {
        battle.bossTimer -= dt;
        if (battle.bossTimer <= 0) { battle.bossTimer = 0; wipeOrTimer(); return; }
      }
    }
    if (battle.party.every(p=>p.down>0)) { wipeOrTimer(); return; }

    // wave clear
    const pace = battle.pace || WAVE_PACE[WAVE_PACE.length - 1];
    const lastWave = battle.dungeon || S.wave + (battle.merged ? 2 : 1) > 3;
    if (battle.mobs.length && battle.mobs.every(m => m.hp<=0 && m.dead>pace.linger)
      && (!lastWave || battle.dungeon || battle.time - battle.stepStart >= STEP_MIN_SEC)) {
      if (battle.dungeon) { finishDungeon(true); return; }
      if (!lastWave) {
        S.wave += battle.merged ? 2 : 1;
        battle.bossActive = false;
        beginAdvance(pace.advance);
      } else {
        advanceStep();
        resetPartyCombat(true);
      }
    }
  }

  // particles / floats / loot
  if (battle.buff) battle.buff.t -= dt;
  for (const f of battle.floats) { f.t += dt; f.y += f.vy * dt; f.vy += 40*dt; }
  battle.floats = battle.floats.filter(f => f.t < (f.crit ? 1 : 0.9));
  // Effects spawned by an impact start on the next frame at t = 0.
  const partCount = battle.parts.length;
  for (let i = 0; i < partCount; i++) {
    const pr = battle.parts[i];
    const prevX = (pr.typ==='slashwave' || pr.typ==='shock') ? pr.x + pr.vx * pr.t : 0;
    const previousTime = pr.t;
    pr.t += dt;
    if (pr.typ==='slashwave' || pr.typ==='shock') {
      const curX = pr.x + pr.vx * pr.t;
      applyWaveHits(pr, prevX, curX);
      pr.lastX = curX;
    } else if (pr.typ === 'meteor' && pr.t >= pr.life) {
      impactMeteor(pr);
    } else if (pr.typ === 'king-split' && previousTime < KING_SPLIT_WINDUP && pr.t >= KING_SPLIT_WINDUP) {
      sfx('kingSplit');
    } else if (pr.typ==='mbolt' || pr.typ==='arrow') {
      if (!pr.hitDone) {
        if (!pr.target || pr.target.hp <= 0) {
          const owner = battle.party.find(pp => pp.id === pr.owner);
          const nxt = owner ? pickTarget(owner) : null;
          if (nxt) {
            const k0 = Math.min(0.95, pr.t / (pr.life || 1));
            const cx = pr.x0 + (pr.x1 - pr.x0) * k0;
            const cy = pr.y0 + (pr.y1 - pr.y0) * k0;
            pr.x0 = cx; pr.y0 = cy;
            pr.x1 = nxt.x; pr.y1 = nxt.y;
            pr.target = nxt;
            pr.t = 0;
            pr.life = Math.max(0.16, (pr.life || 0.3) * (1 - k0));
          } else {
            pr.hitDone = true;
          }
        } else {
          pr.x1 = pr.target.x; pr.y1 = pr.target.y;
        }
      }
      if (!pr.hitDone && pr.t >= pr.life) applyShot(pr);
    }
  }
  battle.parts = battle.parts.filter(pr => pr.t < pr.life);
  const lootTo = battle.loots.length ? lootTargets() : null;
  for (const l of battle.loots) {
    l.t += dt;
    const { x: tx, y: ty } = lootTo[l.typ==='gear' ? 'gear' : l.typ==='gold' ? 'gold' : 'stone'];
    const k = Math.min(1, Math.max(0, (l.t - l.delay - l.hold) / 0.7));
    const e = k*k;
    l.cx = l.x + (tx - l.x) * e;
    l.cy = l.y + (ty - l.y) * e - Math.sin(k*Math.PI)*40;
    if (k>=1) l.done = true;
  }
  if (battle.loots.some(l=>l.done)) {
    battle.loots = battle.loots.filter(l=>!l.done);
    renderCurrencies();
  }
}

// Where flying loot lands, in field coordinates. Read layout once per frame (3 rects),
// not twice per loot: each getBoundingClientRect() forces a synchronous style/layout pass.
function lootTargets() {
  const fw = (document.getElementById('battle-scene') || document.getElementById('field-wrap')).getBoundingClientRect();
  const { yOff } = world();
  const k = 430 / fw.width;
  const at = id => {
    const r = document.getElementById(id).getBoundingClientRect();
    return { x: (r.left + r.width/2 - fw.left) * k, y: (r.top + r.height/2 - fw.top) * k - yOff };
  };
  return { gold: at('cur-gold'), stone: at('cur-stone'), gear: at('nav-enhance-btn') };
}

