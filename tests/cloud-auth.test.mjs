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
