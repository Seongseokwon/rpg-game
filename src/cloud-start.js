/* The login screen is included only in an explicitly configured cloud preview. */
(() => {
  const params = new URLSearchParams(location.search);
  const oauthReturn = params.has('code');
  // A failed Google link or an expired confirm mail returns with ?error_code=… (older Auth servers: ?error=, or the hash).
  const hashParams = new URLSearchParams(location.hash.slice(1));
  const linkError = params.get('error_code') || params.get('error') || hashParams.get('error_code') || hashParams.get('error');
  const panel = document.getElementById('cloud-start');
  const status = document.getElementById('cloud-start-status');
  const guest = document.getElementById('cloud-guest');
  const google = document.getElementById('cloud-google');
  const offline = document.getElementById('cloud-offline');
  const form = document.getElementById('cloud-email-form');
  const email = document.getElementById('cloud-email');
  const password = document.getElementById('cloud-password');
  const emailError = document.getElementById('cloud-email-error');
  const emailTitle = document.getElementById('cloud-email-title');
  const submit = document.getElementById('cloud-email-submit');
  const forgot = document.getElementById('cloud-forgot');
  const tabs = [...form.querySelectorAll('[role=tab]')];
  const client = SupabaseSDK.createClient(window.__CLOUD_CONFIG.url, window.__CLOUD_CONFIG.key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
  });
  const auth = client.auth;
  const here = location.origin + location.pathname;
  // A password-reset link returns with ?auth=recovery (and a PKCE code); Auth also reports it as an event.
  let recovery = params.get('auth') === 'recovery';
  auth.onAuthStateChange?.(event => { if (event === 'PASSWORD_RECOVERY') recovery = true; });
  let release;
  window.__startGate = new Promise(resolve => { release = resolve; });
  // #228: a returning device-only player sees their progress first, as the main button.
  const OFFLINE_KEY = 'goddess-spring-offline-v1';
  let deviceStage = 0;
  try {
    const saved = JSON.parse(localStorage.getItem(OFFLINE_KEY) || 'null');
    if (saved && typeof saved === 'object') deviceStage = Math.max(1, Math.floor(Number(saved.highest?.stage) || Number(saved.stage) || 1));
  } catch { /* unreadable: the game itself handles a corrupt save */ }
  if (deviceStage) {
    offline.textContent = '이 기기의 모험 이어하기';
    offline.classList.add('cloud-resume');
    const where = document.createElement('span');
    where.className = 'cloud-resume-where';
    where.textContent = deviceStage + '스테이지 · 이 기기에 저장됨';
    offline.appendChild(where);
    panel.querySelector('.cloud-quick').prepend(offline);
    guest.textContent = '가입 없이 새로 시작';
  }
  let busy = false;
  function setBusy(value) {
    busy = value;
    for (const control of [guest, google, email, password, submit, forgot, ...tabs]) control.disabled = value;
    // The reset link already signed this account in; another login here would replace it.
    if (mode === 'recovery') guest.disabled = google.disabled = true;
  }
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
      window.__CLOUD_SAVE_KEY = OFFLINE_KEY;
      // #228: a device-only game never connects; say where the progress lives instead of '클라우드 연결 중'.
      const state = document.getElementById('cloud-state');
      if (state) { state.textContent = '이 기기에 저장됨'; state.setAttribute('aria-label', '저장 위치: 이 기기'); }
    }
    panel.classList.add('cloud-restoring');
    panel.setAttribute('aria-busy', 'true');
    status.textContent = '전투 화면을 준비하는 중…';
    release();
  }
  // The panel starts as a loading screen (class cloud-restoring in cloud-start.html); the login form appears only
  // when the player has to choose, so a saved login never flashes it.
  function showLogin() { panel.classList.remove('cloud-restoring'); panel.removeAttribute('aria-busy'); }
  function showError(message) { showLogin(); status.textContent = message; setBusy(false); }

  // Email and password (#50): one form with sign-in, sign-up, reset-mail and new-password modes.
  const MODES = {
    signin: { submit: '이메일로 로그인', forgot: '비밀번호를 잊으셨나요?', autocomplete: 'current-password' },
    signup: { submit: '이메일로 가입하고 시작', forgot: '비밀번호를 잊으셨나요?', autocomplete: 'new-password' },
    reset: { submit: '재설정 메일 받기', forgot: '로그인으로 돌아가기', title: '가입한 이메일로 비밀번호 재설정 링크를 보내 드립니다.' },
    recovery: { submit: '새 비밀번호로 시작', title: '새 비밀번호를 정해 주세요.', autocomplete: 'new-password' }
  };
  let mode = 'signin';
  function setMode(next, { keepMessage = false } = {}) {
    mode = next;
    const view = MODES[next];
    form.dataset.mode = next;
    tabs.forEach(tab => tab.setAttribute('aria-selected', String(tab.dataset.mode === next)));
    form.querySelector('.cloud-email-tabs').hidden = next === 'reset' || next === 'recovery';
    emailTitle.hidden = !view.title; emailTitle.textContent = view.title || '';
    email.hidden = next === 'recovery';
    password.hidden = next === 'reset';
    password.placeholder = next === 'recovery' ? '새 비밀번호 (8자 이상)' : '비밀번호 (8자 이상)';
    if (view.autocomplete) password.autocomplete = view.autocomplete;
    submit.textContent = view.submit;
    forgot.hidden = !view.forgot; forgot.textContent = view.forgot || '';
    if (!keepMessage) emailError.textContent = '';
  }
  tabs.forEach(tab => tab.addEventListener('click', () => { if (!busy) setMode(tab.dataset.mode); }));
  forgot.addEventListener('click', () => { if (!busy) setMode(mode === 'reset' ? 'signin' : 'reset'); });
  function cleanUrl() { if (location.search || linkError) history.replaceState(null, '', location.pathname + (linkError ? '' : location.hash)); }
  async function submitEmail() {
    const address = CloudEmail.normalizeEmail(email.value);
    const secret = password.value;
    const problem = mode === 'recovery'
      ? CloudEmail.validate('player@example.com', secret)
      : CloudEmail.validate(address, secret, { needPassword: mode !== 'reset' });
    if (problem) { emailError.textContent = problem; return; }
    emailError.textContent = '';
    setBusy(true);
    try {
      if (mode === 'signin') {
        status.textContent = '로그인하는 중…';
        const { data, error } = await auth.signInWithPassword({ email: address, password: secret });
        if (error) throw error;
        if (!data.session) throw new Error('missing session');
        password.value = '';
        await startGame(data.session, true);
      } else if (mode === 'signup') {
        status.textContent = '계정을 만드는 중…';
        const { data, error } = await auth.signUp({ email: address, password: secret, options: { emailRedirectTo: here } });
        if (error) throw error;
        if (CloudEmail.signUpWasDuplicate(data)) throw { code: 'user_already_exists' };
        password.value = '';
        if (data.session) return await startGame(data.session, true);
        // Email confirmation is on: the link in the mail returns here and signs in.
        setMode('signin', { keepMessage: true });
        showError('가입 확인 메일을 보냈습니다. 메일의 링크를 누르면 바로 시작합니다.');
      } else if (mode === 'reset') {
        status.textContent = '재설정 메일을 보내는 중…';
        const { error } = await auth.resetPasswordForEmail(address, { redirectTo: here + '?auth=recovery' });
        if (error) throw error;
        setMode('signin', { keepMessage: true });
        // The same answer for unknown addresses keeps accounts private.
        showError('재설정 메일을 보냈습니다. 이 기기의 브라우저에서 메일의 링크를 열어 주세요.');
      } else {
        status.textContent = '새 비밀번호를 저장하는 중…';
        const { data, error } = await auth.updateUser({ password: secret });
        if (error) throw error;
        const { data: current } = await auth.getSession();
        if (!current.session || current.session.user.id !== data.user?.id) throw { code: 'session_not_found' };
        password.value = ''; recovery = false; cleanUrl();
        await startGame(current.session, true);
      }
    } catch (error) {
      setBusy(false);
      status.textContent = '';
      emailError.textContent = CloudEmail.message(error, mode);
    }
  }
  form.addEventListener('submit', event => { event.preventDefault(); if (!busy) submitEmail(); });

  guest.addEventListener('click', async () => {
    if (busy) return;
    setBusy(true); status.textContent = '가입 없이 시작하는 중…';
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
      const { error } = await auth.signInWithOAuth({ provider: 'google', options: { redirectTo: here } });
      if (error) throw error;
    } catch { showError('Google 로그인으로 이동하지 못했습니다. 다시 시도해 주세요.'); }
  });
  offline.addEventListener('click', () => { if (!busy) startGame(); });
  (async () => {
    setBusy(true);
    try {
      const { data, error } = await Promise.race([auth.getSession(), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 8000))]);
      if (error) throw error;
      const session = data.session?.user && data.session.access_token ? data.session : null;
      if (session && recovery) {
        setMode('recovery');
        return showError('');
      }
      // The code and error are spent; a reload must not replay them.
      if (oauthReturn || linkError) cleanUrl();
      if (session) { window.__cloudLinkError = linkError; return await startGame(session, oauthReturn); }
      if (recovery) { recovery = false; cleanUrl(); }
      const revoked = sessionStorage.getItem('cloud-session-replaced');
      if (revoked) sessionStorage.removeItem('cloud-session-replaced');
      const deleted = sessionStorage.getItem('cloud-account-deleted');
      if (deleted) sessionStorage.removeItem('cloud-account-deleted');
      showError(deleted ? '계정과 서버 기록을 삭제했습니다. 새로 시작하려면 아래에서 골라 주세요.' : revoked ? '다른 기기에서 로그인해 로그아웃되었습니다. 기기의 미동기화 기록은 보존됩니다.'
        : params.get('auth') === 'recovery' ? '재설정 링크가 만료되었거나 다른 브라우저에서 열렸습니다. 메일을 다시 받아 주세요.'
        : linkError ? '로그인을 마치지 못했습니다. 다시 시도해 주세요.' : '');
    } catch { showError('로그인 상태를 확인하지 못했습니다. 다시 시도하거나 기기에서 시작해 주세요.'); }
  })();
})();
