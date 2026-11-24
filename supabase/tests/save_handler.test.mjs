import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleSave } from '../functions/save/handler.mjs';
const env = { url:'https://example.test', anonKey:'public-key', serviceKey:'private-key', allowedOrigin:'https://pink-island-eight.vercel.app' };
const uid = '00000000-0000-0000-0000-000000000001';
const sessionId = '00000000-0000-0000-0000-000000000002';
const token = 'x.' + Buffer.from(JSON.stringify({session_id:sessionId})).toString('base64url') + '.x';
const auth = { origin: env.allowedOrigin, authorization: `Bearer ${token}` };
function mock(outcome = { conflict:false, revision:1 }) {
  const calls = [];
  const fetcher = async (url, opts = {}) => {
    calls.push([url, opts]);
    if (url.endsWith('/auth/v1/user')) return Response.json({ id:uid });
    if (url.includes('/rpc/')) return Response.json(outcome);
    return Response.json([{ revision:1, data:{ ver:4 } }]);
  };
  return { calls, fetcher };
}
test('authenticated write uses verified identity, never a client user id', async () => {
  const m = mock();
  const r = await handleSave(new Request('https://api.test/save', { method:'POST', headers:auth, body:JSON.stringify({ user_id:'other', base_revision:0, save_ver:4, data:{ ver:4 }, device_id:'phone' }) }), env, m.fetcher);
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(m.calls[1][1].body).p_user_id, uid);
  assert.equal(m.calls[1][1].headers.Authorization, 'Bearer private-key');
});
test('conflict and authorization are reported without disclosing service key', async () => {
  const m = mock({ conflict:true, revision:3 });
  const r = await handleSave(new Request('https://api.test/save', { method:'POST', headers:auth, body:JSON.stringify({ base_revision:1, save_ver:4, data:{ ver:4 } }) }), env, m.fetcher);
  assert.equal(r.status, 409);
  assert.equal((await r.json()).revision, 3);
  assert.equal((await handleSave(new Request('https://api.test/save'), env, m.fetcher)).status, 401);
  assert.equal((await handleSave(new Request('https://api.test/save', { headers:{ ...auth, origin:'https://evil.test' } }), env, m.fetcher)).status, 403);
});
test('invalid and oversized saves are rejected before database write', async () => {
  const m = mock();
  const req = body => new Request('https://api.test/save', { method:'POST', headers:auth, body:JSON.stringify(body) });
  assert.equal((await handleSave(req({ base_revision:0, save_ver:4, data:{ver:5} }), env, m.fetcher)).status, 400);
  assert.equal((await handleSave(req({ base_revision:0, save_ver:4, data:{ver:4, text:'a'.repeat(70000)} }), env, m.fetcher)).status, 413);
  assert.equal(m.calls.filter(([url]) => url.includes('/rpc/')).length, 0);
});

test('newer saves are withheld from old clients', async () => {
  const fetcher = async url => url.endsWith('/auth/v1/user') ? Response.json({ id:uid }) : Response.json([{ save_ver:5, data:{secret:'future data'} }]);
  const r = await handleSave(new Request('https://api.test/save?save_ver=4', {headers:auth}), env, fetcher);
  assert.equal(r.status, 409);
  assert.equal((await r.json()).error, 'newer_save_version');
});

test('explicitly allowlisted preview origin receives its own CORS header', async () => {
  const preview = 'https://preview.example.test';
  const m = mock();
  const configured = {...env, allowedOrigin: env.allowedOrigin + ',' + preview};
  const r = await handleSave(new Request('https://api.test/save', {method:'OPTIONS', headers:{origin:preview}}), configured, m.fetcher);
  assert.equal(r.status,204);
  assert.equal(r.headers.get('access-control-allow-origin'),preview);
  const denied = await handleSave(new Request('https://api.test/save', {method:'OPTIONS', headers:{origin:'https://other.example.test'}}), configured, m.fetcher);
  assert.equal(denied.status,403);
});

test('existing session cannot be silently replaced on restore', async () => {
  let claim;
  const fetcher = async (url, options) => {
    if (url.endsWith('/auth/v1/user')) return Response.json({id:uid});
    claim = JSON.parse(options.body);
    return Response.json(false);
  };
  const r = await handleSave(new Request('https://api.test/save?operation=activate', {method:'POST',headers:auth,body:JSON.stringify({replace:false})}), env, fetcher);
  assert.equal(r.status,409);
  assert.equal((await r.json()).error,'session_replaced');
  assert.equal(claim.p_session_id,sessionId);
  assert.equal(claim.p_replace,false);
});
test('replaced session is blocked before cloud read', async () => {
  const calls=[];
  const fetcher = async url => {calls.push(url); return url.endsWith('/auth/v1/user') ? Response.json({id:uid}) : Response.json(false);};
  const r = await handleSave(new Request('https://api.test/save?save_ver=4',{headers:auth}),env,fetcher);
  assert.equal(r.status,409);
  assert.equal((await r.json()).error,'session_replaced');
  assert.equal(calls.length,2);
});
test('verified user with missing session claim is rejected', async () => {
  const r = await handleSave(new Request('https://api.test/save?save_ver=4',{headers:{...auth,authorization:'Bearer bad'}}),env,async () => Response.json({id:uid}));
  assert.equal(r.status,401);
});

test('game data outside known bounds is rejected before database write', async () => {
  const m = mock();
  const req = data => new Request('https://api.test/save', { method:'POST', headers:auth, body:JSON.stringify({ base_revision:0, save_ver:4, data:{ ver:4, ...data } }) });
  const ok = { gold:1234.5, stage:40, step:20, gear:{ weapon:{ lv:25, broken:false } }, owned:{ roro:{ star:1 }, tani:{ star:10 } }, party:['roro','tani'] };
  assert.equal((await handleSave(req(ok), env, m.fetcher)).status, 200);
  for (const bad of [{ gold:-1 }, { gold:'9' }, { stage:61 }, { step:0 }, { gear:{ weapon:{ lv:26 } } }, { owned:{ hacker:{ star:1 } } }, { owned:{ tani:{ star:11 } } }, { party:['roro','x'] }, { job:3 }]) {
    const r = await handleSave(req(bad), env, m.fetcher);
    assert.equal(r.status, 422, JSON.stringify(bad));
    assert.equal((await r.json()).error, 'invalid_game_data');
  }
  assert.equal(m.calls.filter(([url]) => url.includes('/rpc/')).length, 1);
});
