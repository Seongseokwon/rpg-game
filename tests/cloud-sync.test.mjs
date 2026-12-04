import { test } from 'node:test';
import { gameSource } from '../src/game-source.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createCloudSync, SAVE_LIMIT_BYTES, SAVE_429_RETRIES } from '../src/cloud-sync.mjs';
import { SAVE_VER, SAVE_MIN_INTERVAL_MS } from '../src/rules.js';
function setup(fetcher) {
  const map = new Map();
  const storage = { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v), removeItem: k => map.delete(k) };
  return { storage, sync: createCloudSync({ endpoint:'https://example.test/save', apiKey:'public', accountId:'user-a', accessToken:async () => 'token', storage, fetcher }) };
}
test('network failure preserves pending state and retry uploads it', async () => {
  let n = 0;
  const { sync } = setup(async () => { if (!n++) throw Error('offline'); return Response.json({ revision: 1 }); });
  sync.stage({ ver:4, gold:20 });
  await assert.rejects(sync.flush(), /offline/);
  assert.equal(sync.pending().data.gold, 20);
  assert.equal((await sync.flush()).status, 'synced');
  assert.equal(sync.pending(), null);
});
test('page exit save uses keepalive without discarding the snapshot on failure', async () => {
  let options;
  const { sync } = setup(async (_url, opts) => { options = opts; throw Error('offline'); });
  sync.stage({ver:4, gold:20});
  await assert.rejects(sync.flush({keepalive:true}), /offline/);
  assert.equal(options.keepalive, true);
  assert.equal(sync.pending().data.gold, 20);
});
test('a new local snapshot while a request is in flight is never discarded', async () => {
  let resolve;
  const { sync } = setup(() => new Promise(r => { resolve = r; }));
  sync.stage({ ver:4, gold:20 });
  const request = sync.flush();
  while (!resolve) await new Promise(r => setTimeout(r, 0));
  sync.stage({ ver:4, gold:30 });
  resolve(Response.json({ revision:1 }));
  assert.equal((await request).status, 'pending');
  assert.equal(sync.pending().data.gold, 30);
  assert.equal(sync.revision(), 1);
});
test('409 never replaces or clears local data', async () => {
  const { sync } = setup(async () => Response.json({ conflict:true, revision:5 }, { status:409 }));
  sync.stage({ ver:4, gold:42 });
  assert.equal((await sync.flush()).status, 'conflict');
  assert.equal(sync.revision(), 0);
  assert.equal(sync.pending().data.gold, 42);
});
test('oversized snapshot is not sent or lost', async () => {
  let called = false;
  const { sync } = setup(async () => { called = true; });
  sync.stage({ ver:4, extra:'a'.repeat(70000) });
  await assert.rejects(sync.flush(), /save_too_large/);
  assert.equal(called, false);
  assert.equal(sync.pending().data.extra.length, 70000);
});

test('pending saves and revisions are isolated by account', async () => {
  const m = new Map();
  const storage = { getItem:k => m.get(k) ?? null, setItem:(k,v) => m.set(k,v), removeItem:k => m.delete(k) };
  const create = accountId => createCloudSync({ endpoint:'https://example.test/save', apiKey:'public', accountId, accessToken:async () => 'token', storage });
  const a = create('a'); const b = create('b');
  a.stage({ ver:4, gold:123 });
  assert.equal(b.pending(), null);
});
test('authentication failure keeps unsynced progress', async () => {
  const { sync } = setup(async () => Response.json({error:'unauthorized'}, {status:401}));
  sync.stage({ver:4, gold:20});
  await assert.rejects(sync.flush(), /cloud_write_401/);
  assert.equal(sync.pending().data.gold, 20);
  assert.equal(sync.revision(), 0);
});
test('older client cannot receive a newer save', async () => {
  const { sync } = setup(async () => Response.json({error:'newer_save_version'}, {status:409}));
  await assert.rejects(sync.readServer(4), /newer_save_version/);
});
test('cloud reads send the shared SAVE_VER, never a copied number (#59)', async () => {
  // A literal here silently 409s every read once SAVE_VER is raised, and the runtime reports that as offline.
  const runtime = readFileSync(new URL('../src/cloud-runtime.js', import.meta.url), 'utf8');
  const reads = runtime.match(/readServer\([^)]*\)/g);
  assert.ok(reads.length > 0);
  for (const read of reads) assert.equal(read, 'readServer(SAVE_VER)');
  const game = gameSource();
  assert.doesNotMatch(game, /\b(const|let|var)\s+SAVE_VER\b/);
  let url;
  const { sync } = setup(async u => { url = u; return Response.json({ save: { revision: 1, save_ver: SAVE_VER, data: { ver: SAVE_VER } }, server_time: new Date().toISOString() }); });
  assert.equal((await sync.readServer(SAVE_VER)).save.save_ver, SAVE_VER);
  assert.equal(new URL(url).searchParams.get('save_ver'), String(SAVE_VER));
});
test('remote revision is never adopted over an unacknowledged local save', () => {
  const { sync } = setup(async () => Response.json({}));
  sync.stage({ver:4, gold:42});
  assert.throws(() => sync.adoptRevision(2), /pending_save_exists/);
  assert.equal(sync.pending().data.gold,42);
  assert.equal(sync.revision(),0);
});
test('explicit local conflict choice rebases pending without deleting it', async () => {
  let sent;
  const { sync } = setup(async (_url, opts) => { sent = JSON.parse(opts.body); return Response.json({revision:6}); });
  sync.stage({ver:4, gold:42});
  sync.rebasePending(5);
  assert.equal(sync.pending().data.gold,42);
  assert.equal((await sync.flush()).revision,6);
  assert.equal(sent.base_revision,5);
});
test('replaced session is distinguished from a save conflict', async () => {
  const { sync } = setup(async () => Response.json({error:'session_replaced'}, {status:409}));
  sync.stage({ver:4, gold:42});
  const result = await sync.flush();
  assert.equal(result.status,'session_replaced');
  assert.equal(sync.pending().data.gold,42);
  await assert.rejects(sync.readServer(4), /session_replaced/);
  await assert.rejects(sync.activate(false), /session_replaced/);
});
test('successful activation requires an explicit active result', async () => {
  const { sync } = setup(async () => Response.json({}));
  await assert.rejects(sync.activate(true), /invalid_activation_response/);
});
test('a page-exit upload that landed without a response is recognized on the next start', async () => {
  const { sync } = setup(async () => { throw Error('unreachable'); });
  sync.stage({ ver:4, gold:20, gear:{ weapon:{ lv:3, pity:1 } } });
  // jsonb may return keys in a different order.
  assert.equal(sync.acknowledgeLanded({ revision:1, data:{ gear:{ weapon:{ pity:1, lv:3 } }, gold:20, ver:4 }, device_id:null }), true);
  assert.equal(sync.pending(), null);
  assert.equal(sync.revision(), 1);
});
test('a different or older server save is never mistaken for a landed upload', async () => {
  const { sync } = setup(async () => Response.json({ revision:3 }));
  assert.equal(sync.acknowledgeLanded({ revision:1, data:{ ver:4 } }), false);
  sync.stage({ ver:4, gold:20 });
  assert.equal(sync.acknowledgeLanded({ revision:1, data:{ ver:4, gold:21 } }), false);
  assert.equal(sync.acknowledgeLanded({ revision:1, data:{ ver:4, gold:20, stone:0 } }), false);
  assert.equal(sync.acknowledgeLanded({ revision:1, data:{ ver:4, gold:20 }, device_id:'other' }), false);
  assert.equal((await sync.flush()).status, 'synced');
  sync.stage({ ver:4, gold:20 });
  assert.equal(sync.acknowledgeLanded({ revision:3, data:{ ver:4, gold:20 } }), false);
  assert.equal(sync.pending().data.gold, 20);
  assert.equal(sync.revision(), 3);
});
test('a newer local snapshot staged after a landed page-exit upload stays queued on the new revision', async () => {
  const { sync, storage } = setup(() => new Promise(() => {}));
  sync.stage({ ver:4, gold:20, lastSeen:1 });
  sync.flush({ keepalive:true }); // the page unloads before the response arrives
  await new Promise(r => setTimeout(r, 0));
  sync.stage({ ver:4, gold:20, lastSeen:2 });
  const restarted = createCloudSync({ endpoint:'https://example.test/save', apiKey:'public', accountId:'user-a', accessToken:async () => 'token', storage, fetcher:async () => Response.json({ revision:2 }) });
  assert.equal(restarted.acknowledgeLanded({ revision:1, data:{ lastSeen:1, gold:20, ver:4 }, device_id:null }), true);
  assert.equal(restarted.revision(), 1);
  assert.equal(restarted.pending().data.lastSeen, 2);
  assert.equal((await restarted.flush()).status, 'synced');
});
test('a recorded upload is not claimed when another write landed in between', async () => {
  const { sync, storage } = setup(() => new Promise(() => {}));
  sync.stage({ ver:4, gold:20, lastSeen:1 });
  sync.flush({ keepalive:true });
  await new Promise(r => setTimeout(r, 0));
  sync.stage({ ver:4, gold:20, lastSeen:2 });
  const restarted = createCloudSync({ endpoint:'https://example.test/save', apiKey:'public', accountId:'user-a', accessToken:async () => 'token', storage, fetcher:fetch });
  assert.equal(restarted.acknowledgeLanded({ revision:2, data:{ ver:4, gold:20, lastSeen:1 } }), false);
  assert.equal(restarted.acknowledgeLanded({ revision:1, data:{ ver:4, gold:99, lastSeen:1 } }), false);
  assert.equal(restarted.revision(), 0);
  assert.equal(restarted.pending().data.lastSeen, 2);
});
test('a handled upload response clears the in-flight record', async () => {
  const { sync, storage } = setup(async () => Response.json({ conflict:true, revision:5 }, { status:409 }));
  sync.stage({ ver:4, gold:20 });
  await sync.flush();
  assert.equal(storage.getItem('goddess-spring-cloud-v1:https%3A%2F%2Fexample.test%2Fsave:user-a:sent'), null);
});
test('#37: the app version rides with each save and a refused old build keeps its snapshot queued', async () => {
  const map = new Map();
  const storage = { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v), removeItem: k => map.delete(k) };
  const bodies = [];
  const sync = createCloudSync({ endpoint:'https://example.test/save', apiKey:'public', accountId:'user-a', accessToken:async () => 'token', storage, clientVersion:'1.0.0',
    fetcher: async (_url, opts) => { bodies.push(JSON.parse(opts.body)); return Response.json({ error:'CLIENT_VERSION_UNSUPPORTED', minClientVersion:'2.0.0' }, { status:426 }); } });
  sync.stage({ ver:4, gold:20 });
  const result = await sync.flush();
  assert.deepEqual(result, { status:'client_outdated', minClientVersion:'2.0.0' });
  assert.equal(bodies[0].client_version, '1.0.0');
  assert.equal(bodies[0].save_ver, 4, 'save format version stays separate');
  assert.equal(sync.pending().data.gold, 20, 'the updated build uploads the same snapshot');
  assert.equal(sync.revision(), 0);
});
test('#34: account deletion forgets this account queue only after the server confirms', async () => {
  let status = 503;
  const { storage, sync } = setup(async () => status === 200 ? Response.json({ deleted:true }) : Response.json({ error:'x' }, { status }));
  sync.stage({ ver:4, gold:20 });
  await assert.rejects(sync.deleteAccount(), /cloud_delete_503/);
  assert.equal(sync.pending().data.gold, 20, 'a failed deletion keeps progress');
  status = 409;
  await assert.rejects(sync.deleteAccount(), /session_replaced/);
  status = 200;
  assert.equal(await sync.deleteAccount(), true);
  assert.equal(sync.pending(), null);
  assert.equal(sync.revision(), 0);
  assert.equal(storage.getItem('goddess-spring-cloud-v1:' + encodeURIComponent('https://example.test/save') + ':user-a:meta'), null);
});
test('#92/#240: a 429 waits the time the server gives, backs off up to 3 resends and keeps the snapshot if still refused', async () => {
  const waits = [];
  const map = new Map();
  const storage = { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v), removeItem: k => map.delete(k) };
  let replies = [];
  const fetcher = async () => replies.shift();
  const sync = createCloudSync({ endpoint:'https://example.test/save', apiKey:'public', accountId:'user-a', accessToken:async () => 'token', storage, fetcher, wait: async ms => { waits.push(ms); } });
  sync.stage({ ver:4, gold:20 });
  replies = [Response.json({ error:'rate_limited', retry_after_ms:700 }, { status:429 }), Response.json({ revision:1 })];
  assert.equal((await sync.flush()).status, 'synced');
  assert.deepEqual(waits, [700]);
  // A second refusal no longer gives up: the next wait may be twice as long.
  waits.length = 0;
  sync.stage({ ver:4, gold:25 });
  replies = [Response.json({ error:'rate_limited', retry_after_ms:99999 }, { status:429 }), Response.json({ error:'rate_limited', retry_after_ms:3000 }, { status:429 }), Response.json({ revision:2 })];
  assert.equal((await sync.flush()).status, 'synced');
  assert.deepEqual(waits, [SAVE_MIN_INTERVAL_MS, 3000]);
  // Refused every time: waits are capped at 2 s, 4 s, 8 s, then it throws and the snapshot stays queued.
  waits.length = 0;
  sync.stage({ ver:4, gold:30 });
  replies = Array.from({ length: SAVE_429_RETRIES + 1 }, () => Response.json({ error:'rate_limited' }, { status:429 }));
  await assert.rejects(sync.flush(), /cloud_write_429/);
  assert.deepEqual(waits, [SAVE_MIN_INTERVAL_MS, SAVE_MIN_INTERVAL_MS * 2, SAVE_MIN_INTERVAL_MS * 4]);
  assert.equal(replies.length, 0, 'one first try and SAVE_429_RETRIES resends');
  assert.equal(sync.pending().data.gold, 30);
  assert.equal(sync.revision(), 2);
});
test('#246: the size of the last upload is known, with the 80% warning line under the 64 KB limit', async () => {
  const { sync } = setup(async () => Response.json({ revision:1 }));
  sync.stage({ ver:4, gold:1 });
  await sync.flush();
  assert.ok(sync.lastUploadBytes() > 0 && sync.lastUploadBytes() < 200);
  assert.equal(sync.uploadLimit, SAVE_LIMIT_BYTES);
  assert.equal(sync.uploadWarn, Math.floor(SAVE_LIMIT_BYTES * 0.8));
  sync.stage({ ver:4, pad:'x'.repeat(SAVE_LIMIT_BYTES) });
  await assert.rejects(sync.flush(), /save_too_large/);
  assert.ok(sync.lastUploadBytes() > SAVE_LIMIT_BYTES);
});
test('#240: the runtime retries failed uploads with a growing delay and shows a late save, not only offline', () => {
  const runtime = readFileSync(new URL('../src/cloud-runtime.js', import.meta.url), 'utf8');
  assert.match(runtime, /Math\.min\(3000 \* 2 \*\* failures, 60000\)/);
  assert.match(runtime, /cloud_write_429[^\n]*report\('저장 지연[^\n]*retryLater\(\)/);
  assert.match(runtime, /report\('저장 중…'\)/);
  // #240: a conflict reloads the page, so its save_issue is sent at once, before takeServer().
  assert.match(runtime, /result\.status === 'conflict'\) \{ saveIssue\('conflict', true\); takeServer\(\)/);
  // #278 review: a refused upload (4xx) and a server failure (5xx) are told apart from a lost connection.
  const kind = new Function(`${runtime.match(/function failureKind\(error\) \{[\s\S]*?\n  \}/)[0]}; return failureKind;`)();
  assert.equal(kind(new Error('cloud_write_422')), 'rejected');
  assert.equal(kind(new Error('cloud_write_503')), 'server');
  assert.equal(kind(new Error('invalid_server_revision')), 'server');
  assert.equal(kind(new TypeError('Failed to fetch')), 'offline');
});
test('#92: the save interval in src/rules.js matches the database function and stays under the 3 s debounce', () => {
  const sql = readFileSync(new URL('../supabase/migrations/20261128000000_save_rate_limit.sql', import.meta.url), 'utf8');
  const ms = [...sql.matchAll(/interval '(\d+) milliseconds'/g)].map(m => Number(m[1]));
  assert.ok(ms.length >= 2 && ms.every(v => v === SAVE_MIN_INTERVAL_MS), `migration intervals ${ms}`);
  const runtime = readFileSync(new URL('../src/cloud-runtime.js', import.meta.url), 'utf8');
  const debounce = Number(runtime.match(/function schedule\(\) \{ clearTimeout\(timer\); timer = setTimeout\(flush, (\d+)\)/)[1]);
  assert.ok(SAVE_MIN_INTERVAL_MS < debounce, `debounce ${debounce} ms`);
});
test('#91: restore sends our revision, adopts the new one and refuses while a snapshot is queued', async () => {
  const sent = [];
  const { sync } = setup(async (url, opts = {}) => {
    sent.push([url, opts.body && JSON.parse(opts.body)]);
    if (url.includes('operation=backups')) return Response.json({ backups:[{ id:7, saved_at:'2026-11-28T00:00:00Z', stage:9, step:4, power:1234 }] });
    if (url.includes('operation=restore')) return Response.json({ revision:4, data:{ ver:4, gold:5 } });
    return Response.json({ revision:3 });
  });
  assert.equal((await sync.backups(SAVE_VER))[0].id, 7);
  assert.ok(sent[0][0].endsWith(`operation=backups&save_ver=${SAVE_VER}`));
  sync.stage({ ver:4, gold:20 });
  await assert.rejects(sync.restore(7), /pending_save_exists/);
  await sync.flush();
  assert.deepEqual(await sync.restore(7), { ver:4, gold:5 });
  assert.deepEqual(sent.at(-1)[1], { backup_id:7, base_revision:3 });
  assert.equal(sync.revision(), 4);
});
test('#91: a restore right after an upload waits out the #92 save interval once', async () => {
  const waits = [];
  const replies = [Response.json({ error:'rate_limited', retry_after_ms:900 }, { status:429 }), Response.json({ revision:1, data:{ ver:4, gold:5 } })];
  const map = new Map();
  const storage = { getItem: k => map.get(k) ?? null, setItem: (k,v) => map.set(k,v), removeItem: k => map.delete(k) };
  const sync = createCloudSync({ endpoint:'https://example.test/save', apiKey:'public', accountId:'user-a', accessToken:async () => 'token', storage, fetcher: async () => replies.shift(), wait: async ms => { waits.push(ms); } });
  assert.deepEqual(await sync.restore(7), { ver:4, gold:5 });
  assert.deepEqual(waits, [900]);
  assert.equal(sync.revision(), 1);
});
test('#91: a restore refused by the server keeps the revision', async () => {
  for (const [body, message] of [[{ error:'session_replaced' }, /session_replaced/], [{ conflict:true, revision:9 }, /conflict/]]) {
    const { sync } = setup(async () => Response.json(body, { status:409 }));
    await assert.rejects(sync.restore(7), message);
    assert.equal(sync.revision(), 0);
  }
});
test('GS-070: an error report goes to the save function and counts as done unless the server failed', async () => {
  const calls = [];
  let status = 200;
  const { sync } = setup(async (url, opts) => { calls.push([url, opts]); return Response.json({ recorded: true }, { status }); });
  const report = { signature:'abc123', message:'TypeError: boom', stack:null, app_version:'0.1.38', screen:'battle', user_agent:'test' };
  assert.equal(await sync.reportError(report), true);
  assert.equal(calls[0][0], 'https://example.test/save?operation=client_error');
  assert.equal(calls[0][1].method, 'POST');
  assert.equal(calls[0][1].keepalive, true);
  assert.equal(calls[0][1].headers.Authorization, 'Bearer token');
  assert.deepEqual(JSON.parse(calls[0][1].body), report);
  status = 429; assert.equal(await sync.reportError(report), true, 'rate limited: do not resend');
  status = 503; assert.equal(await sync.reportError(report), false, 'server failure: try again later');
  assert.equal(sync.pending(), null, 'reports never touch the save queue');
});
test('GS-071: an event batch goes to the save function and counts as done unless the server failed', async () => {
  const calls = [];
  let status = 200;
  const { sync } = setup(async (url, opts) => { calls.push([url, opts]); return Response.json({ recorded: 1 }, { status }); });
  const batch = { app_version:'0.1.44', events:[{ name:'session_end', detail:{ sec:30 }, at:'2026-11-28T00:00:00.000Z' }] };
  assert.equal(await sync.sendEvents(batch), true);
  assert.equal(calls[0][0], 'https://example.test/save?operation=events');
  assert.equal(calls[0][1].keepalive, true);
  assert.deepEqual(JSON.parse(calls[0][1].body), batch);
  status = 429; assert.equal(await sync.sendEvents(batch), true, 'rate limited: drop');
  status = 503; assert.equal(await sync.sendEvents(batch), false, 'server failure: keep for later');
  assert.equal(sync.pending(), null);
});
test('GS-007: ping asks for the active check only and maps a replaced session', async () => {
  const urls = [];
  let status = 200;
  const { sync } = setup(async u => { urls.push(u); return Response.json(status === 200 ? { active:true, server_time:'2026-11-30T00:00:00Z' } : { error:'session_replaced' }, { status }); });
  assert.equal((await sync.ping()).server_time, '2026-11-30T00:00:00Z');
  assert.equal(new URL(urls[0]).searchParams.get('operation'), 'ping');
  assert.equal(new URL(urls[0]).searchParams.has('save_ver'), false);
  status = 409;
  await assert.rejects(sync.ping(), /session_replaced/);
  status = 503;
  await assert.rejects(sync.ping(), /cloud_ping_503/);
});
test('GS-007/GS-008: the runtime pings (not a full read) every 15 s and skips hidden tabs; oversized saves get their own status', () => {
  const runtime = readFileSync(new URL('../src/cloud-runtime.js', import.meta.url), 'utf8');
  const check = runtime.slice(runtime.indexOf('async function checkActive()'), runtime.indexOf('setInterval(checkActive'));
  assert.match(check, /document\.hidden\) return;/);
  assert.match(check, /sync\.ping\(\)/);
  assert.doesNotMatch(check, /readServer/);
  assert.match(runtime, /save_too_large[^\n]*report\('저장 용량 초과/);
});
