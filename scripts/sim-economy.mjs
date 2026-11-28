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
// - ACTIVE_SEC of play: clear the next step, timed as its normal waves (balance.mjs waveKillSec plus the wave
//   transition) and the boss (bossHp / partyDps). A step-10/20 boss the party cannot beat in its limit is a
//   wall: the step before it is farmed instead (kills and step reward, no boss or first-clear bonus), and the
//   boss is tried again after each farmed step. Nobody dies. After the last open stage (STAGE_OPEN-20) the
//   player farms the 19 <-> 20 loop, which pays the step reward only (GS-022): step 19 farmed.
// - After play: the gold and stone dungeons, both tickets. A ticket clears the next level when its boss stage is
//   no higher than the last cleared stage (won), else sweeps the best level cleared.
// Left out: shard dungeon, gear drops and salvage, the idle chest, ad doubles, job advances, companion levels.
// Failures (§7): the stage-step reached is unchanged for STALL_DAYS days in a row before the content end, or
// gold left after spending is over GOLD_GLUT x the gold every open purchase would take (gold with nothing to buy).
// contentEnd is the day the last open stage was cleared (a content limit, not an economy failure).
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as R from '../src/rules.js';
import * as D from '../src/game-data.js';
import { partyDps, waveKillSec, waveTransitionSec } from '../src/balance.mjs';
import { createPlayer, bossWall, DUNGEON_OPEN_STAGE } from '../src/newplayer.mjs';

export const DAYS = 30;
export const ACTIVE_SEC = 30 * 60;
export const ABSENCES = 2;
export const STALL_DAYS = 3;
export const GOLD_GLUT = 10;
export const SNAPSHOT = new URL('../tests/economy.snapshot.json', import.meta.url);

const isBoss = step => step === 10 || step === 20;
export function stepSec(s, stage, step) {
  const waves = D.WAVE_COUNTS.find(r => step <= r.maxStep).base.filter(n => n > 0).length;
  const t = waveTransitionSec(stage);
  return waves * (waveKillSec(s, stage, step) + t) + (isBoss(step) ? R.bossHpAt(stage, step) / partyDps(s) + t : 0);
}

export function simulateEconomy({ days = DAYS, activeSec = ACTIVE_SEC } = {}) {
  const p = createPlayer();
  const { s, w, add, mission, summon, spend } = p;
  const pos = { stage: 1, step: 1 };   // the next step to clear
  let cleared = 0, weekly = null, stall = 0, contentEnd = null, dungeonBest = 0;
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
      walled = contentEnd || !isBoss(pos.step) ? null : bossWall(s, pos.stage, pos.step);
      if (walled || contentEnd) { t += stepSec(s, pos.stage, pos.step - 1); p.clearStep(pos.stage, pos.step - 1, false); summon(); spend(); continue; }
      t += stepSec(s, pos.stage, pos.step);
      p.clearStep(pos.stage, pos.step, true);
      if (pos.step < 20) pos.step++;
      else if ((cleared = pos.stage) >= R.STAGE_OPEN) contentEnd = day;
      else { pos.stage++; pos.step = 1; }
      summon(); spend();
    }

    if (pos.stage >= DUNGEON_OPEN_STAGE) {
      for (let k = 0; k < R.DUNGEON_TICKETS; k++) {
        const next = dungeonBest + 1;
        if (next <= R.DUNGEON_LEVEL_MAX && R.dungeonLevelStage(next) <= Math.max(1, cleared)) dungeonBest = next;
        if (dungeonBest) income({ gold: R.dungeonLevelReward('gold', dungeonBest), stone: R.dungeonLevelReward('stone', dungeonBest) });
      }
    }
    p.endBoard(daily);

    const prev = rows.at(-1);
    stall = prev && prev.stage === pos.stage && prev.step === pos.step ? stall + 1 : 0;
    const fail = [];
    if (stall + 1 >= STALL_DAYS && !contentEnd) fail.push('stall');
    const open = p.openGoldCost();
    if (w.gold > GOLD_GLUT * open) fail.push('gold');
    for (const kind of fail) if (!failures.some(f => f.kind === kind)) failures.push({ kind, day });
    rows.push({
      day, stage: pos.stage, step: pos.step, level: s.level, power: R.powerV1(s),
      gold: Math.round(w.gold), offlineGold, stone: Math.round(w.stone), star: Math.round(w.star), openGold: Math.round(open),
      pulls: p.pulls(), weapon: s.gear.weapon.lv, atkTrain: s.train.atk,
      party: s.party.map(id => id === 'roro' ? id : id + '★' + s.owned[id].star).join(' '),
      wall: walled ? `${walled.stage}-${walled.step}` : null, fail,
    });
  }
  return { days, rows, failures, contentEnd };
}

function printTable({ rows, failures, contentEnd }) {
  const n = x => x.toLocaleString('en-US');
  const out = ['| 일 | 스테이지 | 레벨 | 전투력 | 골드 (살 것 합) | 자리 비움 골드 | 샘빛돌 | 별 구슬 | 소환 누적 | 무기 | 공격 훈련 | 파티 | 벽 | 실패 |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |'];
  for (const r of rows) {
    out.push(`| ${r.day} | ${r.stage}-${r.step} | ${r.level} | ${n(r.power)} | ${n(r.gold)} (${n(r.openGold)}) | ${n(r.offlineGold)} | ${n(r.stone)} | ${n(r.star)} | ${r.pulls} | +${r.weapon} | ${r.atkTrain} | ${r.party} | ${r.wall || '—'} | ${r.fail.join(', ') || '—'} |`);
  }
  const name = { stall: `정체 ${STALL_DAYS}일 이상`, gold: `골드가 살 것 합의 ${GOLD_GLUT}배 초과` };
  out.push('', contentEnd ? `열린 스테이지 끝(${R.STAGE_OPEN}-20) 도달: ${contentEnd}일째` : `열린 스테이지 끝(${R.STAGE_OPEN}-20) 미도달`);
  out.push(failures.length ? '실패: ' + failures.map(f => `${name[f.kind]} (${f.day}일째부터)`).join(', ') : '실패 없음');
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
