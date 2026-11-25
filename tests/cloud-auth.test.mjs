import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCloudAuth } from '../src/cloud-auth.mjs';
const existing = { access_token:'access', user:{ id:'a', is_anonymous:true } };
test('existing session is reused instead of making a new guest', async () => {
  let created = 0;
  const auth = createCloudAuth({auth:{getSession:async()=>({data:{session:existing}}),signInAnonymously:async()=>{ created++; }}});
  assert.equal(await auth.guest(), existing); assert.equal(created,0);
});
test('session errors do not create a replacement account', async () => {
  let created = 0;
  const auth = createCloudAuth({auth:{getSession:async()=>({error:Error('offline')}),signInAnonymously:async()=>{ created++; }}});
  await assert.rejects(auth.guest(), /session_unavailable/); assert.equal(created,0);
});
test('concurrent startup creates only one guest account', async () => {
  let created = 0;
  const auth = createCloudAuth({auth:{getSession:async()=>({data:{session:null}}),signInAnonymously:async()=>{created++; await new Promise(r=>setTimeout(r,10)); return {data:{session:existing}};}}});
  const sessions = await Promise.all([auth.guest(),auth.guest()]);
  assert.equal(created,1); assert.equal(sessions[0], sessions[1]);
});
test('queued data is never submitted under another account', async () => {
  const auth = createCloudAuth({auth:{getSession:async()=>({data:{session:existing}}),signInAnonymously:async()=>{}}});
  assert.equal(await auth.tokenFor('a'), 'access');
  await assert.rejects(auth.tokenFor('b'), /account_changed/);
});

// #50 email and password sign-in helpers
import { CloudEmail } from '../src/cloud-email.mjs';
test('email form validation matches the 8-character password policy', () => {
  assert.equal(CloudEmail.MIN_PASSWORD, 8);
  assert.equal(CloudEmail.normalizeEmail('  Roro@Example.COM '), 'roro@example.com');
  assert.match(CloudEmail.validate('', 'password1'), /이메일을 입력/);
  assert.match(CloudEmail.validate('roro@example', 'password1'), /이메일 형식/);
  assert.match(CloudEmail.validate('roro example.com', 'password1'), /이메일 형식/);
  assert.match(CloudEmail.validate('roro@example.com', ''), /비밀번호를 입력/);
  assert.match(CloudEmail.validate('roro@example.com', '1234567'), /8자 이상/);
  assert.match(CloudEmail.validate('roro@example.com', 'x'.repeat(73)), /72자 이하/);
  assert.equal(CloudEmail.validate('roro@example.com', '12345678'), '');
  assert.equal(CloudEmail.validate('roro@example.com', '', { needPassword: false }), '');
});
test('auth errors become Korean messages without server text', () => {
  const cases = [
    [{ code: 'invalid_credentials', message: 'Invalid login credentials' }, '이메일 또는 비밀번호가 맞지 않습니다.'],
    [{ code: 'user_already_exists', message: 'User already registered' }, /이미 가입된 이메일/],
    [{ code: 'email_exists' }, /이미 가입된 이메일/],
    [{ code: 'weak_password', message: 'Password should be at least 8 characters.' }, /너무 쉽습니다/],
    [{ code: 'weak_password', reasons: ['pwned'] }, /유출된 적 있는/],
    [{ code: 'email_address_invalid', message: 'Email address "a@b.c" is invalid' }, /이메일 형식/],
    [{ code: 'validation_failed', message: 'Unable to validate email address: invalid format' }, /이메일 형식/],
    [{ code: 'over_email_send_rate_limit' }, /잠시 후/],
    [{ message: 'Invalid login credentials' }, '이메일 또는 비밀번호가 맞지 않습니다.'],
    [{ message: 'User already registered' }, /이미 가입된 이메일/],
    [{ name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' }, /연결이 원활하지 않습니다/]
  ];
  for (const [error, expected] of cases) {
    const text = CloudEmail.message(error, 'signin');
    if (expected instanceof RegExp) assert.match(text, expected); else assert.equal(text, expected);
  }
  const unknown = CloudEmail.message({ code: 'unexpected_failure', message: 'internal: db timeout at pg' }, 'signup');
  assert.equal(unknown, '가입하지 못했습니다. 다시 시도해 주세요.');
  assert.ok(!/[a-z]{4}/i.test(CloudEmail.message({ message: 'Database error saving new user' }, 'reset')));
});
test('an obfuscated duplicate sign-up is detected', () => {
  assert.equal(CloudEmail.signUpWasDuplicate({ user: { identities: [] }, session: null }), true);
  assert.equal(CloudEmail.signUpWasDuplicate({ user: { identities: [{}] }, session: null }), false);
  assert.equal(CloudEmail.signUpWasDuplicate({ user: { identities: [] }, session: { access_token: 'a' } }), false);
});
test('account labels separate guest, email and Google accounts', () => {
  assert.equal(CloudEmail.accountLabel({ is_anonymous: true }), '게스트 계정');
  const email = { is_anonymous: false, email: 'roro@example.com', app_metadata: { provider: 'email', providers: ['email'] } };
  assert.equal(CloudEmail.accountLabel(email), '이메일 계정 · ro***@example.com');
  assert.equal(CloudEmail.isEmailUser(email), true);
  const google = { is_anonymous: false, email: 'roro@gmail.com', app_metadata: { provider: 'google', providers: ['google'] } };
  assert.equal(CloudEmail.accountLabel(google), 'Google 계정');
  assert.equal(CloudEmail.isEmailUser(google), false);
  assert.equal(CloudEmail.isEmailUser({ ...email, is_anonymous: true }), false);
  assert.equal(CloudEmail.maskEmail('a@b.co'), 'a***@b.co');
});
function memory(entries) {
  const map = new Map(Object.entries(entries));
  return { getItem: k => map.has(k) ? map.get(k) : null, setItem: (k, v) => map.set(k, String(v)) };
}
test('device progress for a first email login prefers the most advanced unmoved save', () => {
  const legacy = JSON.stringify({ ver: 4, stage: 2, step: 3, highest: { stage: 5, step: 1 } });
  const offline = JSON.stringify({ ver: 4, stage: 3, step: 9, highest: { stage: 3, step: 9 } });
  assert.equal(CloudEmail.pickDeviceSave(memory({ 'goddess-spring-v03': legacy, 'goddess-spring-offline-v1': offline })).key, 'goddess-spring-v03');
  const moved = memory({ 'goddess-spring-v03': legacy, 'goddess-spring-offline-v1': offline, [CloudEmail.movedKey('goddess-spring-v03')]: 'other-account' });
  const found = CloudEmail.pickDeviceSave(moved);
  assert.equal(found.key, 'goddess-spring-offline-v1');
  assert.equal(found.raw, offline);
  assert.equal(CloudEmail.pickDeviceSave(memory({ 'goddess-spring-v03': '{broken', 'goddess-spring-offline-v1': '{"gold":5}' })), null);
  assert.equal(CloudEmail.pickDeviceSave(memory({})), null);
});
