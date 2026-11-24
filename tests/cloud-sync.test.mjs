import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCloudSync } from '../src/cloud-sync.mjs';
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
