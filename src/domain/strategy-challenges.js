// Deterministic rules for the strategy challenges. These functions do not grant
// rewards or mutate a save; callers must persist progress and validate rewards.
export const TOWER_MAX_FLOOR = 40;
export const TOWER_TITLES = [
  { floor:1, name:'탑의 도전자' }, { floor:5, name:'별을 딛는 자' },
  { floor:10, name:'구름을 넘은 자' }, { floor:20, name:'하늘의 수호자' },
  { floor:30, name:'별빛의 정복자' }, { floor:40, name:'탑의 지배자' },
];
const SHIELDS = [
  { id:'element', name:'공명의 보호막', tip:'같은 속성 동료 2명의 공격 스킬', actions:['element'], any:false },
  { id:'guard', name:'수호의 보호막', tip:'방어형 또는 지원형 스킬', actions:['guard', 'support'], any:true },
  { id:'ranged', name:'돌풍의 보호막', tip:'원거리 동료의 공격 스킬', actions:['ranged'], any:false },
];
export const BLESSINGS = [
  { id:'light', name:'빛의 인도', description:'빛 속성 동료의 공격력 +20%', element:'빛', multiplier:1.2 },
  { id:'fire', name:'불꽃의 기세', description:'불 속성 동료의 공격력 +20%', element:'불', multiplier:1.2 },
  { id:'ice', name:'서리의 기운', description:'얼음 속성 동료의 공격력 +20%', element:'얼음', multiplier:1.2 },
  // #225: every hero element has a card, so a 번개 party is not left without one.
  { id:'lightning', name:'번개의 울림', description:'번개 속성 동료의 공격력 +20%', element:'번개', multiplier:1.2 },
  { id:'guard', name:'단단한 발걸음', description:'보스 제한 시간 +5초', extraSeconds:5 },
];
export const GUARDIAN_TRIALS = [
  { id:'resonance', name:'공명의 시험', shield:SHIELDS[0] },
  { id:'protection', name:'수호의 시험', shield:SHIELDS[1] },
  { id:'gale', name:'돌풍의 시험', shield:SHIELDS[2] },
];
export function towerFloor(floor) {
  if (!Number.isInteger(floor) || floor < 1 || floor > TOWER_MAX_FLOOR) return null;
  const shield = SHIELDS[(floor - 1) % SHIELDS.length];
  return { floor, boss: floor % 5 === 0, referenceStage: Math.min(40, Math.max(1, floor)),
    seconds: 45, shield: { ...shield, thresholds:[0.5], damageMul:0.2, seconds:16 } };
}
export function nextTowerFloor(best) {
  if (!Number.isInteger(best) || best < 0 || best > TOWER_MAX_FLOOR) return null;
  return best === TOWER_MAX_FLOOR ? null : best + 1;
}
export function towerTitles(best) {
  if (!Number.isInteger(best) || best < 0 || best > TOWER_MAX_FLOOR) return [];
  return TOWER_TITLES.filter(title => title.floor <= best);
}
export function blessingChoices(stage) {
  if (!Number.isInteger(stage) || stage < 1) return [];
  // Rotation keeps the three options stable across refreshes and has no reliance
  // on a device clock or a mutable random seed.
  const start = (stage - 1) % BLESSINGS.length;
  return Array.from({length:3}, (_, i) => BLESSINGS[(start + i) % BLESSINGS.length]);
}
// PR #268 review: the same three cards, with the ones that fit the party first, so the 10-second automatic choice
// (the first card) helps the party: an element card by how many party members share it, then 단단한 발걸음 (every
// party), then element cards nobody in the party has. The rotation and validBlessing() are unchanged.
export function orderBlessings(choices, partyElements) {
  const els = Array.isArray(partyElements) ? partyElements : [];
  const rank = c => c.element ? (els.filter(e => e === c.element).length ? 2 + els.filter(e => e === c.element).length : 0) : 1;
  return choices.map((c, i) => [c, i]).sort((a, b) => rank(b[0]) - rank(a[0]) || a[1] - b[1]).map(x => x[0]);
}
export function validBlessing(stage, id) { return blessingChoices(stage).some(choice => choice.id === id); }
export function blessingAttackMultiplier(stage, selected, element) {
  if (!selected || selected.stage !== stage || !validBlessing(stage, selected.id)) return 1;
  const choice = BLESSINGS.find(x => x.id === selected.id);
  return choice.element && choice.element === element ? choice.multiplier : 1;
}
export function activeBlessing(stage, selected) {
  if (!selected || selected.stage !== stage || !validBlessing(stage, selected.id)) return null;
  return BLESSINGS.find(x => x.id === selected.id);
}
export function blessingExtraSeconds(stage, selected) {
  if (!selected || selected.stage !== stage || !validBlessing(stage, selected.id)) return 0;
  return BLESSINGS.find(x => x.id === selected.id).extraSeconds || 0;
}
