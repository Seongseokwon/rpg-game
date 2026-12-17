function buy(what) {
  if (what==='plus') {
    if (S.stone<PLUS_PRICE.stone || S.gold<PLUS_PRICE.gold) { toast('재화가 부족합니다'); return; }
    S.stone-=PLUS_PRICE.stone; S.gold-=PLUS_PRICE.gold; S.plusTicket++; toast('강화 플러스권을 샀습니다');
  } else if (what==='protect') {
    const p = SHOP_PRICES.protect;
    if (S.stone<p.stone || S.gold<p.gold) { toast('재화가 부족합니다'); return; }
    S.stone-=p.stone; S.gold-=p.gold; S.protect++; toast('보호 주문서를 샀습니다');
  } else if (what==='restore') {
    const p = SHOP_PRICES.restore;
    if (S.stone<p.stone || S.gold<p.gold) { toast('재화가 부족합니다'); return; }
    S.stone-=p.stone; S.gold-=p.gold; S.restore++; toast('복원석을 샀습니다');
  } else if (what==='safeline') {
    const broken = SLOTS.filter(s=>S.gear[s].broken);
    if (!broken.length) { toast('파손된 장비가 없습니다'); return; }
    useSafeline(S.selSlot && S.gear[S.selSlot].broken ? S.selSlot : broken[0]);
    return;
  }
  save(); renderUI();
}

// #247: release builds hide unavailable offers. Keep #196's mock cards only for local
// UI checks; TEST_MODE already suppresses remote analytics. Nothing is sold here.
function renderShopPacks() {
  if (!TEST_MODE) return;
  const box = document.getElementById('shop-packs');
  if (!box) return;
  box.innerHTML = STAR_PACKS.map(k => `<div class="shop-item pack">
    <div class="ico"><img ${artAttrs('star')} alt=""></div>
    <div class="info"><b>${k.name}</b><span>별 구슬 ${fmt(k.star)}개 · ${fmt(k.won)}원 예정</span></div>
    <button data-pack="${k.id}">준비 중</button>
  </div>`).join('');
  box.querySelectorAll('[data-pack]').forEach(b => b.onclick = () => {
    track('shop_pack_tap', { pack: b.dataset.pack });
    toast('별 구슬 꾸러미는 아직 준비 중입니다');
  });
}
function shopPackView() {
  if (TEST_MODE && !document.getElementById('shop-general').hidden) track('shop_pack_view', {});
}
function showShopTab(skins) {
  document.getElementById('shop-general').hidden = skins;
  document.getElementById('shop-skins').hidden = !skins;
  document.querySelectorAll('[data-shop-tab]').forEach(x => x.setAttribute('aria-selected', String(x.dataset.shopTab === (skins ? 'skins' : 'general'))));
  shopPackView();
}

// GS-021 recovery from a break. Each returns true when the slot was recovered.
function useRestore(s = S.selSlot) {   // back to the pre-break level, plus extra kept
  const p = SHOP_PRICES.restore;
  if (!S.gear[s].broken) { toast('파손된 부위가 아닙니다'); return false; }
  if (S.restore > 0) S.restore--;
  else if (S.stone<p.stone || S.gold<p.gold) { toast('복원석이 없고 재화도 부족합니다'); return false; }
  else { S.stone-=p.stone; S.gold-=p.gold; }   // buys the stone on the spot
  S.gear[s].broken=false;
  toast(josa(SLOT_KR[s],'을','를')+' 복원했습니다');
  save(); renderUI(); return true;
}
function useSafeline(s) {   // back to +20, plus extra lost
  const p = SHOP_PRICES.safeline, g = S.gear[s];
  if (!g.broken) { toast('파손된 부위가 아닙니다'); return false; }
  if (S.safeTicket > 0) S.safeTicket--;   // monthly attendance voucher pays for it
  else if (S.stone<p.stone || S.gold<p.gold) { toast('재화가 부족합니다'); return false; }
  else { S.stone-=p.stone; S.gold-=p.gold; }
  g.broken=false; g.lv=Math.min(g.lv,20); g.extra=0;
  toast(josa(SLOT_KR[s],'을','를')+' 안전선으로 복구했습니다');
  save(); renderUI(); return true;
}
function giveUpBroken(s) {   // #31 behaviour: a fresh +1, plus extra lost
  const g = S.gear[s];
  if (!g.broken) return false;
  g.broken=false; g.lv=1; g.extra=0;
  toast(josa(SLOT_KR[s],'을','를')+' +1로 초기화했습니다');
  save(); renderUI(); return true;
}

// #59 C-4: tabs open with progress (highest cleared step); the guide walks a new player through each one.
const TAB_LABEL = { battle:'전투', enhance:'강화', train:'훈련', party:'동료', skill:'전직', shop:'상점' };
// Party and shop stay open from the start (owner decision); the daily dungeon waits a few stages (GS-025).
const UNLOCKS = {
  train:   { stage:1, step:5, when:'1-5를 지나면', opened:'훈련 탭이 열렸습니다' },
  dungeon: { stage:5, step:0, when:'5스테이지에 도착하면', opened:'일일 던전이 열렸습니다 · 미션 화면에서 입장하세요' },
  skill:   { stage:10, step:0, when:'10스테이지에 도착하면', opened:'전직 탭이 열렸습니다' },
};
function tabOpen(tab) {
  const u = UNLOCKS[tab];
  return !u || S.tutorial < 0 || S.highest.stage > u.stage || (S.highest.stage === u.stage && S.highest.step >= u.step);
}
let openTabs = null;
function renderUnlocks() {
  const open = Object.keys(UNLOCKS).filter(tabOpen);
  const fresh = openTabs ? open.find(t => !openTabs.includes(t)) : null;
  if (fresh) toast(UNLOCKS[fresh].opened);
  openTabs = open;
  document.querySelectorAll('button[data-tab]').forEach(b => {
    const on = tabOpen(b.dataset.tab);
    b.classList.toggle('locked', !on);
    if (on) b.removeAttribute('aria-disabled'); else setAttr(b, 'aria-disabled', 'true');
  });
  const dg = document.getElementById('btn-dungeon');
  dg.classList.toggle('locked', !tabOpen('dungeon'));
  if (tabOpen('dungeon')) dg.removeAttribute('aria-disabled'); else setAttr(dg, 'aria-disabled', 'true');
}

// Action steps point at the tab first when the player is elsewhere; wait steps only show on their own tab.
const mailShown = () => document.getElementById('phone').classList.contains('mail-open');
const SUMMON_TUTORIAL_NEXT = 6; // The battle progress step; also defer the optional party step.
const summonGuideDeferred = () => Object.keys(S.owned).length < 2 && !freeSummonReady();
const TUTORIAL = [
  // GS-040: the welcome mail pays for the first enhance, so the guide starts there.
  { at: () => !mailShown() ? '#btn-mail' : mailUnclaimedCount() ? '#mail-claim-all' : '#mail-close',
    say: () => !mailShown() ? '우편함에 선물이 와 있어요. 우편함을 눌러 보세요.' : mailUnclaimedCount() ? '모두 받기를 눌러 선물을 받아 보세요.' : '닫기를 눌러 우편함을 닫아 보세요.',
    done: () => !mailUnclaimedCount() && !mailShown() },
  { tab:'enhance', at:'#btn-enh', pin:'#enh-chance', say:'강화를 눌러 장비를 강해지게 해 보세요.', done: () => SLOTS.some(s => S.gear[s].lv >= 1) },
  { tab:'battle', wait:true, at:'#stagebar', say:'좋아요! 로로는 자동으로 싸웁니다. 1-5를 지나면 훈련이 열립니다.', done: () => tabOpen('train') },
  { tab:'train', at:'[data-train=atk]', say:'공격력 훈련을 한 번 올려 보세요.', done: () => S.train.atk >= 1 },
  { at: () => summonOpen ? (summonGuideDeferred() ? '#summon-close' : '#btn-pull-free') : '#btn-summon',
    say: () => summonGuideDeferred() ? '오늘 무료 소환은 이미 사용했어요. 지금은 안내를 이어가고, 무료 소환이 다시 열리면 돌아오세요.' : summonOpen ? '무료 1회 소환으로 첫 동료를 만나 보세요.' : '소환을 눌러 보세요.',
    defer: summonGuideDeferred, done: () => Object.keys(S.owned).length >= 2 },
  { tab:'party', at:'#roster-list', say:'새 동료를 눌러 파티에 넣어 보세요.', done: () => S.party.length >= 2 },
  { tab:'battle', wait:true, at:'#stagebar', say:'5스테이지에서 일일 던전이, 10스테이지에서 전직이 열립니다.', done: () => tabOpen('skill') },
  { tab:'skill', ack:true, at:'#pane-skill .sec-title', say:'전직 조건을 확인해 보세요. 안내는 여기까지입니다.', done: () => false },
];
// #228: '확인' on the last step finishes the guide; only '안내 건너뛰기' is a skip. A finish is recorded like any
// other step (the next step number, here the end), so the funnel no longer counts finishers as skippers.
function endTutorial(skip) {
  if (!skip) {
    const step = TUTORIAL[S.tutorial];
    if (step?.defer?.()) {
      if (summonOpen) closeSummon();
      S.tutorial = SUMMON_TUTORIAL_NEXT;
      track('tutorial_step', { step: S.tutorial });
      save(); renderTutor();
      return;
    }
    if (!step?.ack) return; // Ignore a stale acknowledgment after the daily reset or state update.
  }
  track('tutorial_step', skip ? { step: S.tutorial, skip: true } : { step: TUTORIAL.length });
  S.tutorial = TUTORIAL.length; save(); renderTutor();
}
// GS-048: measuring the target forces a layout. Measure again only when the target or text changes, the screen
// resizes or scrolls, or half a second has passed (the target may move or be covered).
let tutorKey = '', tutorAt = 0, tutorDirty = true;
addEventListener('resize', () => { tutorDirty = true; });
document.addEventListener('scroll', () => { tutorDirty = true; }, true);
function renderTutor() {
  const box = document.getElementById('tutor');
  let moved = false;
  while (S.tutorial >= 0 && S.tutorial < TUTORIAL.length && TUTORIAL[S.tutorial].done()) { S.tutorial++; moved = true; track('tutorial_step', { step: S.tutorial }); }
  if (moved) save();
  if (S.tutorial >= 1 && S.tutorial < TUTORIAL.length && !S.nickAsked) showNickGuide();   // right after the welcome mail
  const step = S.tutorial >= 0 && TUTORIAL[S.tutorial];
  const away = step && step.tab && S.tab !== step.tab;
  const sel = step && (away ? (step.wait ? null : '#nav [data-tab=' + step.tab + ']') : (typeof step.at === 'function' ? step.at() : step.at));
  const say = step && (away ? TAB_LABEL[step.tab] + ' 탭을 눌러 보세요.' : (typeof step.say === 'function' ? step.say() : step.say));
  const deferred = !!step?.defer?.();
  const key = sel ? S.tutorial + '|' + sel + '|' + say + '|' + deferred : '';
  const now = performance.now();
  if (!tutorDirty && key === tutorKey && now - tutorAt < 500) return;
  tutorKey = key; tutorAt = now; tutorDirty = false;
  const el = sel && document.querySelector(sel);
  const r = el && el.getBoundingClientRect();
  // Hide when the target is covered (another overlay, scrolled out of its pane) rather than pointing at nothing.
  const hit = r && r.width && document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 20));
  if (!hit || !(el === hit || el.contains(hit))) { setHidden(box, true); return; }
  const text = document.getElementById('tutor-text');
  if (text.textContent !== say) setText(text, say);
  setHidden(document.getElementById('tutor-ok'), !((step.ack || deferred) && !away));
  setHidden(box, false);
  const ph = document.getElementById('phone').getBoundingClientRect();
  const ring = document.getElementById('tutor-ring'), bub = document.getElementById('tutor-bubble');
  Object.assign(ring.style, { left: r.left - ph.left - 4 + 'px', top: r.top - ph.top - 4 + 'px', width: r.width + 8 + 'px', height: Math.min(r.height, 120) + 8 + 'px' });
  const bw = bub.offsetWidth, bh = bub.offsetHeight;
  const below = r.top - ph.top < ph.height / 2;
  const pin = !away && step.pin && document.querySelector(step.pin); // keep the bubble off rows the player must read (cost line)
  const top = pin ? Math.min(r.top, pin.getBoundingClientRect().top) : r.top;
  bub.style.left = Math.max(8, Math.min(ph.width - bw - 8, r.left - ph.left + r.width / 2 - bw / 2)) + 'px';
  bub.style.top = (below ? r.top - ph.top + Math.min(r.height, 120) + 12 : top - ph.top - bh - 12) + 'px';
  // #190: never cover the boss challenge button; a player who keeps the guide on must still be able to press it.
  const cb = document.getElementById('btn-boss-challenge');
  if (!cb.hidden) {
    const a = bub.getBoundingClientRect(), c = cb.getBoundingClientRect();
    if (a.left < c.right && c.left < a.right && a.top < c.bottom && c.top < a.bottom) setHidden(box, true);
  }
}

function setTab(tab, focusContent = false) {
  if (!tabOpen(tab)) { toast(TAB_LABEL[tab] + ' 탭은 ' + UNLOCKS[tab].when + ' 열립니다'); return; }
  if (tab === 'shop') shopPackView();
  if (S.tab === 'train' && tab !== 'train') stopTrainHold();
  S.tab = tab;
  if (tab === 'skill' && !S.jobIntroSeen) {
    S.jobIntroSeen = true;
    toast('전직 화면에서 로로의 다음 목표와 필요한 조건을 확인하세요.');
    save();
  }
  document.querySelectorAll('button[data-tab]').forEach(b => {
    const selected = b.dataset.tab === tab;
    b.classList.toggle('on', selected);
    if (selected) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  const panel = document.getElementById('panel');
  const fw = document.getElementById('field-wrap');
  const battleTab = tab === 'battle';
  const pane = battleTab ? null : document.getElementById('pane-' + tab);
  document.querySelectorAll('#panel .pane').forEach(p => p.classList.toggle('on', p === pane));
  panel.classList.toggle('battle-mode', battleTab);
  fw.classList.toggle('compact', !battleTab);
  if (tab==='skill' && skillSheetOpen) closeSkillSheet();
  const main = document.getElementById('game-main');
  main.classList.toggle('pane-mode', !battleTab);
  renderUI();
  main.scrollTop = 0;
  if (pane) pane.scrollTop = 0;
  if (focusContent) (pane || fw).focus({ preventScroll: true });
}

let toastTimer;
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

