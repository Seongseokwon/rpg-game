// Balance tables the game script reads (#67 B-2). Pure data: no DOM and no game state. The entries
// (vite-main.js, vite-device.js) put these on the page as globals, like src/rules.js, so src/game/ reads them
// by name. Rules the save server also needs (rewards, stats, monster scaling) live in src/rules.js instead.

// Shared client progression costs and requirements.
const SUMMON_PRICE = 100;
const JOB_REQUIREMENTS = { 1: { stage: 10, gold: 2000 }, 2: { stage: 20, gold: 8000 } };
const PROTECT_FROM = 21;

// ---- Enhancement (#31) ----
// Odds in percent per target level: g great, s success, k fail-keep, d drop, x break; cost per try.
const ENHANCE = [null,
  {g:7.5,s:92.5,k:0,d:0,x:0,stone:3,gold:45},
  {g:6,s:84,k:10,d:0,x:0,stone:4,gold:130},
  {g:5,s:75,k:20,d:0,x:0,stone:5,gold:250},
  {g:5,s:67,k:28,d:0,x:0,stone:6,gold:390},
  {g:4,s:61,k:35,d:0,x:0,stone:8,gold:540},
  {g:4,s:54,k:42,d:0,x:0,stone:10,gold:720},
  {g:3,s:50,k:47,d:0,x:0,stone:12,gold:920},
  {g:3,s:45,k:52,d:0,x:0,stone:15,gold:1120},
  {g:2.5,s:40.5,k:57,d:0,x:0,stone:18,gold:1360},
  {g:2.5,s:35.5,k:62,d:0,x:0,stone:22,gold:1600},
  {g:2,s:32,k:66,d:0,x:0,stone:26,gold:1860},
  {g:2,s:29,k:69,d:0,x:0,stone:31,gold:2100},
  {g:1.5,s:26.5,k:72,d:0,x:0,stone:37,gold:2400},
  {g:1.5,s:23.5,k:75,d:0,x:0,stone:44,gold:2700},
  {g:1.5,s:20.5,k:78,d:0,x:0,stone:52,gold:3000},
  {g:1,s:18,k:81,d:0,x:0,stone:62,gold:3300},
  {g:1,s:16,k:83,d:0,x:0,stone:74,gold:3650},
  {g:1,s:14,k:85,d:0,x:0,stone:88,gold:3950},
  {g:1,s:12,k:87,d:0,x:0,stone:105,gold:4300},
  {g:1,s:11,k:88,d:0,x:0,stone:125,gold:4700},
  {g:1,s:10,k:74,d:3,x:12,stone:150,gold:5000},
  {g:1,s:9,k:68,d:6,x:16,stone:185,gold:5400},
  {g:0.5,s:8.5,k:63,d:10,x:18,stone:230,gold:5800},
  {g:0.5,s:7.5,k:57,d:13,x:22,stone:290,gold:6200},
  {g:0.5,s:6.5,k:53,d:16,x:24,stone:360,gold:6600},
];
// Failed tries at a target level before the next try there is a guaranteed success.
const PITY_N = {11:5,12:5,13:5,14:5,15:5,16:7,17:7,18:7,19:7,20:7,21:8,22:8,23:10,24:10,25:12};
// Plus ticket (#31): odds x0.9 (the cut becomes fail-keep); success adds 50% of the step's stat gain, kept until the gear breaks.
const PLUS_ODDS_MUL = 0.9, PLUS_BONUS = 0.5;

// One more companion shard dungeon ticket per Seoul day, once the weapon is fully enhanced.
const SHARD_TICKET_PRICE = 8000;
const SHARD_TICKET_WEAPON_LV = ENHANCE.length - 1;
function canBuyShardTicket(weaponLevel, stone) {
  return weaponLevel >= SHARD_TICKET_WEAPON_LV && stone >= SHARD_TICKET_PRICE;
}

// ---- Shop. The item texts in src/shell.html repeat these prices (tests/game-data.test.mjs keeps them in step). ----

// ---- Wishing well (#10). The odds dialog is built from these, so the shown numbers match the code. ----
const GACHA_RATE = { 1:58, 2:30, 3:10, 4:2 };   // percent, before soft pity
const PITY_SOFT = 40;   // legend chance rises from roll 41
const PITY_STEP = 10;   // +10%p per roll past PITY_SOFT
const PITY_HARD = 50;   // roll 50 is always a legend
const DUP_SHARDS = { 1:1, 2:1, 3:2, 4:3 };
// Shards needed to go from current star -> next. Higher rarity needs fewer dupes.
const SHARD_NEED = {
  1: {1:5, 2:8, 3:13, 4:20, 5:30, 6:40, 7:52, 8:64, 9:80},
  2: {1:4, 2:6, 3:10, 4:16, 5:24, 6:32, 7:40, 8:50, 9:64},
  3: {1:3, 2:5, 3:8,  4:12, 5:18, 6:22, 7:26, 8:30, 9:36},   // GS-026: 6~10 lowered so one hero or legend reaches 10 in ~90 days (tests/game-data.test.mjs)
  4: {1:2, 2:3, 3:5,  4:8,  5:12, 6:14, 7:16, 8:20, 9:22},
};
const ULT_GOLD_BASE = 8000;   // star-up gold from 5 stars: ULT_GOLD_BASE x (star - 4)^2

// ---- Field waves. Each row covers steps up to `maxStep`. ----
// Early forest locations and repeating monster lineups for waves 1–3.
const EARLY_FOREST_STAGES = {
  1: {
    name: '숲의 샘터', background: 'bg',
    waves: [['slime'], ['slime', 'mushroom'], ['slime', 'forest-acorn-imp', 'mushroom']],
  },
  2: {
    name: '개울 나무다리', background: 'forest-bridge',
    waves: [['slime', 'forest-creek-beetle'], ['mushroom', 'wolf', 'forest-creek-beetle'], ['wolf', 'forest-creek-beetle', 'forest-acorn-imp']],
    miniBoss: { type: 'forest-boss-stump', name: '이끼 그루터기' },
  },
  3: {
    name: '버섯 군락', background: 'forest-mushrooms',
    waves: [['mushroom', 'forest-leaf-spirit'], ['forest-acorn-imp', 'mushroom', 'forest-leaf-spirit'], ['forest-leaf-spirit', 'wolf', 'mushroom']],
  },
  4: {
    name: '이끼 바위길', background: 'forest-stones',
    waves: [['wolf', 'forest-creek-beetle'], ['forest-acorn-imp', 'wolf', 'forest-leaf-spirit'], ['forest-creek-beetle', 'wolf', 'forest-leaf-spirit']],
    miniBoss: { type: 'forest-boss-thorn', name: '가시 파수꾼' },
  },
  5: {
    name: '오래된 숲 관문', background: 'forest-gate',
    waves: [['forest-leaf-spirit', 'forest-acorn-imp'], ['wolf', 'forest-creek-beetle', 'mushroom'], ['forest-leaf-spirit', 'forest-creek-beetle', 'wolf', 'forest-acorn-imp']],
  },
};
// Weighted field encounters from stage 6 onward; idle drops consult the elite bonus here.
const MOB_MIX = [
  { maxStage: 10, mix: { slime: 0.5, mushroom: 0.5 } },
  { maxStage: 14, mix: { slime: 0.35, mushroom: 0.35, wolf: 0.30 } },
  { maxStage: 17, mix: { slime: 0.25, mushroom: 0.30, wolf: 0.45 } },
  { maxStage: Infinity, mix: { slime: 0.2, mushroom: 0.2, wolf: 0.2, eliteMix: 0.4 } },
];
// Mobs per wave 1-3 (0: the boss wave); `roll` gives a wave a coin flip between two counts instead.
const WAVE_COUNTS = [
  { maxStep: 3,  base: [2, 3, 3], roll: { 3: [3, 4] } },
  { maxStep: 9,  base: [3, 3, 4], roll: { 2: [3, 4] } },
  { maxStep: 10, base: [3, 4, 0] },
  { maxStep: 19, base: [3, 4, 4], roll: { 3: [4, 5] } },
  { maxStep: Infinity, base: [4, 5, 0], roll: { 1: [4, 5], 2: [4, 5] } },
];
// Elite chance per wave 1-3; no elites through stage ELITE_FREE_STAGE.
const ELITE_FREE_STAGE = 2;
const ELITE_CHANCE = [
  { maxStep: 3,  waves: [0.03, 0.03, 0.03] },
  { maxStep: 9,  waves: [0.05, 0.05, 0.08] },
  { maxStep: 10, waves: [0.15, 0.15, 0.15] },
  { maxStep: 19, waves: [0.08, 0.08, 0.12] },
  { maxStep: Infinity, waves: [0.20, 0.20, 0.20] },
];

// ---- Party combat ----
const ATK_PERIOD = { roro: 1.0, haneul: 0.7, miri: 1.4, tani: 1.8 };   // seconds; HEROES[id].period wins
const ATK_RANGE  = { roro: 365, haneul: 430, miri: 400, tani: 350 };   // px; HEROES[id].range wins
const SKILL_LV_MAX = 10;
const SKILL_LV_BONUS = 0.10; // +10% skill damage per level above 1; tune with balance pass

// ---- Training screen ----
const TRAIN_MILE = [50,100,150,200,250,300];
const TRAIN_TRACK = [50,100,200,400,600];

// ---- Gear drops (#33). The odds dialog reads these tables, so the shown numbers match the code. ----
const GEAR_GRADE_ODDS = { field: [70, 24, 5.5, 0.5], boss: [40, 40, 16, 4] };  // percent for grades 1..4
const WEAPON_QUALITY_ODDS = [55, 30, 12, 3]; // percent for qualities 1..4, after the grade roll
const GEAR_PITY = 40;            // after 40 drops below hero in a row, the next drop is hero or better
const GEAR_OFFLINE_RATE = 0.5;   // idle reward and chest: half the field rate of normal and elite kills, no bosses
const GEAR_MAIL_DAYS = 30;
// GS-008: gear waiting in mail at once. Past it a hero/legend item is salvaged like common/rare, so the save stays
// bounded (claimed and expired gear mails are dropped from the save as well).
const GEAR_MAIL_MAX = 30;

// ---- Targeting (#95) ----
// Basic attacks hit only their own targets; no wave or bolt hits anything else on its way.
const MAX_TARGETS = 3;                      // any multi-target attack or skill hits at most this many enemies
const RANGED_BASIC_TARGETS = { 5: 2, 8: 3 }; // archer basic: star -> enemies hit (1 below 5 stars), picked at random
const CASTER_BASIC_MUL = 0.6;               // mage basic: each of up to MAX_TARGETS takes this share of a single hit
const CASTER_BASIC_RADIUS = 70;             // px around the mage's main target the other basic targets come from

// ---- Wave pacing (GS-030). src/balance.mjs adds these to each wave's kill time. ----
const MOB_START_X = 470;          // px; a normal or elite monster enters at this x plus up to MOB_START_JITTER
const MOB_START_JITTER = 40;
const MOB_WALK_SPEED = 150;       // px/s a normal or elite monster walks in (bosses keep their own pace)
// Mine-only combat traits. The rock king's armor lasts until 85% HP.
const MINE_BAT_SPEED_MUL = 1.3, MINE_GOLEM_SPEED_MUL = 0.8, MINE_GOBLIN_ATTACK_SEC = 1.6;
const MINE_GOLEM_DAMAGE_MUL = 0.9, MINE_KING_ARMOR_HP = 0.85, MINE_KING_DAMAGE_MUL = 0.85;
const WAVE_ADVANCE_SEC = 0.7;     // the party walks on this long between the waves of a step
const STEP_ADVANCE_SEC = 0.75;    // ... and between steps of the same stage
const MOB_DEATH_LINGER = 0.25;    // a wave counts as cleared once its last monster has been dead this long
// #220: a party far above the recommended power gets less dead time between waves, so growth shows as speed.
// Rows are checked top-down against power / recommended power; `merge` sends waves 1 and 2 of a normal step together.
const WAVE_PACE = [
  { ratio: 3,   startX: 380, advance: 0.3,  stepAdvance: 0.35, linger: 0.1,  merge: true },
  { ratio: 1.5, startX: 420, advance: 0.45, stepAdvance: 0.5,  linger: 0.15, merge: false },
  { ratio: 0,   startX: MOB_START_X, advance: WAVE_ADVANCE_SEC, stepAdvance: STEP_ADVANCE_SEC, linger: MOB_DEATH_LINGER, merge: false },
];
// A campaign step never clears faster than this, which keeps play above the server's ACTIVE_STEP_MIN_SEC (2.9 s).
const STEP_MIN_SEC = 3.0;
function wavePaceOf(ratio) { return WAVE_PACE.find(row => ratio >= row.ratio); }

// ---- Party roles (#76) ----
// Support skills: heal the ally with the lowest HP ratio, or raise the whole party's attack for a while.
const SUPPORT_SKILL = { danbi:'heal', chani:'heal', eunbit:'heal', haram:'buff', bulssi:'buff', nunhwa:'buff', gureum:'buff' };
const SUPPORT_HEAL = { base: 0.25, perRank: 0.05 };          // share of the target's max HP
const SUPPORT_BUFF = { base: 0.15, perRank: 0.03, sec: 6 };  // party attack; buffs do not stack, a new one refreshes
const TAUNT_CHANCE = 0.7;   // a monster attacks a living guard (role 방어) this often instead of a random hero

// Companion skill rank by star (0 below 3 stars ... 4 at 10 stars).
function skillRankOfStar(star) {
  const s = star || 1;
  return s >= 10 ? 4 : s >= 8 ? 3 : s >= 5 ? 2 : s >= 3 ? 1 : 0;
}
// A companion's skill at rank r. `hero` is its HEROES entry and `motion` its motion role (melee, ranged, caster).
// mul is a share of the hero's attack per target; hits is how many times each target is struck (mbolt, shock)
// or the arrows shared out among the targets (arrow).
function heroSkillDef(id, hero, motion, r) {
  const h = hero || {};
  const name = h.skill || '특기';
  const cd = h.cd || 6;
  if (id==='miri') return { name:'메테오', cd:6.5, mul:1.5+0.2*r, aoe:true, hits:1+r, splash:38+10*r, typ:'mbolt', effect:'meteor' };
  if (id==='tani') return { name:'불꽃 망치', cd:5.5, mul:2.3+0.25*r, aoe:r>=2, hits: r>=4?2:1, splash:0, wave:280+30*r, typ:'shock' };
  if (id==='haneul') return { name:'번개 창', cd:8.1, mul:2.8+0.25*r, aoe:true, hits:1+Math.floor((r+1)/2), splash:0, typ:'arrow', pick:'random' };
  // #76: support role comes before motion, so supports no longer share the attack mage's skill (typ stays mbolt for their basic bolts).
  const sup = SUPPORT_SKILL[id];
  if (sup==='heal') return { name, cd, heal: SUPPORT_HEAL.base + SUPPORT_HEAL.perRank*r, typ:'mbolt' };
  if (sup==='buff') return { name, cd, buff: SUPPORT_BUFF.base + SUPPORT_BUFF.perRank*r, sec: SUPPORT_BUFF.sec, typ:'mbolt' };
  if (motion==='caster') return { name, cd, mul:1.5+0.2*r, aoe:true, hits:1+r, splash:38+10*r, typ:'mbolt' };
  if (motion==='ranged') return { name, cd, mul:2.4+0.25*r, aoe:true, hits:1+Math.floor((r+1)/2), splash:0, typ:'arrow', pick:'random' };
  if (h.role==='방어') return { name, cd, mul:2.2+0.25*r, aoe:r>=2, hits:r>=4?2:1, typ:'shock', wave:280+30*r };
  return { name, cd, mul:1.9+0.2*r, aoe:true, hits:1, typ:'slashwave' };
}

// ---- Roro's account-level skills (#96) ----
const RORO_SKILLS = {
  'roro-sig': { name:'빛의 베기', mul:1.9, typ:'slashwave' },
  'job-light': { name:'빛의 검무', level:20, branch:'light', cd:9, mul:2.6, typ:'slashwave' },
  // #223: the guard branch also strikes, so it keeps pace with the other branches (about 83% of 원소 연쇄).
  'job-guard': { name:'샘의 가호', level:20, branch:'guard', cd:9, defBuff:0.20, sec:5, mul:2.0, typ:'slashwave' },
  'job-elem': { name:'원소 연쇄', level:20, branch:'elem', cd:9, mul:2.4, typ:'mbolt' },
  'roro-ult': { name:'여신의 일격', level:40, cd:14, mul:4.2, typ:'slashwave' },
};
const RORO_EXTRA_SKILLS = Object.keys(RORO_SKILLS).filter(id => id !== 'roro-sig');

function roroSkillLearned(state, id) {
  const skill = RORO_SKILLS[id];
  return (!skill.level || state.level >= skill.level)
    && (!skill.branch || (state.job >= 2 && state.branch === skill.branch));
}

function skillCooldownOf(state, seconds) {
  return seconds * (state.branch === 'light' ? 0.85 : 1);
}

// ---- Idle ----
const OFFLINE_MIN_MS = 2 * 60000;   // shorter absences pay no offline reward
// #193: recommended combat power by stage = the power of the design §13 build there (src/balance.mjs rows);
// stages in between interpolate. tests/balance.test.mjs keeps this equal to the estimator.
const RECOMMENDED_POWER = [[1, 688], [10, 9202], [20, 23458], [21, 23963], [30, 41715], [40, 59134], [41, 59979], [50, 104127], [60, 140647]];
function recommendedPower(stage) {
  const rows = RECOMMENDED_POWER, i = rows.findIndex(([s]) => s >= stage);
  if (i <= 0) return rows[i < 0 ? rows.length - 1 : 0][1];
  const [s0, p0] = rows[i - 1], [s1, p1] = rows[i];
  return Math.round((p0 + (p1 - p0) * (stage - s0) / (s1 - s0)) / 100) * 100;
}

// Idle chest: each tick adds at most this, so time spent frozen/closed is paid only by the offline popup, never twice.
const CHEST_TICK_CAP = 65000;

// ---- Star bead packages (#196) ----
// A fake shop: the cards are shown and taps are counted, nothing is sold and no currency moves. Amounts sit
// around the 50-pull hard pity (5,000 beads); the prices are placeholders for the measurement, not decided.
const STAR_PACKS = [
  { id: 'small',  name: '작은 샘빛',   star: 600,   won: 4900 },
  { id: 'medium', name: '넉넉한 샘빛', star: 3300,  won: 24900 },
  { id: 'large',  name: '가득한 샘빛', star: 7000,  won: 49000 },
];

export {
  ENHANCE, PITY_N, PLUS_ODDS_MUL, PLUS_BONUS, SUMMON_PRICE, JOB_REQUIREMENTS, PROTECT_FROM,
  SHARD_TICKET_PRICE, SHARD_TICKET_WEAPON_LV, canBuyShardTicket,
  GACHA_RATE, PITY_SOFT, PITY_STEP, PITY_HARD, DUP_SHARDS, SHARD_NEED, ULT_GOLD_BASE,
  EARLY_FOREST_STAGES, MOB_MIX, WAVE_COUNTS, ELITE_FREE_STAGE, ELITE_CHANCE,
  ATK_PERIOD, ATK_RANGE, SKILL_LV_MAX, SKILL_LV_BONUS, TRAIN_MILE, TRAIN_TRACK,
  GEAR_GRADE_ODDS, WEAPON_QUALITY_ODDS, GEAR_PITY, GEAR_OFFLINE_RATE, GEAR_MAIL_DAYS, GEAR_MAIL_MAX, OFFLINE_MIN_MS, CHEST_TICK_CAP, STAR_PACKS,
  MAX_TARGETS, RANGED_BASIC_TARGETS, CASTER_BASIC_MUL, CASTER_BASIC_RADIUS,
  MOB_START_X, MOB_START_JITTER, MOB_WALK_SPEED, WAVE_ADVANCE_SEC, STEP_ADVANCE_SEC, MOB_DEATH_LINGER, WAVE_PACE, STEP_MIN_SEC, wavePaceOf, skillRankOfStar, heroSkillDef,
  MINE_BAT_SPEED_MUL, MINE_GOLEM_SPEED_MUL, MINE_GOBLIN_ATTACK_SEC, MINE_GOLEM_DAMAGE_MUL, MINE_KING_ARMOR_HP, MINE_KING_DAMAGE_MUL,
  SUPPORT_SKILL, SUPPORT_HEAL, SUPPORT_BUFF, TAUNT_CHANCE,
  RORO_SKILLS, RORO_EXTRA_SKILLS, roroSkillLearned, skillCooldownOf, RECOMMENDED_POWER, recommendedPower,
};
