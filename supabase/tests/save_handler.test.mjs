import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { handleSave } from '../functions/save/handler.mjs';
import { econHourlyCap, ECON_REJECT_FACTOR, CHEST_MAX, CHEST_STAR_PER_CHARGE } from '../../src/rules.js';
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
  const write = m.calls.find(([url]) => url.endsWith('/rpc/write_game_save'))[1];
  assert.equal(JSON.parse(write.body).p_user_id, uid);
  assert.equal(write.headers.Authorization, 'Bearer private-key');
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

test('GS-006: scrolls, pity, training, skills, idle chest, offline reward, daily boards and shards are bounds checked', async () => {
  const m = mock();
  const req = data => new Request('https://api.test/save', { method:'POST', headers:auth, body:JSON.stringify({ base_revision:0, save_ver:4, data:{ ver:4, ...data } }) });
  // The shapes a real save carries, at their limits, plus the nulls an older save may still have.
  const ok = { plusTicket:3, safeTicket:1, gachaPity:50, train:{ atk:250, hp:9999, crit:200, cdmg:166, aspd:166 }, skillLv:{ slash:10 },
    chestStored:4, chestAccMs:1000, pendingOffline:{ hours:8, gold:10 }, mission:{}, attend:null, dungeon:{ dayKey:'2026-11-28', tickets:{ gold:2, stone:0, shard:1 } },
    owned:{ roro:{ star:1, shards:0 }, tani:{ star:3 } } };
  assert.equal((await handleSave(req(ok), env, m.fetcher)).status, 200);
  assert.equal((await handleSave(req({ pendingOffline:null }), env, m.fetcher)).status, 200);
  for (const bad of [{ plusTicket:-1 }, { safeTicket:'1' }, { gachaPity:51 }, { gachaPity:1.5 }, { train:{ atk:251 } }, { train:{ crit:201 } }, { train:[] },
    { skillLv:{ slash:11 } }, { skillLv:{ slash:0 } }, { chestStored:5 }, { chestAccMs:-1 }, { chestAccMs:1e12 }, { pendingOffline:{ hours:9 } }, { pendingOffline:5 },
    { mission:[] }, { attend:'x' }, { dungeon:{ tickets:{ gold:3 } } }, { dungeon:{ tickets:{ gold:-1 } } }, { owned:{ roro:{ star:1, shards:-1 } } }, { owned:{ roro:{ star:1, shards:0.5 } } }]) {
    const r = await handleSave(req(bad), env, m.fetcher);
    assert.equal(r.status, 422, JSON.stringify(bad));
    assert.equal((await r.json()).error, 'invalid_game_data');
  }
});
test('#33: equipped items and the gear bag are bounds checked', async () => {
  const m = mock();
  const req = data => new Request('https://api.test/save', { method:'POST', headers:auth, body:JSON.stringify({ base_revision:0, save_ver:4, data:{ ver:4, ...data } }) });
  const item = { uid:1, slot:'weapon', grade:4, ilv:20, locked:false, isNew:true };
  const ok = { gear:{ weapon:{ lv:3, broken:false, item:{ grade:4, ilv:20 } }, helm:{ lv:0, item:null } }, bag:[item] };
  assert.equal((await handleSave(req(ok), env, m.fetcher)).status, 200);
  for (const bad of [{ gear:{ weapon:{ lv:3, item:{ grade:5, ilv:20 } } } }, { gear:{ weapon:{ lv:3, item:{ grade:2, ilv:61 } } } },
    { gear:{ weapon:{ lv:3, item:{ grade:2 } } } }, { bag:{} }, { bag:[{ ...item, slot:'ring' }] }, { bag:[{ ...item, grade:0 }] },
    { bag:Array.from({ length:61 }, (_, i) => ({ ...item, uid:i + 1 })) }]) {
    const r = await handleSave(req(bad), env, m.fetcher);
    assert.equal(r.status, 422, JSON.stringify(bad).slice(0, 120));
  }
});

test('cloud saves validate weapon quality for equipped and bag items', async () => {
  const m = mock();
  const req = data => post({ base_revision:0, save_ver:5, data:{ ver:5, ...data } });
  const item = { grade:4, ilv:20, quality:4 };
  const weapon = { lv:3, item };
  const bagItem = { ...item, slot:'weapon', uid:1 };
  assert.equal((await handleSave(req({ gear:{ weapon }, bag:[bagItem] }), env, m.fetcher)).status, 200);
  for (const quality of [0, 5, 1.5, '4', null]) {
    assert.equal((await handleSave(req({ gear:{ weapon:{ lv:3, item:{ ...item, quality } } } }), env, m.fetcher)).status, 422);
    assert.equal((await handleSave(req({ bag:[{ ...bagItem, quality }] }), env, m.fetcher)).status, 422);
  }
  assert.equal((await handleSave(req({ gear:{ helm:weapon } }), env, m.fetcher)).status, 422);
  assert.equal((await handleSave(req({ bag:[{ ...bagItem, slot:'helm' }] }), env, m.fetcher)).status, 422);
});

// --- leaderboard (#34) ---
const save = (extra = {}) => ({ ver:4, level:40, job:0, branch:null, skins:{}, stage:12, step:3, highest:{ stage:12, step:2 },
  party:['roro','tani'], owned:{ roro:{ star:1 }, tani:{ star:3 } }, train:{ atk:20, hp:0, crit:0, cdmg:0, aspd:0 },
  gear:Object.fromEntries(['helm','armor','weapon','gloves','boots','cape'].map(k => [k, { lv:6, broken:false, pity:0, extra:0 }])), ...extra });
function rankMock({ anonymous = false, rpc = {}, backups = () => [] } = {}) {
  const calls = [];
  const fetcher = async (url, opts = {}) => {
    calls.push([url, opts]);
    if (url.endsWith('/auth/v1/user')) return Response.json({ id:uid, is_anonymous:anonymous });
    const name = url.split('/rpc/')[1];
    if (name in rpc) return typeof rpc[name] === 'function' ? rpc[name](JSON.parse(opts.body)) : Response.json(rpc[name]);
    if (url.includes('/rest/v1/save_backups?')) return Response.json(backups(new URL(url)));
    return Response.json({ conflict:false, revision:1, server_time:'2026-11-24T00:00:00Z' });
  };
  const rpcCall = name => calls.find(([url]) => url.endsWith('/rpc/' + name));
  return { calls, fetcher, rpcCall };
}
const post = (body, op = '') => new Request('https://api.test/save' + op, { method:'POST', headers:auth, body:JSON.stringify(body) });

test('a signed-in save records stage score and server-computed power', async () => {
  const m = rankMock();
  const r = await handleSave(post({ base_revision:0, save_ver:4, data:save({ power:999999999 }) }), env, m.fetcher);
  assert.equal(r.status, 200);
  const args = JSON.parse(m.rpcCall('record_scores')[1].body);
  assert.equal(args.p_user_id, uid);
  assert.equal(args.p_stage, 1202);
  assert.ok(args.p_power > 0 && args.p_power < 999999999, 'client-sent power is ignored');
  assert.equal(args.p_flag, null);
  assert.deepEqual(args.p_detail, { stage:12, step:2, save_ver:4, power_ver:1 });
});

test('guest saves and conflicts are never ranked', async () => {
  const g = rankMock({ anonymous:true });
  assert.equal((await handleSave(post({ base_revision:0, save_ver:4, data:save() }), env, g.fetcher)).status, 200);
  assert.equal(g.rpcCall('record_scores'), undefined);
  const c = rankMock({ rpc:{ write_game_save:{ conflict:true, revision:5 } } });
  assert.equal((await handleSave(post({ base_revision:0, save_ver:4, data:save() }), env, c.fetcher)).status, 409);
  assert.equal(c.rpcCall('record_scores'), undefined);
});

test('impossible saves are ranked hidden with a cheat rule, not rejected', async () => {
  for (const [data, rule] of [[save({ highest:{ stage:55, step:1 } }), 'stage_beyond_open'], [save({ party:['roro','miri'] }), 'party_not_owned']]) {
    const m = rankMock();
    assert.equal((await handleSave(post({ base_revision:0, save_ver:4, data }), env, m.fetcher)).status, 200);
    assert.equal(JSON.parse(m.rpcCall('record_scores')[1].body).p_flag, rule);
  }
});

test('a failing score write does not fail the save', async () => {
  const m = rankMock({ rpc:{ record_scores:() => { throw new Error('db down'); } } });
  assert.equal((await handleSave(post({ base_revision:0, save_ver:4, data:save() }), env, m.fetcher)).status, 200);
});

// --- currency bound (#67 B-1) ---
const T0 = Date.parse('2026-11-24T00:00:00Z');   // the server clock in the currency tests
const at = () => T0;
const old = (data, minutesAgo) => [{ data, server_saved_at:new Date(T0 - minutesAgo * 60000).toISOString() }];
test('#67: a currency gain over the bound is flagged for ranked and guest accounts, and the save still lands', async () => {
  // 15 minutes at stage 12 allow 267 star; 400 is over the bound but under 3 times it.
  for (const anonymous of [false, true]) {
    const m = rankMock({ anonymous, backups:() => old(save({ gold:1000, star:10 }), 15) });
    const r = await handleSave(post({ base_revision:1, save_ver:4, data:save({ gold:1000, star:410 }) }), env, m.fetcher, at);
    assert.equal(r.status, 200);
    const flag = JSON.parse(m.rpcCall('record_cheat_flag')[1].body);
    assert.equal(flag.p_user_id, uid);
    assert.equal(flag.p_rule, 'economy_gain');
    assert.equal(flag.p_detail.currency, 'star');
    assert.equal(flag.p_detail.elapsedSec, 900);
    assert.equal(flag.p_detail.rejected, undefined);
    if (anonymous) assert.equal(m.rpcCall('record_scores'), undefined);
    else assert.equal(JSON.parse(m.rpcCall('record_scores')[1].body).p_flag, 'economy_gain', 'ranking rows stay hidden');
  }
});
// #230: a verified purchase (purchase_grants) lets its star through the bound; the same gain without it is refused.
const buyMail = (claimed, receipt = 'gp-7000') => ({ items:[{ id:'purchase:' + receipt, claimed, rewards:[{ typ:'star', amount:7000 }] }] });
for (const amount of [600, 3300, 7000]) {
  test(`#230: a verified ${amount} star purchase saved 5 seconds after the baseline lands unflagged and is stamped`, async () => {
    const before = save({ gold:1000, star:10, mail:{ items:[] } });
    const after = save({ gold:1000, star:10 + amount, mail:buyMail(true, 'gp-' + amount) });
    const grants = [{ receipt_id:'gp-' + amount, product:'pack', rewards:{ star:amount }, granted_at:new Date(T0 - 60000).toISOString(), credited_at:null }];
    const backups = () => [{ data:before, server_saved_at:new Date(T0 - 5000).toISOString() }];
    const m = rankMock({ backups, rpc:{ list_purchase_grants:grants } });
    const r = await handleSave(post({ base_revision:1, save_ver:4, data:after }), env, m.fetcher, at);
    assert.equal(r.status, 200, `${amount}: verified purchase refused`);
    assert.equal(m.rpcCall('record_cheat_flag'), undefined, `${amount}: verified purchase flagged`);
    assert.equal(JSON.parse(m.rpcCall('record_scores')[1].body).p_flag, null);
    const mark = JSON.parse(m.rpcCall('mark_purchases_credited')[1].body);
    assert.deepEqual(mark, { p_user_id:uid, p_receipt_ids:['gp-' + amount], p_at:'2026-11-24T00:00:00Z' }, 'stamped with the write\'s server time');
    assert.equal(m.rpcCall('list_purchase_grants')[1].headers.Authorization, 'Bearer private-key');
    // No record (or a failed read): the same save is refused and nothing is stamped.
    for (const rpc of [{ list_purchase_grants:[] }, { list_purchase_grants:() => new Response('{}', { status:500 }) }]) {
      const bad = rankMock({ backups, rpc });
      const refused = await handleSave(post({ base_revision:1, save_ver:4, data:after }), env, bad.fetcher, at);
      assert.equal(refused.status, 422);
      assert.equal(bad.rpcCall('mark_purchases_credited'), undefined);
      assert.equal(bad.rpcCall('write_game_save'), undefined);
    }
  });
}
test('#230: saves without a claimed purchase mail do not read grants; a conflict stamps nothing', async () => {
  const backups = () => old(save({ gold:1000, star:10 }), 15);
  const plain = rankMock({ backups });
  assert.equal((await handleSave(post({ base_revision:1, save_ver:4, data:save({ gold:1000, star:10 }) }), env, plain.fetcher, at)).status, 200);
  assert.equal(plain.rpcCall('list_purchase_grants'), undefined);
  // The baseline already claimed the same purchase mail (it stays in the save): nothing new to credit, no read.
  const kept = rankMock({ backups:() => old(save({ gold:1000, star:10, mail:buyMail(true) }), 15) });
  assert.equal((await handleSave(post({ base_revision:1, save_ver:4, data:save({ gold:1000, star:20, mail:buyMail(true) }) }), env, kept.fetcher, at)).status, 200);
  assert.equal(kept.rpcCall('list_purchase_grants'), undefined);
  const grants = [{ receipt_id:'gp-7000', rewards:{ star:7000 }, credited_at:null }];
  const conflict = rankMock({ backups, rpc:{ list_purchase_grants:grants, write_game_save:{ conflict:true, revision:5 } } });
  const r = await handleSave(post({ base_revision:1, save_ver:4, data:save({ gold:1000, star:7010, mail:buyMail(true) }) }), env, conflict.fetcher, at);
  assert.equal(r.status, 409);
  assert.equal(conflict.rpcCall('mark_purchases_credited'), undefined);
});
test('#230: a failed stamp does not fail the landed save and is logged', async () => {
  const before = save({ gold:1000, star:10, mail:{ items:[] } });
  const grants = [{ receipt_id:'gp-7000', product:'large', rewards:{ star:7000 }, granted_at:new Date(T0 - 60000).toISOString(), credited_at:null }];
  const m = rankMock({ backups:() => [{ data:before, server_saved_at:new Date(T0 - 5000).toISOString() }],
    rpc:{ list_purchase_grants:grants, mark_purchases_credited:() => new Response('{}', { status:500 }) } });
  const logged = [];
  const error = console.error;
  console.error = (...a) => logged.push(a);
  try {
    const r = await handleSave(post({ base_revision:1, save_ver:4, data:save({ gold:1000, star:7010, mail:buyMail(true) }) }), env, m.fetcher, at);
    assert.equal(r.status, 200);
  } finally { console.error = error; }
  assert.ok(logged.some(a => a[0] === 'mark_purchases_credited failed' && a[1].includes('gp-7000')), JSON.stringify(logged));
});
test('#230: GET ?operation=purchases lists the account\'s verified purchases without the internal stamp', async () => {
  const m = rankMock({ rpc:{ list_purchase_grants:[{ receipt_id:'gp-1', product:'large', rewards:{ star:7000 }, granted_at:'2026-11-24T00:00:00Z', credited_at:'2026-11-24T00:01:00Z' }] } });
  const r = await handleSave(new Request('https://api.test/save?operation=purchases', { headers:auth }), env, m.fetcher);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { purchases:[{ receipt_id:'gp-1', product:'large', rewards:{ star:7000 }, granted_at:'2026-11-24T00:00:00Z' }] });
  assert.equal(JSON.parse(m.rpcCall('list_purchase_grants')[1].body).p_user_id, uid);
  assert.equal((await handleSave(post({}, '?operation=purchases'), env, m.fetcher)).status, 405);
  const down = rankMock({ rpc:{ list_purchase_grants:() => new Response('{}', { status:500 }) } });
  assert.equal((await handleSave(new Request('https://api.test/save?operation=purchases', { headers:auth }), env, down.fetcher)).status, 502);
});
test('GS-006: a gain at 3 times the bound or more is refused before the write, and flagged', async () => {
  // Derived from the rules, not pinned: the star bound moves whenever an idle reward does (#202).
  const starLimit = Math.ceil(1.25 * econHourlyCap(1).star * 0.25);   // the 15-minute baseline below
  for (const [label, data] of [['star', save({ gold:1000, star:10 + ECON_REJECT_FACTOR * starLimit })], ['star', save({ gold:1000, star:500000 })],
    ['gold', save({ gold:1000, star:10, protect:3000 })], ['gold', save({ gold:1000, star:10, plusTicket:999 })]]) {
    const m = rankMock({ backups:() => old(save({ gold:1000, star:10 }), 15) });
    const r = await handleSave(post({ base_revision:1, save_ver:4, data }), env, m.fetcher, at);
    assert.equal(r.status, 422, label);
    assert.deepEqual(await r.json(), { error:'economy_rejected' });
    const flag = JSON.parse(m.rpcCall('record_cheat_flag')[1].body);
    assert.equal(flag.p_detail.currency, label);
    assert.equal(flag.p_detail.rejected, true);
    assert.equal(m.rpcCall('write_game_save'), undefined, 'nothing is written');
    assert.equal(m.rpcCall('record_scores'), undefined);
  }
  // A failing flag write still refuses the save.
  const down = rankMock({ rpc:{ record_cheat_flag:() => { throw new Error('db down'); } }, backups:() => old(save({ star:10 }), 15) });
  assert.equal((await handleSave(post({ base_revision:1, save_ver:4, data:save({ star:500000 }) }), env, down.fetcher, at)).status, 422);
});
test('GS-006: scrolls bought in the shop or earned as rewards are not a gain', async () => {
  // Ten protection scrolls bought: gold and stone go down by the shop price.
  const buy = rankMock({ backups:() => old(save({ gold:20000, stone:600 }), 15) });
  assert.equal((await handleSave(post({ base_revision:1, save_ver:4, data:save({ gold:5000, stone:100, protect:10 }) }), env, buy.fetcher, at)).status, 200);
  assert.equal(buy.rpcCall('record_cheat_flag'), undefined);
});
test('#67: honest gains, missing history and conflicts raise no currency flag', async () => {
  const ok = rankMock({ backups:() => old(save({ gold:1000 }), 15) });
  assert.equal((await handleSave(post({ base_revision:1, save_ver:4, data:save({ gold:50000 }) }), env, ok.fetcher, at)).status, 200);
  assert.equal(ok.rpcCall('record_cheat_flag'), undefined);
  assert.equal(JSON.parse(ok.rpcCall('record_scores')[1].body).p_flag, null);
  const first = rankMock();
  await handleSave(post({ base_revision:0, save_ver:4, data:save({ gold:1e12 }) }), env, first.fetcher, at);
  assert.equal(first.rpcCall('record_cheat_flag'), undefined);
  const down = rankMock({ backups:() => { throw new Error('db down'); } });
  assert.equal((await handleSave(post({ base_revision:1, save_ver:4, data:save({ gold:1e12 }) }), env, down.fetcher, at)).status, 200);
  // A conflict lands nothing, so a gain under the refusal line raises no flag.
  const conflict = rankMock({ rpc:{ write_game_save:{ conflict:true, revision:5 } }, backups:() => old(save({ star:10 }), 15) });
  assert.equal((await handleSave(post({ base_revision:1, save_ver:4, data:save({ star:410 }) }), env, conflict.fetcher, at)).status, 409);
  assert.equal(conflict.rpcCall('record_cheat_flag'), undefined);
});
test('#67: the bound compares against a save at least 10 minutes old, else the oldest kept one', async () => {
  const seen = [];
  const m = rankMock({ backups:url => { seen.push(url); return url.searchParams.get('server_saved_at') ? [] : old(save(), 3); } });
  await handleSave(post({ base_revision:1, save_ver:4, data:save({ star:500000 }) }), env, m.fetcher, at);
  assert.equal(seen[0].searchParams.get('server_saved_at'), 'lte.2026-11-23T23:50:00.000Z');
  assert.equal(seen[0].searchParams.get('order'), 'server_saved_at.desc');
  assert.equal(seen[1].searchParams.get('order'), 'server_saved_at.asc');
  assert.equal(seen[0].searchParams.get('user_id'), 'eq.' + uid);
  assert.equal(seen[0].searchParams.get('limit'), '1');
  assert.equal(JSON.parse(m.rpcCall('record_cheat_flag')[1].body).p_detail.elapsedSec, 180);
});
test('#67: currencies past the safe integer range are rejected', async () => {
  const m = rankMock();
  assert.equal((await handleSave(post({ base_revision:1, save_ver:4, data:save({ gold:2 ** 60 }) }), env, m.fetcher)).status, 422);
});

test('nickname: format, guests and duplicates', async () => {
  const bad = await handleSave(post({ nickname:'가' }, '?operation=nickname'), env, rankMock().fetcher);
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, 'invalid_nickname');
  const guest = rankMock({ anonymous:true, rpc:{ set_nickname:'ok' } });
  assert.equal((await handleSave(post({ nickname:'샘빛로로' }, '?operation=nickname'), env, guest.fetcher)).status, 200, 'guests may pick a name');
  assert.equal((await handleSave(post({ nickname:'샘빛로로' }, '?operation=nickname'), env, rankMock({ rpc:{ set_nickname:'taken' } }).fetcher)).status, 409);
  const ok = rankMock({ rpc:{ set_nickname:'ok' } });
  const r = await handleSave(post({ nickname:'  Roro2026 ' }, '?operation=nickname'), env, ok.fetcher);
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(ok.rpcCall('set_nickname')[1].body).p_nickname, 'Roro2026');
});

test('nickname read: a temporary name is made on first ask and flagged', async () => {
  const get = new Request('https://api.test/save?operation=nickname', { headers:auth });
  const m = rankMock({ anonymous:true, rpc:{ ensure_nickname:'u_20261202004217' } });
  const r = await handleSave(get, env, m.fetcher);
  assert.deepEqual(await r.json(), { nickname:'u_20261202004217', temporary:true });
  assert.deepEqual(JSON.parse(m.rpcCall('ensure_nickname')[1].body), { p_user_id:uid });
  const named = rankMock({ rpc:{ ensure_nickname:'샘빛로로' } });
  assert.deepEqual(await (await handleSave(new Request(get), env, named.fetcher)).json(), { nickname:'샘빛로로', temporary:false });
});

test('leaderboard read validates the board and passes the guest flag', async () => {
  const get = board => new Request('https://api.test/save?operation=leaderboard&board=' + board, { headers:auth });
  assert.equal((await handleSave(get('gold'), env, rankMock().fetcher)).status, 400);
  const top = [{ rank:1, nickname:'샘빛', score:'1202' }];
  const near = [{ rank:120, nickname:'앞', score:'9', me:false }, { rank:121, nickname:'나', score:'8', me:true }];
  const m = rankMock({ anonymous:true, rpc:{ get_leaderboard:{ top, near, me:null } } });
  const r = await handleSave(get('stage'), env, m.fetcher);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { top, near, me:null, guest:true });
  assert.deepEqual(JSON.parse(m.rpcCall('get_leaderboard')[1].body), { p_board:'stage', p_user_id:uid, p_with_top:true });
});

test('#92: the shared top list is cached per board for a short while; me and near are always fresh', async () => {
  // A clock of its own, so this test does not depend on the module cache's state from any other test.
  const t0 = Date.parse('2030-01-01T00:00:00Z');
  const get = board => new Request('https://api.test/save?operation=leaderboard&board=' + board, { headers:auth });
  const top = [{ rank:1, nickname:'샘빛', score:'1202' }];
  const reply = me => ({ top, near:[{ rank:2, nickname:'나', score:'9', me:true }], me });
  const body = m => JSON.parse(m.rpcCall('get_leaderboard')[1].body);

  const first = rankMock({ rpc:{ get_leaderboard: reply({ rank:2 }) } });
  assert.deepEqual(await (await handleSave(get('power'), env, first.fetcher, () => t0)).json(),
    { ...reply({ rank:2 }), guest:false });
  assert.equal(body(first).p_with_top, true, 'a cold cache asks for the top list');

  // Within the window the database is not asked for the top list, and the cached one is served instead.
  const warm = rankMock({ rpc:{ get_leaderboard: { top:null, near:[{ rank:3, nickname:'나', score:'8', me:true }], me:{ rank:3 } } } });
  const served = await (await handleSave(get('power'), env, warm.fetcher, () => t0 + 1000)).json();
  assert.equal(body(warm).p_with_top, false, 'a warm cache skips the scan');
  assert.deepEqual(served.top, top, 'the cached top list is served');
  assert.deepEqual(served.me, { rank:3 }, 'my own row is never cached');
  assert.equal(served.near[0].rank, 3, 'neither are my neighbours');

  // Past the window it is fetched again.
  const stale = rankMock({ rpc:{ get_leaderboard: reply({ rank:4 }) } });
  await handleSave(get('power'), env, stale.fetcher, () => t0 + 600000);
  assert.equal(body(stale).p_with_top, true, 'a stale cache asks again');

  // Each board is cached on its own.
  const other = rankMock({ rpc:{ get_leaderboard: reply({ rank:5 }) } });
  await handleSave(get('stage'), env, other.fetcher, () => t0 + 600001);
  assert.equal(body(other).p_with_top, true);
});

// A version just below v, or null at 0.0.0 (nothing is below the floor before launch).
const versionBelow = v => { const [M, m, p] = v.split('.').map(Number); return p ? `${M}.${m}.${p - 1}` : m ? `${M}.${m - 1}.999` : M ? `${M - 1}.999.999` : null; };

test('#37: saves from app builds below the minimum client version are refused with a fixed code', async () => {
  const R = await import('../../src/rules.js');
  const m = mock();
  const req = extra => new Request('https://api.test/save', { method:'POST', headers:auth, body:JSON.stringify({ base_revision:0, save_ver:4, data:{ ver:4 }, ...extra }) });
  const below = versionBelow(R.MIN_CLIENT_VERSION);
  if (below) {
    const old = await handleSave(req({ client_version:below }), env, m.fetcher);
    assert.equal(old.status, 426);
    assert.deepEqual(await old.json(), { error:'CLIENT_VERSION_UNSUPPORTED', minClientVersion:R.MIN_CLIENT_VERSION });
  }
  const garbage = await handleSave(req({ client_version:'garbage' }), env, m.fetcher);
  assert.equal(garbage.status, 426);
  assert.deepEqual(await garbage.json(), { error:'CLIENT_VERSION_UNSUPPORTED', minClientVersion:R.MIN_CLIENT_VERSION });
  assert.equal(m.calls.filter(([url]) => url.includes('/rpc/write_game_save')).length, 0, 'refused saves never reach the database');
  // Current builds and builds from before the version field (all 1.0.0) are accepted at the floor.
  assert.equal((await handleSave(req({ client_version:R.MIN_CLIENT_VERSION }), env, m.fetcher)).status, 200);
  assert.equal((await handleSave(req({}), env, m.fetcher)).status, R.compareVersions(R.LEGACY_CLIENT_VERSION, R.MIN_CLIENT_VERSION) >= 0 ? 200 : 426);
});

test('#34: account deletion removes the auth user with the service key after an explicit confirm', async () => {
  const calls = [];
  let active = true;
  const fetcher = async (url, opts = {}) => {
    calls.push([url, opts]);
    if (url.endsWith('/auth/v1/user')) return Response.json({ id:uid });
    if (url.includes('/rpc/is_game_session_active')) return Response.json(active);
    if (url.includes('/auth/v1/admin/users/')) return Response.json({});
    return Response.json({});
  };
  const req = (body, method = 'POST') => new Request('https://api.test/save?operation=delete_account', { method, headers:auth, ...(method === 'POST' ? { body:JSON.stringify(body) } : {}) });
  assert.equal((await handleSave(req({}), env, fetcher)).status, 400, 'confirm is required');
  assert.equal((await handleSave(req(null, 'GET'), env, fetcher)).status, 405);
  assert.equal(calls.filter(([u]) => u.includes('/admin/')).length, 0);
  active = false;
  assert.equal((await handleSave(req({ confirm:'delete' }), env, fetcher)).status, 409, 'a replaced session cannot delete');
  assert.equal(calls.filter(([u]) => u.includes('/admin/')).length, 0);
  active = true;
  const r = await handleSave(req({ confirm:'delete' }), env, fetcher);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { deleted:true });
  const [url, opts] = calls.find(([u]) => u.includes('/admin/'));
  assert.equal(url, `${env.url}/auth/v1/admin/users/${uid}`, 'only the verified user is deleted');
  assert.equal(opts.method, 'DELETE');
  assert.equal(opts.headers.Authorization, 'Bearer private-key');
});

test('#92: a save too soon after the last one is answered 429 with the wait, and nothing after the write runs', async () => {
  const m = mock({ error:'rate_limited', retry_after_ms:1200, server_time:'2026-11-28T00:00:00Z' });
  const r = await handleSave(new Request('https://api.test/save', { method:'POST', headers:auth, body:JSON.stringify({ base_revision:1, save_ver:4, data:{ ver:4, gold:1 } }) }), env, m.fetcher);
  assert.equal(r.status, 429);
  assert.deepEqual(await r.json(), { error:'rate_limited', retry_after_ms:1200, server_time:'2026-11-28T00:00:00Z' });
  const after = m.calls.map(([url]) => url).filter(url => /record_(scores|cheat_flag)/.test(url));
  assert.deepEqual(after, [], 'no cheat flag or score write for a refused save');
});
// --- save history restore and link reward (#91) ---
test('#91: history lists the latest 10 snapshots of the client format with server-computed power', async () => {
  const seen = [];
  const m = rankMock({ backups:url => { seen.push(url); return [{ id:7, data:save({ stage:9, step:4, power:1 }), server_saved_at:'2026-11-23T23:00:00Z' }, { id:6, data:'broken', server_saved_at:'2026-11-23T22:00:00Z' }]; },
    rpc:{ is_game_session_active:true } });
  const r = await handleSave(new Request('https://api.test/save?operation=backups&save_ver=4', { headers:auth }), env, m.fetcher, at);
  assert.equal(r.status, 200);
  const { backups } = await r.json();
  assert.equal(backups.length, 2);
  assert.deepEqual({ ...backups[0], power:undefined }, { id:7, saved_at:'2026-11-23T23:00:00Z', stage:9, step:4, power:undefined });
  assert.ok(backups[0].power > 1, 'power comes from the server, not the save');
  assert.equal(backups[1].stage, null, 'an unreadable snapshot is still listed');
  assert.equal(seen[0].searchParams.get('save_ver'), 'eq.4');
  assert.equal(seen[0].searchParams.get('limit'), '10');
  assert.equal(seen[0].searchParams.get('order'), 'created_at.desc,id.desc');
  assert.equal((await handleSave(new Request('https://api.test/save?operation=backups', { headers:auth }), env, m.fetcher, at)).status, 400);
  const replaced = rankMock({ rpc:{ is_game_session_active:false } });
  assert.equal((await handleSave(new Request('https://api.test/save?operation=backups&save_ver=4', { headers:auth }), env, replaced.fetcher, at)).status, 409);
  assert.equal(replaced.calls.some(([url]) => url.includes('save_backups')), false);
});
test('#91: restore goes through the server function with the session and revision, without a currency check', async () => {
  const data = save({ gold:9e9 });
  const m = rankMock({ rpc:{ restore_game_save:{ conflict:false, revision:9, server_time:'2026-11-24T00:00:00Z', data } } });
  const r = await handleSave(post({ backup_id:7, base_revision:8 }, '?operation=restore'), env, m.fetcher, at);
  assert.equal(r.status, 200);
  assert.equal((await r.json()).revision, 9);
  assert.deepEqual(JSON.parse(m.rpcCall('restore_game_save')[1].body), { p_user_id:uid, p_session_id:sessionId, p_backup_id:7, p_base_revision:8 });
  assert.equal(m.rpcCall('record_cheat_flag'), undefined);
  assert.equal(m.rpcCall('record_scores'), undefined);
  for (const [outcome, status] of [[{ error:'backup_not_found' }, 404], [{ error:'session_replaced' }, 409], [{ conflict:true, revision:10 }, 409], [{ error:'rate_limited', retry_after_ms:800 }, 429]]) {
    assert.equal((await handleSave(post({ backup_id:7, base_revision:8 }, '?operation=restore'), env, rankMock({ rpc:{ restore_game_save:outcome } }).fetcher)).status, status);
  }
  for (const bad of [{ backup_id:'7', base_revision:8 }, { backup_id:0, base_revision:8 }, { backup_id:7 }]) {
    assert.equal((await handleSave(post(bad, '?operation=restore'), env, m.fetcher, at)).status, 400);
  }
  assert.equal((await handleSave(new Request('https://api.test/save?operation=restore', { headers:auth }), env, m.fetcher, at)).status, 405);
});
test('#91: after a restore the currency bound ignores snapshots from before it', async () => {
  // The old timeline spent the gold the restore brought back; comparing against it would look like a huge gain.
  const restoredAt = '2026-11-23T23:58:00Z';
  const seen = [];
  const backups = url => {
    seen.push(url);
    const since = url.searchParams.getAll('server_saved_at').find(v => v.startsWith('gte.'));
    if (!since) return old(save({ gold:1000 }), 15);
    return url.searchParams.getAll('server_saved_at').some(v => v.startsWith('lte.')) ? [] : [{ data:save({ gold:5e8 }), server_saved_at:restoredAt }];
  };
  const fetcher = rankMock({ backups }).fetcher;
  const m = { calls:[] };
  const wrapped = async (url, opts) => { m.calls.push(url); return url.includes('/rest/v1/profiles?') ? Response.json([{ restored_at:restoredAt }]) : fetcher(url, opts); };
  assert.equal((await handleSave(post({ base_revision:9, save_ver:4, data:save({ gold:5e8 + 1000 }) }), env, wrapped, at)).status, 200);
  assert.equal(m.calls.some(url => url.endsWith('/rpc/record_cheat_flag')), false);
  assert.deepEqual(seen[0].searchParams.getAll('server_saved_at'), ['lte.2026-11-23T23:50:00.000Z', 'gte.' + restoredAt]);
  // Without a restore the same gain is caught against the old snapshot.
  const plain = rankMock({ backups });
  await handleSave(post({ base_revision:9, save_ver:4, data:save({ gold:5e8 + 1000 }) }), env, plain.fetcher, at);
  assert.equal(JSON.parse(plain.rpcCall('record_cheat_flag')[1].body).p_detail.currency, 'gold');
});
test('#91: the link reward mail is paid to linked accounts only', async () => {
  const { LINK_MAIL } = await import('../../src/rules.js');
  const mail = claimed => ({ seeded:true, items:[{ id:LINK_MAIL.id, claimed, rewards:LINK_MAIL.rewards }] });
  for (const anonymous of [false, true]) {
    // A minute after the last save: the 2-minute floor allows a few dozen star of play (GS-022: no region-boss
    // loop), the mail another 1,000 for a linked account only.
    const m = rankMock({ anonymous, backups:() => old(save({ star:0, mail:mail(false) }), 1) });
    await handleSave(post({ base_revision:1, save_ver:4, data:save({ star:1020, mail:mail(true) }) }), env, m.fetcher, at);
    assert.equal(!!m.rpcCall('record_cheat_flag'), anonymous);
  }
});

test('#103: an unexpected failure logs one line and still answers a generic 503', async t => {
  const logged = t.mock.method(console, 'error', () => {});
  const fetcher = async () => { throw new Error('db exploded at secret-host:5432'); };
  const r = await handleSave(new Request('https://api.test/save?save_ver=4', { headers:auth }), env, fetcher);
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { error:'service_unavailable' }, 'nothing internal in the reply');
  assert.equal(logged.mock.callCount(), 1);
  assert.match(String(logged.mock.calls[0].arguments[1]), /db exploded/);
});

test('GS-070: client errors are recorded for the verified account through the service-role function', async () => {
  const m = mock({ recorded:true, id:1 });
  const req = (body, method = 'POST') => new Request('https://api.test/save?operation=client_error', { method, headers:auth, ...(method === 'POST' ? { body:JSON.stringify(body) } : {}) });
  const good = { user_id:'other', signature:'0a1b2c3d4e5f6a7b', message:'TypeError: x is undefined', stack:'TypeError\n  at frame (game.js:1:2)', app_version:'0.1.38', screen:'battle', user_agent:'Mozilla/5.0' };
  const r = await handleSave(req(good), env, m.fetcher);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { recorded:true, id:1 });
  const [url, opts] = m.calls.find(([u]) => u.includes('/rpc/'));
  assert.ok(url.endsWith('/rest/v1/rpc/record_client_error'));
  assert.equal(opts.headers.Authorization, 'Bearer private-key');
  assert.deepEqual(JSON.parse(opts.body), { p_user_id:uid, p_signature:good.signature, p_message:good.message, p_stack:good.stack, p_app_version:'0.1.38', p_screen:'battle', p_user_agent:'Mozilla/5.0' });
  // Only the message and signature are required.
  assert.equal((await handleSave(req({ signature:'abc', message:'boom' }), env, m.fetcher)).status, 200);
});
test('GS-070: malformed or oversized error reports never reach the database; the rate limit answers 429', async () => {
  const m = mock();
  const req = body => new Request('https://api.test/save?operation=client_error', { method:'POST', headers:auth, body:typeof body === 'string' ? body : JSON.stringify(body) });
  for (const body of ['{', { message:'boom' }, { signature:'ABC', message:'boom' }, { signature:'abc' }, { signature:'abc', message:'m'.repeat(501) },
    { signature:'abc', message:'boom', stack:'s'.repeat(2001) }, { signature:'abc', message:'boom', screen:7 }, { signature:'abc', message:'boom', pad:'p'.repeat(5000) }]) {
    assert.ok([400].includes((await handleSave(req(body), env, m.fetcher)).status), JSON.stringify(body).slice(0, 60));
  }
  assert.equal((await handleSave(new Request('https://api.test/save?operation=client_error', { headers:auth }), env, m.fetcher)).status, 405);
  assert.equal(m.calls.filter(([url]) => url.includes('/rpc/')).length, 0);
  const limited = mock({ error:'rate_limited' });
  assert.equal((await handleSave(req({ signature:'abc', message:'boom' }), env, limited.fetcher)).status, 429);
  const duplicate = mock({ recorded:false, reason:'duplicate' });
  assert.equal((await handleSave(req({ signature:'abc', message:'boom' }), env, duplicate.fetcher)).status, 200);
});
test('GS-071: behaviour events are recorded for the verified account through the service-role function', async () => {
  const m = mock({ recorded:2 });
  const req = body => new Request('https://api.test/save?operation=events', { method:'POST', headers:auth, body:typeof body === 'string' ? body : JSON.stringify(body) });
  const events = [{ name:'session_start', detail:{ stage:3 }, at:'2026-11-28T00:00:00.000Z' }, { name:'first_run' }];
  const r = await handleSave(req({ app_version:'0.1.44', events }), env, m.fetcher);
  assert.equal(r.status, 200);
  const [url, opts] = m.calls.find(([u]) => u.includes('/rpc/'));
  assert.ok(url.endsWith('/rest/v1/rpc/record_game_events'));
  assert.equal(opts.headers.Authorization, 'Bearer private-key');
  assert.deepEqual(JSON.parse(opts.body), { p_user_id:uid, p_app_version:'0.1.44', p_events:[events[0], { name:'first_run', detail:{}, at:null }] });
  const bad = mock();
  for (const body of ['{', {}, { events:[] }, { events:[{ name:'purchase' }] }, { events:[{ name:'summon', detail:'x' }] }, { events:[{ name:'summon', detail:{ p:'p'.repeat(200) } }] },
    { events:Array(51).fill({ name:'summon' }) }, { app_version:7, events:[{ name:'summon' }] }, { events:[{ name:'summon', at:5 }] }, { events:[{ name:'summon' }], pad:'p'.repeat(9000) }]) {
    assert.equal((await handleSave(req(body), env, bad.fetcher)).status, 400, JSON.stringify(body).slice(0, 60));
  }
  assert.equal((await handleSave(new Request('https://api.test/save?operation=events', { headers:auth }), env, bad.fetcher)).status, 405);
  assert.equal(bad.calls.filter(([u]) => u.includes('/rpc/')).length, 0);
  assert.equal((await handleSave(req({ events:[{ name:'summon' }] }), env, mock({ error:'rate_limited' }).fetcher)).status, 429);
});
test('#228: the handler accepts exactly the event names the latest game_events migration allows', async () => {
  const dir = new URL('../migrations/', import.meta.url);
  const latest = readdirSync(dir).sort().map(f => readFileSync(new URL(f, dir), 'utf8'))
    .filter(sql => sql.includes('game_events_name_check check')).pop();
  const names = [...latest.slice(latest.indexOf('game_events_name_check check')).split(');')[0].matchAll(/'([a-z_]+)'/g)].map(x => x[1]);
  assert.ok(names.includes('dungeon_enter'), names.join());
  const req = body => new Request('https://api.test/save?operation=events', { method:'POST', headers:auth, body:JSON.stringify(body) });
  const details = { mission_claim:{ board:'weekly' }, tab_view:{ tab:'train' } };
  for (const [name] of Object.entries(details)) assert.ok(names.includes(name), name);
  for (const name of names) assert.equal((await handleSave(req({ events:[{ name, detail:details[name] }] }), env, mock({ recorded:1 }).fetcher)).status, 200, name);
  const malformed = mock({ recorded:1 });
  for (const event of [
    { name:'mission_claim' }, { name:'mission_claim', detail:{ board:'monthly' } },
    { name:'mission_claim', detail:{ board:'weekly', missionId:'extra' } },
    { name:'tab_view', detail:{ tab:'mail' } }, { name:'tab_view', detail:{ tab:'train', url:'/private' } },
  ]) assert.equal((await handleSave(req({ events:[event] }), env, malformed.fetcher)).status, 400);
  assert.equal(malformed.calls.filter(([u]) => u.includes('/rpc/')).length, 0);
  assert.equal((await handleSave(req({ events:[{ name:'dungeon_clear' }] }), env, mock({ recorded:1 }).fetcher)).status, 400);
});
test('GS-007: ping answers the active check and server clock without reading the save', async () => {
  const calls = [];
  const fetcher = active => async url => { calls.push(url); return url.endsWith('/auth/v1/user') ? Response.json({ id:uid }) : Response.json(active); };
  const ping = (method = 'GET') => new Request('https://api.test/save?operation=ping', { method, headers:auth });
  const ok = await handleSave(ping(), env, fetcher(true), () => Date.parse('2026-11-30T00:00:00Z'));
  assert.equal(ok.status, 200);
  const body = await ok.json();
  assert.deepEqual(body, { active:true, server_time:'2026-11-30T00:00:00.000Z' });
  assert.equal('data' in body || 'save' in body, false);
  assert.ok(calls.some(u => u.endsWith('/rpc/is_game_session_active')));
  assert.equal(calls.some(u => u.includes('/rest/v1/saves')), false, 'ping must not read the save');
  const replaced = await handleSave(ping(), env, fetcher(false));
  assert.equal(replaced.status, 409);
  assert.equal((await replaced.json()).error, 'session_replaced');
  assert.equal((await handleSave(ping('POST'), env, fetcher(true))).status, 405);
});
test('#92: a stage jump faster than any real play and training never paid for are flagged; the save still lands', async () => {
  const m = rankMock({ backups:() => old(save({ gold:1000 }), 15) });
  // 15 minutes allow at most about 390 steps even at the bare minimum step time; 12-2 to 40-20 is 578.
  // The training is worth far more gold than the account ever had.
  const next = save({ gold:1000, stage:40, step:20, highest:{ stage:40, step:20 }, train:{ atk:150, hp:0, crit:0, cdmg:0, aspd:0 } });
  const r = await handleSave(post({ base_revision:1, save_ver:4, data:next }), env, m.fetcher, at);
  assert.equal(r.status, 200, 'flags never refuse a save');
  const rules = m.calls.filter(([u]) => u.endsWith('/rpc/record_cheat_flag')).map(([, o]) => JSON.parse(o.body).p_rule);
  assert.ok(rules.includes('progress_pace'), rules);
  assert.ok(rules.includes('train_unpaid'), rules);
  assert.ok(['progress_pace', 'train_unpaid'].includes(JSON.parse(m.rpcCall('record_scores')[1].body).p_flag), 'ranking rows stay hidden');
});
test('#92: honest progress and paid training raise no pace or training flag', async () => {
  const m = rankMock({ backups:() => old(save({ gold:1000000 }), 15) });
  const next = save({ gold:1000000 - 200, stage:12, step:6, highest:{ stage:12, step:5 }, train:{ atk:2, hp:0, crit:0, cdmg:0, aspd:0 } });
  assert.equal((await handleSave(post({ base_revision:1, save_ver:4, data:next }), env, m.fetcher, at)).status, 200);
  assert.equal(m.rpcCall('record_cheat_flag'), undefined);
});
