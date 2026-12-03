/* Cloud preview: local state always remains available if the network fails. */
window.__prepareCloud = async function (client, session, {newLogin = false} = {}) {
  const id = session.user.id;
  const localKey = 'goddess-spring-account-v1:' + id;
  window.__CLOUD_SAVE_KEY = localKey;
  window.__cloudLinked = !session.user.is_anonymous;   // the game mails the #91 link reward to linked accounts
  // A guest who links Google or email comes back (redirect or reload) as the same ID without the guest flag.
  const guestKey = 'goddess-spring-guest:' + id;
  const wasGuest = !!localStorage.getItem(guestKey);
  if (session.user.is_anonymous && !wasGuest) { try { localStorage.setItem(guestKey, '1'); } catch { /* no notice later */ } }
  const sync = createCloudSync({
    endpoint: window.__CLOUD_CONFIG.url + '/functions/v1/save',
    apiKey: window.__CLOUD_CONFIG.key,
    accountId: id,
    storage: localStorage,
    clientVersion: window.__APP_VERSION || null,
    fetcher: async (url, options = {}) => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10000);
      try {
        let response = await fetch(url, { ...options, signal: controller.signal });
        if (response.status === 401) {
          // A revoked refresh token may leave a locally cached access token until it expires.
          // Refresh once to distinguish that case from a transient network failure.
          const { data, error } = await client.auth.refreshSession();
          if (error) {
            if (['refresh_token_not_found', 'refresh_token_already_used', 'session_not_found'].includes(error.code) || error.name === 'AuthSessionMissingError') throw new Error('session_replaced');
            throw new Error('session_unavailable');
          }
          if (!data.session || data.session.user.id !== id) throw new Error('session_replaced');
          response = await fetch(url, { ...options, headers: { ...options.headers, Authorization: `Bearer ${data.session.access_token}` }, signal: controller.signal });
        }
        return response;
      }
      finally { clearTimeout(timeout); }
    },
    accessToken: async () => {
      const { data, error } = await client.auth.getSession();
      if (error) {
        // Auth can remove a revoked session while refreshing its token; network failures remain offline.
        if (['refresh_token_not_found', 'refresh_token_already_used', 'session_not_found'].includes(error.code) || error.name === 'AuthSessionMissingError') throw new Error('session_replaced');
        throw new Error('session_unavailable');
      }
      if (!data.session || data.session.user.id !== id) throw new Error('session_replaced');
      return data.session.access_token;
    }
  });
  let blocked = false;
  let activated = false;
  let revoked = false;
  // #37: the server refused this app build; keep saving on the device and stop uploading.
  let outdated = false;
  let timer;
  window.__cloudReportError = report => sync.reportError(report);   // GS-070, called by the game's onGameError
  window.__cloudTrack = batch => sync.sendEvents(batch);   // GS-071, called by the game's flushEvents
  window.__cloudPurchases = () => sync.purchases();   // #230, called by the game's syncPurchaseMail
  window.__cloudRank = { leaderboard: board => sync.leaderboard(board), nickname: () => sync.nickname(), setNickname: name => sync.setNickname(name) };
  const indicator = document.getElementById('cloud-state');
  const dialog = document.getElementById('cloud-conflict');
  const conflictStatus = document.getElementById('cloud-conflict-status');
  function report(text) { if (indicator) indicator.textContent = text; }
  // Server time drives offline rewards and Seoul-day resets in game.js (#34); RTT error (~0.1s) is irrelevant at that scale.
  function syncClock(serverTime, savedAt) {
    const t = Date.parse(serverTime);
    if (Number.isFinite(t)) {
      window.__clockOffset = t - Date.now();
      window.__serverClock = { at: t, perf: performance.now() };   // GS-005: bounds gameNow() until the next contact
    }
    const s = Date.parse(savedAt);
    if (Number.isFinite(s)) window.__serverSavedAt = s;
    if (Number.isFinite(t) && window.__onServerClock) window.__onServerClock();
  }
  async function revokeLocalSession() {
    if (revoked) return;
    revoked = true; blocked = true;
    // Persist and queue current local progress before logging the device out.
    if (window.__persistGame) window.__persistGame();
    report('다른 기기에서 로그인됨 · 기기 기록 보존');
    const panel = document.getElementById('cloud-start');
    const status = document.getElementById('cloud-start-status');
    if (panel) panel.hidden = false;
    if (status) status.textContent = '다른 기기에서 로그인했습니다. 이 기기의 진행은 보존됩니다.';
    try {
      sessionStorage.setItem('cloud-session-replaced','1');
      const {error} = await client.auth.signOut({scope:'local'});
      if (!error) location.reload();
    } catch { /* Leave the screen blocked; never discard local progress. */ }
  }
  function markOutdated(minClientVersion) {
    outdated = true;
    report('업데이트 필요 · 기기에 저장 중');
    if (window.__appUpdate) window.__appUpdate.serverRejected(minClientVersion);
  }
  async function activate(replace = false) {
    try { await sync.activate(replace); activated = true; return true; }
    catch (error) { if (error.message === 'session_replaced') throw error; report('오프라인 · 기기에 저장 중'); return false; }
  }
  function showConflict() {
    blocked = true; report('저장 충돌 · 기기 기록 보존 중');
    if (dialog && !dialog.open) dialog.showModal();
    const comparison = document.getElementById('cloud-conflict-comparison');
    if (comparison) {
      const summarize = (label, data) => {
        const line = document.createElement('p');
        line.textContent = data ? `${label}: ${data.stage || 1}스테이지 · Lv.${data.level || 1} · 골드 ${data.gold || 0}` : `${label}: 기록 없음`;
        return line;
      };
      comparison.replaceChildren();
      try { comparison.appendChild(summarize('이 기기', JSON.parse(localStorage.getItem(localKey)))); }
      catch { comparison.appendChild(summarize('이 기기', null)); }
      sync.readServer(SAVE_VER).then(remote => comparison.appendChild(summarize('서버', remote.save?.data)))
        .catch(error => { if (error.message === 'session_replaced') revokeLocalSession(); else conflictStatus.textContent = '서버 기록을 확인하지 못했습니다.'; });
    }
  }
  if (indicator) indicator.addEventListener('click', () => { if (blocked) showConflict(); });
  if (dialog) {
    document.getElementById('cloud-conflict-later').onclick = () => dialog.close();
    document.getElementById('cloud-use-device').onclick = async () => {
      try {
        conflictStatus.textContent = '저장 중…';
        const remote = await sync.readServer(SAVE_VER);
        const raw = localStorage.getItem(localKey);
        if (!raw) throw new Error('missing_local');
        sync.stage(JSON.parse(raw));
        sync.rebasePending(remote.save?.revision || 0);
        blocked = false;
        const result = await sync.flush();
        if (result.status === 'session_replaced') { await revokeLocalSession(); return; }
        if (result.status === 'client_outdated') { dialog.close(); markOutdated(result.minClientVersion); return; }
        if (result.status === 'conflict') { showConflict(); throw new Error('conflict'); }
        dialog.close(); report('클라우드 저장됨');
        if (result.status === 'pending') schedule();
      } catch (error) { if (error.message === 'session_replaced') await revokeLocalSession(); else { blocked = true; conflictStatus.textContent = '저장하지 못했습니다. 기록은 보존되어 있습니다. 다시 시도해 주세요.'; } }
    };
    document.getElementById('cloud-use-server').onclick = async () => {
      try {
        conflictStatus.textContent = '서버 기록을 불러오는 중…';
        const remote = await sync.readServer(SAVE_VER);
        if (!remote.save) throw new Error('missing_server');
        const raw = localStorage.getItem(localKey);
        if (raw) localStorage.setItem(localKey + '-conflict-backup', raw);
        const staged = sync.pending();
        if (staged) localStorage.setItem(localKey + '-pending-backup', JSON.stringify(staged));
        localStorage.setItem(localKey, JSON.stringify(remote.save.data));
        sync.discardPending(); sync.adoptRevision(remote.save.revision);
        location.reload();
      } catch (error) { if (error.message === 'session_replaced') await revokeLocalSession(); else conflictStatus.textContent = '기록을 불러오지 못했습니다. 다시 시도해 주세요.'; }
    };
  }
  if (!await activate(newLogin)) report('오프라인 · 기기에 저장 중');
  else if (newLogin && !session.user.is_anonymous && client.auth.signOut) {
    // Refresh tokens on other devices are revoked; the server session gate blocks their still-valid JWTs.
    try { await client.auth.signOut({scope:'others'}); } catch { /* The server gate remains authoritative. */ }
  }
  try {
    if (!activated) throw new Error('offline');
    const remote = await sync.readServer(SAVE_VER);
    syncClock(remote.server_time, remote.save && remote.save.server_saved_at);
    // Recognize our own page-exit upload whose response never arrived; real conflicts still block.
    if (remote.save) sync.acknowledgeLanded(remote.save);
    // #50: the first email login on this device carries device-only progress into the account.
    // The source key is never removed; a different server save goes through the conflict dialog below.
    if (newLogin && CloudEmail.isEmailUser(session.user) && !localStorage.getItem(localKey) && !sync.pending()) {
      const found = CloudEmail.pickDeviceSave(localStorage);
      if (found) {
        localStorage.setItem(localKey, found.raw);
        localStorage.setItem(CloudEmail.movedKey(found.key), id);
        if (!remote.save) { try { sync.stage(found.data); } catch { /* The game stages its own copy after loading. */ } }
        else if (found.raw === JSON.stringify(remote.save.data)) sync.adoptRevision(remote.save.revision);
      }
    }
    if (remote.save && !sync.pending()) {
      const current = localStorage.getItem(localKey);
      // A different local snapshot can contain unsynced progress even when queue metadata was lost.
      if (current && current !== JSON.stringify(remote.save.data) && remote.save.revision !== sync.revision()) {
        blocked = true;
      } else if (!current) {
        localStorage.setItem(localKey, JSON.stringify(remote.save.data));
        sync.adoptRevision(remote.save.revision);
      } else if (remote.save.revision === sync.revision()) {
        // Keep the local snapshot: it may be newer than the acknowledged server state.
      } else blocked = true;
    }
    if (sync.pending() && remote.save && remote.save.revision !== sync.revision()) blocked = true;
    if (blocked) showConflict(); else report('클라우드 연결됨');
  } catch (error) {
    if (error.message === 'session_replaced') throw error;
    report('오프라인 · 기기에 저장 중');
  }
  async function flush(options = {}) {
    if (blocked || outdated) return false;
    try {
      if (!activated && !await activate(false)) return false;
      const result = await sync.flush(options);
      if (result.serverTime) syncClock(result.serverTime, result.serverTime);
      if (result.status === 'session_replaced') { await revokeLocalSession(); return false; }
      if (result.status === 'conflict') { showConflict(); return false; }
      if (result.status === 'client_outdated') { markOutdated(result.minClientVersion); return false; }
      report('클라우드 저장됨');
      if (result.status === 'pending') { schedule(); return false; }
      return true;
    } catch (error) {
      if (error.message === 'session_replaced') await revokeLocalSession();
      // GS-008: an oversized save is not a network problem; say so instead of "offline". It stays queued on the device.
      else if (error.message === 'save_too_large' || error.message === 'cloud_write_413') report('저장 용량 초과 · 기기에만 저장 중');
      else report('오프라인 · 기기에 저장 중');
      return false;
    }
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(flush, 3000); }
  // #37: an update reloads only after this resolves true. A refused old build counts as done:
  // its snapshot stays queued on the device and the updated build uploads it on the same revision.
  window.__cloudFlushForUpdate = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (outdated) return true;
      if (blocked || revoked) return false;
      clearTimeout(timer);
      if (await flush()) return true;
      if (!sync.pending() && !outdated) return false;
    }
    return outdated;
  };
  window.__cloudStage = (state, urgent = true) => {
    try { sync.stage(state); if (urgent && !blocked) schedule(); }
    catch { report('저장 공간을 확인해 주세요'); }
    showBanner(state);
  };
  const accountLabel = document.getElementById('cloud-account-label');
  const connect = document.getElementById('cloud-connect');
  const logout = document.getElementById('cloud-logout');
  const accountStatus = document.getElementById('cloud-account-status');
  const connectEmail = document.getElementById('cloud-connect-email');
  const linkForm = document.getElementById('cloud-link-form');
  let user = session.user;
  // #91 link banner (owner decision): guests only, from stage 10; closing it hides it on this device for 3 days.
  const banner = document.getElementById('link-banner');
  const bannerKey = 'goddess-spring-link-banner:' + id;
  const BANNER_STAGE = 10, BANNER_SNOOZE_MS = 3 * 86400000;
  function showBanner(state) {
    if (!banner) return;
    const stage = Math.max(Number(state?.highest?.stage) || 0, Number(state?.stage) || 0);
    const closedAt = Number(localStorage.getItem(bannerKey)) || 0;
    banner.hidden = !(user.is_anonymous && stage >= BANNER_STAGE && !(Date.now() - closedAt < BANNER_SNOOZE_MS));
  }
  if (banner) {
    document.getElementById('link-banner-close').onclick = () => {
      try { localStorage.setItem(bannerKey, String(Date.now())); } catch { /* shown again next time */ }
      banner.hidden = true;
    };
    document.getElementById('link-banner-go').onclick = () => window.__openAccountLink();
  }
  // The link banner and the nickname guide open settings at the account links.
  window.__openAccountLink = () => {
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    document.getElementById('btn-settings').click();
    document.getElementById('cloud-account').scrollIntoView({ block: 'start' });
    if (connect) connect.focus({ preventScroll: true });
  };
  // A finished link shows once the game is on screen, so the player sees which account now holds the progress.
  const notice = document.getElementById('cloud-notice');
  function showNotice(title, text) {
    if (!notice) return;
    document.getElementById('cloud-notice-title').textContent = title;
    document.getElementById('cloud-notice-text').textContent = text;
    document.getElementById('cloud-notice-ok').onclick = () => notice.close();
    Promise.resolve(window.__startGate).then(() => setTimeout(() => { if (!notice.open) notice.showModal(); }));
  }
  if (wasGuest && !user.is_anonymous) {
    localStorage.removeItem(guestKey);
    showNotice('계정 연결 완료', `${CloudEmail.accountLabel(user)}에 연결했습니다. 지금 진행과 닉네임이 이 계정에 저장되어, 다른 기기에서도 이 계정으로 로그인하면 이어서 할 수 있어요.`);
  } else if (window.__cloudLinkError && user.is_anonymous) {
    const code = window.__cloudLinkError;
    showNotice('계정을 연결하지 못했어요', code === 'identity_already_exists' ? '이 Google 계정은 이미 다른 게임 계정에 연결되어 있습니다. 다른 Google 계정이나 이메일로 연결해 주세요. 지금 진행은 그대로 있습니다.'
      : code === 'otp_expired' ? '메일 링크가 만료되었습니다. 설정에서 이메일 계정 연결을 다시 해 주세요. 지금 진행은 그대로 있습니다.'
      : code === 'access_denied' ? '연결을 취소했습니다. 지금 진행은 게스트 계정에 그대로 있습니다.'
      : '연결을 마치지 못했습니다. 지금 진행은 그대로 있으니 설정에서 다시 시도해 주세요.');
  }
  // After a link the page reloads, so the whole game (account label, link reward, ranking) starts as the linked account.
  async function reloadLinked() {
    await client.auth.refreshSession().catch(() => {});   // a fresh token drops the guest claim
    if (window.__persistGame) window.__persistGame();
    await flush();
    location.reload();
  }
  let awaitingEmail = false;
  function showAccount() {
    if (accountLabel) accountLabel.textContent = CloudEmail.accountLabel(user);
    if (connect) connect.hidden = !user.is_anonymous;
    if (connectEmail) connectEmail.hidden = !user.is_anonymous;
    if (linkForm && !user.is_anonymous) linkForm.hidden = true;
    try { showBanner(JSON.parse(localStorage.getItem(localKey))); } catch { showBanner(null); }
  }
  showAccount();
  if (connectEmail && linkForm) {
    connectEmail.onclick = () => {
      linkForm.hidden = !linkForm.hidden;
      connectEmail.setAttribute('aria-expanded', String(!linkForm.hidden));
      if (!linkForm.hidden) document.getElementById('cloud-link-email').focus();
    };
    // #50: an email and password turn this same guest user into a permanent account (same ID and save).
    linkForm.onsubmit = async event => {
      event.preventDefault();
      const email = CloudEmail.normalizeEmail(document.getElementById('cloud-link-email').value);
      const passwordInput = document.getElementById('cloud-link-password');
      const problem = CloudEmail.validate(email, passwordInput.value);
      if (problem) { accountStatus.textContent = problem; return; }
      const submit = document.getElementById('cloud-link-submit');
      submit.disabled = true;
      try {
        accountStatus.textContent = '진행을 저장하는 중…';
        if (!await flush()) { accountStatus.textContent = '서버 저장을 마친 뒤 다시 시도해 주세요. 진행은 기기에 보존됩니다.'; return; }
        accountStatus.textContent = '이메일 계정을 연결하는 중…';
        const { data, error } = await client.auth.updateUser({ email, password: passwordInput.value }, { emailRedirectTo: location.origin + location.pathname });
        if (error) throw error;
        if (!data.user || data.user.id !== id) throw new Error('account_changed');
        passwordInput.value = '';
        if (data.user.email === email && !data.user.new_email) {
          accountStatus.textContent = '이메일 계정을 연결했습니다. 게임을 다시 불러오는 중…';
          await reloadLinked();
        } else {
          awaitingEmail = true;
          accountStatus.textContent = '확인 메일을 보냈습니다. 메일의 링크를 누르면 연결이 끝나고 게임을 다시 불러옵니다.';
        }
      } catch (error) {
        accountStatus.textContent = CloudEmail.message(error, 'link');
      } finally { submit.disabled = false; }
    };
  }
  if (connect) {
    connect.onclick = async () => {
      connect.disabled = true;
      try {
        accountStatus.textContent = '진행을 저장하는 중…';
        if (!await flush()) throw new Error('unsynced');
        accountStatus.textContent = 'Google 로그인으로 이동합니다. 연결을 마치면 게임을 다시 불러옵니다.';
        const { error } = await client.auth.linkIdentity({ provider:'google', options:{ redirectTo: location.origin + location.pathname } });
        if (error) throw error;
      } catch {
        accountStatus.textContent = '연결하지 못했습니다. 진행은 기기에 보존됩니다.';
        connect.disabled = false;
      }
    };
  }
  // #91: the latest 10 server snapshots; restoring one goes through the server, which keeps the current progress
  // as a new snapshot. Current progress is uploaded first, so nothing on this device is lost by the restore.
  const historyBtn = document.getElementById('cloud-history');
  const historyBox = document.getElementById('cloud-history-box');
  const historyList = document.getElementById('cloud-history-list');
  const restoreDialog = document.getElementById('cloud-restore-confirm');
  if (historyBtn && historyBox && historyList && restoreDialog) {
    const restoreSummary = document.getElementById('cloud-restore-summary');
    const restoreStatus = document.getElementById('cloud-restore-status');
    const yes = document.getElementById('cloud-restore-yes'), no = document.getElementById('cloud-restore-no');
    let picked = null;
    const backupText = b => new Date(b.saved_at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      + ` · ${b.stage ?? '?'}-${b.step ?? '?'} 스테이지` + (Number.isFinite(b.power) ? ` · 전투력 ${b.power.toLocaleString('ko-KR')}` : '');
    async function showHistory() {
      historyList.replaceChildren();
      accountStatus.textContent = '저장 기록을 불러오는 중…';
      try {
        const list = await sync.backups(SAVE_VER);
        accountStatus.textContent = list.length ? '' : '아직 되돌릴 저장 기록이 없습니다.';
        for (const b of list) {
          const row = document.createElement('li');
          const text = document.createElement('span');
          text.textContent = backupText(b);
          const pick = document.createElement('button');
          pick.type = 'button'; pick.textContent = '복구';
          pick.setAttribute('aria-label', backupText(b) + ' 기록으로 복구');
          pick.onclick = () => { picked = b; restoreSummary.textContent = backupText(b); restoreStatus.textContent = ''; restoreDialog.showModal(); };
          row.append(text, pick);
          historyList.append(row);
        }
      } catch (error) {
        if (error.message === 'session_replaced') await revokeLocalSession();
        else accountStatus.textContent = '저장 기록을 불러오지 못했습니다. 연결을 확인해 주세요.';
      }
    }
    historyBtn.onclick = () => {
      const open = historyBox.hidden;
      historyBox.hidden = !open;
      historyBtn.setAttribute('aria-expanded', String(open));
      if (open) showHistory();
    };
    no.onclick = () => restoreDialog.close();
    yes.onclick = async () => {
      yes.disabled = no.disabled = true;
      restoreStatus.textContent = '지금 진행을 저장하는 중…';
      let halted = false;
      try {
        // Queue the latest progress, then freeze game saves so nothing new queues before the restore lands.
        if (window.__persistGame) window.__persistGame();
        if (window.__haltGameSaves) { window.__haltGameSaves(true); halted = true; }
        for (let i = 0; i < 3 && sync.pending(); i++) await flush();
        if (sync.pending()) throw new Error('unsynced');
        restoreStatus.textContent = '기록을 되돌리는 중…';
        const data = await sync.restore(picked.id);
        blocked = true; clearTimeout(timer);
        localStorage.setItem(localKey, JSON.stringify(data));
        location.reload();
      } catch (error) {
        if (halted) window.__haltGameSaves(false);
        yes.disabled = no.disabled = false;
        if (error.message === 'session_replaced') { restoreDialog.close(); await revokeLocalSession(); return; }
        if (error.message === 'conflict') { restoreDialog.close(); showConflict(); return; }
        if (blocked) { restoreDialog.close(); return; }   // the upload before it hit a conflict; that dialog is open
        restoreStatus.textContent = error.message === 'unsynced'
          ? '지금 진행을 서버에 저장하지 못했습니다. 연결을 확인하고 다시 시도해 주세요.'
          : '되돌리지 못했습니다. 진행은 그대로 있습니다. 다시 시도해 주세요.';
      }
    };
  }
  const del = document.getElementById('cloud-delete');
  const delBox = document.getElementById('cloud-delete-confirm');
  if (del && delBox) {
    const showDelete = open => {
      delBox.hidden = !open;
      del.setAttribute('aria-expanded', String(open));
      if (open) delBox.scrollIntoView({ block: 'nearest' });
    };
    del.onclick = () => showDelete(delBox.hidden);
    document.getElementById('cloud-delete-no').onclick = () => { showDelete(false); del.focus(); };
    // #34: confirmed twice (button, then 영구 삭제). Server data goes by cascade; this account's copy on the
    // device goes too. Device-only progress (play without an account) is never touched.
    document.getElementById('cloud-delete-yes').onclick = async event => {
      const yes = event.currentTarget;
      yes.disabled = true; del.disabled = true;
      accountStatus.textContent = '계정을 삭제하는 중…';
      try {
        await sync.deleteAccount();
      } catch (error) {
        yes.disabled = false; del.disabled = false;
        if (error.message === 'session_replaced') { await revokeLocalSession(); return; }
        accountStatus.textContent = '삭제하지 못했습니다. 연결을 확인하고 다시 시도해 주세요. 진행은 그대로 있습니다.';
        return;
      }
      blocked = true; revoked = true; clearTimeout(timer);
      if (window.__haltGameSaves) window.__haltGameSaves();
      for (const k of [localKey, localKey + '-conflict-backup', localKey + '-pending-backup']) localStorage.removeItem(k);
      try { sessionStorage.setItem('cloud-account-deleted', '1'); } catch { /* the message is optional */ }
      try { await client.auth.signOut({ scope: 'local' }); } catch { /* the auth user no longer exists */ }
      location.reload();
    };
  }
  if (logout) logout.onclick = async () => {
    const message = user.is_anonymous ? '게스트 계정은 로그아웃 후 복구하지 못할 수 있습니다. 계속할까요?' : '로그아웃할까요?';
    if (!confirm(message)) return;
    logout.disabled = true;
    if (!await flush()) { accountStatus.textContent = '저장을 마친 뒤 다시 시도해 주세요.'; logout.disabled = false; return; }
    const { error } = await client.auth.signOut({ scope:'local' });
    if (error) { accountStatus.textContent = '로그아웃하지 못했습니다.'; logout.disabled = false; return; }
    location.reload();
  };
  window.addEventListener('online', () => { if (!blocked) flush(); });
  // GS-007: a light ping (no save data), and none while the tab is hidden; showing the tab checks at once below.
  async function checkActive() {
    if (revoked || !activated || document.hidden) return;
    try { const remote = await sync.ping(); syncClock(remote.server_time); }
    catch (error) { if (error.message === 'session_replaced') await revokeLocalSession(); }
  }
  setInterval(checkActive, 15000);
  setInterval(() => { if (!document.hidden && !blocked && sync.pending()) flush(); }, 60000);
  function saveBeforeLeaving() {
    if (blocked) return;
    if (window.__persistGame) window.__persistGame();
    flush({ keepalive:true });
  }
  // The confirm link may open in another app or browser; coming back to this tab finds the finished link.
  async function checkEmailLinked() {
    if (!awaitingEmail) return;
    try {
      const { data } = await client.auth.getUser();
      if (data?.user?.id !== id || data.user.is_anonymous) return;
      awaitingEmail = false;
      await reloadLinked();
    } catch { /* checked again next time the tab is shown */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveBeforeLeaving();
    else { checkActive(); checkEmailLinked(); if (!blocked && sync.pending()) flush(); }
  });
  window.addEventListener('pagehide', saveBeforeLeaving);
  if (sync.pending() && !blocked) schedule();
};
