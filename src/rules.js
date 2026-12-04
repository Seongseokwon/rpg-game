/* Shared game rules (#34): data and pure stat/power formulas.
 * Every function takes the save state explicitly, so the same file runs in the browser
 * (game.js wraps these with the live S), in Node tests and on the server.
 * Loaded as an ES module by Vite/Node/Deno (the Edge Function bundles it too). */

const SLOTS = ['helm','armor','weapon','gloves','boots','cape'];

const HEROES = {
  roro:     { name:'로로', role:'공격', el:'빛',  skill:'빛의 베기', cd:5, rare:4, motion:'melee',  target:'nearest', period:1.0, range:365, fly:false, concept:'여신의 축복을 받은 검의 아이' },
  danbi:    { name:'단비', role:'지원', el:'빛',  skill:'샘물 치유', cd:6.8, rare:2, motion:'caster', target:'cluster', period:1.5, range:400, fly:false, concept:'숲 샘물을 다루는 어린 치유사' },
  toto:     { name:'토토', role:'방어', el:'빛',  skill:'빛의 방패', cd:5.8, rare:3, motion:'melee',  target:'front',   period:1.6, range:350, fly:false, concept:'태양 문장의 작은 숲 수호자' },
  saebyeol: { name:'새별', role:'공격', el:'빛',  skill:'별빛 검무', cd:7.4, rare:4, motion:'melee',  target:'nearest', period:1.0, range:365, fly:false, concept:'별이 깃든 검의 전설 검사' },
  iseul:    { name:'이슬', role:'공격', el:'빛',  skill:'빛 화살',   cd:6.2, rare:1, motion:'ranged', target:'lowhp',   period:0.85,range:420, fly:false, concept:'이슬 맺힌 빛의 숲 궁수' },
  haram:    { name:'하람', role:'지원', el:'빛',  skill:'축복의 종', cd:7.0, rare:2, motion:'caster', target:'cluster', period:1.5, range:400, fly:false, concept:'축복의 종을 울리는 성소의 아이' },
  miri:     { name:'미리', role:'공격', el:'불',  skill:'불꽃 비',   cd:6.5, rare:2, motion:'caster', target:'cluster', period:1.4, range:400, fly:false, concept:'불꽃 비를 내리는 숲의 마법사' },
  tani:     { name:'탄이', role:'방어', el:'불',  skill:'불꽃 망치', cd:5.5, rare:3, motion:'melee',  target:'front',   period:1.8, range:350, fly:false, concept:'화덕을 지키는 든든한 대장장이' },
  noel:     { name:'노을', role:'공격', el:'불',  skill:'석양 폭발', cd:7.6, rare:4, motion:'caster', target:'cluster', period:1.35,range:410, fly:false, concept:'석양을 불꽃으로 부르는 전설 마법사' },
  bulssi:   { name:'불씨', role:'지원', el:'불',  skill:'화덕 가호', cd:6.9, rare:1, motion:'caster', target:'cluster', period:1.6, range:390, fly:false, concept:'화덕의 불씨를 지키는 광산의 아이' },
  hwasan:   { name:'화산', role:'공격', el:'불',  skill:'용암 돌진', cd:6.4, rare:2, motion:'melee',  target:'nearest', period:1.1, range:355, fly:false, concept:'용암처럼 밀어붙이는 광산 투사' },
  seori:    { name:'서리', role:'공격', el:'얼음', skill:'고드름 화살', cd:6.3, rare:2, motion:'ranged', target:'lowhp', period:0.85,range:420, fly:false, concept:'고드름 화살을 쏘는 차가운 숲 궁수' },
  bingha:   { name:'빙하', role:'방어', el:'얼음', skill:'얼음 방벽', cd:5.9, rare:3, motion:'melee',  target:'front',   period:1.7, range:350, fly:false, concept:'얼음 방패로 앞줄을 막는 수호자' },
  nunhwa:   { name:'눈꽃', role:'지원', el:'얼음', skill:'눈보라 춤', cd:7.5, rare:4, motion:'caster', target:'cluster', period:1.45,range:410, fly:false, concept:'눈보라를 춤으로 부르는 전설의 무희' },
  chani:    { name:'찬이', role:'지원', el:'얼음', skill:'냉기 숨결', cd:6.7, rare:1, motion:'caster', target:'cluster', period:1.55,range:400, fly:false, concept:'찬 숨결로 아군을 감싸는 숲의 아이' },
  sujeong:  { name:'수정', role:'공격', el:'얼음', skill:'수정 창',   cd:6.6, rare:2, motion:'ranged', target:'nearest', period:0.9, range:410, fly:false, concept:'수정 창으로 찌르는 광산의 창수' },
  haneul:   { name:'하늘', role:'공격', el:'번개', skill:'번개 창',  cd:8.1, rare:4, motion:'ranged', target:'lowhp',   period:0.7, range:430, fly:true,  concept:'날개를 펴고 번개 창을 던지는 숲의 순찰자' },
  hari:     { name:'하루', role:'공격', el:'번개', skill:'별 화살',   cd:6.4, rare:3, motion:'ranged', target:'lowhp',   period:0.75,range:425, fly:false, concept:'별이 깃든 화살을 쏘는 창공의 궁수' },
  byeorak:  { name:'벼락', role:'방어', el:'번개', skill:'뇌전 방패', cd:5.8, rare:2, motion:'melee',  target:'front',   period:1.65,range:350, fly:false, concept:'번개가 서린 방패로 막는 수호자' },
  eunbit:   { name:'은빛', role:'지원', el:'번개', skill:'정전기 치유',cd:6.8, rare:1, motion:'caster', target:'cluster', period:1.5, range:400, fly:false, concept:'은빛 정전기로 상처를 다스리는 숲의 치유사' },
  gureum:   { name:'구름', role:'지원', el:'번개', skill:'구름 사슬', cd:7.2, rare:2, motion:'caster', target:'cluster', period:1.4, range:405, fly:true,  concept:'구름 사슬로 적을 묶는 하늘 정령' },
};

const GRADE_STAT = { 1:0.85, 2:1.00, 3:1.15, 4:1.35 };

const STAR_ATK_HP = 0.20;
const STAR_ULT_ATK_HP = 0.40;
const STAR_MAX = 10;
const TRAIN_SHARE = 0.15;

const SKINS = [
  { id:'miri-base', hero:'miri', tier:'기본', name:'샘빛 로브', atk:1, hp:0, crit:0, star:0, gold:0, tint:null, acc:null },
  { id:'miri-rare', hero:'miri', tier:'희귀', name:'노을 마녀', atk:0, hp:2.5, crit:0, star:2000, gold:80000, tint:'rgba(255,110,30,0.40)', acc:'hat' },
  { id:'miri-lim',  hero:'miri', tier:'한정', name:'한여름 불꽃', atk:0, hp:0, crit:1.5, star:5000, gold:250000, tint:'rgba(255,70,20,0.45)', acc:'flame' },
  { id:'tani-base', hero:'tani', tier:'기본', name:'화덕 앞치마', atk:0, hp:2, crit:0, star:0, gold:0, tint:null, acc:null },
  { id:'tani-rare', hero:'tani', tier:'희귀', name:'금빛 대장장이', atk:2, hp:0, crit:0, star:2000, gold:80000, tint:'rgba(230,180,40,0.40)', acc:'spark' },
  { id:'tani-lim',  hero:'tani', tier:'한정', name:'용암 제련사', atk:0, hp:4, crit:0, star:5000, gold:250000, tint:'rgba(255,70,25,0.42)', acc:'ember' },
  { id:'haneul-base', hero:'haneul', tier:'기본', name:'숲의 순찰', atk:0, hp:0, crit:1, star:0, gold:0, tint:null, acc:null },
  { id:'haneul-rare', hero:'haneul', tier:'희귀', name:'창공의 사수', atk:2, hp:0, crit:0, star:2000, gold:80000, tint:'rgba(70,170,255,0.38)', acc:'bow' },
  { id:'haneul-lim',  hero:'haneul', tier:'한정', name:'별빛 날개', atk:0, hp:0, crit:2, star:5000, gold:250000, tint:'rgba(180,120,255,0.42)', acc:'star' },
  { id:'saebyeol-xmas', hero:'saebyeol', tier:'크리스마스', name:'성야의 기사', atk:2, hp:0, crit:0, star:5000, gold:250000, tint:null, acc:null, image:'saebyeolXmas' },
  { id:'noel-xmas', hero:'noel', tier:'크리스마스', name:'산타 마법사', atk:0, hp:4, crit:0, star:5000, gold:250000, tint:null, acc:null, image:'noelXmas' },
  { id:'nunhwa-xmas', hero:'nunhwa', tier:'크리스마스', name:'눈의 공주', atk:0, hp:0, crit:2, star:5000, gold:250000, tint:null, acc:null, image:'nunhwaXmas' },
  { id:'haneul-xmas', hero:'haneul', tier:'크리스마스', name:'루돌프 순찰자', atk:2, hp:0, crit:0, star:5000, gold:250000, tint:null, acc:null, image:'haneulXmas' },
];

const SKIN_SET = {
  miri:   { name:'미리 의상 모음', atk:2, hp:0, crit:0 },
  tani:   { name:'탄이 의상 모음', atk:0, hp:3, crit:0 },
  haneul: { name:'하늘 의상 모음', atk:0, hp:0, crit:2 },
  saebyeol: { name:'새별 의상 모음', atk:2, hp:0, crit:0 },
  noel:   { name:'노엘 의상 모음', atk:0, hp:4, crit:0 },
  nunhwa: { name:'눈화 의상 모음', atk:0, hp:0, crit:2 },
};

const MILE = {
  helm:   [0,400,900,1550,2450,3850],
  armor:  [0,50,110,190,300,470],
  weapon: [0,60,135,235,375,585],
  gloves: [0,1.5,3.5,6.0,9.5,14.5],
  boots:  [0,2.0,4.5,7.5,11.5,17.5],
  cape:   [0,4.0,9.0,15.5,24.5,37.5],
};
const MS_LV = [0,5,10,15,20,25];

function slotStat(slot, lv) {
  const vals = MILE[slot];
  if (lv <= 0) return 0;
  if (lv >= 25) return vals[5];
  for (let i = 0; i < 5; i++) {
    if (lv <= MS_LV[i+1]) {
      const t = (lv - MS_LV[i]) / (MS_LV[i+1] - MS_LV[i]);
      return vals[i] + t * (vals[i+1] - vals[i]);
    }
  }
  return vals[5];
}

const TRAIN_DEFS = {
  atk:  { name:'공격력',     base:80,  ratio:1.07, late:1.01, cap:250, kind:'flat', unit:'' },
  hp:   { name:'체력',       per:18,   base:70,  ratio:1.08, cap:null, kind:'flat', unit:'' },
  crit: { name:'치명타 확률', per:0.20, base:180, ratio:1.10, cap:40,   kind:'pct',  unit:'%' },
  cdmg: { name:'치명타 피해', per:1.2,  base:150, ratio:1.09, cap:200,  kind:'pct',  unit:'%' },
  aspd: { name:'공격 속도',   per:0.30, base:200, ratio:1.11, cap:50,   kind:'pct',  unit:'%' },
};

const TRAIN_KNEE = 150;
const TRAIN_KEYS = ['atk','hp','crit','cdmg','aspd'];

function trainCost(key, level) {
  const d = TRAIN_DEFS[key];
  // Past TRAIN_KNEE the ratio flattens (d.late) so the cap stays reachable.
  const late = d.late ? Math.max(0, level - TRAIN_KNEE) : 0;
  return Math.max(1, Math.floor(d.base * Math.pow(d.ratio, level - late) * Math.pow(d.late || 1, late)));
}

function trainCapLevel(key) {
  const d = TRAIN_DEFS[key];
  if (key==='atk') return 250;
  if (d.cap == null) return 9999;
  return Math.floor(d.cap / d.per + 1e-9);
}

function trainAtkGain(i) {
  if (i < 50) return 1.2;
  if (i < 100) return 0.8;
  if (i < 150) return 0.5;
  if (i < 200) return 0.3;
  return 0.15;
}

function trainAtkValue(lv) {
  const cap = trainCapLevel('atk');
  lv = Math.max(0, Math.min(cap, lv||0));
  let v = 0;
  for (let i = 0; i < lv; i++) v += trainAtkGain(i);
  if (lv>=50) v += 2;
  if (lv>=100) v += 2;
  if (lv>=150) v += 3;
  if (lv>=200) v += 3;
  if (lv>=250) v += 3;
  return v;
}

function heroRareOf(id) { return (id !== 'roro' && HEROES[id] && HEROES[id].rare) || 2; }
function hasSkinSetOf(s, hero) { return SKINS.filter(k => k.hero===hero).every(k => !!(s.skins && s.skins[k.id])); }
function skinBonusOf(s) {
  let atk=0, hp=0, crit=0;
  for (const k of SKINS) {
    if (!(s.skins && s.skins[k.id])) continue;
    atk += k.atk; hp += k.hp; crit += k.crit;
  }
  for (const hero of Object.keys(SKIN_SET)) {
    if (!hasSkinSetOf(s, hero)) continue;
    atk += SKIN_SET[hero].atk; hp += SKIN_SET[hero].hp; crit += SKIN_SET[hero].crit;
  }
  return { atk, hp, crit };
}
// Dropped gear (#33). Enhancement level, pity and plus-ticket extra stay on the slot; an equipped item adds
// a base stat on top, set by its grade and item level (the stage it dropped on). A slot with no item wears the
// plain starter piece (base 0), so saves from before drops keep their exact stats.
const GEAR_GRADES = [null,
  { name:'일반', mul:1.0 },
  { name:'희귀', mul:1.5 },
  { name:'영웅', mul:2.0 },
  { name:'전설', mul:2.6 },
];
const WEAPON_QUALITIES = [null,
  { name:'하급', mul:1.00 },
  { name:'중급', mul:1.02 },
  { name:'상급', mul:1.04 },
  { name:'최상급', mul:1.06 },
];
const GEAR_BASE_RATIO = 0.13;  // slot base = 13% of the +5 milestone stat
const GEAR_ILV_GROWTH = 0.1;   // +10% of the base per item level above 1
const GEAR_ILV_MAX = 60;       // item level is a stage number; 60 is the last planned stage
const GEAR_BAG_MAX = 60;
function validGearItem(it, slot = it?.slot) {
  return !!it && typeof it === 'object' && Number.isInteger(it.grade) && it.grade >= 1 && it.grade < GEAR_GRADES.length
    && Number.isInteger(it.ilv) && it.ilv >= 1 && it.ilv <= GEAR_ILV_MAX
    && (it.quality === undefined || (slot === 'weapon' && Number.isInteger(it.quality)
      && it.quality >= 1 && it.quality < WEAPON_QUALITIES.length));
}
function gearItemStat(slot, grade, ilv, quality = 1) {
  const qualityMul = slot === 'weapon' ? WEAPON_QUALITIES[quality].mul : 1;
  return MILE[slot][1] * GEAR_BASE_RATIO * (1 + GEAR_ILV_GROWTH * (ilv - 1)) * GEAR_GRADES[grade].mul * qualityMul;
}
function equippedItemStatOf(s, slot) {
  const it = s.gear[slot] && s.gear[slot].item;
  return validGearItem(it, slot) ? gearItemStat(slot, it.grade, it.ilv, it.quality) : 0;
}
function gearStatOf(s, slot) {
  const g = s.gear[slot];
  // A broken slot (only saves from before #31) loses its enhancement, never the item's base stat.
  return (g.broken ? 0 : slotStat(slot, g.lv) + (g.extra || 0)) + equippedItemStatOf(s, slot);
}
function trainLv(s, key) { return (s.train && s.train[key]) || 0; }
function trainRawOf(s, key) {
  const d = TRAIN_DEFS[key];
  const lv = trainLv(s, key);
  if (key==='atk') return trainAtkValue(lv);
  let v = d.per * lv;
  if (d.cap != null) v = Math.min(d.cap, v);
  return v;
}
function trainMilestonePctOf(s, key) {
  // ATK uses small flat milestone bonuses in trainAtkValue, not a percent that stacks with gear.
  if (key==='atk') return 0;
  const lv = trainLv(s, key);
  let pct = 0;
  if (lv>=50) pct += 1;
  if (lv>=100) pct += 1;
  if (lv>=150) pct += 1;
  if (lv>=200) pct += 2;
  if (lv>=250) pct += 2;
  if (lv>=300) pct += 2;
  return pct;
}
function trainTrackPctOf(s) {
  const tot = TRAIN_KEYS.reduce((a, k) => a + trainLv(s, k), 0);
  let pct = 0;
  if (tot>=50) pct += 1;
  if (tot>=100) pct += 1;
  if (tot>=200) pct += 2;
  if (tot>=400) pct += 2;
  if (tot>=600) pct += 3;
  return pct;
}
function trainBonusOf(s) {
  const all = trainTrackPctOf(s)/100;
  const hpM = trainMilestonePctOf(s, 'hp')/100 + all;
  return {
    atk: trainAtkValue(trainLv(s, 'atk')),
    hp: trainRawOf(s, 'hp') * (1+hpM),
    crit: trainRawOf(s, 'crit')/100,
    cdmg: trainRawOf(s, 'cdmg')/100,
    aspd: trainRawOf(s, 'aspd')/100,
  };
}
function playerStatsOf(s) {
  const atk = 18 + s.level * 2 + gearStatOf(s, 'weapon');
  const hp  = 180 + s.level * 18 + gearStatOf(s, 'helm');
  const def = 4 + s.level + gearStatOf(s, 'armor');
  const crit = 0.08 + gearStatOf(s, 'gloves') / 100;
  const aspd = gearStatOf(s, 'boots') / 100;
  const sk   = gearStatOf(s, 'cape') / 100;
  let n5=0,n10=0,n15=0,n20=0,n25=0;
  for (const slot of SLOTS) {
    const lv = s.gear[slot].broken ? 0 : s.gear[slot].lv;
    if (lv>=5) n5++; if (lv>=10) n10++; if (lv>=15) n15++; if (lv>=20) n20++; if (lv>=25) n25++;
  }
  let atkP = 0, skP = sk + (s.job>=1 ? 0.15 : 0);
  if (n25===6) skP += 0.40;
  else if (n20>=6) { atkP += 0.15; skP += 0.25; }
  else if (n20>=3) atkP += 0.15;
  else if (n15>=6) { atkP += 0.10; skP += 0.18; }
  else if (n15>=3) atkP += 0.10;
  else if (n10>=6) { atkP += 0.06; skP += 0.12; }
  else if (n10>=3) atkP += 0.06;
  else if (n5>=6) { atkP += 0.03; skP += 0.05; }
  else if (n5>=3) atkP += 0.03;
  const sb = skinBonusOf(s);
  const tb = trainBonusOf(s);
  const gearAtk = atk * (1 + atkP);
  const skinAtkMul = 1 + sb.atk/100;
  const skinHpMul = 1 + sb.hp/100;
  return {
    gearAtk,
    trainAtk: tb.atk,
    atk: gearAtk * skinAtkMul + tb.atk,
    hp: (hp + tb.hp) * skinHpMul,
    def: def * (s.branch==='guard' ? 1.2 : 1), crit: Math.min(0.75, crit + sb.crit/100 + tb.crit),
    aspd: Math.min(0.7, aspd + tb.aspd),
    cdmg: 1.8 + tb.cdmg,
    sk: skP, skin: sb, train: tb,
    baseAtk: gearAtk * skinAtkMul,
    baseHp: hp * skinHpMul,
  };
}
function heroStarMulOf(s, id) {
  if (id==='roro') return 1;
  const star = Math.max(1, Math.min(STAR_MAX, (s.owned[id] && s.owned[id].star) || 1));
  const mid = Math.max(0, Math.min(4, star-1));
  const ult = Math.max(0, star-5);
  return 1 + STAR_ATK_HP * mid + STAR_ULT_ATK_HP * ult;
}
function elCountOf(s, el) { return (s.party||[]).filter(id => HEROES[id] && HEROES[id].el===el).length; }
function elemBonusOf(s) { return s.branch==='elem' ? 0.10 : 0; }
function elAtkMulOf(s, id) {
  const el = HEROES[id] && HEROES[id].el;
  if (!el) return 1;
  const n = elCountOf(s, el);
  return (n>=3 ? 1.20 : n>=2 ? 1.10 : 1) + (n>=2 ? elemBonusOf(s) : 0);
}
function heroCombatStatsOf(s, id) {
  const st = playerStatsOf(s);
  const el = elAtkMulOf(s, id);
  const star = heroStarMulOf(s, id);
  const skinMul = 1 + ((st.skin && st.skin.atk) || 0)/100;
  const gearPart = (st.gearAtk || st.baseAtk || 0) * skinMul;
  const trainPart = st.trainAtk || (st.train && st.train.atk) || 0;
  if (id==='roro') {
    return { atk: (gearPart + trainPart) * el, hp: st.hp, def: st.def, crit: st.crit, aspd: st.aspd, cdmg: st.cdmg, sk: st.sk };
  }
  const grade = GRADE_STAT[heroRareOf(id)] || 1;
  const atk = (gearPart * star * el + trainPart * TRAIN_SHARE * star) * grade;
  const tHp = (st.train && st.train.hp) || 0;
  const hp = (st.baseHp + tHp * TRAIN_SHARE) * star * grade;
  return { atk, hp, def: st.def, crit: st.crit, aspd: st.aspd, cdmg: st.cdmg, sk: st.sk };
}

// ---- Monster scaling (design §13) and player EXP. Pure; game.js, Node tests and src/balance.mjs share these. ----
const MOB_HP_BASE = 120;
const MOB_ATK_BASE = 9;
const MOB_STEP_K = 0.05;
const MOB_WALL_21 = 1.6;
const MOB_WALL_41 = 1.6;
const MOB_MINI_MUL = 7.5;
const MOB_STAGE_MUL = 11;
const MOB_REGION_MUL = 16;
// #75 (owner decision F-2, 2026-11-25): each region's end boss gets a little less HP and a little more time,
// so the wall at 20 / 40 / 60 stays about one growth step instead of growing 1x -> 2x -> 3x the timer.
// Index 0 = stage 20 (keeps the 30 s timer), 1 = stage 40, 2 = stage 60.
// GS-023: the next F-2 step. With the §13 growth (src/balance.mjs, skills left out) each region boss now dies in
// about 0.87 of its timer instead of 1.0-1.24, so the planned growth clears it: 16 -> 14, 12.5 -> 10.5 with
// 40 -> 45 s, 10.5 -> 8.5 with 48 -> 55 s.
const REGION_BOSS_HP_MUL = [14, 10.5, 8.5];
const REGION_BOSS_TIME = [30, 45, 55];
// #195: shields are first-clear campaign mechanics. Damage can still get through each shield.
const REGION_BOSS_PATTERNS = {
  20: { thresholds: [0.65, 0.30], damageMul: 0.20, seconds: 8, actions: ['element'] },
  40: { thresholds: [0.65], damageMul: 0.10, seconds: Infinity, actions: ['guard', 'support'] },
  60: { thresholds: [0.50], damageMul: 0.25, seconds: 8, actions: ['ranged'] },
};
// #221: lighter first-clear shields on forest stage bosses, so the lineup matters before the region boss.
// `any`: one listed action breaks the shield (region patterns need every action). Boss HP and timers stay as they are;
// on the design build a matching party lands near 0.55 of the timer and any other party near 0.8-0.85 (npm run balance).
const STAGE_BOSS_PATTERNS = {
  5:  { thresholds: [0.50], damageMul: 0.2, seconds: 16, actions: ['element'], name: '이끼 보호막', tip: '추천: 같은 속성 동료 2명' },
  10: { thresholds: [0.50], damageMul: 0.2, seconds: 16, actions: ['guard', 'support'], any: true, name: '가시 보호막', tip: '추천: 방어형이나 지원형 동료' },
  15: { thresholds: [0.50], damageMul: 0.2, seconds: 16, actions: ['element'], name: '이끼 보호막', tip: '추천: 같은 속성 동료 2명' },
};
function regionBossPattern(stage, step) {
  return step === stageStepCount(stage) ? (REGION_BOSS_PATTERNS[stage] || STAGE_BOSS_PATTERNS[stage]) : undefined;
}
function regionBossPhase(pattern, hpRatio) {
  return pattern.thresholds.filter(threshold => hpRatio <= threshold).length;
}
function regionBossSkillAction(pattern, state, id, skill) {
  const hero = HEROES[id];
  if (pattern.actions.includes('element') && skill.mul && elCountOf(state, hero.el) >= 2) return 'element';
  if (pattern.actions.includes('guard') && (skill.defBuff || hero.role === '방어')) return 'guard';
  if (pattern.actions.includes('support') && (skill.heal || skill.buff)) return 'support';
  if (pattern.actions.includes('ranged') && skill.mul && hero.motion === 'ranged') return 'ranged';
  return null;
}
// GS-023: mini and stage bosses per region. Region 3 (41-60, not open yet) outgrows the §13 growth there, so its
// bosses get 0.78 of the HP (50-10 mid-boss 1.13 -> about 0.88 of the 30 s timer).
const BOSS_HP_REGION_MUL = [1, 1, 0.78];

function isRegionBossStage(stage) {
  return stage === 20 || stage === 40 || stage === 60;
}
function mobGrowth(stage) {
  stage = Math.max(1, stage||1);
  const g1 = 1.13, g2 = 1.06, g3 = 1.045;
  if (stage <= 20) return Math.pow(g1, stage-1);
  if (stage <= 40) return Math.pow(g1, 19) * MOB_WALL_21 * Math.pow(g2, stage-21);
  return Math.pow(g1, 19) * MOB_WALL_21 * Math.pow(g2, 19) * MOB_WALL_41 * Math.pow(g3, stage-41);
}
function mobStepMul(step) {
  return 1 + (Math.max(1, step||1)-1) * MOB_STEP_K;
}
function mobScale(stage, step) {
  return mobGrowth(stage) * mobStepMul(step <= 1 ? 1 : canonicalStep(stage, step));
}
// #75 follow-up (owner, 2026-11-26: "raise monster HP"): normal waves ran 1-4 s against the 3-6 s goal because
// players outgrow the §13 table early on. Wave monsters (normal and elite, kind 'normal') get extra HP by
// stage, read off these [stage, multiplier] points with straight lines between them; bosses do not.
// GS-030: every §13 row of src/balance.mjs (one normal wave as played: kills with skills, monster mix and
// elites, plus the walk between waves) is set to about 5.5 s, inside the 5-8 s goal. Measured in the game at
// 7 s in this model, waves ran about 8 s (wind-up, hit-stop and uneven deaths are not modelled), so 5.5 s here
// lands near 6.5 s in play. GS-023: the points at 21 and 41 are only about 1.65x those at 20 and 40 (were
// about 2x), so the x1.6 barrier and the wave bump no longer stack into a 3.3x wall; the first step of 21 / 41
// stays just heavier than the last normal step of 20 / 40, and those two rows sit at about 4.8 s. Each row samples a different
// step (1, 10 or 20), so neighbouring points differ more than the stages' difficulty does.
// GS-024: stage 10 went 2.7 -> 2.1 once the welcome mail shrank; a new player clears stage-10 waves as fast as
// with the old mail (src/newplayer.mjs, about 1.8 s), the rest of the old bump only covered the mail.
const WAVE_HP_KNOTS = [[1, 0.59], [10, 1.96], [20, 0.66], [21, 1.1], [30, 0.81], [40, 0.44], [41, 0.73], [50, 0.61], [60, 0.34]];
function waveHpMul(stage) {
  const s = Math.max(1, stage || 1), k = WAVE_HP_KNOTS;
  for (let i = 1; i < k.length; i++) {
    const [a, x] = k[i - 1], [b, y] = k[i];
    if (s <= b) return x + (y - x) * (s - a) / (b - a);
  }
  return k[k.length - 1][1];
}
function regionIndexOf(stage) { return Math.min(2, Math.max(0, Math.ceil(Math.max(1, stage||1) / 20) - 1)); }
function mobKindMul(kind, stage) {
  if (kind === 'mini') return MOB_MINI_MUL * BOSS_HP_REGION_MUL[regionIndexOf(stage)];
  if (kind === 'stage') return MOB_STAGE_MUL * BOSS_HP_REGION_MUL[regionIndexOf(stage)];
  if (kind === 'king' || kind === 'region') return REGION_BOSS_HP_MUL[regionIndexOf(stage)];
  return 1;
}
function mobHp(type, elite, kind, stage, step) {
  let hp = MOB_HP_BASE * mobScale(stage, step) * mobKindMul(kind, stage);
  if (kind === 'normal') hp *= waveHpMul(stage);
  if (type === 'mushroom') hp *= 0.9;
  if (type === 'wolf') hp *= 1.25;
  if (elite) hp *= 2.3;
  return Math.max(1, Math.floor(hp));
}
function mobAtkValue(elite, boss, kind, stage, step) {
  let atk = MOB_ATK_BASE * mobScale(stage, step);
  if (elite) atk *= 1.6;
  if (boss) atk *= (kind === 'king' || kind === 'region' || isRegionBossStage(stage)) ? 2.6 : 2.2;
  return atk;
}
// Campaign stages grow in length. The canonical 20-step scale keeps legacy leaderboard scores comparable.
function stageStepCount(stage) { return stage <= 10 ? 10 : stage <= 20 ? 15 : 20; }
function stageMidBossStep(stage) { return stage <= 10 ? 5 : stage <= 20 ? 8 : 10; }
function isBossStep(stage, step) { return step === stageMidBossStep(stage) || step === stageStepCount(stage); }
function canonicalStep(stage, step) { return Math.ceil(step * 20 / stageStepCount(stage)); }
// Campaign boss waves: a mid-boss and a final stage or region boss.
function miniBossType(stage) {
  if (stage <= 7) return 'slime';
  if (stage <= 14) return 'mushroom';
  return 'wolf';
}
function bossKindAt(stage, step) {
  return (step === stageStepCount(stage) && isRegionBossStage(stage)) ? 'king' : (step === stageStepCount(stage) ? 'stage' : 'mini');
}
function bossTypeAt(stage, step) {
  const kind = bossKindAt(stage, step);
  return kind === 'king' ? 'kingslime' : (kind === 'mini' ? miniBossType(stage) : (stage >= 15 ? 'wolf' : 'slime'));
}
// Region bosses (step 20 of stages 20/40/60) use MOB_REGION_MUL (x16) as design §13 says; they used the
// stage-boss x11 before the owner's decision on PR #51.
function bossHpAt(stage, step) {
  const kind = bossKindAt(stage, step), type = bossTypeAt(stage, step);
  return mobHp(type === 'kingslime' ? 'slime' : type, false, kind, stage, step);
}
const BOSS_TIME_LIMIT = 30; // campaign boss timer, seconds (mini and stage bosses; region bosses: REGION_BOSS_TIME)
function bossTimeLimit(stage, step) {
  return bossKindAt(stage, step) === 'king' ? REGION_BOSS_TIME[regionIndexOf(stage)] : BOSS_TIME_LIMIT;
}
// EXP: preserve approximately the old total per stage; level L needs 20 x L to reach L + 1.
function stepClearExp(stage) { return Math.round((8 + stage) * 20 / stageStepCount(stage)); }
function expToNext(level) { return level * 20; }

// shortcut: 21-40 reuse region-1 monsters; add region monsters before opening 41+.
const STAGE_OPEN = 40;
// Leaderboard scores use the former 20-step scale so existing scores remain comparable.
function stageScoreOf(s) { const h = s.highest || {}; return (h.stage || 0) * 100 + (s.ver >= 6 ? canonicalStep(h.stage, h.step || 0) : (h.step || 0)); }

// Nickname (owner decision): Korean 2-10 chars, otherwise English/digits 4-16; must contain a letter.
const NICK_RESERVED = /(운영|관리자|어드민|admin|official|staff|^gm|gm$)/i;
const NICK_BLOCKED = /(시발|씨발|ㅅㅂ|병신|좆|개새|fuck|shit|bitch)/i; // shortcut: minimal list, extend with reports
function nicknameError(raw) {
  const name = String(raw ?? '').trim();
  if (!/^[가-힣A-Za-z0-9]+$/.test(name)) return '한글, 영문, 숫자만 쓸 수 있습니다.';
  if (!/[가-힣A-Za-z]/.test(name)) return '글자를 하나 이상 넣어 주세요.';
  if (/[가-힣]/.test(name) ? (name.length < 2 || name.length > 10) : (name.length < 4 || name.length > 16))
    return /[가-힣]/.test(name) ? '한글이 들어가면 2~10자입니다.' : '영문·숫자는 4~16자입니다.';
  if (NICK_RESERVED.test(name)) return '운영진으로 오해될 수 있는 이름은 쓸 수 없습니다.';
  if (NICK_BLOCKED.test(name.replace(/[0-9]/g, ''))) return '쓸 수 없는 단어가 들어 있습니다.';
  return null;
}
// Every account starts with a server-made name 'u_' + Seoul date + digits (ensure_nickname). Chosen names cannot
// contain '_', so a temporary name never collides with one and stays recognisable until the player picks a name.
function tempNickname(name) { return /^u_\d+$/.test(String(name ?? '')); }

// Combat power v1 (#34 owner decision): floor(10 * sqrt(offense * survival)).
// Doubling every stat doubles power; offense and survival must grow together.
const POWER_VER = 1;
function powerV1(s) {
  let offense = 0, survival = 0;
  for (const id of s.party || []) {
    if (!HEROES[id]) continue;
    const c = heroCombatStatsOf(s, id);
    const critMul = 1 + c.crit * (c.cdmg - 1);
    const aspdMul = 1 / Math.max(0.3, 1 - c.aspd);
    const skillMul = 1 + 0.2 * (0.35 + c.sk);
    offense += c.atk / (HEROES[id].period || 1) * critMul * aspdMul * skillMul;
    survival += c.hp * (1 + c.def / 100);
  }
  return Math.floor(10 * Math.sqrt(offense * survival));
}
// Cheat ceiling: best party of maxed content (level 1000, all +25 with full plus extra and a level-60 legend item, training caps,
// every skin, 10-star companions, any job branch) x1.5 margin. Brute force over parties; run once.
function powerCeiling() {
  const ids = Object.keys(HEROES).filter(id => id !== 'roro');
  const gear = Object.fromEntries(SLOTS.map(k => {
    const item = { grade: GEAR_GRADES.length - 1, ilv: GEAR_ILV_MAX };
    if (k === 'weapon') item.quality = WEAPON_QUALITIES.length - 1;
    return [k, { lv: 25, broken: false, extra: 0.5 * slotStat(k, 25), item }];
  }));
  const train = Object.fromEntries(TRAIN_KEYS.map(k => [k, Math.min(trainCapLevel(k), 300)]));
  const owned = Object.fromEntries(['roro', ...ids].map(id => [id, { star: STAR_MAX }]));
  const skins = Object.fromEntries(SKINS.map(k => [k.id, true]));
  let best = 0;
  for (const branch of ['light', 'guard', 'elem'])
    for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) for (let c = b + 1; c < ids.length; c++)
      best = Math.max(best, powerV1({ level: 1000, job: 2, branch, gear, train, owned, skins, party: ['roro', ids[a], ids[b], ids[c]] }));
  return Math.ceil(best * 1.5);
}

// Save format version. game.js stamps it on every save and the cloud runtime sends it on every read
// (sync.readServer(SAVE_VER)), so raising it here moves both together (#59). Raise it only with a migration in
// game.js; the server refuses reads from clients whose SAVE_VER is below the stored save_ver.
const SAVE_VER = 7;
// #92: the server refuses a save closer than this to the account's last one (429, nothing lost: the device resends).
// Enforced in write_game_save (supabase/migrations/20261128000000_save_rate_limit.sql); keep the two equal. The
// client's own debounce is 3 s, so normal play stays under it.
const SAVE_MIN_INTERVAL_MS = 2000;

// App version and update policy (#37). The app version itself is package.json "version" (injected at build).
// SAVE_VER is a separate integer for the save format; never compare the two.
// Pre-launch the app is 0.x (1.0.0 is the official launch). Raise MIN_CLIENT_VERSION only for an incompatible change
// (save format) or to retire old clients; FORCE_UPDATE marks a critical fix (a higher major is always forced).
// The server reads the same values and refuses saves from apps below MIN_CLIENT_VERSION.
const MIN_CLIENT_VERSION = '0.0.0';
const FORCE_UPDATE = false;
// Clients that predate the version field (#37) were all built as 1.0.0, before the 0.x reset.
const LEGACY_CLIENT_VERSION = '1.0.0';
function parseVersion(v) {
  const m = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.exec(String(v ?? ''));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
// -1, 0 or 1; null when either side is not a plain major.minor.patch.
function compareVersions(a, b) {
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
function versionManifest(version) {
  return { version, forceUpdate: FORCE_UPDATE, minClientVersion: MIN_CLIENT_VERSION };
}
// 'none' (same, older or unreadable), 'soft' (apply quietly at a safe moment) or 'force'.
// A higher remote major forces even if the release forgot forceUpdate.
function updateKind(current, manifest) {
  const remote = manifest && manifest.version;
  if (compareVersions(current, remote) !== -1) return 'none';
  const min = manifest.minClientVersion;
  if (manifest.forceUpdate === true || parseVersion(remote)[0] > parseVersion(current)[0] || compareVersions(current, min) === -1) return 'force';
  return 'soft';
}
function clientVersionSupported(version) {
  const c = compareVersions(version == null ? LEGACY_CLIENT_VERSION : version, MIN_CLIENT_VERSION);
  return c !== null && c >= 0;
}

/* ===== Economy (#67 B-1) =====
   Every currency source the game pays out, shared so the save server can bound how much gold, stone and star
   a save may gain. The game reads these same tables; change a reward here and the server bound follows. */
const KILL_GOLD_PER_STAGE = 8;
const KILL_STONE_CHANCE = 0.08;   // 1 stone
const STEP_GOLD_PER_STAGE = 30;
function stepStoneOf(stage) { return 1 + Math.floor((stage - 1) / 10); }
const BOSS_REWARD = {
  region: { gold:5000, stone:80, star:40 },   // step 20 of a region boss stage (20, 40, 60)
  stage:  { gold:800,  stone:10, star:8 },    // other step 20 bosses
  mini:   { gold:400,  stone:6,  star:5 },    // step 10
};
// GS-022: the boss bonus of a step clear. A final boss on a stage already cleared (the end-of-content
// 19 <-> 20 loop on the last open stage) pays no bonus: the step's normal reward only.
function bossRewardOf(stage, step, cleared) {
  if (step === stageStepCount(stage)) return cleared ? null : (isRegionBossStage(stage) ? BOSS_REWARD.region : BOSS_REWARD.stage);
  return step === stageMidBossStep(stage) ? BOSS_REWARD.mini : null;
}
const FIRST_CLEAR_GOLD_PER_STAGE = 80;
const FIRST_CLEAR_STAR = 5;
// GS-024: extra first-clear reward on the first stages, paid instead of a big welcome mail so early growth
// comes from playing. Stage -> { gold, stone, star }.
const STAGE_FIRST_CLEAR_BONUS = {
  1: { gold: 2000, stone: 20, star: 20 },
  2: { gold: 3000, stone: 25, star: 20 },
  3: { gold: 4000, stone: 30, star: 20 },
  4: { gold: 5000, stone: 35, star: 20 },
  5: { gold: 6000, stone: 40, star: 20 },
};
function firstClearRewardOf(stage) {
  const b = STAGE_FIRST_CLEAR_BONUS[stage] || {};
  return { gold: FIRST_CLEAR_GOLD_PER_STAGE * stage + (b.gold || 0), stone: b.stone || 0, star: FIRST_CLEAR_STAR + (b.star || 0) };
}
const OFFLINE_STEPS_PER_HOUR = 100;
const OFFLINE_STAR_PER_HOUR = 15;
const OFFLINE_CAP_HOURS = 8;   // the offline popup pays at most this many hours
const IDLE_GOLD_PER_STAGE = 110;   // linear rate for chests and the server's backwards-compatible bounds
const OFFLINE_GOLD_KNEE = 20;
const OFFLINE_GOLD_LATE_RATE = 0.5;
function offlineGoldFor(hours, stage) {
  const scaledStage = Math.min(stage, OFFLINE_GOLD_KNEE) + Math.max(0, stage - OFFLINE_GOLD_KNEE) * OFFLINE_GOLD_LATE_RATE;
  return Math.floor(hours * OFFLINE_STEPS_PER_HOUR * IDLE_GOLD_PER_STAGE * scaledStage);
}
const CHEST_FILL_MS = 30 * 60000;
const CHEST_MAX = 4;
const CHEST_CHARGES_PER_HOUR = 3600000 / CHEST_FILL_MS;
// #202: claiming the idle chest by hand pays this much extra. The chest fills only while the page is alive and at
// the offline rate, so an hour of watching was worth an hour away plus the kills on screen -- a tie the moment the
// chest sat full (CHEST_MAX is two hours' worth). The bonus makes pressing it strictly better than closing the app
// without touching the offline reward itself. econHourlyCap and econEventAllowance below allow for it.
const CHEST_CLAIM_BONUS = 0.2;
// 7.5 star a charge, which the old floor rounded down to 7; the bonus brings it to exactly 9. The client pays this
// and the server allows this, so a real claim never trips economyViolation.
const CHEST_STAR_PER_CHARGE = Math.floor(0.5 * OFFLINE_STAR_PER_HOUR * (1 + CHEST_CLAIM_BONUS));
// What one claim of `n` idle chest charges pays at `stage`. Both the client (src/domain/idle.js chestReward) and
// the server's event allowance use this one formula, so a real claim can never be more than what is allowed.
// The client farms an already-cleared step, which is never a later stage than the save's own, so passing the
// save's stage on the server is an upper bound.
function chestClaimReward(n, stage) {
  const steps = 0.5 * n * OFFLINE_STEPS_PER_HOUR, bonus = 1 + CHEST_CLAIM_BONUS;
  return {
    gold: Math.floor(Math.floor(steps * IDLE_GOLD_PER_STAGE * stage) * bonus),
    stone: Math.floor(Math.floor(steps * stepStoneOf(stage)) * bonus),
    star: n * CHEST_STAR_PER_CHARGE,
  };
}
const GEAR_DROP = { normal: 0.004, elite: 0.015, mini: 0.15, stage: 0.25, king: 0.40 };
const GEAR_SALVAGE = [null, { stone: 2, gold: 10 }, { stone: 6, gold: 30 }, { stone: 20, gold: 80 }, { stone: 60, gold: 200 }];
function salvageRewardOf(it) { const t = GEAR_SALVAGE[it.grade]; return { stone: t.stone, gold: t.gold * it.ilv }; }
// Missions and attendance (#15). Days reset at 00:00 Asia/Seoul, weeks on Monday.
const DAILY_MISSIONS = [
  { id:'kill',    name:'몬스터 처치',      goal:100, reward:{ gold:5000 }, pt:20 },
  { id:'enhance', name:'장비 강화 시도',   goal:5,   reward:{ stone:20 },  pt:20 },
  { id:'train',   name:'훈련 레벨 구매',   goal:10,  reward:{ gold:3000 }, pt:20 },
  { id:'summon',  name:'소원 우물 소환',   goal:1,   reward:{ star:30 },   pt:30 },
  { id:'step',    name:'스텝 클리어',      goal:10,  reward:{ gold:8000 }, pt:20 },
  { id:'mail',    name:'우편 받기',        goal:1,   reward:{ gold:2000 }, pt:10 },
];
const DAILY_CHESTS = [
  { pt:50,  reward:{ gold:10000, stone:30 } },
  { pt:100, reward:{ star:50 } },
  { pt:120, reward:{ star:80, protect:1 } },
];
const WEEKLY_MISSIONS = [
  { id:'kill',    name:'몬스터 처치',      goal:1000, reward:{ gold:30000 }, pt:20 },
  { id:'enhance', name:'장비 강화 시도',   goal:30,   reward:{ stone:80 },   pt:20 },
  { id:'train',   name:'훈련 레벨 구매',   goal:50,   reward:{ gold:20000 }, pt:20 },
  { id:'summon',  name:'소원 우물 소환',   goal:15,   reward:{ star:100 },   pt:30 },
  { id:'step',    name:'스텝 클리어',      goal:80,   reward:{ gold:40000 }, pt:20 },
  { id:'attend',  name:'출석하기',         goal:5,    reward:{ stone:50 },   pt:20, unit:'일' },
];
const WEEKLY_CHESTS = [
  { pt:50,  reward:{ gold:50000, stone:80 } },
  { pt:100, reward:{ star:150 } },
  { pt:130, reward:{ star:200, restore:1 } },
];
const ATTEND_7 = [
  { star:80 }, { star:80 }, { star:100, gold:5000 }, { star:100 },
  { star:120, stone:20 }, { star:150 }, { star:200, protect:1 },
];
const ATTEND_MONTH = [
  { days:7,  reward:{ gold:30000, star:100 } },
  { days:14, reward:{ stone:80, star:150 } },
  { days:21, reward:{ star:200, protect:1 } },
  { days:28, reward:{ star:400, restore:1, safeTicket:1 } },
];
// Daily boss dungeons (#16). Tickets refill at 00:00 Asia/Seoul.
const DUNGEON_TICKETS = 2;
// The shard dungeon keeps four tiers: unlocked by campaign stage `need`, boss of stage `ref`.
const DUNGEON_DIFFS = [
  { id:'easy',   name:'초급',   need:0,  ref:5,  time:45, shard:[[1,2]] },
  { id:'normal', name:'중급',   need:10, ref:15, time:45, shard:[[2,2]] },
  { id:'hard',   name:'고급',   need:20, ref:25, time:50, shard:[[3,1]] },
  { id:'master', name:'최상급', need:40, ref:45, time:60, shard:[[3,3],[4,2]] },
];
// Gold and stone dungeons: levels 1-100 (owner, 2026-11-28; the old tiers fought a boss 5 stages past their
// unlock). Level n opens when n-1 is cleared and fights the stage boss of stage 0.6n (level 100 = stage 60).
// Rewards rise evenly from the old easy to the old master reward, so the server cap below stays the same.
const DUNGEON_LEVEL_MAX = 100;
const DUNGEON_LEVEL_REWARD = { gold:[8000, 80000], stone:[40, 240] };
const DUNGEON_LEVEL_TIME = [45, 50, 60];   // seconds, by the region of the boss stage (as the old tiers)
function dungeonLevelStage(n) { return Math.max(1, Math.round(n * 0.6)); }
function dungeonLevelTime(n) { return DUNGEON_LEVEL_TIME[regionIndexOf(dungeonLevelStage(n))]; }
function dungeonLevelReward(kind, n) {
  const [lo, hi] = DUNGEON_LEVEL_REWARD[kind], f = (n - 1) / (DUNGEON_LEVEL_MAX - 1);
  return kind === 'gold' ? Math.round((lo + (hi - lo) * f) / 100) * 100 : Math.round(lo + (hi - lo) * f);
}
// The welcome mails every new save gets once. The server pays a claimed mail only by these ids and amounts.
// GS-024: kept small (the first enhances, a few training levels and one summon); the rest of the early boost is
// paid as STAGE_FIRST_CLEAR_BONUS so growth comes from playing. New ids, so a mail an older save already holds
// keeps its own amount (MAIL_SEED_LEGACY).
const MAIL_DAY = 86400000;
const MAIL_SEED = [
  { id:'welcome-gold', title:'모험 시작 선물', sender:'운영팀', days:7,
    message:'여신의 샘에 오신 것을 환영합니다. 첫 강화와 훈련에 쓸 골드를 보냅니다.', rewards:[{ typ:'gold', amount:5000 }] },
  { id:'welcome-stone', title:'강화 지원', sender:'운영팀', days:7,
    message:'장비 강화를 돕기 위해 샘빛돌을 보냅니다.', rewards:[{ typ:'stone', amount:50 }] },
  { id:'welcome-star', title:'소원 우물 지원', sender:'운영팀', days:7,
    message:'첫 동료를 만날 수 있도록 별 구슬을 보냅니다.', rewards:[{ typ:'star', amount:100 }] },
];
// Welcome mails seeded before GS-024. No new save gets them; the server still pays one an older save claims.
const MAIL_SEED_LEGACY = [
  { id:'open-gold', title:'오픈 기념 선물', sender:'운영팀', days:7,
    message:'여신의 샘이 문을 열었습니다. 모험의 시작을 응원하며 골드를 보냅니다.', rewards:[{ typ:'gold', amount:100000 }] },
  { id:'login-gold', title:'접속 감사 선물', sender:'운영팀', days:5,
    message:'오늘도 찾아 주셔서 고맙습니다. 작은 골드를 보냅니다.', rewards:[{ typ:'gold', amount:50000 }] },
  { id:'week-gold', title:'주간 보상', sender:'운영팀', days:3,
    message:'이번 주 모험을 응원하며 골드를 보냅니다.', rewards:[{ typ:'gold', amount:30000 }] },
  { id:'enhance-stone', title:'강화 지원', sender:'운영팀', days:7,
    message:'장비 강화를 돕기 위해 샘빛돌을 보냅니다.', rewards:[{ typ:'stone', amount:500 }] },
  { id:'wish-star', title:'소원 우물 지원', sender:'운영팀', days:7,
    message:'새로운 동료를 만날 수 있도록 별 구슬을 보냅니다.', rewards:[{ typ:'star', amount:300 }] },
];
// #91: once per linked (non-guest) account, 10 summons' worth of star (a 10-pull costs 1000).
const LINK_MAIL = { id:'link-star', title:'계정 연결 선물', sender:'운영팀', days:30,
  message:'계정을 연결해 주셔서 고맙습니다. 동료 소환 10회분 별 구슬을 보냅니다.', rewards:[{ typ:'star', amount:1000 }] };
// #230: a purchase is paid as a mail `purchase:<receipt id>`. The amounts come only from the server's own record
// (purchase_grants), never from the save. A grant counts toward the bound in the save that first shows its mail
// claimed against the baseline, and again only while that baseline is older than the last save the server credited
// it in (consecutive saves against one old baseline), or when a restore rewound past that credit.
const PURCHASE_MAIL_PREFIX = 'purchase:';
const isPlainObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const purchaseMailId = receiptId => PURCHASE_MAIL_PREFIX + receiptId;
// grants: [{ receipt_id, rewards: { gold?, stone?, star? }, credited_at: ISO or null }] for this account.
// baselineMs: server time of `prev`; restoredMs: the account's last restore (or null). Returns the grants to credit.
function creditedPurchases(prev, next, grants, baselineMs, restoredMs = null) {
  if (!Array.isArray(grants) || !grants.length) return [];
  const claimed = d => new Set((obj(obj(d).mail).items || []).filter(m => m && m.claimed === true && typeof m.id === 'string').map(m => m.id));
  const was = claimed(prev), now = claimed(next);
  return grants.filter(g => {
    if (!g || typeof g.receipt_id !== 'string' || !isPlainObj(g.rewards)) return false;
    const id = purchaseMailId(g.receipt_id);
    if (!now.has(id) || was.has(id)) return false;
    const at = g.credited_at == null ? null : Date.parse(g.credited_at);
    if (at == null) return true;
    if (!Number.isFinite(at)) return false;
    return at > baselineMs || (isNum(restoredMs) && at <= restoredMs);
  });
}
// Asia/Seoul has no daylight saving, so its day is UTC+9.
function seoulDayOf(ms) { return new Date(ms + 9 * 3600000).toISOString().slice(0, 10); }
function dayShift(day, n) { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function weekKeyOf(day) { const dow = (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7; return dayShift(day, -dow); }   // Monday

// --- server bound on currency gains ---
// A save may gain at most: the fastest possible play for the time the server saw pass (time part), plus the
// one-time rewards the save's own state proves were claimed (event part), times ECON_SLACK. Spending only
// lowers the gain, so an honest save always fits. It catches edited saves, not a script that fakes slow growth.
const ECON_CURRENCIES = ['gold', 'stone', 'star'];
// GS-006: shop prices live here so the server can count scrolls. A scroll counts as the gold and stone it costs
// in the shop (the safeline voucher as one safeline repair), so buying one nets zero and an edited count shows up.
const PLUS_PRICE = { gold: 5000, stone: 100 };
const SHOP_PRICES = {
  protect:  { gold: 1500, stone: 50 },
  restore:  { gold: 5000, stone: 150 },
  safeline: { gold: 1000, stone: 40 },   // free with a monthly attendance voucher
};
const ECON_ITEM_PRICE = { protect: SHOP_PRICES.protect, restore: SHOP_PRICES.restore, plusTicket: PLUS_PRICE, safeTicket: SHOP_PRICES.safeline };
const ECON_REJECT_FACTOR = 3;          // owner decision (#146): a gain at 3x the bound or more is refused, below it only flagged
const ECON_SLACK = 1.25;
const ECON_MIN_WINDOW_MS = 120000;     // short windows still allow one boss clear and one claim burst
const ECON_BASELINE_MS = 10 * 60000;   // the server compares against a save at least this old when it has one
// A step is 3 waves; each wave waits 0.7 s (0.75 s after a step) to advance and 0.25 s for the last death fade.
const ACTIVE_STEP_MIN_SEC = 0.7 + 0.7 + 0.75 + 3 * 0.25;
const STEP_KILLS_MAX = 15;             // waveCount tops out at 5 mobs in each of the 3 waves
// Ad-doubled offline reward plus the idle chest with its claim bonus (#202). Both at once is already more than a
// real hour can pay -- the offline reward needs the player away and the chest needs the page alive -- so this
// stays a bound, not a target.
const IDLE_STEPS_PER_HOUR = 2 * OFFLINE_STEPS_PER_HOUR
  + CHEST_CHARGES_PER_HOUR * 0.5 * OFFLINE_STEPS_PER_HOUR * (1 + CHEST_CLAIM_BONUS);
const ECON_IDLE_STAR_PER_HOUR = 2 * OFFLINE_STAR_PER_HOUR + CHEST_CHARGES_PER_HOUR * CHEST_STAR_PER_CHARGE;
const isNum = v => typeof v === 'number' && Number.isFinite(v);
// A save's or a reward's amount of one currency, scrolls included at their shop price (star has no scroll value).
function econWorth(d, k) {
  let v = isNum(d[k]) ? d[k] : 0;
  if (k !== 'star') for (const [item, price] of Object.entries(ECON_ITEM_PRICE)) if (isNum(d[item])) v += d[item] * price[k];
  return v;
}
function econStageOf(d) {
  const h = d && d.highest && isNum(d.highest.stage) ? d.highest.stage : 0;
  const s = d && isNum(d.stage) ? d.stage : 0;
  return Math.max(1, Math.min(STAGE_OPEN, Math.max(h, s)));
}
// Most a stage can pay per real hour of the fastest play, every source at its best case.
function econHourlyCap(stage) {
  const steps = 3600 / ACTIVE_STEP_MIN_SEC;
  // GS-022: at most one mini-boss and one stage boss per stage; a first region-boss clear is an event.
  const boss = Object.fromEntries(ECON_CURRENCIES.map(k => [k, (BOSS_REWARD.mini[k] + BOSS_REWARD.stage[k]) / stageStepCount(stage)]));
  const salvage = salvageRewardOf({ grade: GEAR_SALVAGE.length - 1, ilv: Math.min(GEAR_ILV_MAX, stage) });
  const drops = STEP_KILLS_MAX * GEAR_DROP.elite + (GEAR_DROP.mini + GEAR_DROP.king) / stageStepCount(stage);   // field drops plus boss drops
  const idle = IDLE_STEPS_PER_HOUR;
  return {
    gold: steps * (STEP_KILLS_MAX * KILL_GOLD_PER_STAGE * stage + STEP_GOLD_PER_STAGE * stage + boss.gold + drops * salvage.gold)
      + idle * (IDLE_GOLD_PER_STAGE * stage + drops * salvage.gold),
    stone: steps * (STEP_KILLS_MAX + stepStoneOf(stage) + boss.stone + drops * salvage.stone)
      + idle * (stepStoneOf(stage) + drops * salvage.stone),
    star: steps * boss.star + ECON_IDLE_STAR_PER_HOUR,
  };
}
function addReward(sum, r, times = 1) { if (r) for (const k of ECON_CURRENCIES) sum[k] += econWorth(r, k) * times; }
function maxReward(list) { const m = { gold:0, stone:0, star:0 }; for (const r of list) for (const k of ECON_CURRENCIES) m[k] = Math.max(m[k], econWorth(r, k)); return m; }
const isKey = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / MAIL_DAY);
// How many periods a key moved forward (0 = same period, -1 = not a valid move: backwards or past `limit`).
function keyMoves(prevKey, nextKey, limit, periodDays) {
  if (!isKey(nextKey) || nextKey > limit) return -1;
  if (!isKey(prevKey)) return nextKey === prevKey ? 0 : 1;
  if (nextKey === prevKey) return 0;
  if (nextKey < prevKey) return -1;
  return Math.max(1, Math.round(daysBetween(prevKey, nextKey) / periodDays));
}
function boardClaimed(board, defs, chests) {
  const out = { tasks: new Set(), chests: new Set() };
  if (!board || typeof board !== 'object') return out;
  for (const d of defs) if (board.tasks && board.tasks[d.id] && board.tasks[d.id].c === true) out.tasks.add(d.id);
  if (Array.isArray(board.chests)) for (const pt of board.chests) if (chests.some(c => c.pt === pt)) out.chests.add(pt);
  return out;
}
// Mission boards: newly claimed tasks and chests in the same period, everything claimed after a reset, and a
// full board for every whole period in between (offline play over several days).
function boardAllowance(sum, prevBoard, nextBoard, moves, defs, chests) {
  if (moves < 0) return;
  const before = moves === 0 ? boardClaimed(prevBoard, defs, chests) : { tasks: new Set(), chests: new Set() };
  const after = boardClaimed(nextBoard, defs, chests);
  for (const d of defs) if (after.tasks.has(d.id) && !before.tasks.has(d.id)) addReward(sum, d.reward);
  for (const c of chests) if (after.chests.has(c.pt) && !before.chests.has(c.pt)) addReward(sum, c.reward);
  if (moves > 1) { for (const d of defs) addReward(sum, d.reward, moves - 1); for (const c of chests) addReward(sum, c.reward, moves - 1); }
}
const obj = v => (v && typeof v === 'object' && !Array.isArray(v)) ? v : {};
// One-time rewards that the change between two saves proves were claimed. `nowMs` is the server time;
// `linked` is the server's word that the account is not a guest (only then is the link reward paid).
function econEventAllowance(prev, next, nowMs, linked = false, purchases = []) {
  const sum = { gold:0, stone:0, star:0 };
  const today = dayShift(seoulDayOf(nowMs), 1);   // one day of slack for a device clock slightly ahead
  const week = weekKeyOf(today), month = today.slice(0, 7);
  const pm = obj(prev.mission), nm = obj(next.mission);
  boardAllowance(sum, pm.daily, nm.daily, keyMoves(pm.dayKey, nm.dayKey, today, 1), DAILY_MISSIONS, DAILY_CHESTS);
  boardAllowance(sum, pm.weekly, nm.weekly, keyMoves(pm.weekKey, nm.weekKey, week, 7), WEEKLY_MISSIONS, WEEKLY_CHESTS);
  // Attendance: one daily reward per day the last attended day moved; month chests like a board.
  const pa = obj(prev.attend), na = obj(next.attend);
  const attended = keyMoves(pa.lastDay, na.lastDay, today, 1);
  if (attended > 0) addReward(sum, maxReward(ATTEND_7), attended);
  const pMonth = isKey(pa.monthKey + '-01') ? pa.monthKey : null, nMonth = isKey(na.monthKey + '-01') ? na.monthKey : null;
  if (nMonth && nMonth <= month && (!pMonth || nMonth >= pMonth)) {
    const before = new Set(nMonth === pMonth && Array.isArray(pa.monthChests) ? pa.monthChests : []);
    const after = Array.isArray(na.monthChests) ? na.monthChests : [];
    for (const c of ATTEND_MONTH) if (after.includes(c.days) && !before.has(c.days)) addReward(sum, c.reward);
    const months = pMonth ? (Number(nMonth.slice(0, 4)) - Number(pMonth.slice(0, 4))) * 12 + Number(nMonth.slice(5)) - Number(pMonth.slice(5)) : 0;
    if (months > 1) for (const c of ATTEND_MONTH) addReward(sum, c.reward, months - 1);
  }
  // Dungeons: each spent ticket pays the top level's reward.
  const pd = obj(prev.dungeon), nd = obj(next.dungeon);
  const dMoves = keyMoves(pd.dayKey, nd.dayKey, today, 1);
  if (dMoves >= 0) {
    const best = { gold: dungeonLevelReward('gold', DUNGEON_LEVEL_MAX), stone: dungeonLevelReward('stone', DUNGEON_LEVEL_MAX) };
    for (const kind of ['gold', 'stone']) {
      const left = t => (t && Number.isInteger(t[kind]) ? Math.max(0, Math.min(DUNGEON_TICKETS, t[kind])) : DUNGEON_TICKETS);
      const start = dMoves === 0 ? left(pd.tickets) : DUNGEON_TICKETS;
      const used = Math.max(0, start - left(nd.tickets)) + (dMoves > 1 ? DUNGEON_TICKETS * (dMoves - 1) : 0);
      sum[kind] += used * best[kind];
    }
  }
  // GS-022: idle chest charges claimed since `prev`, at the amounts claimChest pays. All three currencies are
  // here: gold and stone used to rely on the hourly idle term alone, which only covers them over a long enough
  // window, so a full chest claimed soon after the baseline save flagged an innocent player (#202).
  const charges = d => (isNum(d.chestStored) ? Math.max(0, Math.min(CHEST_MAX, Math.floor(d.chestStored))) : 0);
  const spentCharges = Math.max(0, charges(prev) - charges(next));
  if (spentCharges) addReward(sum, chestClaimReward(spentCharges, econStageOf(prev)));
  // Welcome mails, paid by id at the server's amounts; a mail is paid once (claimed in `next`, not in `prev`).
  const claimedIds = d => new Set((obj(d.mail).items || []).filter(m => m && m.claimed === true).map(m => m.id));
  const was = claimedIds(prev), now = claimedIds(next);
  for (const m of [...MAIL_SEED, ...MAIL_SEED_LEGACY, ...(linked ? [LINK_MAIL] : [])]) if (now.has(m.id) && !was.has(m.id)) for (const r of m.rewards) if (r.typ in sum) sum[r.typ] += r.amount;
  // #230: purchases the server recorded and creditedPurchases picked for this window, at the recorded amounts.
  for (const g of (Array.isArray(purchases) ? purchases : [])) for (const k of ECON_CURRENCIES) if (g && isPlainObj(g.rewards) && isNum(g.rewards[k]) && g.rewards[k] > 0) sum[k] += g.rewards[k];
  // First clears of a stage.
  const pc = obj(prev.clearedStage), nc = obj(next.clearedStage);
  for (const k of Object.keys(nc)) {
    const st = Number(k);
    if (nc[k] === true && !pc[k] && Number.isInteger(st) && st >= 1 && st <= STAGE_OPEN) {
      addReward(sum, firstClearRewardOf(st));
      // GS-022: the first clear of a region boss (20, 40, 60) and its guaranteed gear drop, salvaged at best.
      if (isRegionBossStage(st)) { addReward(sum, BOSS_REWARD.region); addReward(sum, salvageRewardOf({ grade: GEAR_SALVAGE.length - 1, ilv: Math.min(GEAR_ILV_MAX, st) })); }
    }
  }
  // Gear already owned in `prev` may all have been salvaged since: bag items that left the bag, plus gear
  // waiting in unclaimed mail and in an unclaimed offline reward. New drops are in the time part.
  const kept = new Set((Array.isArray(next.bag) ? next.bag : []).map(it => it && it.uid));
  for (const it of (Array.isArray(prev.bag) ? prev.bag : [])) if (validGearItem(it) && !kept.has(it.uid)) addReward(sum, salvageRewardOf(it));
  for (const m of (obj(prev.mail).items || [])) if (m && m.claimed !== true && Array.isArray(m.rewards))
    for (const r of m.rewards) if (r && r.typ === 'gear' && validGearItem(r.item)) addReward(sum, salvageRewardOf(r.item));
  const pending = obj(prev.pendingOffline);
  for (const it of (Array.isArray(pending.gear) ? pending.gear : [])) if (validGearItem(it)) addReward(sum, salvageRewardOf(it));
  // An offline reward settled before `prev` and claimed after it, recomputed from its hours (never trusting its
  // amounts), ad-doubled, at most the 8-hour cap. Use the original linear rate so rewards already settled by
  // older clients remain claimable. The hourly bound likewise still covers older clients and active chests.
  if (isNum(pending.hours) && pending.hours > 0) {
    const steps = 2 * Math.min(OFFLINE_CAP_HOURS, pending.hours) * OFFLINE_STEPS_PER_HOUR, st = econStageOf(prev);
    addReward(sum, { gold: steps * IDLE_GOLD_PER_STAGE * st, stone: steps * stepStoneOf(st), star: 2 * Math.min(OFFLINE_CAP_HOURS, pending.hours) * OFFLINE_STAR_PER_HOUR });
  }
  return sum;
}
// The first currency whose gain from `prev` to `next` is over the bound, or null. `elapsedMs` is server time.
function economyViolation(prev, next, elapsedMs, nowMs, linked = false, purchases = []) {
  if (!prev || !next || !isNum(elapsedMs) || elapsedMs < 0) return null;
  const hours = Math.max(elapsedMs, ECON_MIN_WINDOW_MS) / 3600000;
  const rate = econHourlyCap(Math.max(econStageOf(prev), econStageOf(next)));
  const events = econEventAllowance(prev, next, nowMs, linked, purchases);
  for (const k of ECON_CURRENCIES) {
    const before = econWorth(prev, k), after = econWorth(next, k);
    const gain = after - before;
    const limit = Math.ceil(ECON_SLACK * (rate[k] * hours + events[k]));
    if (gain > limit) return { currency: k, before, after, gain, limit, elapsedSec: Math.round(elapsedMs / 1000) };
  }
  return null;
}

// #92: progress and training plausibility, flag only (the save always lands; a flag hides the account from the
// leaderboard). Both compare `next` with the server's baseline save `prev` over `elapsedMs` of server time.
// Stage progress: every step needs its three waves, so no step is faster than ACTIVE_STEP_MIN_SEC even with instant
// kills (bosses only take longer). Offline rewards repeat a cleared step and never raise `highest`.
const PACE_SLACK = 1.25;
const PACE_EXTRA_STEPS = 3;
const stepIndexOf = (h, legacy = false) => { if (!h || !Number.isInteger(h.stage) || !Number.isInteger(h.step)) return 0; if (legacy) return (h.stage - 1) * 20 + h.step; let n = h.step; for (let s = 1; s < h.stage; s++) n += stageStepCount(s); return n; };
function paceViolation(prev, next, elapsedMs) {
  if (!prev || !next || !isNum(elapsedMs) || elapsedMs < 0) return null;
  const legacy = (next.ver || 0) < 6;
  const ph = prev.highest;
  const migrated = !legacy && (prev.ver || 0) < 6 && ph && Number.isInteger(ph.stage) && Number.isInteger(ph.step)
    ? { ...ph, step: Math.ceil(ph.step * stageStepCount(ph.stage) / 20) } : ph;
  const gained = stepIndexOf(next.highest, legacy) - stepIndexOf(migrated, legacy);
  if (gained <= 0) return null;
  const sec = Math.max(elapsedMs, ECON_MIN_WINDOW_MS) / 1000;
  const limit = Math.ceil(PACE_SLACK * sec / ACTIVE_STEP_MIN_SEC) + PACE_EXTRA_STEPS;
  return gained > limit ? { gained, limit, from: prev.highest, to: next.highest, elapsedSec: Math.round(elapsedMs / 1000) } : null;
}
// Gold the training levels gained since `prev` cost (trainCost(key, lv) buys lv -> lv + 1).
function trainSpentOf(prev, next) {
  const pt = obj(prev.train), nt = obj(next.train);
  let gold = 0;
  for (const k of TRAIN_KEYS) {
    const from = Number.isInteger(pt[k]) ? Math.max(0, pt[k]) : 0;
    const to = Number.isInteger(nt[k]) ? Math.min(trainCapLevel(k), nt[k]) : 0;
    for (let lv = from; lv < to; lv++) gold += trainCost(k, lv);
  }
  return gold;
}
// Training bought with gold the account never had: what it cost is more than the gold it lost since `prev` plus the
// most gold it could have earned meanwhile (the economy bound). Gold spent elsewhere only makes the real cost smaller.
function trainViolation(prev, next, elapsedMs, nowMs, linked = false, purchases = []) {
  if (!prev || !next || !isNum(elapsedMs) || elapsedMs < 0) return null;
  const spent = trainSpentOf(prev, next);
  if (!spent) return null;
  const hours = Math.max(elapsedMs, ECON_MIN_WINDOW_MS) / 3600000;
  const income = Math.ceil(ECON_SLACK * (econHourlyCap(Math.max(econStageOf(prev), econStageOf(next))).gold * hours
    + econEventAllowance(prev, next, nowMs, linked, purchases).gold));
  const available = econWorth(prev, 'gold') - econWorth(next, 'gold') + income;
  return spent > available ? { spent, available, train: next.train, elapsedSec: Math.round(elapsedMs / 1000) } : null;
}

// Bounds check of a save's fields (GS-006). The save server refuses data that fails it (422 invalid_game_data);
// #241: the game also runs it after an uncaught error to decide whether its state is still safe to save.
const isIntIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
// #67: past MAX_SAFE_INTEGER a currency loses precision, which no real save reaches.
const isAmount = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
function validGameData(d) {
  for (const k of ['gold', 'stone', 'star', 'exp', 'protect', 'restore', 'plusTicket', 'safeTicket']) if (k in d && !isAmount(d[k])) return false;
  // GS-006: the remaining fields that feed rewards or power. The game clamps these on load, so a real save fits.
  if ('gachaPity' in d && !isIntIn(d.gachaPity, 0, 50)) return false;   // PITY_HARD (src/game-data.js)
  if ('train' in d && !(isPlainObj(d.train) && TRAIN_KEYS.every(k => !(k in d.train) || isIntIn(d.train[k], 0, trainCapLevel(k))))) return false;
  if ('skillLv' in d && !(isPlainObj(d.skillLv) && Object.values(d.skillLv).every(v => isIntIn(v, 1, 10)))) return false;   // SKILL_LV_MAX
  if ('chestStored' in d && !isIntIn(d.chestStored, 0, CHEST_MAX)) return false;
  if ('chestAccMs' in d && !(isAmount(d.chestAccMs) && d.chestAccMs <= CHEST_FILL_MS)) return false;
  const po = d.pendingOffline;
  if (po != null && !(isPlainObj(po) && (!('hours' in po) || (isAmount(po.hours) && po.hours <= OFFLINE_CAP_HOURS)))) return false;
  for (const k of ['mission', 'attend', 'dungeon']) if (d[k] != null && !isPlainObj(d[k])) return false;
  if (isPlainObj(d.dungeon) && 'tickets' in d.dungeon && !(isPlainObj(d.dungeon.tickets) && Object.values(d.dungeon.tickets).every(v => isIntIn(v, 0, DUNGEON_TICKETS)))) return false;
  if ('stage' in d && !isIntIn(d.stage, 1, 60)) return false;
  if ('step' in d && !isIntIn(d.step, 1, 20)) return false;
  if ('level' in d && !isIntIn(d.level, 1, 10000)) return false;
  if ('job' in d && !isIntIn(d.job, 0, 2)) return false;
  if ('gear' in d) {
    if (!isPlainObj(d.gear)) return false;
    for (const s of SLOTS) if (s in d.gear && !(isPlainObj(d.gear[s]) && isIntIn(d.gear[s].lv, 0, 25))) return false;
    // Equipped item grade, level and weapon quality feed ranked power.
    for (const s of SLOTS) if (isPlainObj(d.gear[s]) && d.gear[s].item != null && !validGearItem(d.gear[s].item, s)) return false;
  }
  if ('bag' in d && !(Array.isArray(d.bag) && d.bag.length <= GEAR_BAG_MAX && d.bag.every(it => validGearItem(it) && SLOTS.includes(it.slot)))) return false;
  if ('owned' in d) {
    if (!isPlainObj(d.owned)) return false;
    for (const [id, o] of Object.entries(d.owned)) if (!Object.hasOwn(HEROES, id) || !isPlainObj(o) || !isIntIn(o.star, 1, STAR_MAX) || (o.shards != null && !isIntIn(o.shards, 0, Number.MAX_SAFE_INTEGER))) return false;
  }
  if ('party' in d && !(Array.isArray(d.party) && d.party.length <= 4 && d.party.every(id => Object.hasOwn(HEROES, id)))) return false;
  return true;
}

export {
  SLOTS, HEROES, GRADE_STAT, STAR_ATK_HP, STAR_ULT_ATK_HP, STAR_MAX, TRAIN_SHARE, SKINS, SKIN_SET, MILE, MS_LV,
  TRAIN_DEFS, TRAIN_KNEE, TRAIN_KEYS, POWER_VER, STAGE_OPEN,
  GEAR_GRADES, WEAPON_QUALITIES, GEAR_BASE_RATIO, GEAR_ILV_GROWTH, GEAR_ILV_MAX, GEAR_BAG_MAX, validGearItem, gearItemStat, equippedItemStatOf,
  slotStat, trainCost, trainCapLevel, trainAtkGain, trainAtkValue, heroRareOf, hasSkinSetOf, skinBonusOf, gearStatOf,
  trainRawOf, trainMilestonePctOf, trainTrackPctOf, trainBonusOf, playerStatsOf, heroStarMulOf, elCountOf, elemBonusOf,
  elAtkMulOf, heroCombatStatsOf, powerV1, powerCeiling, stageScoreOf, nicknameError, tempNickname,
  MOB_HP_BASE, MOB_ATK_BASE, MOB_STEP_K, MOB_WALL_21, MOB_WALL_41, MOB_MINI_MUL, MOB_STAGE_MUL, MOB_REGION_MUL,
  BOSS_TIME_LIMIT, BOSS_HP_REGION_MUL, WAVE_HP_KNOTS, waveHpMul, REGION_BOSS_HP_MUL, REGION_BOSS_TIME, regionIndexOf, bossTimeLimit, isRegionBossStage, mobGrowth, mobStepMul, mobScale, mobKindMul, mobHp, mobAtkValue,
  stepClearExp, expToNext, miniBossType, bossKindAt, bossTypeAt, bossHpAt, regionBossPattern, regionBossPhase, regionBossSkillAction, STAGE_BOSS_PATTERNS,
  stageStepCount, stageMidBossStep, isBossStep, canonicalStep, SAVE_VER, SAVE_MIN_INTERVAL_MS, MIN_CLIENT_VERSION, FORCE_UPDATE, LEGACY_CLIENT_VERSION, parseVersion, compareVersions, versionManifest, updateKind, clientVersionSupported,
  KILL_GOLD_PER_STAGE, KILL_STONE_CHANCE, STEP_GOLD_PER_STAGE, stepStoneOf, BOSS_REWARD, bossRewardOf, FIRST_CLEAR_GOLD_PER_STAGE, FIRST_CLEAR_STAR, STAGE_FIRST_CLEAR_BONUS, firstClearRewardOf,
  OFFLINE_STEPS_PER_HOUR, OFFLINE_STAR_PER_HOUR, OFFLINE_CAP_HOURS, IDLE_GOLD_PER_STAGE, offlineGoldFor, CHEST_FILL_MS, CHEST_MAX, CHEST_CLAIM_BONUS, CHEST_STAR_PER_CHARGE, chestClaimReward, GEAR_DROP, GEAR_SALVAGE, salvageRewardOf,
  DAILY_MISSIONS, DAILY_CHESTS, WEEKLY_MISSIONS, WEEKLY_CHESTS, ATTEND_7, ATTEND_MONTH, DUNGEON_TICKETS, DUNGEON_DIFFS, DUNGEON_LEVEL_MAX, dungeonLevelStage, dungeonLevelTime, dungeonLevelReward, MAIL_DAY, MAIL_SEED, MAIL_SEED_LEGACY, LINK_MAIL, PURCHASE_MAIL_PREFIX, purchaseMailId, creditedPurchases, ECON_CURRENCIES,
  seoulDayOf, dayShift, weekKeyOf, ECON_BASELINE_MS, ACTIVE_STEP_MIN_SEC, econHourlyCap, econEventAllowance, economyViolation, paceViolation, trainSpentOf, trainViolation,
  PLUS_PRICE, SHOP_PRICES, ECON_ITEM_PRICE, ECON_REJECT_FACTOR, validGameData,
};
