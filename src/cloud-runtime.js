/* Cloud preview: local state always remains available if the network fails. */
window.__prepareCloud = async function (client, session, {newLogin = false} = {}) {
  const id = session.user.id;
  const localKey = 'goddess-spring-account-v1:' + id;
  window.__CLOUD_SAVE_KEY = localKey;
  const sync = createCloudSync({
    endpoint: window.__CLOUD_CONFIG.url + '/functions/v1/save',
    apiKey: window.__CLOUD_CONFIG.key,
    accountId: id,
    storage: localStorage,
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
  let timer;
  window.__cloudRank = { leaderboard: board => sync.leaderboard(board), setNickname: name => sync.setNickname(name) };
  const indicator = document.getElementById('cloud-state');
  const dialog = document.getElementById('cloud-conflict');
  const conflictStatus = document.getElementById('cloud-conflict-status');
  function report(text) { if (indicator) indicator.textContent = text; }
  // Server time drives offline rewards and Seoul-day resets in game.js (#34); RTT error (~0.1s) is irrelevant at that scale.
  function syncClock(serverTime, savedAt) {
    const t = Date.parse(serverTime);
    if (Number.isFinite(t)) window.__clockOffset = t - Date.now();
    const s = Date.parse(savedAt);
    if (Number.isFinite(s)) window.__serverSavedAt = s;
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
      sync.readServer(4).then(remote => comparison.appendChild(summarize('서버', remote.save?.data)))
        .catch(error => { if (error.message === 'session_replaced') revokeLocalSession(); else conflictStatus.textContent = '서버 기록을 확인하지 못했습니다.'; });
    }
  }
  if (indicator) indicator.addEventListener('click', () => { if (blocked) showConflict(); });
  if (dialog) {
    document.getElementById('cloud-conflict-later').onclick = () => dialog.close();
    document.getElementById('cloud-use-device').onclick = async () => {
      try {
        conflictStatus.textContent = '저장 중…';
        const remote = await sync.readServer(4);
        const raw = localStorage.getItem(localKey);
        if (!raw) throw new Error('missing_local');
        sync.stage(JSON.parse(raw));
        sync.rebasePending(remote.save?.revision || 0);
        blocked = false;
        const result = await sync.flush();
        if (result.status === 'session_replaced') { await revokeLocalSession(); return; }
        if (result.status === 'conflict') { showConflict(); throw new Error('conflict'); }
        dialog.close(); report('클라우드 저장됨');
        if (result.status === 'pending') schedule();
      } catch (error) { if (error.message === 'session_replaced') await revokeLocalSession(); else { blocked = true; conflictStatus.textContent = '저장하지 못했습니다. 기록은 보존되어 있습니다. 다시 시도해 주세요.'; } }
    };
    document.getElementById('cloud-use-server').onclick = async () => {
      try {
        conflictStatus.textContent = '서버 기록을 불러오는 중…';
        const remote = await sync.readServer(4);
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
    const remote = await sync.readServer(4);
    syncClock(remote.server_time, remote.save && remote.save.server_saved_at);
    // Recognize our own page-exit upload whose response never arrived; real conflicts still block.
    if (remote.save) sync.acknowledgeLanded(remote.save);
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
    if (blocked) return false;
    try {
      if (!activated && !await activate(false)) return false;
      const result = await sync.flush(options);
      if (result.serverTime) syncClock(result.serverTime, result.serverTime);
      if (result.status === 'session_replaced') { await revokeLocalSession(); return false; }
      if (result.status === 'conflict') { showConflict(); return false; }
      report('클라우드 저장됨');
      if (result.status === 'pending') { schedule(); return false; }
      return true;
    } catch (error) { if (error.message === 'session_replaced') await revokeLocalSession(); else report('오프라인 · 기기에 저장 중'); return false; }
  }
  function schedule() { clearTimeout(timer); timer = setTimeout(flush, 3000); }
  window.__cloudStage = (state, urgent = true) => {
    try { sync.stage(state); if (urgent && !blocked) schedule(); }
    catch { report('저장 공간을 확인해 주세요'); }
  };
  const accountLabel = document.getElementById('cloud-account-label');
  const connect = document.getElementById('cloud-connect');
  const logout = document.getElementById('cloud-logout');
  const accountStatus = document.getElementById('cloud-account-status');
  if (accountLabel) accountLabel.textContent = session.user.is_anonymous ? '게스트 계정' : 'Google 계정';
  if (connect) {
    connect.hidden = !session.user.is_anonymous;
    connect.onclick = async () => {
      connect.disabled = true;
      try {
        accountStatus.textContent = '진행을 저장하는 중…';
        if (!await flush()) throw new Error('unsynced');
        const { error } = await client.auth.linkIdentity({ provider:'google', options:{ redirectTo: location.origin + location.pathname } });
        if (error) throw error;
      } catch {
        accountStatus.textContent = '연결하지 못했습니다. 진행은 기기에 보존됩니다.';
        connect.disabled = false;
      }
    };
  }
  if (logout) logout.onclick = async () => {
    const message = session.user.is_anonymous ? '게스트 계정은 로그아웃 후 복구하지 못할 수 있습니다. 계속할까요?' : '로그아웃할까요?';
    if (!confirm(message)) return;
    logout.disabled = true;
    if (!await flush()) { accountStatus.textContent = '저장을 마친 뒤 다시 시도해 주세요.'; logout.disabled = false; return; }
    const { error } = await client.auth.signOut({ scope:'local' });
    if (error) { accountStatus.textContent = '로그아웃하지 못했습니다.'; logout.disabled = false; return; }
    location.reload();
  };
  window.addEventListener('online', () => { if (!blocked) flush(); });
  async function checkActive() {
    if (revoked || !activated) return;
    try { const remote = await sync.readServer(4); syncClock(remote.server_time); }
    catch (error) { if (error.message === 'session_replaced') await revokeLocalSession(); }
  }
  setInterval(checkActive, 15000);
  setInterval(() => { if (!document.hidden && !blocked && sync.pending()) flush(); }, 60000);
  function saveBeforeLeaving() {
    if (blocked) return;
    if (window.__persistGame) window.__persistGame();
    flush({ keepalive:true });
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveBeforeLeaving();
    else { checkActive(); if (!blocked && sync.pending()) flush(); }
  });
  window.addEventListener('pagehide', saveBeforeLeaving);
  if (sync.pending() && !blocked) schedule();
};
