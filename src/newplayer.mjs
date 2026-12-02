// New-player simulation (GS-024): a fresh save played from 1-1 until it arrives at a stage, on the game's own
// income tables, spending greedily. Node only; the game never loads this file.
//
//   npm run balance:newplayer   compare the run with the current, no and pre-GS-024 welcome mail
//
// Model (deterministic and deliberately simple; it pins how the early curve responds to reward tables):
// - Income per campaign step (first time through, no farming, no offline): kills x KILL_GOLD_PER_STAGE x stage
//   and the expected stone drop, step gold and stone, EXP, boss rewards on steps 10/20, first clear on 20, and
//   STAGE_FIRST_CLEAR_BONUS. Kills per step use the average wave size (balance.mjs waveSize), boss waves 1.
// - Day one, as a new player plays it: every welcome mail (MAIL_SEED) claimed before the first step, attendance
//   day 1, the daily free summon, each daily mission paid when its counter reaches the goal plus the point chests,
//   and both daily dungeons (each: its 2 tickets clear levels 1 and 2) once the dungeon opens at stage 5. The whole run fits in day one.
// - Spending, after every step: repeatedly buy the affordable action with the most combat power per gold, among
//   the next level of each gear slot (paid at the expected cost of one level: cost per try / success chance) and
//   the next level of each training. Stone only gates enhancing. Gear drops are left out.
// - Summons: every 100 star is one pull. A pull adds the next rarity-2 companion from balance.mjs COMPANIONS
//   until the party has four; later pulls add one shard to the companion with the fewest stars (SHARD_NEED[2]).
//   Rarity-2 is close to the pool's average grade (0.94).
// - Walls: a boss the party cannot beat in its time limit (balance.mjs campaignBossFightSec) stops the run there.
// createPlayer() is the shared player (wallet, spending, summons, mission boards, step clears); the multi-day
// economy simulation (scripts/sim-economy.mjs, GS-033) plays the same player.
import { fileURLToPath } from 'node:url';
import * as R from './rules.js';
import * as D from './game-data.js';
import { COMPANIONS, campaignBossFightSec, partyWaveDps, waveSize } from './balance.mjs';

export const PARTY_SIZE = 4;
export const DUNGEON_OPEN_STAGE = 5;   // UNLOCKS.dungeon in src/game/55-shop-tabs.js

function freshState() {
  return {
    level: 1, exp: 0, job: 0, branch: null, skins: {}, party: ['roro'], owned: { roro: { star: 1 } },
    train: { atk: 0, hp: 0, crit: 0, cdmg: 0, aspd: 0 },
    gear: Object.fromEntries(R.SLOTS.map(k => [k, { lv: 0, broken: false, pity: 0, extra: 0 }])),
  };
}

// Expected cost of raising a slot from lv to lv + 1 (great results and pity ignored: slightly pessimistic).
export function enhanceStepCost(lv) {
  const row = D.ENHANCE[lv + 1];
  if (!row) return null;
  const p = (row.g + row.s) / 100;
  return { gold: row.gold / p, stone: row.stone / p, tries: 1 / p };
}

// Kills in one step: normal steps three waves, boss steps two waves and the boss.
export const stepKills = (step, stage = 40) => (R.isBossStep(stage, step) ? 1 + waveSize(step, stage) * 2 : waveSize(step, stage) * 3);

// Seconds a step-10/20 boss takes, or null when the party beats it in time.
export function bossWall(s, stage, step) {
  const sec = campaignBossFightSec(s, stage, step), limit = R.bossTimeLimit(stage, step);
  return sec > limit ? { stage, step, sec: Math.round(sec * 10) / 10, limit } : null;
}

export function createPlayer() {
  const s = freshState();
  const w = { gold: 0, stone: 0, star: 0 };
  const add = r => { for (const k of ['gold', 'stone', 'star']) w[k] += r[k] || 0; };
  const boards = [];
  let pulls = 0;

  // A mission board (daily or weekly): counters, missions paid once at their goal, chests by points.
  const board = (missions, chests) => { const b = { missions, chests, count: {}, paid: new Set(), points: 0 }; boards.push(b); return b; };
  const endBoard = b => { const i = boards.indexOf(b); if (i >= 0) boards.splice(i, 1); };
  const mission = (id, n = 1) => {
    for (const b of boards) {
      b.count[id] = (b.count[id] || 0) + n;
      const m = b.missions.find(x => x.id === id);
      if (!m || b.paid.has(id) || b.count[id] < m.goal) continue;
      b.paid.add(id); add(m.reward); b.points += m.pt;
      for (const c of b.chests) if (b.points >= c.pt && !b.paid.has('chest' + c.pt)) { b.paid.add('chest' + c.pt); add(c.reward); }
    }
  };
  const pull = () => {
    pulls++; mission('summon');
    const next = COMPANIONS.find(id => !s.owned[id]);
    if (next && s.party.length < PARTY_SIZE) { s.owned[next] = { star: 1, shards: 0 }; s.party.push(next); return; }
    const id = s.party.filter(x => x !== 'roro').sort((a, b) => s.owned[a].star - s.owned[b].star)[0];
    if (!id) return;
    const o = s.owned[id];
    o.shards++;
    const need = D.SHARD_NEED[2][o.star];
    if (need && o.shards >= need) { o.shards -= need; o.star++; }
  };
  const summon = () => { while (w.star >= D.SUMMON_PRICE) { w.star -= D.SUMMON_PRICE; pull(); } };

  const spend = () => {
    for (;;) {
      const base = R.powerV1(s);
      let best = null;
      for (const k of R.SLOTS) {
        const c = enhanceStepCost(s.gear[k].lv);
        if (!c || c.gold > w.gold || c.stone > w.stone) continue;
        s.gear[k].lv++; const gain = R.powerV1(s) - base; s.gear[k].lv--;
        if (gain > 0 && (!best || gain / c.gold > best.score)) best = { score: gain / c.gold, kind: 'enh', k, c };
      }
      for (const k of R.TRAIN_KEYS) {
        if (s.train[k] >= R.trainCapLevel(k)) continue;
        const gold = R.trainCost(k, s.train[k]);
        if (gold > w.gold) continue;
        s.train[k]++; const gain = R.powerV1(s) - base; s.train[k]--;
        if (gain > 0 && (!best || gain / gold > best.score)) best = { score: gain / gold, kind: 'train', k, gold };
      }
      if (!best) return;
      if (best.kind === 'enh') {
        w.gold -= best.c.gold; w.stone -= best.c.stone; s.gear[best.k].lv++;
        mission('enhance', Math.round(best.c.tries));
      } else {
        w.gold -= best.gold; s.train[best.k]++; mission('train');
      }
    }
  };
  // Gold the next purchase of every open action costs (stone ignored): what gold could be spent on right now.
  const openGoldCost = () => R.SLOTS.reduce((a, k) => a + (enhanceStepCost(s.gear[k].lv)?.gold || 0), 0)
    + R.TRAIN_KEYS.reduce((a, k) => a + (s.train[k] < R.trainCapLevel(k) ? R.trainCost(k, s.train[k]) : 0), 0);

  const addExp = n => { s.exp += n; while (s.exp >= R.expToNext(s.level)) { s.exp -= R.expToNext(s.level); s.level++; } };
  const rewardKills = (stage, kills) => {
    add({ gold: kills * R.KILL_GOLD_PER_STAGE * stage, stone: kills * R.KILL_STONE_CHANCE });
    mission('kill', Math.round(kills));
  };
  // One step clear. first: the first time through (boss bonus on 10/20, first-clear reward on 20); a farmed
  // step pays only its kills and step reward.
  const clearStep = (stage, step, first) => {
    rewardKills(stage, stepKills(step, stage));
    add({ gold: R.STEP_GOLD_PER_STAGE * stage, stone: R.stepStoneOf(stage) });
    mission('step');
    addExp(R.stepClearExp(stage));
    if (!first) return;
    if (step === R.stageMidBossStep(stage)) add(R.BOSS_REWARD.mini);
    if (step === R.stageStepCount(stage)) {
      add(R.isRegionBossStage(stage) ? R.BOSS_REWARD.region : R.BOSS_REWARD.stage);
      add(R.firstClearRewardOf(stage));
    }
  };

  return { s, w, add, addExp, board, endBoard, mission, pull, summon, spend, openGoldCost, rewardKills, clearStep, pulls: () => pulls };
}

export function simulateNewPlayer({ until = 10, mail = R.MAIL_SEED, dayOne = true } = {}) {
  const p = createPlayer();
  const { s, w, add, mission, pull, summon, spend } = p;
  const log = { mail: { gold: 0, stone: 0, star: 0 }, arrivals: [], wall: null };
  if (dayOne) p.board(R.DAILY_MISSIONS, R.DAILY_CHESTS);

  // Day one before the first step: mail, attendance day 1, the free summon.
  for (const m of mail) for (const r of m.rewards) if (r.typ in w) { w[r.typ] += r.amount; log.mail[r.typ] += r.amount; }
  mission('mail');
  if (dayOne) { add(R.ATTEND_7[0]); pull(); }
  summon(); spend();

  let dungeonDone = false;
  for (let stage = 1; stage < until; stage++) {
    if (dayOne && stage >= DUNGEON_OPEN_STAGE && !dungeonDone) {
      for (let n = 1; n <= R.DUNGEON_TICKETS; n++) add({ gold: R.dungeonLevelReward('gold', n), stone: R.dungeonLevelReward('stone', n) });
      dungeonDone = true; spend();
    }
    log.arrivals.push({ stage, power: R.powerV1(s), level: s.level, weapon: s.gear.weapon.lv, atkTrain: s.train.atk, party: s.party.length });
    for (let step = 1; step <= R.stageStepCount(stage); step++) {
      if (R.isBossStep(stage, step)) {
        const wall = bossWall(s, stage, step);
        if (wall) { log.wall = wall; return finish(); }
      }
      p.clearStep(stage, step, true);
      summon(); spend();
    }
  }
  return finish();

  function finish() {
    const k = waveSize(1);
    return {
      until, reached: !log.wall, power: R.powerV1(s), level: s.level, pulls: p.pulls(),
      weapon: s.gear.weapon.lv, gear: Object.fromEntries(R.SLOTS.map(x => [x, s.gear[x].lv])), train: { ...s.train },
      party: s.party.map(id => id === 'roro' ? id : id + '★' + s.owned[id].star),
      waveSec: Math.round(k * R.mobHp('slime', false, 'normal', until, 1) / partyWaveDps(s, k) * 100) / 100,
      wallet: { gold: Math.round(w.gold), stone: Math.round(w.stone), star: Math.round(w.star) },
      mail: log.mail, arrivals: log.arrivals, wall: log.wall,
    };
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const n = x => (x == null ? '—' : x.toLocaleString('en-US'));
  const runs = [['지금 우편', {}], ['우편 없음', { mail: [] }], ['예전 우편(GS-024 전)', { mail: R.MAIL_SEED_LEGACY }], ['지금 우편, 캠페인 수입만', { dayOne: false }]];
  const out = ['| 경우 | 10 도착 전투력 | 1 / 3 / 5 도착 | 파티 | 무기 | 공격 훈련 | 10-1 웨이브 초 | 벽 |',
    '| --- | ---: | ---: | --- | ---: | ---: | ---: | --- |'];
  for (const [name, o] of runs) {
    const r = simulateNewPlayer({ until: 10, ...o });
    const at = st => (r.arrivals.find(a => a.stage === st) || {}).power;
    out.push(`| ${name} | ${n(r.power)} | ${[1, 3, 5].map(at).map(n).join(' / ')} | ${r.party.join(', ')} | +${r.weapon} | ${r.train.atk} | ${r.waveSec} | ${r.wall ? r.wall.stage + '-' + r.wall.step + ' (' + r.wall.sec + '초)' : '—'} |`);
  }
  console.log(out.join('\n'));
}
