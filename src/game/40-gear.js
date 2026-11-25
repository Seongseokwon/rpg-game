/* ===== gear drops (#33) =====
 * Items carry a grade and an item level; enhancement stays on the slot (rules.js gearStatOf adds the item's base).
 * The odds dialog reads these tables, so the shown numbers match the code. */
const GEAR_GRADE_ODDS = { field: [70, 24, 5.5, 0.5], boss: [40, 40, 16, 4] };  // percent for grades 1..4
const GEAR_PITY = 40;            // after 40 drops below hero in a row, the next drop is hero or better
const GEAR_OFFLINE_RATE = 0.5;   // idle reward and chest: half the field rate of normal and elite kills, no bosses
const GEAR_MAIL_DAYS = 30;
// Salvage: stone per item, gold per item level.
const GEAR_DROP_KR = { normal: '일반 몬스터', elite: '엘리트', mini: '중간 보스', stage: '스테이지 보스', king: '왕슬라임' };
let gearBagSlot = null;   // slot shown in the bag dialog

function gearItemName(it) { return GEAR_GRADES[it.grade].name + ' ' + SLOT_KR[it.slot] + ' Lv.' + it.ilv; }
function itemStat(it) { return it ? gearItemStat(it.slot, it.grade, it.ilv) : 0; }
function equippedItem(slot) { const it = S.gear[slot].item; return it ? { slot, grade: it.grade, ilv: it.ilv } : null; }
function bagFull() { return S.bag.length >= GEAR_BAG_MAX; }

// Repairs gear fields on load: unknown or malformed items are dropped, never guessed.
function ensureGear() {
  if (!Array.isArray(S.bag)) S.bag = [];
  S.bag = S.bag.filter(it => validGearItem(it) && SLOTS.includes(it.slot)).slice(0, GEAR_BAG_MAX);
  let seq = Math.max(0, Math.floor(+S.gearSeq) || 0);
  const seen = new Set();
  for (const it of S.bag) {
    if (!Number.isInteger(it.uid) || it.uid <= 0 || seen.has(it.uid)) it.uid = 0;
    else { seen.add(it.uid); seq = Math.max(seq, it.uid); }
    it.locked = !!it.locked; it.isNew = !!it.isNew;
  }
  for (const it of S.bag) if (!it.uid) { it.uid = ++seq; }
  S.gearSeq = seq;
  for (const s of SLOTS) {
    const it = S.gear[s].item;
    S.gear[s].item = validGearItem(it) ? { grade: it.grade, ilv: it.ilv } : null;
  }
  S.gearDropPity = Math.max(0, Math.min(GEAR_PITY, Math.floor(+S.gearDropPity) || 0));
  const o = S.gearOpt && typeof S.gearOpt === 'object' ? S.gearOpt : {};
  S.gearOpt = { autoEquip: o.autoEquip !== false, autoSalvage: [0, 1, 2].includes(o.autoSalvage) ? o.autoSalvage : 0 };
}

// Pure: grade for a uniform roll u in [0,1) from a percent table, restricted to grades >= lo.
function gearGradeFrom(odds, lo, u) {
  let total = 0;
  for (let g = lo; g <= 4; g++) total += odds[g - 1];
  let acc = 0;
  for (let g = lo; g <= 4; g++) { acc += odds[g - 1] / total; if (u < acc) return g; }
  return 4;
}
function rollGearGrade(table, minGrade, u = Math.random()) {
  let lo = minGrade || 1;
  if (S.gearDropPity >= GEAR_PITY) lo = Math.max(lo, 3);
  const grade = gearGradeFrom(GEAR_GRADE_ODDS[table], lo, u);
  S.gearDropPity = grade >= 3 ? 0 : S.gearDropPity + 1;
  return grade;
}
function rollGearItem(table, stage, minGrade) {
  return { slot: SLOTS[Math.floor(Math.random() * SLOTS.length)], grade: rollGearGrade(table, minGrade), ilv: Math.max(1, Math.min(GEAR_ILV_MAX, stage)) };
}
// One kill drops at most one item. The first kill of a region's king slime always drops rare or better.
function rollKillDrop(kind, stage, kingFirst) {
  if (kind === 'king' && kingFirst) return rollGearItem('boss', stage, 2);
  if (!(Math.random() < GEAR_DROP[kind])) return null;
  return rollGearItem(kind === 'normal' || kind === 'elite' ? 'field' : 'boss', stage, 1);
}

// Expected idle drops per farmed step, from the same wave sizes and elite odds the field uses.
function idleGearPerStep(stage, step) {
  const mix = mixFor(stage);
  let e = 0;
  for (let w = 1; w <= 3; w++) {
    let p = eliteChance(step, w);
    if (mix.eliteMix) p += (1 - p) * mix.eliteMix;
    if (stage <= 2) p = 0;
    e += waveCount(step, w) * ((1 - p) * GEAR_DROP.normal + p * GEAR_DROP.elite);
  }
  return e * GEAR_OFFLINE_RATE;
}
function rollIdleGear(hours, stage, step) {
  const mean = hours * OFFLINE_STEPS_PER_HOUR * idleGearPerStep(stage, step);
  const n = Math.min(200, Math.floor(mean) + (Math.random() < mean % 1 ? 1 : 0));
  const out = [];
  for (let i = 0; i < n; i++) out.push(rollGearItem('field', stage, 1));
  return out;
}

const salvageReward = salvageRewardOf;
function addSalvage(sum, it) { const r = salvageReward(it); sum.gold += r.gold; sum.stone += r.stone; return sum; }
function bagPush(it, isNew) {
  const item = { uid: ++S.gearSeq, slot: it.slot, grade: it.grade, ilv: it.ilv, locked: false, isNew: !!isNew };
  S.bag.push(item);
  return item;
}
function mailGear(it) {
  ensureMail();
  const now = gameNow();
  S.mail.items.push({
    id: 'gear-' + (++S.gearSeq), title: '장비 보관', sender: '장비 가방',
    message: '가방이 가득 차서 이 장비를 우편함에 보관했습니다. 가방을 비운 뒤 받으세요.',
    rewards: [{ typ: 'gear', item: { slot: it.slot, grade: it.grade, ilv: it.ilv } }],
    createdAt: now, expireAt: now + GEAR_MAIL_DAYS * MAIL_DAY, claimed: false,
  });
}
// Stores a new item: auto-equip if better, then auto-salvage, the bag, or (bag full) salvage common/rare
// and mail hero/legend. Returns what happened; `salvage` is already paid out.
function storeGear(drop) {
  const res = { item: drop, equipped: false, salvage: { gold: 0, stone: 0 }, salvaged: 0, mailed: 0, bagged: 0 };
  let it = drop, isNew = true;
  if (S.gearOpt.autoEquip && itemStat(drop) > itemStat(equippedItem(drop.slot))) {
    const old = equippedItem(drop.slot);
    S.gear[drop.slot].item = { grade: drop.grade, ilv: drop.ilv };
    res.equipped = true;
    if (!old) return res;
    it = old; isNew = false;
  }
  if (it.grade <= S.gearOpt.autoSalvage) { addSalvage(res.salvage, it); res.salvaged++; }
  else if (!bagFull()) { bagPush(it, isNew); res.bagged++; }
  else if (it.grade <= 2) { addSalvage(res.salvage, it); res.salvaged++; }
  else { mailGear(it); res.mailed++; }
  S.gold += res.salvage.gold; S.stone += res.salvage.stone;
  return res;
}
function storeGearList(list) {
  const sum = { count: list.length, equipped: 0, salvaged: 0, mailed: 0, gold: 0, stone: 0, best: null, grades: [0, 0, 0, 0, 0] };
  for (const it of list) {
    const r = storeGear(it);
    sum.equipped += r.equipped ? 1 : 0; sum.salvaged += r.salvaged; sum.mailed += r.mailed;
    sum.gold += r.salvage.gold; sum.stone += r.salvage.stone; sum.grades[it.grade]++;
    if (!sum.best || it.grade > sum.best.grade || (it.grade === sum.best.grade && itemStat(it) > itemStat(sum.best))) sum.best = it;
  }
  return sum;
}
function gearSummaryText(sum) {
  if (!sum || !sum.count) return '';
  const bits = ['장비 ' + sum.count + '개'];
  if (sum.equipped) bits.push(sum.equipped + '개 자동 장착');
  if (sum.salvaged) bits.push(sum.salvaged + '개 분해');
  if (sum.mailed) bits.push(sum.mailed + '개 우편 보관');
  return bits.join(' · ');
}

function onGearDrop(drop, x, y) {
  const res = storeGear(drop);
  spawnLoot(x, y - 6, 'gear', 0, drop);
  if (drop.grade >= 3) battle.shake = Math.max(battle.shake, drop.grade >= 4 ? 0.45 : 0.25);
  gearNote(drop, res);
  save();
}
function gearNote(drop, res) {
  const box = document.getElementById('gear-notes');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'gear-note g' + drop.grade;
  const tail = res.equipped ? '자동 장착' : res.salvaged ? '분해됨' : res.mailed ? '우편 보관' : '획득';
  el.innerHTML = `<img src="${ART[drop.slot] || ''}" alt=""><span>${gearItemName(drop)}</span><b>${tail}</b>`;
  box.appendChild(el);
  while (box.childElementCount > 3) box.firstElementChild.remove();
  setTimeout(() => el.classList.add('out'), drop.grade >= 3 ? 3600 : 2200);
  setTimeout(() => el.remove(), drop.grade >= 3 ? 4000 : 2600);
}

function equipFromBag(uid) {
  const i = S.bag.findIndex(it => it.uid === uid);
  if (i < 0) return false;
  const it = S.bag[i];
  const old = equippedItem(it.slot);
  S.gear[it.slot].item = { grade: it.grade, ilv: it.ilv };
  S.bag.splice(i, 1);
  if (old) bagPush(old, false);
  save(); renderUI(); renderGearBag();
  return true;
}
function unequipGear(slot) {
  const old = equippedItem(slot);
  if (!old) return false;
  if (bagFull()) { toast('가방이 가득 찼습니다'); return false; }
  S.gear[slot].item = null;
  bagPush(old, false);
  save(); renderUI(); renderGearBag();
  return true;
}
function toggleGearLock(uid) {
  const it = S.bag.find(x => x.uid === uid);
  if (!it) return;
  it.locked = !it.locked;
  save(); renderGearBag();
}
function salvageItems(items) {
  const sum = { gold: 0, stone: 0 };
  const ids = new Set(items.filter(it => !it.locked).map(it => it.uid));
  if (!ids.size) return null;
  for (const it of S.bag) if (ids.has(it.uid)) addSalvage(sum, it);
  S.bag = S.bag.filter(it => !ids.has(it.uid));
  S.gold += sum.gold; S.stone += sum.stone;
  save();
  toast('장비 ' + ids.size + '개 분해: 골드 ' + fmt(sum.gold) + ' · 샘빛돌 ' + fmt(sum.stone));
  renderUI(); renderGearBag();
  return { n: ids.size, ...sum };
}
function salvageOne(uid) { const it = S.bag.find(x => x.uid === uid); return it ? salvageItems([it]) : null; }
function salvageUpTo(maxGrade) { return salvageItems(S.bag.filter(it => it.grade <= maxGrade && !it.locked)); }
function gearNewCount(slot) { return S.bag.filter(it => it.isNew && (!slot || it.slot === slot)).length; }

function fmtGearDelta(slot, d) {
  if (Math.abs(d) < 1e-9) return '<span class="gd same">같음</span>';
  return `<span class="gd ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${fmtSlotStat(slot, Math.abs(d))}</span>`;
}
function gearCardHtml(it, equipped) {
  const stat = itemStat(it);
  const d = equipped ? 0 : stat - itemStat(equippedItem(it.slot));
  const btns = equipped
    ? `<button type="button" data-unequip="${it.slot}">해제</button>`
    : `<button type="button" class="eq" data-equip="${it.uid}">장착</button><button type="button" data-lock="${it.uid}" aria-pressed="${it.locked}">${it.locked ? '잠금 해제' : '잠금'}</button><button type="button" data-salvage="${it.uid}"${it.locked ? ' disabled' : ''}>분해</button>`;
  return `<li class="gear-card g${it.grade}${equipped ? ' worn' : ''}">
    <span class="gico"><img src="${ART[it.slot] || ''}" alt="">${it.isNew && !equipped ? '<i class="gnew">NEW</i>' : ''}${it.locked ? '<i class="glock" aria-label="잠김"></i>' : ''}</span>
    <span class="ginfo"><b>${equipped ? '장착 중 · ' : ''}${gearItemName(it)}</b><small>${SLOT_STAT_KR[it.slot]} +${fmtSlotStat(it.slot, stat)} ${equipped ? '' : fmtGearDelta(it.slot, d)}</small></span>
    <span class="gbtn">${btns}</span>
  </li>`;
}
function renderGearBag() {
  const dlg = document.getElementById('gear-bag');
  if (!dlg || !dlg.open) return;
  const slot = gearBagSlot || S.selSlot;
  document.getElementById('gear-bag-count').textContent = S.bag.length + ' / ' + GEAR_BAG_MAX;
  document.querySelectorAll('#gear-bag-tabs button').forEach(b => {
    const on = b.dataset.gslot === slot;
    b.setAttribute('aria-selected', on); b.classList.toggle('on', on);
    b.classList.toggle('dot', gearNewCount(b.dataset.gslot) > 0);
  });
  const worn = equippedItem(slot);
  const items = S.bag.filter(it => it.slot === slot).sort((a, b) => itemStat(b) - itemStat(a) || b.uid - a.uid);
  const list = document.getElementById('gear-bag-list');
  list.innerHTML = (worn ? gearCardHtml(worn, true) : `<li class="gear-card worn base"><span class="gico"><img src="${ART[slot] || ''}" alt=""></span><span class="ginfo"><b>장착 중 · 무광의 기본 ${SLOT_KR[slot]}</b><small>기본 능력치 없음</small></span></li>`)
    + (items.length ? items.map(it => gearCardHtml(it, false)).join('') : `<li class="gear-empty">보유한 ${josa(SLOT_KR[slot], '이', '가')} 없습니다. 사냥하면 떨어집니다.</li>`);
  list.querySelectorAll('[data-equip]').forEach(b => b.onclick = () => equipFromBag(+b.dataset.equip));
  list.querySelectorAll('[data-unequip]').forEach(b => b.onclick = () => unequipGear(b.dataset.unequip));
  list.querySelectorAll('[data-lock]').forEach(b => b.onclick = () => toggleGearLock(+b.dataset.lock));
  list.querySelectorAll('[data-salvage]').forEach(b => b.onclick = () => salvageOne(+b.dataset.salvage));
  document.getElementById('gear-auto-equip').checked = S.gearOpt.autoEquip;
  document.getElementById('gear-auto-salvage').value = String(S.gearOpt.autoSalvage);
  document.getElementById('gear-pity').textContent = '영웅 이상 천장 ' + S.gearDropPity + '/' + GEAR_PITY;
}
function openGearBag(slot) {
  gearBagSlot = slot || S.selSlot;
  const dlg = document.getElementById('gear-bag');
  const odds = document.getElementById('gear-odds-body');
  if (!odds.childElementCount) odds.innerHTML = gearOddsHtml();
  if (!dlg.open) dlg.showModal();
  renderGearBag();
}
// Leaving the dialog (or switching its tab) marks what was seen as no longer new.
function seeGearSlot(slot) {
  let changed = false;
  for (const it of S.bag) if (it.slot === slot && it.isNew) { it.isNew = false; changed = true; }
  if (changed) save(false);
}
function closeGearBag() {
  const dlg = document.getElementById('gear-bag');
  seeGearSlot(gearBagSlot || S.selSlot);
  if (dlg.open) dlg.close();
  renderUI();
}
function gearOddsHtml() {
  const g = n => `<span class="rb r${n}">${GEAR_GRADES[n].name}</span>`;
  const pc = v => (Math.round(v * 100) / 100) + '%';
  return `<table class="odds"><thead><tr><th>처치 대상</th><th>드롭 확률</th></tr></thead><tbody>`
    + Object.keys(GEAR_DROP).map(k => `<tr><td>${GEAR_DROP_KR[k]}</td><td>${k === 'king' ? '첫 처치 100% (희귀 이상), 이후 ' + pc(GEAR_DROP[k] * 100) : pc(GEAR_DROP[k] * 100)}</td></tr>`).join('')
    + `</tbody></table><table class="odds"><thead><tr><th>등급</th><th>일반·엘리트</th><th>보스</th><th>능력치</th></tr></thead><tbody>`
    + [1, 2, 3, 4].map(n => `<tr><td>${g(n)}</td><td>${pc(GEAR_GRADE_ODDS.field[n - 1])}</td><td>${pc(GEAR_GRADE_ODDS.boss[n - 1])}</td><td>×${GEAR_GRADES[n].mul}</td></tr>`).join('')
    + `</tbody></table><ul class="odds-notes"><li>부위는 여섯 부위 중 하나가 같은 확률로 정해집니다.</li><li>영웅 이상이 아닌 장비가 ${GEAR_PITY}번 이어지면 다음 장비는 영웅 이상입니다.</li><li>자리 비움 보상과 방치 상자에서는 일반·엘리트 확률의 ${GEAR_OFFLINE_RATE * 100}%로 떨어지고, 2배 받기는 장비 개수에 적용되지 않습니다.</li><li>장비 레벨은 떨어진 스테이지 번호입니다. 강화 단계는 부위에 남아 장비를 바꿔도 그대로입니다.</li></ul>`;
}

