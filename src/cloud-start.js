/* The login screen is included only in an explicitly configured cloud preview. */
(() => {
  const oauthReturn = new URLSearchParams(location.search).has('code');
  const panel = document.getElementById('cloud-start');
  const status = document.getElementById('cloud-start-status');
  const guest = document.getElementById('cloud-guest');
  const google = document.getElementById('cloud-google');
  const offline = document.getElementById('cloud-offline');
  const client = SupabaseSDK.createClient(window.__CLOUD_CONFIG.url, window.__CLOUD_CONFIG.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
  });
  const auth = client.auth;
  let release;
  window.__startGate = new Promise(resolve => { release = resolve; });
  let busy = false;
  function setBusy(value) { busy = value; guest.disabled = value; google.disabled = value; }
  let started = false;
  async function startGame(session = null, newLogin = false) {
    if (started) return;
    started = true; setBusy(true);
    if (session) {
      status.textContent = '저장된 모험을 불러오는 중…';
      try { await window.__prepareCloud(client, session, {newLogin}); }
      catch (error) {
        if (error.message === 'session_replaced') {
          await auth.signOut({scope:'local'});
          started = false;
          return showError('다른 기기에서 로그인해 이 기기는 로그아웃되었습니다. 기기의 미동기화 기록은 보존됩니다.');
        }
        status.textContent = '저장 확인이 지연되어 기기에서 시작합니다.';
      }
    } else {
      window.__CLOUD_SAVE_KEY = 'goddess-spring-offline-v1';
    }
    panel.hidden = true; release();
  }
  function showError(message) { status.textContent = message; setBusy(false); }
  guest.addEventListener('click', async () => {
    if (busy) return;
    setBusy(true); status.textContent = '게스트로 시작하는 중…';
    try {
      const { data, error } = await auth.signInAnonymously();
      if (error || !data.session || !data.session.user?.is_anonymous) throw error || Error('missing session');
      await startGame(data.session, true);
    } catch { showError('게스트 로그인을 완료하지 못했습니다. 다시 시도하거나 기기에서 시작해 주세요.'); }
  });
  google.addEventListener('click', async () => {
    if (busy) return;
    setBusy(true); status.textContent = 'Google 로그인으로 이동합니다…';
    try {
      const redirectTo = location.origin + location.pathname;
      const { error } = await auth.signInWithOAuth({ provider: 'google', options: { redirectTo } });
      if (error) throw error;
    } catch { showError('Google 로그인으로 이동하지 못했습니다. 다시 시도해 주세요.'); }
  });
  offline.addEventListener('click', () => { if (!busy) startGame(); });
  (async () => {
    setBusy(true);
    try {
      const { data, error } = await Promise.race([auth.getSession(), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000))]);
      if (error) throw error;
      if (data.session?.user && data.session.access_token) return await startGame(data.session, oauthReturn);
      const revoked = sessionStorage.getItem('cloud-session-replaced');
      if (revoked) sessionStorage.removeItem('cloud-session-replaced');
      showError(revoked ? '다른 기기에서 로그인해 로그아웃되었습니다. 기기의 미동기화 기록은 보존됩니다.' : '');
    } catch { showError('로그인 상태를 확인하지 못했습니다. 다시 시도하거나 기기에서 시작해 주세요.'); }
  })();
})();
