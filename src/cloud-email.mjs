/** Email/password sign-in helpers (#50). Pure functions only: no DOM and no network.
 * The packed build strips `export` and reads `CloudEmail` as a global, like createCloudSync.
 */
export const CloudEmail = (() => {
  const MIN_PASSWORD = 8; // Keep equal to Authentication → Providers → Email → Minimum password length.
  const MAX_PASSWORD = 72; // Supabase Auth (bcrypt) rejects longer passwords.
  const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;
  const DEVICE_KEYS = ['goddess-spring-offline-v1', 'goddess-spring-v03'];
  const DUPLICATE = '이미 가입된 이메일입니다. 로그인하거나 비밀번호를 재설정해 주세요.';
  const MESSAGES = {
    invalid_credentials: '이메일 또는 비밀번호가 맞지 않습니다.',
    user_already_exists: DUPLICATE,
    email_exists: DUPLICATE,
    identity_already_exists: DUPLICATE,
    weak_password: '비밀번호가 너무 쉽습니다. 8자 이상으로 영문과 숫자를 섞어 주세요.',
    email_address_invalid: '이메일 형식을 확인해 주세요.',
    email_not_confirmed: '가입 확인 메일의 링크를 먼저 눌러 주세요.',
    over_request_rate_limit: '요청이 많습니다. 잠시 후 다시 시도해 주세요.',
    over_email_send_rate_limit: '메일을 너무 자주 보냈습니다. 잠시 후 다시 시도해 주세요.',
    signup_disabled: '지금은 새 가입을 받지 않습니다.',
    email_provider_disabled: '이메일 로그인이 아직 열리지 않았습니다.',
    same_password: '이전과 다른 비밀번호를 정해 주세요.',
    session_not_found: '재설정 링크가 만료되었습니다. 메일을 다시 받아 주세요.',
    otp_expired: '메일 링크가 만료되었습니다. 다시 받아 주세요.',
    network: '연결이 원활하지 않습니다. 잠시 후 다시 시도해 주세요.'
  };
  const FALLBACK = {
    signin: '로그인하지 못했습니다. 다시 시도해 주세요.',
    signup: '가입하지 못했습니다. 다시 시도해 주세요.',
    reset: '재설정 메일을 보내지 못했습니다. 다시 시도해 주세요.',
    recovery: '새 비밀번호를 저장하지 못했습니다. 다시 시도해 주세요.',
    link: '연결하지 못했습니다. 진행은 기기에 보존됩니다.'
  };
  // Older Auth servers answer without `code`; match their fixed English messages instead.
  const LEGACY = [
    [/invalid login credentials/i, 'invalid_credentials'],
    [/already (been )?registered|already exists/i, 'user_already_exists'],
    [/pwned|leaked|password should|weak password/i, 'weak_password'],
    [/unable to validate email|invalid email|email address .* invalid/i, 'email_address_invalid'],
    [/email not confirmed/i, 'email_not_confirmed'],
    [/rate limit/i, 'over_request_rate_limit'],
    [/signups not allowed/i, 'signup_disabled'],
    [/failed to fetch|network/i, 'network']
  ];

  function normalizeEmail(value) { return String(value ?? '').trim().toLowerCase(); }
  /** Returns a Korean message for the first problem, or '' when the input may be sent. */
  function validate(email, password, { needPassword = true } = {}) {
    if (!email) return '이메일을 입력해 주세요.';
    if (email.length > 254 || !EMAIL.test(email)) return '이메일 형식을 확인해 주세요.';
    if (!needPassword) return '';
    if (!password) return '비밀번호를 입력해 주세요.';
    if (password.length < MIN_PASSWORD) return `비밀번호는 ${MIN_PASSWORD}자 이상으로 정해 주세요.`;
    if (password.length > MAX_PASSWORD) return `비밀번호는 ${MAX_PASSWORD}자 이하로 정해 주세요.`;
    return '';
  }
  function errorCode(error) {
    if (!error) return '';
    if (error.name === 'AuthRetryableFetchError' || error.status === 0) return 'network';
    if (error.code === 'weak_password' && (error.reasons || []).includes('pwned')) return 'pwned';
    if (error.code && (MESSAGES[error.code] || error.code === 'validation_failed')) return error.code;
    const text = String(error.message || '');
    const legacy = LEGACY.find(([pattern]) => pattern.test(text));
    return legacy ? legacy[1] : '';
  }
  /** Maps an Auth error to a player-facing message; server text is never shown as-is. */
  function message(error, action = 'signin') {
    const code = errorCode(error);
    if (code === 'pwned') return '유출된 적 있는 비밀번호입니다. 다른 비밀번호를 정해 주세요.';
    if (code === 'validation_failed') return /password/i.test(error.message || '') ? MESSAGES.weak_password : MESSAGES.email_address_invalid;
    return MESSAGES[code] || FALLBACK[action] || FALLBACK.signin;
  }
  /** With email confirmation on, signUp hides an existing address behind a user without identities. */
  function signUpWasDuplicate(data) {
    const identities = data?.user?.identities;
    return !data?.session && Array.isArray(identities) && identities.length === 0;
  }
  function maskEmail(email) {
    const [local, domain] = String(email || '').split('@');
    if (!domain) return '';
    const shown = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
    return `${shown}***@${domain}`;
  }
  function providers(user) {
    const meta = user?.app_metadata || {};
    return [...(Array.isArray(meta.providers) ? meta.providers : []), meta.provider].filter(Boolean);
  }
  function isEmailUser(user) {
    return !!user && user.is_anonymous !== true && !!user.email && providers(user).includes('email') && !providers(user).includes('google');
  }
  function accountLabel(user) {
    if (!user || user.is_anonymous) return '게스트 계정';
    return isEmailUser(user) ? `이메일 계정 · ${maskEmail(user.email)}` : 'Google 계정';
  }
  function movedKey(key) { return `${key}-moved-to-account`; }
  function progress(data) {
    const at = data.highest && typeof data.highest === 'object' ? data.highest : data;
    const stage = Number(at.stage) || 0, step = Number(at.step) || 0;
    return stage * 1000 + step;
  }
  /** The most advanced device-only save that has not been moved to an account yet, or null. */
  function pickDeviceSave(storage, keys = DEVICE_KEYS) {
    let best = null;
    for (const key of keys) {
      let raw, data;
      try {
        if (storage.getItem(movedKey(key))) continue;
        raw = storage.getItem(key);
        data = raw && JSON.parse(raw);
      } catch { continue; }
      if (!data || typeof data !== 'object' || Array.isArray(data) || !Number.isSafeInteger(data.ver)) continue;
      const score = progress(data);
      if (!best || score > best.score) best = { key, raw, data, score };
    }
    return best && { key: best.key, raw: best.raw, data: best.data };
  }
  return { MIN_PASSWORD, DEVICE_KEYS, normalizeEmail, validate, message, signUpWasDuplicate, maskEmail, isEmailUser, accountLabel, movedKey, pickDeviceSave };
})();
