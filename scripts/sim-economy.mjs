// Economy simulation (GS-033, docs/game-audit/03-game-economy-balance.md §7). Node only; the game never loads it.
//
//   npm run sim:economy              print the day-by-day table and the failures
//   npm run sim:economy -- --json    print the result as JSON
//   npm run sim:economy -- --write   rewrite tests/economy.snapshot.json after an intended economy change
//
// One player from a fresh save, day by day for DAYS days, on the game's own reward tables (rules.js) and the
// new-player model's spending and summons (src/newplayer.mjs createPlayer: greedy combat power per gold).
// A day:
// - Two 8-hour absences (OFFLINE_CAP_HOURS each), paid at the start of every day after the first at the
//   current stage, as the offline popup pays them (60-idle-mail-rank.js idleReward, no ad double).
// - Day 1: every welcome mail. Every day: attendance (ATTEND_7 repeating, ATTEND_MONTH on 30-day months),
//   the free summon, the daily mission board and the weekly board (reset every 7 days), each paid when its
//   counter reaches the goal. Only day 1 has mail, so the daily mail mission is met on day 1 only.
// - ACTIVE_SEC of campaign play: time normal waves and boss phases with the shared balance estimates.
//   A timeout costs the full boss timer and pays only the preceding waves' kills. Farm the previous step
//   for its kills and step reward before retrying. The player keeps the default model party and upgrades
//   through the wall. Nobody dies. After the last open stage (STAGE_OPEN-20) the player farms step 19.
// - After play: the gold and stone dungeons, both tickets. A ticket clears the next level when its boss stage is
//   no higher than the last cleared stage (won), else sweeps the best level cleared.
//   Once the player can clear the master shard tier, they use both free shard tickets and buy one extra
//   sweep if eligible. The master rewards grade-3 and grade-4 shards, outside the modeled rarity-2 party.
// - After play: the idle chest. It fills only while the page is alive, one charge per CHEST_FILL_MS up to
//   CHEST_MAX, and the player claims what ACTIVE_SEC of play banked, with the hand-claim bonus (#202).
// Left out: gear drops and salvage, ad doubles, job advances, companion levels.
// Failures: a campaign boss timeout, the stage-step staying unchanged for STALL_DAYS days before the content
// end, or gold left after spending exceeding GOLD_GLUT x the cost of the next purchase of every open action.
// contentEnd is the day the last open stage was cleared (a content limit, not an economy failure).
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as R from '../src/rules.js';
import * as D from '../src/game-data.js';
import { campaignBossFightSec, normalStepSec, paceOf, partyDps, waveKillSec, waveTransitionSec } from '../src/balance.mjs';
import { createPlayer, stepKills, DUNGEON_OPEN_STAGE } from '../src/newplayer.mjs';

export const DAYS = 30;
export const ACTIVE_SEC = 30 * 60;
export const ABSENCES = 2;
export const STALL_DAYS = 3;
export const GOLD_GLUT = 10;
export const SNAPSHOT = new URL('../tests/economy.snapshot.json', import.meta.url);

const isBoss = (stage, step) => R.isBossStep(stage, step);
export function stepSec(s, stage, step, fightSec = isBoss(stage, step) ? campaignBossFightSec(s, stage, step) : null, farming = false) {
  // #220: new normal steps speed up with the pace the player's power earns; farming and boss steps keep the base pace.
  if (!isBoss(stage, step)) return normalStepSec(waveKillSec(s, stage, step), stage, farming ? undefined : paceOf(s, stage));
  const t = waveTransitionSec(stage);
  return 2 * (waveKillSec(s, stage, step) + t) + fightSec + t;
}

export function simulateEconomy({ days = DAYS, activeSec = ACTIVE_SEC } = {}) {
  const p = createPlayer();
  const { s, w, add, mission, summon, spend } = p;
  const pos = { stage: 1, step: 1 };   // the next step to clear
  let cleared = 0, weekly = null, stall = 0, contentEnd = null, dungeonBest = 0;
  let farmBeforeRetry = false, lastFailedBoss = null, masterShardCleared = false;
  const masterShard = R.DUNGEON_DIFFS.find(diff => diff.id === 'master');
  const rows = [], failures = [];
  const income = r => { add(r); summon(); spend(); };

  for (let day = 1; day <= days; day++) {
    let offlineGold = 0;
    const daily = p.board(R.DAILY_MISSIONS, R.DAILY_CHESTS);
    if (day % 7 === 1) { if (weekly) p.endBoard(weekly); weekly = p.board(R.WEEKLY_MISSIONS, R.WEEKLY_CHESTS); }

    if (day === 1) {
      for (const m of R.MAIL_SEED) for (const r of m.rewards) if (r.typ in w) w[r.typ] += r.amount;
      mission('mail');
    } else {
      const hours = ABSENCES * R.OFFLINE_CAP_HOURS, steps = hours * R.OFFLINE_STEPS_PER_HOUR;
      p.addExp(Math.floor(steps * (8 + pos.stage)));   // same EXP per farmed step as idleReward
      offlineGold = ABSENCES * R.offlineGoldFor(R.OFFLINE_CAP_HOURS, pos.stage);
      income({ gold: offlineGold, stone: Math.floor(steps * R.stepStoneOf(pos.stage)),
        star: Math.floor(hours * R.OFFLINE_STAR_PER_HOUR) });
    }
    mission('attend');
    add(R.ATTEND_7[(day - 1) % 7]);
    const month = R.ATTEND_MONTH.find(x => x.days === (day - 1) % 30 + 1);
    if (month) add(month.reward);
    p.pull();   // the daily free summon
    summon(); spend();

    let walled = null;
    for (let t = 0; t < activeSec;) {
      const farming = contentEnd !== null || farmBeforeRetry;
      const step = farming ? pos.step - 1 : pos.step;
      const boss = isBoss(pos.stage, step);
      const fightSec = boss ? campaignBossFightSec(s, pos.stage, step) : null;
      const limit = boss ? R.bossTimeLimit(pos.stage, step) : 0;
      const timeout = boss && fightSec > limit;
      t += stepSec(s, pos.stage, step, timeout ? limit : fightSec, farming);
      if (farming) {
        p.clearStep(pos.stage, step, false);
        farmBeforeRetry = false;
      } else if (timeout) {
        p.rewardKills(pos.stage, stepKills(step, pos.stage) - 1);
        walled = `${pos.stage}-${step}`;
        if (walled !== lastFailedBoss) {
          failures.push({ kind: 'boss', day, stage: pos.stage, step });
          lastFailedBoss = walled;
        }
        farmBeforeRetry = true;
      } else {
        p.clearStep(pos.stage, step, true);
        if (pos.step < R.stageStepCount(pos.stage)) pos.step++;
        else if ((cleared = pos.stage) >= R.STAGE_OPEN) contentEnd = day;
        else { pos.stage++; pos.step = 1; }
      }
      summon(); spend();
    }

    // #202: the idle chest banks one charge per CHEST_FILL_MS of play and is claimed by hand for its bonus.
    // Only play time counts: the chest does not fill while the app is closed (the offline reward pays that).
    const charges = Math.min(R.CHEST_MAX, Math.floor(activeSec * 1000 / R.CHEST_FILL_MS));
    let chestGold = 0;
    if (charges) {
      const chest = R.chestClaimReward(charges, pos.stage);
      chestGold = chest.gold;
      p.addExp(Math.floor(charges * 0.5 * R.OFFLINE_STEPS_PER_HOUR * (8 + pos.stage) * (1 + R.CHEST_CLAIM_BONUS)));
      income(chest);
    }

    if (pos.stage >= DUNGEON_OPEN_STAGE) {
      for (let k = 0; k < R.DUNGEON_TICKETS; k++) {
        const next = dungeonBest + 1;
        if (next <= R.DUNGEON_LEVEL_MAX && R.dungeonLevelStage(next) <= Math.max(1, cleared)) dungeonBest = next;
        if (dungeonBest) income({ gold: R.dungeonLevelReward('gold', dungeonBest), stone: R.dungeonLevelReward('stone', dungeonBest) });
      }
    }
    if (!masterShardCleared && cleared >= masterShard.need) {
      const hp = R.mobHp('kingslime', false, 'stage', masterShard.ref, 20);
      masterShardCleared = hp / partyDps(s) <= masterShard.time;
    }
    const shardTicketStone = masterShardCleared && D.canBuyShardTicket(s.gear.weapon.lv, w.stone) ? D.SHARD_TICKET_PRICE : 0;
    w.stone -= shardTicketStone;
    p.endBoard(daily);

    const prev = rows.at(-1);
    stall = prev && prev.stage === pos.stage && prev.step === pos.step ? stall + 1 : 0;
    const fail = [];
    if (walled) fail.push('boss');
    if (stall + 1 >= STALL_DAYS && !contentEnd) fail.push('stall');
    const open = p.openGoldCost();
    if (w.gold > GOLD_GLUT * open) fail.push('gold');
    for (const kind of fail) if (kind !== 'boss' && !failures.some(f => f.kind === kind)) failures.push({ kind, day });
    rows.push({
      day, stage: pos.stage, step: pos.step, level: s.level, power: R.powerV1(s),
      gold: Math.round(w.gold), offlineGold, chestGold, stone: Math.round(w.stone), shardTicketStone, star: Math.round(w.star), openGold: Math.round(open),
      pulls: p.pulls(), weapon: s.gear.weapon.lv, atkTrain: s.train.atk,
      party: s.party.map(id => id === 'roro' ? id : id + '★' + s.owned[id].star).join(' '),
      wall: walled, fail,
    });
  }
  return { days, rows, failures, contentEnd };
}

function printTable({ rows, failures, contentEnd }) {
  const n = x => x.toLocaleString('en-US');
  const name = { boss: '보스 시간 초과', stall: `정체 ${STALL_DAYS}일 이상`, gold: `골드가 살 것 합의 ${GOLD_GLUT}배 초과` };
  const out = ['| 일 | 스테이지 | 레벨 | 전투력 | 골드 (살 것 합) | 자리 비움 골드 | 방치 상자 골드 | 샘빛돌 | 추가 입장에 쓴 샘빛돌 | 별 구슬 | 소환 누적 | 무기 | 공격 훈련 | 파티 | 벽 | 실패 |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |'];
  for (const r of rows) {
    out.push(`| ${r.day} | ${r.stage}-${r.step} | ${r.level} | ${n(r.power)} | ${n(r.gold)} (${n(r.openGold)}) | ${n(r.offlineGold)} | ${n(r.chestGold)} | ${n(r.stone)} | ${r.shardTicketStone ? n(r.shardTicketStone) : '—'} | ${n(r.star)} | ${r.pulls} | +${r.weapon} | ${r.atkTrain} | ${r.party} | ${r.wall || '—'} | ${r.fail.map(kind => name[kind]).join(', ') || '—'} |`);
  }
  out.push('', contentEnd ? `열린 스테이지 끝(${R.STAGE_OPEN}-20) 클리어 ${contentEnd}일째` : `열린 스테이지 끝(${R.STAGE_OPEN}-20) 미클리어`);
  out.push(failures.length ? '실패: ' + failures.map(f => f.kind === 'boss'
    ? `${f.stage}-${f.step} ${name[f.kind]} (${f.day}일째)` : `${name[f.kind]} (${f.day}일째부터)`).join(', ') : '실패 없음');
  console.log(out.join('\n'));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const result = simulateEconomy();
  if (process.argv.includes('--write')) {
    writeFileSync(SNAPSHOT, JSON.stringify(result, null, 2) + '\n');
    console.log('wrote ' + fileURLToPath(SNAPSHOT));
  } else if (process.argv.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    printTable(result);
  }
}
