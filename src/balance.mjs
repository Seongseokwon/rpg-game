// Balance estimator for the design §13 growth scenarios. Node only; the game never loads this file.
//
//   npm run balance            print the table (estimate next to the design doc's numbers)
//   npm run balance -- --json  print the rows as JSON
//   npm run balance -- --write rewrite tests/balance.snapshot.json after an intended balance change
//
// Model (deliberately simple, so a change in any rule shows up as a change here):
// - Level: EXP from first-time campaign step clears only (no offline, no farming) on arrival at the stage.
// - Party damage per second against one target = sum over heroes of
//   atk / period x crit factor x attack-speed factor. Basic attacks only for the §13 columns.
// - #96 reports Roro's skills separately, with first and second jobs taken immediately after clearing
//   stages 10 and 20. DPS is per enemy in range, with skills on cooldown at rank 1 and no animation delays.
//   Fountain's Blessing estimates the average incoming damage reduction across its active and inactive time.
// - Normal wave (#95): basic attacks hit only their own targets. A warrior (and Roro) hits 1 enemy, an archer
//   1-3 by star (RANGED_BASIC_TARGETS), a mage up to MAX_TARGETS for CASTER_BASIC_MUL each. With k enemies of
//   equal HP in the wave: seconds = k x one enemy's HP / sum of (hero DPS x min(targets, k) x share).
//   k is the average wave size at the sampled step (WAVE_COUNTS, rolls averaged). GS-030: the wave column uses
//   each wave's expected HP (monster mix or forest lineup, elites) instead of k slimes.
//   GS-030: the wave column also counts skills (every skill cast on cooldown at level 1, each multi-target
//   skill on up to MAX_TARGETS, support attack buffs averaged over their cooldown) and the transition the
//   player waits through (corpse fade, party walk, next wave walking in: game-data.js wave pacing), so it
//   is the whole wave as played. Wind-up, hit-stop, overkill and enemies dying unevenly are ignored.
// - Mine waves include golem armor and average bat/golem walk speeds. The rock king estimate includes its
//   opening armor; hit rounding and one-hit threshold overshoot are ignored.
// - Boss: effective boss HP / basic party DPS for the §13 column. The pattern column uses skills on
//   cooldown, one target, and the same shields and counters as the game. It omits deaths and travel.
// - Survival (#59 A-4): hits Roro takes before falling = Roro's HP / one hit after defense, with the
//   game's own damage rule (max(1, floor(atk * 100 / (100 + def)))). Roro is the party's lowest HP in
//   these scenarios (companions get her gear HP times stars, and nobody trains HP). Measured twice:
//   as §13 builds the scenario (weapon only) and with all six slots at the weapon's level ("even").
//   This only measures; no rule depends on it.
// The owner's original sim is not in the repo, so absolute seconds will not equal §13's column;
// the snapshot test pins this model's output so any rule change is visible in review.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as R from './rules.js';
import * as D from './game-data.js';

// Three rarity-2 companions (grade x1.00) with different elements, none Light like Roro: no synergy.
// The first gets the highest star count; §13 does not name companions.
export const COMPANIONS = ['hwasan', 'seori', 'gureum'];

// design §13: stage, weapon level, attack training, companion stars, and the doc's own numbers.
export const SCENARIOS = [
  { stage: 1,  weapon: 0,  atkTrain: 0,   stars: [],        doc: { power: 750,   gearPct: 100, waveSec: 5.6, bossSec: null } },
  { stage: 10, weapon: 6,  atkTrain: 20,  stars: [2, 1],    doc: { power: 5700,  gearPct: 84,  waveSec: 2.1, bossSec: 5.3 } },
  { stage: 20, weapon: 12, atkTrain: 45,  stars: [3, 2, 2], doc: { power: 14500, gearPct: 82,  waveSec: 3.3, bossSec: 17.5 } },
  { stage: 21, weapon: 12, atkTrain: 45,  stars: [3, 2, 2], doc: { power: 14500, gearPct: 82,  waveSec: 2.7, bossSec: null } },
  { stage: 30, weapon: 16, atkTrain: 65,  stars: [5, 4, 4], doc: { power: 26200, gearPct: 83,  waveSec: 3.1, bossSec: 7.8 } },
  { stage: 40, weapon: 18, atkTrain: 80,  stars: [6, 5, 5], doc: { power: 34800, gearPct: 84,  waveSec: 5.2, bossSec: 27.7 } },
  { stage: 41, weapon: 18, atkTrain: 80,  stars: [6, 5, 5], doc: { power: 34800, gearPct: 84,  waveSec: 4.3, bossSec: null } },
  { stage: 50, weapon: 22, atkTrain: 100, stars: [8, 7, 7], doc: { power: 61200, gearPct: 86,  waveSec: 4.5, bossSec: 11.2 } },
  { stage: 60, weapon: 24, atkTrain: 120, stars: [9, 8, 8], doc: { power: 80000, gearPct: 87,  waveSec: 6.5, bossSec: 34.7 } },
];

// §13's representative step: 1 on stage 1 and the barrier stages, 10 on mid-boss stages, 20 on region ends.
export function sampleStep(stage) {
  if (stage === 1 || stage === 21 || stage === 41) return 1;
  return R.isRegionBossStage(stage) ? R.stageStepCount(stage) : R.stageMidBossStep(stage);
}
// Which boss §13 times on that stage (none on stage 1 and barrier stages).
export function sampleBossStep(stage) {
  if (stage === 1 || stage === 21 || stage === 41) return null;
  return R.isRegionBossStage(stage) ? R.stageStepCount(stage) : R.stageMidBossStep(stage);
}

export function levelAtStage(stage) {
  let exp = 0;
  for (let s = 1; s < stage; s++) exp += R.stageStepCount(s) * R.stepClearExp(s);
  let level = 1;
  while (exp >= R.expToNext(level)) { exp -= R.expToNext(level); level++; }
  return level;
}

export function scenarioState(sc) {
  const party = ['roro', ...COMPANIONS.slice(0, sc.stars.length)];
  const owned = { roro: { star: 1 } };
  sc.stars.forEach((star, i) => { owned[COMPANIONS[i]] = { star, shards: 0 }; });
  return {
    level: levelAtStage(sc.stage), job: 0, branch: null, skins: {}, party, owned,
    train: { atk: sc.atkTrain, hp: 0, crit: 0, cdmg: 0, aspd: 0 },
    gear: Object.fromEntries(R.SLOTS.map(k => [k, { lv: k === 'weapon' ? sc.weapon : 0, broken: false, pity: 0, extra: 0 }])),
  };
}

// The §13 scenario with every gear slot raised to the weapon's level.
export function evenGearState(sc) {
  const s = scenarioState(sc);
  for (const k of R.SLOTS) s.gear[k].lv = sc.weapon;
  return s;
}

// Hits Roro survives from one attack of the given raw strength (same rule as the game's monster hit).
export function hitsToSurvive(s, rawAtk) {
  const c = R.heroCombatStatsOf(s, 'roro');
  return c.hp / Math.max(1, Math.floor(rawAtk * (100 / (100 + c.def))));
}

export function partyDps(s) {
  let dps = 0;
  for (const id of s.party) {
    const c = R.heroCombatStatsOf(s, id);
    dps += c.atk / (R.HEROES[id].period || 1) * (1 + c.crit * (c.cdmg - 1)) / Math.max(0.3, 1 - c.aspd);
  }
  return dps;
}

// #95: enemies one basic attack hits (capped by the wave size k) and the damage share each takes.
export function basicReach(s, id, k) {
  const mot = R.HEROES[id].motion;
  if (mot === 'caster') return Math.min(D.MAX_TARGETS, k) * D.CASTER_BASIC_MUL;
  if (mot === 'ranged') {
    const star = (s.owned[id] && s.owned[id].star) || 1;
    let n = 1;
    for (const [at, cnt] of Object.entries(D.RANGED_BASIC_TARGETS)) if (star >= Number(at)) n = Math.max(n, cnt);
    return Math.min(D.MAX_TARGETS, n, k);
  }
  return 1;
}
// Average enemies per normal wave at a step (boss waves, count 0, are left out).
function waveSizeAt(stage, step, wave) {
  let row = D.WAVE_COUNTS.find(r => R.canonicalStep(stage, step) <= r.maxStep);
  if (wave === 3 && !R.isBossStep(stage, step) && row.base[2] === 0) row = D.WAVE_COUNTS[D.WAVE_COUNTS.indexOf(row) - 1];
  const roll = row.roll && row.roll[wave];
  return roll ? (roll[0] + roll[1]) / 2 : row.base[wave - 1];
}
export function waveSize(step, stage = 40) {
  const sizes = [1, 2, 3].map(wave => waveSizeAt(stage, step, wave)).filter(n => n > 0);
  return sizes.reduce((a, b) => a + b, 0) / sizes.length;
}
// Party damage per second against a wave of k equal enemies, all of them counted (basic attacks only).
export function partyWaveDps(s, k) {
  let dps = 0;
  for (const id of s.party) {
    const c = R.heroCombatStatsOf(s, id);
    dps += c.atk / (R.HEROES[id].period || 1) * (1 + c.crit * (c.cdmg - 1)) / Math.max(0.3, 1 - c.aspd) * basicReach(s, id, k);
  }
  return dps;
}

// GS-030: the skills each hero casts in a normal wave, built by the game's own rules (game-data.js).
export function heroSkillsOf(s, id) {
  if (id === 'roro') {
    return Object.keys(D.RORO_SKILLS).filter(sid => D.roroSkillLearned(s, sid))
      .map(sid => ({ cd: R.HEROES.roro.cd, ...D.RORO_SKILLS[sid], aoe: true }));
  }
  const h = R.HEROES[id];
  return [D.heroSkillDef(id, h, h.motion, D.skillRankOfStar(s.owned[id] && s.owned[id].star))];
}
// Shares of one skill hit a cast deals across a wave of k enemies (the game's fireSkill).
export function skillUnits(def, k) {
  const n = def.aoe ? Math.min(D.MAX_TARGETS, k) : 1;
  if (def.typ === 'arrow') return Math.max(def.hits || 1, n);
  if (def.typ === 'mbolt' || def.typ === 'shock') return n * (def.hits || 1);
  return n;
}
// Skill damage per second against a wave of k equal enemies, at skill level 1 and every skill on cooldown.
export function partySkillDps(s, k) {
  let dps = 0;
  for (const id of s.party) {
    const c = R.heroCombatStatsOf(s, id);
    for (const def of heroSkillsOf(s, id)) {
      if (!def.mul) continue;
      dps += c.atk * def.mul * (1.35 + c.sk) * (1 + c.crit * (c.cdmg - 1)) * skillUnits(def, k) / D.skillCooldownOf(s, def.cd);
    }
  }
  return dps;
}
// Average party attack buff from support skills (they do not stack: the best one counts).
export function supportBuffOf(s) {
  let best = 0;
  for (const id of s.party) for (const def of heroSkillsOf(s, id)) {
    if (def.buff) best = Math.max(best, def.buff * Math.min(1, def.sec / D.skillCooldownOf(s, def.cd)));
  }
  return best;
}

export function campaignBossFightSec(s, stage, step) {
  const hp = R.bossHpAt(stage, step);
  const pattern = R.regionBossPattern(stage, step);
  if (!pattern) return hp / partyDps(s);

  const dps = (partyWaveDps(s, 1) + partySkillDps(s, 1)) * (1 + supportBuffOf(s));
  const firstThreshold = pattern.thresholds[0];
  let seconds = hp * (1 - firstThreshold) / dps;
  if (stage === 40) seconds += hp * (1 - D.MINE_KING_ARMOR_HP) * (1 / D.MINE_KING_DAMAGE_MUL - 1) / dps;

  // Estimate each counter halfway through its cooldown. A two-part shield stays up until both
  // actions arrive, or until the party damages through the phase.
  const waits = Object.fromEntries(pattern.actions.map(action => [action, Infinity]));
  for (const id of s.party) for (const skill of heroSkillsOf(s, id)) {
    const action = R.regionBossSkillAction(pattern, s, id, skill);
    if (action) waits[action] = Math.min(waits[action], D.skillCooldownOf(s, skill.cd) / 2);
  }
  const counterSec = Math.min(pattern.seconds, (pattern.any ? Math.min : Math.max)(...Object.values(waits)));
  for (const [i, threshold] of pattern.thresholds.entries()) {
    const next = pattern.thresholds[i + 1] ?? 0;
    const phaseHp = hp * (threshold - next);
    const shieldSec = Math.min(counterSec, phaseHp / (dps * pattern.damageMul));
    seconds += shieldSec + Math.max(0, phaseHp - shieldSec * dps * pattern.damageMul) / dps;
  }
  return seconds;
}
// Seconds between two waves with nothing to hit: the last corpse fades, the party walks on, the next wave
// walks in to Roro's reach.
// #220: `pace` is the WAVE_PACE row the party's power earns (the base row by default).
export function waveTransitionSec(stage = 1, pace = D.WAVE_PACE.at(-1)) {
  const distance = Math.max(0, pace.startX + D.MOB_START_JITTER / 2 - (R.HEROES.roro.range - 4));
  let walk = distance / D.MOB_WALK_SPEED;
  if (stage >= 21 && stage <= 40) {
    const mix = D.MOB_MIX.find(row => stage <= row.maxStage).mix;
    const goblin = mix.mushroom || 0, golem = mix.wolf || 0;
    const bat = 1 - goblin - golem;
    walk *= bat / D.MINE_BAT_SPEED_MUL + goblin + golem / D.MINE_GOLEM_SPEED_MUL;
  }
  return pace.linger + pace.advance + walk;
}
// #220: one normal campaign step as played, from one step clear to the next: the step walk, three waves (or a
// merged 1+2 wave and wave 3) with their transitions, never under STEP_MIN_SEC. `killSec` is one wave's kill time.
export function normalStepSec(killSec, stage, pace = D.WAVE_PACE.at(-1)) {
  const t = waveTransitionSec(stage, pace);
  const waves = pace.merge ? (2 * killSec + t) + (killSec + t) : 3 * (killSec + t);
  return Math.max(D.STEP_MIN_SEC, pace.stepAdvance + waves);
}
export const paceOf = (s, stage) => D.wavePaceOf(R.powerV1(s) / D.recommendedPower(stage));
// #221 table: forest stage bosses with shields, on the design build at that stage (interpolated between the §13
// rows), with the party §13 uses and with one companion swapped for one that breaks the shield.
const lerp = (a, b, t) => Math.round(a + (b - a) * t);
export function designScenario(stage) {
  const i = SCENARIOS.findIndex(sc => sc.stage >= stage), hi = SCENARIOS[i], lo = SCENARIOS[Math.max(0, i - 1)];
  const t = hi.stage === lo.stage ? 1 : (stage - lo.stage) / (hi.stage - lo.stage);
  const stars = hi.stars.map((x, k) => lerp(lo.stars[k] ?? 1, x, t));   // companions join by stage 3
  return { stage, weapon: lerp(lo.weapon, hi.weapon, t), atkTrain: lerp(lo.atkTrain, hi.atkTrain, t), stars };
}
const SHIELD_BREAKER = { element: ['hwasan', 'miri'], guard: ['hwasan', 'byeorak'] };   // first companions of a matching party
export function stageBossPatternRows() {
  return Object.keys(R.STAGE_BOSS_PATTERNS).map(Number).map(stage => {
    const step = R.stageStepCount(stage), pattern = R.regionBossPattern(stage, step), limit = R.bossTimeLimit(stage, step);
    const s = scenarioState(designScenario(stage));
    const plain = R.bossHpAt(stage, step) / ((partyWaveDps(s, 1) + partySkillDps(s, 1)) * (1 + supportBuffOf(s)));
    const matched = structuredClone(s), pick = SHIELD_BREAKER[pattern.actions[0]];
    pick.forEach((id, k) => { const old = matched.party[k + 1]; matched.party[k + 1] = id; matched.owned[id] = matched.owned[old] || { star: 1, shards: 0 }; });
    return { stage, limit, plain: round(plain / limit), unmatched: round(campaignBossFightSec(s, stage, step) / limit), matched: round(campaignBossFightSec(matched, stage, step) / limit) };
  });
}
// #220 table: the stage-10 step at a few power ratios, kill time scaled down by the ratio, base pace vs earned pace.
export const PACE_RATIOS = [1, 1.5, 2, 3, 4, 6];
export function paceRows(stage = 10) {
  const sc = SCENARIOS.find(x => x.stage === stage), s = scenarioState(sc), kill = waveKillSec(s, stage, sampleStep(stage));
  const base = normalStepSec(kill, stage);
  return PACE_RATIOS.map(ratio => {
    const before = normalStepSec(kill / ratio, stage), after = normalStepSec(kill / ratio, stage, D.wavePaceOf(ratio));
    return { ratio, before: round(before), after: round(after), speedBefore: round(base / before), speedAfter: round(base / after) };
  });
}
// GS-030: one normal wave as the player waits for it: kill time with basic attacks, skills and support buffs,
// plus the transition.
// Expected effective HP of one enemy in normal wave `wave` (1-3) of a step, the way spawnWave picks it: the early forest
// lineup or the stage's monster mix (pickType: whatever the mix leaves over is a slime), and elites from the
// wave's elite chance and the mix's eliteMix (none through ELITE_FREE_STAGE).
export function expectedMobHp(stage, step, wave) {
  const lineup = D.EARLY_FOREST_STAGES[stage]?.waves[wave - 1];
  let types;
  if (lineup) types = lineup.map(t => [t, 1 / lineup.length]);
  else {
    const mix = D.MOB_MIX.find(r => stage <= r.maxStage).mix;
    types = Object.entries(mix).filter(([t]) => t !== 'eliteMix');
    const left = 1 - types.reduce((a, [, p]) => a + p, 0);
    if (left > 1e-9) types.push(['slime', left]);
  }
  const elP = D.ELITE_CHANCE.find(r => R.canonicalStep(stage, step) <= r.maxStep).waves[wave - 1];
  const mix = D.MOB_MIX.find(r => stage <= r.maxStage).mix;
  const e = stage <= D.ELITE_FREE_STAGE ? 0 : 1 - (1 - elP) * (1 - (mix.eliteMix || 0));
  return types.reduce((a, [t, p]) => {
    const armor = stage >= 21 && stage <= 40 && t === 'wolf' ? D.MINE_GOLEM_DAMAGE_MUL : 1;
    return a + p * ((1 - e) * R.mobHp(t, false, 'normal', stage, step) + e * R.mobHp(t, true, 'normal', stage, step)) / armor;
  }, 0);
}
// Average HP of one normal wave at a step (boss waves left out), and its average size.
export function expectedWave(stage, step) {
  let hp = 0, n = 0, waves = 0;
  [1, 2, 3].forEach(wave => {
    const size = waveSizeAt(stage, step, wave);
    if (!size) return;
    hp += size * expectedMobHp(stage, step, wave); n += size; waves++;
  });
  return { hp: hp / waves, size: n / waves };
}
export function waveKillSec(s, stage, step) {
  const { hp, size } = expectedWave(stage, step);
  return hp / ((partyWaveDps(s, size) + partySkillDps(s, size)) * (1 + supportBuffOf(s)));
}

const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d;

function roroSkillImpact(s, stage) {
  const job = stage > 20 ? 2 : stage > 10 ? 1 : 0;
  const skillDps = (id, branch = null) => {
    const state = { ...s, job, branch };
    if (!D.roroSkillLearned(state, id)) return 0;
    const skill = D.RORO_SKILLS[id];
    const c = R.heroCombatStatsOf(state, 'roro');
    return c.atk * skill.mul * (1.35 + c.sk) * (1 + c.crit * (c.cdmg - 1))
      / D.skillCooldownOf(state, skill.cd ?? R.HEROES.roro.cd);
  };
  const guard = { ...s, job, branch:'guard' };
  const blessing = D.RORO_SKILLS['job-guard'];
  const def = R.playerStatsOf(guard).def;
  const guardReduction = D.roroSkillLearned(guard, 'job-guard')
    ? (1 - (100 + def) / (100 + def * (1 + blessing.defBuff))) * blessing.sec / D.skillCooldownOf(guard, blessing.cd)
    : 0;
  return {
    signatureDps: round(skillDps('roro-sig'), 1),
    bladeDanceDps: round(skillDps('job-light', 'light'), 1),
    elementalChainDps: round(skillDps('job-elem', 'elem'), 1),
    ultimateDps: round(skillDps('roro-ult'), 1),
    guardDps: round(skillDps('job-guard', 'guard'), 1),
    guardReductionPct: round(guardReduction * 100, 1),
  };
}

export function estimate(sc) {
  const s = scenarioState(sc);
  const stats = R.playerStatsOf(s);
  const step = sampleStep(sc.stage), bossStep = sampleBossStep(sc.stage);
  const dps = partyDps(s);
  const mobHp = R.mobHp('slime', false, 'normal', sc.stage, step);
  const bossHp = bossStep ? R.bossHpAt(sc.stage, bossStep) : null;
  const mobAtk = R.mobAtkValue(false, false, 'normal', sc.stage, step);
  const boss = bossStep ? R.bossKindAt(sc.stage, bossStep) : null;
  const bossAtk = bossStep ? R.mobAtkValue(false, true, boss, sc.stage, bossStep) : null;
  const bossArmor = sc.stage === 40 && boss === 'king'
    ? 1 + (1 - D.MINE_KING_ARMOR_HP) * (1 / D.MINE_KING_DAMAGE_MUL - 1) : 1;
  const even = evenGearState(sc);
  return {
    stage: sc.stage, step, level: s.level,
    power: R.powerV1(s),
    gearPct: round(100 * stats.gearAtk / stats.atk, 1),
    mobHp, mobAtk: Math.round(mobAtk),
    dps: round(dps, 1),
    waveSize: round(waveSize(step), 1),
    waveSec: round(waveKillSec(s, sc.stage, step) + waveTransitionSec(sc.stage)),
    boss,
    bossHp,
    bossSec: bossHp ? round(bossHp * bossArmor / dps) : null,
    bossLimit: bossStep ? R.bossTimeLimit(sc.stage, bossStep) : null,
    bossRatio: bossHp ? round(bossHp * bossArmor / dps / R.bossTimeLimit(sc.stage, bossStep)) : null,
    ...(boss === 'king' ? { bossPatternSec: round(campaignBossFightSec(s, sc.stage, bossStep)) } : {}),
    hits: round(hitsToSurvive(s, mobAtk), 1),
    hitsEven: round(hitsToSurvive(even, mobAtk), 1),
    bossHitsEven: bossStep ? round(hitsToSurvive(even, bossAtk), 1) : null,
    roroSkills: roroSkillImpact(s, sc.stage),
  };
}

export const balanceRows = () => SCENARIOS.map(estimate);

export const SNAPSHOT = new URL('../tests/balance.snapshot.json', import.meta.url);

function printTable(rows) {
  const n = x => (x == null ? '—' : x.toLocaleString('en-US'));
  const out = ['| 스테이지 | 레벨 | 일반 체력 / 공격 | 전투력 (기획서) | 로로 장비 비율 (기획서) | 웨이브 초 (기획서) | 보스 | 보스 초 (기획서) | 패턴 포함 초 | 제한 초 | 처치÷제한 | 버티는 타수: 무기만 / 고르게 / 보스 |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: | ---: | ---: | ---: |'];
  rows.forEach((r, i) => {
    const d = SCENARIOS[i].doc;
    out.push(`| ${r.stage}-${r.step} | ${r.level} | ${n(r.mobHp)} / ${n(r.mobAtk)} | ${n(r.power)} (${n(d.power)}) | ${r.gearPct}% (${d.gearPct}%) | ${r.waveSec} (${d.waveSec}) | ${r.boss || '—'} | ${n(r.bossSec)} (${n(d.bossSec)}) | ${n(r.bossPatternSec)} | ${n(r.bossLimit)} | ${n(r.bossRatio)} | ${r.hits} / ${r.hitsEven} / ${n(r.bossHitsEven)} |`);
  });
  out.push('', '| 스테이지 | 계정 레벨 | 빛의 베기 DPS | 빛의 검무 추가 DPS | 원소 연쇄 추가 DPS | 여신의 일격 추가 DPS | 샘의 가호 추가 DPS | 샘의 가호 평균 피해 감소 |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  for (const { stage, level, roroSkills: skill } of rows) {
    out.push(`| ${stage} | ${level} | ${skill.signatureDps} | ${skill.bladeDanceDps} | ${skill.elementalChainDps} | ${skill.ultimateDps} | ${skill.guardDps} | ${skill.guardReductionPct}% |`);
  }
  out.push('', '#221 숲 스테이지 보스 보호막: 처치÷제한(기획서 기준 성장)', '', '| 스테이지 보스 | 보호막 없을 때 | 안 맞는 파티 | 맞는 파티 |', '| ---: | ---: | ---: | ---: |');
  for (const r of stageBossPatternRows()) out.push(`| ${r.stage}-${R.stageStepCount(r.stage)} | ${r.plain} | ${r.unmatched} | ${r.matched} |`);
  out.push('', '#220 10스테이지 일반 단계: 전투력÷권장 배율별 단계 초(처치 시간은 배율로 줄임)', '',
    '| 배율 | 단계 초: 기본 속도 | 단계 초: 바뀐 속도 | 1배 대비 속도: 기본 | 1배 대비 속도: 바뀐 속도 |',
    '| ---: | ---: | ---: | ---: | ---: |');
  for (const r of paceRows()) out.push(`| ${r.ratio} | ${r.before} | ${r.after} | ×${r.speedBefore} | ×${r.speedAfter} |`);
  console.log(out.join('\n'));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const rows = balanceRows();
  if (process.argv.includes('--write')) {
    writeFileSync(SNAPSHOT, JSON.stringify(rows, null, 2) + '\n');
    console.log('wrote ' + fileURLToPath(SNAPSHOT));
  } else if (process.argv.includes('--json')) {
    console.log(JSON.stringify(rows, null, 2));
  } else {
    printTable(rows);
  }
}

