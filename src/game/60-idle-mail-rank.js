// GS-060 (#148): farmStepForOffline, idleReward, offlineSettlement, chestFill, chestReward and the mail helpers
// are pure functions in src/domain/idle.js; this file pays their results into S and draws them.
const farmStep = () => farmStepForOffline(S);
function grantIdle(r) {
  sfx('reward');
  S.gold += r.gold; S.stone += r.stone; S.star += r.star;
  const learned = addExp(r.exp, { announce:false });
  const gear = storeGearList(Array.isArray(r.gear) ? r.gear.filter(it => validGearItem(it) && SLOTS.includes(it.slot)) : []);
  return { gear, learned };
}
let offlineWaitsServer = false;
// cloud-runtime calls this after each server clock sync.
window.__onServerClock = () => { if (offlineWaitsServer) { offlineWaitsServer = false; grantOffline(); } };
function grantOffline() {
  if (S.pendingOffline) { showOfflineModal(); return; }
  const now = gameNow();
  const settled = offlineSettlement({ now, deviceNow: deviceNow(), lastSeen: S.lastSeen,
    serverSavedAt: window.__serverSavedAt, capHours: S.offlineCapHours });
  if (settled.kind === 'wait') { offlineWaitsServer = true; return; }
  if (settled.kind !== 'pay') return;
  const hours = settled.hours;
  const { stage, step } = farmStep();
  S.pendingOffline = idleReward(hours, stage, step);
  S.pendingOffline.gold = offlineGoldFor(hours, stage);
  // Rolled once and saved with the reward, so reopening the popup never changes the result (#33).
  S.pendingOffline.gear = rollIdleGear(hours, stage, step);
  save();
  showOfflineModal();
}
function idleRewardHtml(r) {
  const row = (art, label, v) => `<li><img ${artAttrs(art)} alt=""><span>${label}</span><b>${fmt(v)}</b></li>`;
  const gear = Array.isArray(r.gear) ? r.gear : [];
  let gearRow = '';
  if (gear.length) {
    const best = gear.reduce((a, b) => b.grade > a.grade ? b : a);
    const counts = [4, 3, 2, 1].filter(g => gear.some(it => it.grade === g)).map(g => GEAR_GRADES[g].name + ' ' + gear.filter(it => it.grade === g).length).join(' · ');
    gearRow = `<li class="idle-gear g${best.grade}"><img ${artAttrs(gearItemArtKey(best))} alt=""><span>획득 장비<small>${counts}</small></span><b>${gear.length}개</b></li>`;
  }
  return `<ul class="idle-rewards">${row('gold','골드',r.gold)}${row('stone','샘빛돌',r.stone)}${row('star','별 구슬',r.star)}${row('exp','경험치',r.exp)}${gearRow}</ul>`;
}
function showOfflineModal() {
  const r = S.pendingOffline;
  if (!r) return;
  const h = Math.floor(r.hours), m = Math.floor((r.hours-h)*60);
  document.getElementById('offline-body').innerHTML =
    `<p>이미 클리어한 ${r.stage}-${r.step} 스텝을 약 ${h}시간 ${m}분 동안 반복 사냥한 보상입니다. 보스는 포함되지 않습니다.${r.doubled ? ' <b>2배 적용됨</b>' : ''}</p>`
    + `<p class="offline-note">보스는 접속 중에만 싸울 수 있고, 보스를 깨야 다음 구간이 열립니다. 켜 두는 동안에는 방치 상자를 직접 받아 보상 ${Math.round(CHEST_CLAIM_BONUS * 100)}%를 더 챙기세요.</p>`
    + idleRewardHtml(r);
  // #199: no ad SDK yet, so players do not get a 2x button that does nothing; ?test keeps it for checks.
  document.getElementById('offline-double').hidden = !!r.doubled || !TEST_MODE;
  const dlg = document.getElementById('offline-modal');
  if (!dlg.open) dlg.showModal();
}
function claimOffline() {
  const r = S.pendingOffline;
  if (!r) return;
  const { gear, learned } = grantIdle(r);
  track('offline_claim', { hours: Math.round(r.hours * 10) / 10, doubled: !!r.doubled });
  S.pendingOffline = null;
  S.lastSeen = gameNow();
  save();
  document.getElementById('offline-modal').close();
  toast('자리 비움 보상을 받았습니다' + (gear.count ? ' · ' + gearSummaryText(gear) : '') + (learned ? ' · ' + learned : ''));
  renderUI();
}
// Ad slot only: no SDK yet. Succeeds instantly in ?test builds.
function watchRewardedAd(cb) {
  if (TEST_MODE) cb();
  else toast('광고 준비 중입니다');
}
function doubleOffline() {
  const r = S.pendingOffline;
  if (!r || r.doubled) return;
  watchRewardedAd(() => {
    if (!S.pendingOffline || S.pendingOffline.doubled) return;
    for (const k of ['gold','stone','star','exp']) r[k] *= 2;
    r.doubled = true;
    save();
    showOfflineModal();
  });
}

// Idle chest: fills while the page is alive. Each tick adds at most CHEST_TICK_CAP (src/game-data.js).
let chestLastTick = Date.now();
function tickChest(now) {
  now = now == null ? Date.now() : now;
  const dt = Math.max(0, Math.min(CHEST_TICK_CAP, now - chestLastTick));
  chestLastTick = now;
  addChestTime(dt);
}
function addChestTime(dt) {
  const next = chestFill({ stored: S.chestStored, accMs: S.chestAccMs || 0 }, dt);
  S.chestStored = next.stored; S.chestAccMs = next.accMs;
  renderChest();
}
function renderChest() {
  const btn = document.getElementById('idle-chest');
  if (!btn) return;
  const full = S.chestStored >= CHEST_MAX;
  const pct = full ? 100 : Math.floor(100 * (S.chestAccMs||0) / CHEST_FILL_MS);
  btn.style.setProperty('--fill', pct + '%');
  btn.classList.toggle('ready', S.chestStored > 0);
  btn.classList.toggle('full', full);
  const icon = btn.querySelector('.chest-ico');
  const src = imgs['chest-idle-' + Math.max(0, Math.min(CHEST_MAX, S.chestStored))]?.src;
  const background = src ? `url("${src}")` : '';
  if (icon.style.backgroundImage !== background) {
    icon.style.backgroundImage = background;
    icon.classList.toggle('has-art', !!src);
  }
  document.getElementById('idle-chest-n').textContent = full ? '가득' : S.chestStored + '/' + CHEST_MAX;
  const left = Math.ceil((CHEST_FILL_MS - (S.chestAccMs||0)) / 60000);
  btn.setAttribute('aria-label', '방치 상자, ' + S.chestStored + '회분 쌓임' + (full ? ', 가득 차서 더 쌓이지 않습니다' : ', 다음까지 ' + left + '분')
    + ', 직접 받으면 보상 ' + Math.round(CHEST_CLAIM_BONUS * 100) + '% 추가');
}
function claimChest() {
  const n = S.chestStored;
  if (!n) { toast('상자가 아직 차지 않았습니다 · 30분마다 1회분'); return; }
  const { stage, step } = farmStep();
  const r = chestReward(n, stage, step);
  r.gear = rollIdleGear(r.hours, stage, step);
  const { gear, learned } = grantIdle(r);
  S.chestStored = 0;
  save();
  renderChest();
  toast('방치 상자 ' + n + '회분 · 직접 받기 보너스 +' + Math.round(CHEST_CLAIM_BONUS * 100) + '%: 골드 ' + fmt(r.gold) + ' · 샘빛돌 ' + fmt(r.stone) + ' · 별 구슬 ' + r.star + (gear.count ? ' · ' + gearSummaryText(gear) : '') + (learned ? ' · ' + learned : ''));
  renderUI();
}


const MAIL_REWARD_KR = { gold:'골드', stone:'샘빛돌', star:'별 구슬' };

function mailRewardArtKey(reward) {
  if (reward.typ === 'gear' && reward.item) return gearItemArtKey(reward.item);
  if (reward.typ === 'shard') return 'shard-g' + (HEROES[reward.id]?.rare || 1);
  return reward.typ;
}

function makeSeedMails(now) {
  now = now || gameNow();
  return MAIL_SEED.map(m => mailFrom(m, now));
}

// #91: the link reward, once per save; linkGiven keeps an expired or claimed mail from being sent again.
function grantLinkMail() {
  ensureMail();
  if (S.mail.linkGiven) return false;
  S.mail.items.push(mailFrom(LINK_MAIL, gameNow()));
  S.mail.linkGiven = true;
  return true;
}

// #230: verified purchases arrive from the cloud server as mails (one per receipt). Device-only and ?test builds
// have no server. Asked on start and whenever the page comes back; a failure just waits for the next time.
let purchaseSyncing = false;
// Asked at most once per PURCHASE_SYNC_MS on success, so switching apps quickly does not repeat the server call; a
// failed ask is not remembered, so the next return asks again.
const PURCHASE_SYNC_MS = 30000;
let purchaseAskedAt = -Infinity;
function syncPurchaseMail() {
  if (TEST_MODE || purchaseSyncing || typeof window.__cloudPurchases !== 'function') return;
  if (Date.now() - purchaseAskedAt < PURCHASE_SYNC_MS) return;
  purchaseSyncing = true;
  Promise.resolve(window.__cloudPurchases()).then(grants => {
    purchaseAskedAt = Date.now();
    ensureMail();
    const add = newPurchaseMails(S.mail.items, grants, gameNow());
    if (!add.length) return;
    S.mail.items.push(...add);
    save();
    renderMailBadge();
    if (document.getElementById('phone').classList.contains('mail-open')) renderMailList();
    toast('구매한 상품이 우편함에 도착했습니다.');
  }, () => {}).finally(() => { purchaseSyncing = false; });
}

function ensureMail() {
  if (!S.mail || typeof S.mail !== 'object') S.mail = { items: [], seeded: false };
  if (!Array.isArray(S.mail.items)) S.mail.items = [];
  if (!S.mail.seeded) {
    S.mail.items = makeSeedMails();
    S.mail.seeded = true;
  }
  S.mail.items = pruneMail(S.mail.items, gameNow());
}

function reseedMail() {
  if (!TEST_MODE) return;
  ensureMail();
  S.mail.items = makeSeedMails();
  S.mail.seeded = true;
  save();
  renderMailBadge();
  if (document.getElementById('phone').classList.contains('mail-open')) renderMailList();
}

function mailUnclaimedCount(now) {
  ensureMail();
  now = now || gameNow();
  return S.mail.items.filter(m => mailLive(m, now)).length;
}

function renderMailBadge() {
  const badge = document.getElementById('mail-badge');
  const btn = document.getElementById('btn-mail');
  if (!badge || !btn) return;
  const n = mailUnclaimedCount();
  if (n <= 0) {
    setHidden(badge, true);
    setText(badge, '0');
    setAttr(btn, 'aria-label', '우편함');
  } else {
    setHidden(badge, false);
    setText(badge, n > 9 ? '9+' : String(n));
    setAttr(btn, 'aria-label', '우편함, 받지 않은 우편 ' + n + '통');
  }
}

function mailExpiryText(m, now) {
  if (m.claimed) return '수령 완료';
  if (isPurchaseMail(m)) return '기한 없음';
  const left = (m.expireAt||0) - now;
  if (left <= 0) return '기간 만료';
  const days = Math.ceil(left / MAIL_DAY);
  if (days >= 1) return days + '일 남음';
  const hours = Math.max(1, Math.ceil(left / 3600000));
  return hours + '시간 남음';
}

function mailRewardLabel(r) {
  if (r.typ === 'gear') return r.item ? gearItemName(r.item) : '장비';
  const name = MAIL_REWARD_KR[r.typ] || r.typ;
  const n = (r.amount||0).toLocaleString('ko-KR');
  return name + ' ' + n;
}

function formatMailToast(got) {
  const parts = [];
  if (got.gold) parts.push('골드 ' + got.gold.toLocaleString('ko-KR'));
  if (got.stone) parts.push('샘빛돌 ' + got.stone.toLocaleString('ko-KR') + '개');
  if (got.star) parts.push('별 구슬 ' + got.star.toLocaleString('ko-KR') + '개');
  if (!parts.length) return '보상을 받았습니다.';
  const last = parts[parts.length-1];
  const ch = last.charAt(last.length-1);
  const code = ch.charCodeAt(0);
  const particle = (code >= 0xAC00 && code <= 0xD7A3)
    ? (hasBatchim(ch) ? '을' : '를')
    : '을';
  return parts.join(', ') + particle + ' 받았습니다.';
}

function layoutMailOverlay() {
  const hud = document.getElementById('hud');
  const phone = document.getElementById('phone');
  if (!hud || !phone) return;
  const pr = phone.getBoundingClientRect();
  const hr = hud.getBoundingClientRect();
  const top = Math.max(0, Math.round(hr.bottom - pr.top + 6));
  phone.style.setProperty('--mail-top', top + 'px');
}

function openMail() {
  ensureMail();
  const phone = document.getElementById('phone');
  const ov = document.getElementById('mail-overlay');
  const btn = document.getElementById('btn-mail');
  layoutMailOverlay();
  renderMailList();
  ov.hidden = false;
  phone.classList.add('mail-open');
  if (btn) btn.setAttribute('aria-expanded', 'true');
}

function closeMail() {
  const phone = document.getElementById('phone');
  const ov = document.getElementById('mail-overlay');
  const btn = document.getElementById('btn-mail');
  phone.classList.remove('mail-open');
  ov.hidden = true;
  if (btn) btn.setAttribute('aria-expanded', 'false');
}

// Leaderboard (#34): cloud builds only (window.__cloudRank comes from cloud-runtime.js).
let rankBoard = 'stage';
let rankSeq = 0;
const RANK_TIMEOUT_MS = 10000;
function openRank() {
  if (!window.__cloudRank) return;
  if (document.getElementById('phone').classList.contains('mail-open')) closeMail();
  layoutMailOverlay();
  document.getElementById('rank-overlay').hidden = false;
  document.getElementById('phone').classList.add('rank-open');
  document.getElementById('btn-rank').setAttribute('aria-expanded', 'true');
  renderRank();
}
function closeRank() {
  document.getElementById('phone').classList.remove('rank-open');
  document.getElementById('rank-overlay').hidden = true;
  document.getElementById('btn-rank').setAttribute('aria-expanded', 'false');
}
function rankScoreText(row) {
  if (rankBoard === 'stage') {
    if (!row.detail) return '';
    const { stage, save_ver } = row.detail;
    const oldStep = row.detail.step;
    const step = save_ver >= 6 ? oldStep : Math.min(oldStep < 20 ? stageStepCount(stage) - 1 : stageStepCount(stage), Math.ceil(oldStep * stageStepCount(stage) / 20));
    return `${stage}-${step}`;
  }
  return fmt(Number(row.score));
}
function rankRow(row, mine) {
  const li = document.createElement('li');
  li.className = 'rank-row' + (row.rank <= 3 ? ' r' + row.rank : '') + (mine ? ' mine' : '');
  const no = document.createElement('span'); no.className = 'rank-no';
  if (Number.isInteger(row.rank) && row.rank >= 1 && row.rank <= 3) {
    const img = document.createElement('img');
    img.alt = '';
    setArt(img, `rankMedal${row.rank}`);
    no.append(img);
  }
  const number = document.createElement('span'); number.textContent = row.rank + '위'; no.append(number);
  const name = document.createElement('span'); name.className = 'rank-name'; name.textContent = row.nickname;
  const score = document.createElement('span'); score.className = 'rank-score'; score.textContent = rankScoreText(row);
  li.append(no, name, score);
  return li;
}
async function renderRank() {
  const seq = ++rankSeq;
  const list = document.getElementById('rank-list');
  const meBox = document.getElementById('rank-me');
  document.querySelectorAll('#rank-tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.board === rankBoard)));
  list.innerHTML = '<li class="rank-empty">불러오는 중…</li>';
  meBox.textContent = '';
  let data;
  // #251: a request that hangs (no answer, a stuck token refresh) ends after RANK_TIMEOUT_MS like a failed one,
  // and both offer a retry instead of leaving "불러오는 중…" on screen.
  let timer;
  const startedAt = performance.now();
  // #251: how long the panel waited, once per request that is still the current one.
  const loaded = (ok, timeout = false) => { if (seq === rankSeq) track('rank_load', { board: rankBoard, ms: Math.round(performance.now() - startedAt), ok, timeout }); };
  try {
    data = await Promise.race([
      window.__cloudRank.leaderboard(rankBoard),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('rank_timeout')), RANK_TIMEOUT_MS); }),
    ]);
  } catch (error) {
    // The runtime's fetch also gives up after 10 s (AbortError); either way it is a timeout (#278 review).
    loaded(false, !!error && (error.message === 'rank_timeout' || error.name === 'AbortError'));
    if (seq === rankSeq) {
      list.innerHTML = '<li class="rank-empty">랭킹을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.<br><button type="button" id="rank-retry">다시 시도</button></li>';
      document.getElementById('rank-retry').onclick = () => renderRank();
    }
    return;
  } finally { clearTimeout(timer); }
  loaded(true);
  if (seq !== rankSeq) return; // a newer tab request won
  const me = data.me || {};
  list.replaceChildren(...(data.top || []).map(row => rankRow(row, me.nickname && row.nickname === me.nickname)));
  if (!list.children.length) list.innerHTML = '<li class="rank-empty">아직 순위에 오른 모험가가 없습니다.</li>';
  // #92: the two players above and below, so a rank outside the top 100 still has someone to chase.
  const near = Array.isArray(data.near) ? data.near : [];
  const show = near.length > 1 && !near.every(row => row.rank <= 100);
  setHidden(document.getElementById('rank-near-wrap'), !show);
  if (show) document.getElementById('rank-near').replaceChildren(...near.map(row => rankRow(row, row.me === true)));
  const GUEST = '게스트 계정은 랭킹에 오르지 않습니다. 설정에서 Google이나 이메일 계정을 연결하면 참여할 수 있습니다.';
  if (!me.nickname || tempNickname(me.nickname)) {
    meBox.innerHTML = (data.guest ? GUEST + ' 닉네임은 미리 정해 둘 수 있어요. ' : '랭킹에 표시할 닉네임을 정해 주세요. ') + '한글은 2~10자, 영문·숫자는 4~16자입니다.' +
      '<form id="rank-nick-form"><input id="rank-nick" maxlength="16" autocomplete="off" aria-label="닉네임"><button type="submit">등록</button></form><p class="err" id="rank-nick-err" role="alert"></p>';
    document.getElementById('rank-nick-form').onsubmit = submitNickname;
  } else if (data.guest) {
    meBox.innerHTML = '<b></b> · ' + GUEST;
    meBox.querySelector('b').textContent = me.nickname;
  } else if (me.rank == null) {
    meBox.innerHTML = '<b></b> · 아직 기록이 없습니다. 다음 클라우드 저장 때 반영됩니다.';
    meBox.querySelector('b').textContent = me.nickname;
  } else {
    meBox.innerHTML = '내 순위 <b></b>위 · <span></span> · ';
    meBox.querySelector('b').textContent = me.rank;
    meBox.querySelector('span').textContent = rankScoreText(me);
    meBox.append(me.nickname);
  }
}
// Returns the saved name, or null after showing why not under the input.
async function claimNickname(input, err, btn) {
  const name = input.value.trim();
  const problem = nicknameError(name);
  if (problem) { err.textContent = problem; return null; }
  btn.disabled = true; err.textContent = '';
  let result;
  try { result = await window.__cloudRank.setNickname(name); } catch { result = { error: 'network' }; }
  btn.disabled = false;
  const messages = { nickname_taken: '이미 쓰는 닉네임입니다.', invalid_nickname: result.message };
  if (result.error) { err.textContent = messages[result.error] || '등록하지 못했습니다. 잠시 후 다시 시도해 주세요.'; return null; }
  return name;
}
async function submitNickname(e) {
  e.preventDefault();
  if (!await claimNickname(document.getElementById('rank-nick'), document.getElementById('rank-nick-err'), e.target.querySelector('button'))) return;
  toast('닉네임을 등록했습니다');
  renderRank();
}
// New-player guide, once: a cloud player swaps the temporary 'u_…' name for their own. A guest is then asked to
// link an account, because losing the guest account loses the name with it.
let nickGuideTried = false;   // one server ask per page; an offline start asks again next time
async function showNickGuide() {
  if (!window.__cloudRank || S.nickAsked || nickGuideTried) return;
  nickGuideTried = true;
  let cur;
  try { cur = await window.__cloudRank.nickname(); } catch { return; }
  S.nickAsked = true; save(false);
  if (!cur || !cur.temporary) return;
  setText(document.getElementById('nick-temp'), cur.nickname);
  setHidden(document.getElementById('nick-form'), false);
  setHidden(document.getElementById('nick-link'), true);
  document.getElementById('nick-err').textContent = '';
  const dlg = document.getElementById('nick-modal');
  if (!dlg.open) dlg.showModal();
}
async function submitNickGuide(e) {
  e.preventDefault();
  const name = await claimNickname(document.getElementById('nick-input'), document.getElementById('nick-err'), document.getElementById('nick-ok'));
  if (!name) return;
  if (window.__cloudLinked) { document.getElementById('nick-modal').close(); toast('닉네임을 정했습니다'); return; }
  setText(document.getElementById('nick-done'), name);
  setHidden(document.getElementById('nick-form'), true);
  setHidden(document.getElementById('nick-link'), false);
  document.getElementById('nick-link-go').focus();
}

function renderMailList() {
  ensureMail();
  const now = gameNow();
  const list = document.getElementById('mail-list');
  const allBtn = document.getElementById('mail-claim-all');
  const items = S.mail.items.slice().sort((a,b) => {
    const ac = a.claimed || (a.expireAt||0) <= now ? 1 : 0;
    const bc = b.claimed || (b.expireAt||0) <= now ? 1 : 0;
    if (ac !== bc) return ac - bc;
    return (b.createdAt||0) - (a.createdAt||0);
  });
  list.innerHTML = items.map(m => {
    const expired = !m.claimed && (m.expireAt||0) <= now;
    const cls = 'mail-row' + (m.claimed ? ' claimed' : '') + (expired ? ' expired' : '');
    const first = m.rewards && m.rewards[0];
    const ico = uiIcon(first ? mailRewardArtKey(first) : 'gold');
    const chips = (m.rewards||[]).map(r =>
      `<span class="mail-chip${r.typ === 'gear' && r.item ? ' g' + r.item.grade : ''}">${uiIcon(mailRewardArtKey(r))}${mailRewardLabel(r)}</span>`
    ).join('');
    const btnLab = m.claimed ? '수령 완료' : (expired ? '기간 만료' : '받기');
    const dis = (m.claimed || expired) ? ' disabled' : '';
    return `<article class="${cls}" data-id="${m.id}">
      <div class="mail-ico">${ico}</div>
      <div class="mail-body">
        <div class="mail-title-row"><b>${m.title}</b><span class="mail-exp">${mailExpiryText(m, now)}</span></div>
        <div class="mail-sender">${m.sender||'운영팀'}</div>
        <p class="mail-msg">${m.message||''}</p>
        <div class="mail-chips">${chips}</div>
      </div>
      <button type="button" class="mail-claim"${dis}>${btnLab}</button>
    </article>`;
  }).join('');
  const n = mailUnclaimedCount(now);
  if (allBtn) {
    allBtn.disabled = n <= 0;
    allBtn.textContent = n <= 0 ? '모두 받기' : '모두 받기';
  }
  renderMailBadge();
}

function startCurTick(typ, from, to) {
  curAnim[typ] = { from, to, shown: from, t0: performance.now(), dur: 800 };
}

function tickCurrencies() {
  const now = performance.now();
  for (const k of ['gold','stone','star']) {
    const a = curAnim[k];
    if (!a) continue;
    const p = Math.min(1, (now - a.t0) / a.dur);
    const ease = 1 - Math.pow(1 - p, 3);
    a.shown = a.from + (a.to - a.from) * ease;
    const el = document.querySelector('#cur-'+k+' span');
    if (el) el.textContent = fmt(a.shown);
    if (p >= 1) curAnim[k] = null;
  }
}

function flyIcons(typ, fromRect, count) {
  const phone = document.getElementById('phone');
  const dest = document.getElementById('cur-'+typ);
  if (!phone || !dest || !fromRect) return;
  const pr = phone.getBoundingClientRect();
  const dr = dest.getBoundingClientRect();
  const src = getArt(typ)?.src;
  if (!src) return;
  const x1 = fromRect.left + fromRect.width/2 - pr.left;
  const y1 = fromRect.top + fromRect.height/2 - pr.top;
  const x2 = dr.left + 14 - pr.left;
  const y2 = dr.top + dr.height/2 - pr.top;
  const n = Math.max(4, Math.min(8, count||6));
  for (let i=0;i<n;i++) {
    const el = document.createElement('img');
    el.className = 'mail-fly';
    el.src = src;
    el.alt = '';
    const jx = (Math.random()-0.5)*28;
    const jy = (Math.random()-0.5)*18;
    el.style.left = (x1 - 11 + jx) + 'px';
    el.style.top = (y1 - 11 + jy) + 'px';
    phone.appendChild(el);
    const delay = 35*i;
    const dur = 620 + i*25;
    setTimeout(() => {
      el.style.transform = 'translate('+(x2-x1-jx)+'px,'+(y2-y1-jy)+'px) scale(.65)';
      el.style.opacity = '0';
    }, 16+delay);
    setTimeout(() => el.remove(), 16+delay+dur+100);
  }
}

function claimMails(ids) {
  ensureMail();
  const now = gameNow();
  const got = { gold:0, stone:0, star:0 };
  const claimed = [];
  let gearGot = 0, gearWaiting = 0;
  for (const id of ids) {
    const m = S.mail.items.find(x => x.id === id);
    if (!m || m.claimed || (m.expireAt||0) <= now) continue;
    // Stored gear (#33) needs bag room; without it the mail stays unclaimed.
    const gearIn = (m.rewards||[]).filter(r => r.typ === 'gear' && validGearItem(r.item) && SLOTS.includes(r.item.slot));
    if (gearIn.length && S.bag.length + gearIn.length > GEAR_BAG_MAX) { gearWaiting++; continue; }
    for (const r of gearIn) { bagPush(r.item, true); gearGot++; }
    m.claimed = true;
    m.claimedAt = now;
    for (const r of (m.rewards||[])) {
      if (r.typ === 'gold' || r.typ === 'stone' || r.typ === 'star') got[r.typ] += (r.amount||0);
    }
    claimed.push(m);
  }
  if (!claimed.length) { toast(gearWaiting ? '가방이 가득 차서 장비를 받을 수 없습니다. 가방을 비워 주세요.' : '받을 우편이 없습니다.'); return false; }
  sfx('reward');
  missionAdd('mail', 1);
  const from = { gold:S.gold, stone:S.stone, star:S.star };
  const origins = {};
  for (const typ of ['gold','stone','star']) {
    if (!got[typ]) continue;
    const srcMail = claimed.find(m => (m.rewards||[]).some(r => r.typ===typ));
    const row = srcMail ? document.querySelector('.mail-row[data-id="'+srcMail.id+'"] .mail-chip') : null;
    origins[typ] = (row || document.getElementById('mail-claim-all') || document.getElementById('btn-mail')).getBoundingClientRect();
  }
  S.gold += got.gold; S.stone += got.stone; S.star += got.star;
  save();
  for (const typ of ['gold','stone','star']) {
    if (!got[typ]) continue;
    flyIcons(typ, origins[typ], 6);
    startCurTick(typ, from[typ], S[typ]);
  }
  toast(got.gold || got.stone || got.star || !gearGot ? formatMailToast(got) + (gearGot ? ' 장비 ' + gearGot + '개는 가방에 넣었습니다.' : '') : '장비 ' + gearGot + '개를 가방에 넣었습니다.');
  if (gearWaiting) setTimeout(() => toast('가방이 가득 차서 장비 우편 ' + gearWaiting + '통은 남겨 두었습니다.'), 1600);
  renderMailList();
  renderMailBadge();
  return true;
}

function claimMail(id) { return claimMails([id]); }

function claimAllMail() {
  ensureMail();
  const now = gameNow();
  return claimMails(S.mail.items.filter(m => !m.claimed && (m.expireAt||0) > now).map(m => m.id));
}

