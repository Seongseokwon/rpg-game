// Pure request handler; injected dependencies make authentication and error paths testable.
import { HEROES, SLOTS, STAR_MAX, GEAR_BAG_MAX, validGearItem, STAGE_OPEN, POWER_VER, powerV1, powerCeiling, stageScoreOf, nicknameError, tempNickname, MIN_CLIENT_VERSION, clientVersionSupported, ECON_BASELINE_MS, economyViolation, paceViolation, trainViolation, creditedPurchases, PURCHASE_MAIL_PREFIX, ECON_REJECT_FACTOR, TRAIN_KEYS, trainCapLevel, CHEST_MAX, CHEST_FILL_MS, OFFLINE_CAP_HOURS, DUNGEON_TICKETS } from '../../../src/rules.js';
const HERO_IDS = new Set(Object.keys(HEROES));
// GS-071: the behaviour events the game sends (same list as the game_events.name check).
const GAME_EVENTS = new Set(['first_run', 'tutorial_step', 'stage_reach', 'boss_fail', 'summon', 'offline_claim', 'session_start', 'session_end',
  'shop_pack_view', 'shop_pack_tap',   // #196: the star bead package fake shop
  'dungeon_enter',   // #228: the first-session funnel's dungeon step
  'dungeon_result']);   // #228: how a dungeon entry ended (won, shield broken, clear time)
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
// #67: past MAX_SAFE_INTEGER a currency loses precision, which no real save reaches.
const isAmount = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
// Bounds check only the fields a save carries: catches edited localStorage, not every cheat.
let ceiling; // computed on first ranked save (~150ms), then cached for the instance
// #92: the shared top-100 list, per board, for as long as it is fresh. Lives only in this instance, so it costs
// no storage and disappears with the isolate.
const LEADERBOARD_TTL_MS = 30000;
const topCache = new Map();
// Scores for the leaderboard plus the first cheat rule the save breaks (null when clean). Never throws.
export function scoreSave(d) {
  try {
    const power = powerV1(d);
    if (!Number.isFinite(power)) return null;
    ceiling ??= powerCeiling();
    const h = d.highest || {};
    let flag = null;
    if (power > ceiling) flag = ['power_ceiling', { power, ceiling }];
    else if ((h.stage || 0) > STAGE_OPEN || (d.stage || 0) > STAGE_OPEN) flag = ['stage_beyond_open', { highest: h, stage: d.stage }];
    else if ((d.party || []).some(id => !(d.owned && d.owned[id]))) flag = ['party_not_owned', { party: d.party }];
    return { stage: stageScoreOf(d), power, detail: { stage: h.stage || 0, step: h.step || 0, save_ver: d.ver || 0, power_ver: POWER_VER }, flag };
  } catch { return null; }
}
// #67 B-1: the currency gain of the save that just landed against a save at least ECON_BASELINE_MS old (the
// oldest kept one when none is that old), so frequent saves cannot stack allowances. Never throws; null when clean
// or when there is nothing to compare. The save's own rows are read with the caller's token (RLS: own rows only).
// #91: snapshots from before the last restore are another timeline (it may have spent what the restore brought
// back), so only the restored save and later ones count. `linked` pays the link reward to non-guests only.
export async function economyFlag(env, auth, userId, data, nowIso, fetcher = fetch, linked = false) {
  return (await saveFlags(env, auth, userId, data, nowIso, fetcher, linked)).econ;
}
// #230: the account's verified purchases (purchase_grants) through the service-role function. Null on failure.
async function purchaseGrants(env, userId, fetcher) {
  const res = await fetcher(`${env.url}/rest/v1/rpc/list_purchase_grants`, { method: 'POST',
    headers: { apikey: env.serviceKey || '', Authorization: `Bearer ${env.serviceKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_user_id: userId }) });
  if (!res.ok) return null;
  const rows = await res.json();
  return Array.isArray(rows) ? rows : null;
}
const claimedPurchaseIds = d => new Set((isObj(d.mail) && Array.isArray(d.mail.items) ? d.mail.items : [])
  .filter(m => m && m.claimed === true && typeof m.id === 'string' && m.id.startsWith(PURCHASE_MAIL_PREFIX)).map(m => m.id));
// Purchase mails stay in the save once claimed, so only a save that claims one the baseline had not claimed reads
// the grants (creditedPurchases credits nothing else anyway).
const newlyClaimsPurchase = (before, after) => { const was = claimedPurchaseIds(before); return [...claimedPurchaseIds(after)].some(id => !was.has(id)); };
// The baseline above, read once per save, and every rule that compares against it. Never throws; each flag is
// [rule, detail] or null. econ can refuse the save (GS-006); #92's pace and train only flag. `purchases` lists the
// receipt ids this save was credited for (#230), to stamp once the save has landed.
export async function saveFlags(env, auth, userId, data, nowIso, fetcher = fetch, linked = false) {
  const none = { econ: null, pace: null, train: null, purchases: [] };
  try {
    const now = Date.parse(nowIso);
    if (!Number.isFinite(now)) return none;
    const get = async url => {
      const res = await fetcher(url, { headers: { apikey: env.anonKey, Authorization: auth } });
      if (!res.ok) return null;
      const rows = await res.json();
      return Array.isArray(rows) && rows[0] ? rows[0] : null;
    };
    const profile = await get(`${env.url}/rest/v1/profiles?user_id=eq.${userId}&select=restored_at`);
    const since = profile && profile.restored_at ? `&server_saved_at=gte.${encodeURIComponent(profile.restored_at)}` : '';
    const base = `${env.url}/rest/v1/save_backups?user_id=eq.${userId}&select=data,server_saved_at&limit=1`;
    const cutoff = new Date(now - ECON_BASELINE_MS).toISOString();
    const row = await get(`${base}&server_saved_at=lte.${encodeURIComponent(cutoff)}${since}&order=server_saved_at.desc`) || await get(`${base}${since}&order=server_saved_at.asc`);
    if (!row || !row.data || typeof row.data !== 'object') return none;
    const elapsed = now - Date.parse(row.server_saved_at);
    // A failed read credits nothing: a bought pack then waits in the queue like any refused save, never paid twice.
    const grants = newlyClaimsPurchase(row.data, data) ? await purchaseGrants(env, userId, fetcher).catch(() => null) : null;
    const credited = grants ? creditedPurchases(row.data, data, grants, Date.parse(row.server_saved_at),
      profile && profile.restored_at ? Date.parse(profile.restored_at) : null) : [];
    const flag = (rule, check) => { try { const v = check(); return v ? [rule, v] : null; } catch { return null; } };
    return {
      econ: flag('economy_gain', () => economyViolation(row.data, data, elapsed, now, linked, credited)),
      pace: flag('progress_pace', () => paceViolation(row.data, data, elapsed)),
      train: flag('train_unpaid', () => trainViolation(row.data, data, elapsed, now, linked, credited)),
      purchases: credited.map(g => g.receipt_id),
    };
  } catch { return none; }
}
export function validGameData(d) {
  for (const k of ['gold', 'stone', 'star', 'exp', 'protect', 'restore', 'plusTicket', 'safeTicket']) if (k in d && !isAmount(d[k])) return false;
  // GS-006: the remaining fields that feed rewards or power. The game clamps these on load, so a real save fits.
  if ('gachaPity' in d && !isInt(d.gachaPity, 0, 50)) return false;   // PITY_HARD (src/game-data.js)
  if ('train' in d && !(isObj(d.train) && TRAIN_KEYS.every(k => !(k in d.train) || isInt(d.train[k], 0, trainCapLevel(k))))) return false;
  if ('skillLv' in d && !(isObj(d.skillLv) && Object.values(d.skillLv).every(v => isInt(v, 1, 10)))) return false;   // SKILL_LV_MAX
  if ('chestStored' in d && !isInt(d.chestStored, 0, CHEST_MAX)) return false;
  if ('chestAccMs' in d && !(isAmount(d.chestAccMs) && d.chestAccMs <= CHEST_FILL_MS)) return false;
  const po = d.pendingOffline;
  if (po != null && !(isObj(po) && (!('hours' in po) || (isAmount(po.hours) && po.hours <= OFFLINE_CAP_HOURS)))) return false;
  for (const k of ['mission', 'attend', 'dungeon']) if (d[k] != null && !isObj(d[k])) return false;
  if (isObj(d.dungeon) && 'tickets' in d.dungeon && !(isObj(d.dungeon.tickets) && Object.values(d.dungeon.tickets).every(v => isInt(v, 0, DUNGEON_TICKETS)))) return false;
  if ('stage' in d && !isInt(d.stage, 1, 60)) return false;
  if ('step' in d && !isInt(d.step, 1, 20)) return false;
  if ('level' in d && !isInt(d.level, 1, 10000)) return false;
  if ('job' in d && !isInt(d.job, 0, 2)) return false;
  if ('gear' in d) {
    if (!isObj(d.gear)) return false;
    for (const s of SLOTS) if (s in d.gear && !(isObj(d.gear[s]) && isInt(d.gear[s].lv, 0, 25))) return false;
    // Equipped item grade, level and weapon quality feed ranked power.
    for (const s of SLOTS) if (isObj(d.gear[s]) && d.gear[s].item != null && !validGearItem(d.gear[s].item, s)) return false;
  }
  if ('bag' in d && !(Array.isArray(d.bag) && d.bag.length <= GEAR_BAG_MAX && d.bag.every(it => validGearItem(it) && SLOTS.includes(it.slot)))) return false;
  if ('owned' in d) {
    if (!isObj(d.owned)) return false;
    for (const [id, o] of Object.entries(d.owned)) if (!HERO_IDS.has(id) || !isObj(o) || !isInt(o.star, 1, STAR_MAX) || (o.shards != null && !isInt(o.shards, 0, Number.MAX_SAFE_INTEGER))) return false;
  }
  if ('party' in d && !(Array.isArray(d.party) && d.party.length <= 4 && d.party.every(id => HERO_IDS.has(id)))) return false;
  return true;
}

export async function handleSave(request, env, fetcher = fetch, now = Date.now) {
  const origin = request.headers.get('origin');
  const origins = (env.allowedOrigin || '').split(',').map(value => value.trim()).filter(Boolean);
  const allowedOrigin = origin && origins.includes(origin) ? origin : (origin ? '' : (origins[0] || ''));
  const cors = { 'Access-Control-Allow-Origin': allowedOrigin, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Vary': 'Origin' };
  const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
  if (!env.url || !env.anonKey || !env.serviceKey || !env.allowedOrigin) return reply({ error: 'server_not_configured' }, 503);
  if (origin && !allowedOrigin) return reply({ error: 'origin_not_allowed' }, 403);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (request.method !== 'GET' && request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
  const auth = request.headers.get('authorization');
  if (!auth || !/^Bearer \S+$/i.test(auth)) return reply({ error: 'unauthorized' }, 401);
  try {
    const identity = await fetcher(`${env.url}/auth/v1/user`, { headers: { apikey: env.anonKey, Authorization: auth } });
    if (!identity.ok) return reply({ error: 'unauthorized' }, 401);
    const user = await identity.json();
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!user.id || !uuid.test(user.id)) return reply({ error: 'unauthorized' }, 401);
    // The token was verified by /auth/v1/user above before using any claims.
    let sessionId;
    try {
      const part = auth.slice(7).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
      sessionId = JSON.parse(atob(part)).session_id;
    } catch { return reply({ error: 'invalid_session' }, 401); }
    if (typeof sessionId !== 'string' || !uuid.test(sessionId)) return reply({ error: 'invalid_session' }, 401);
    const rpc = async (name, payload) => fetcher(`${env.url}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: { apikey: env.serviceKey || '', Authorization: `Bearer ${env.serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const operation = new URL(request.url).searchParams.get('operation');
    if (operation === 'activate') {
      if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
      const size = Number(request.headers.get('content-length') || 0);
      if (size > 1024) return reply({ error: 'invalid_request' }, 400);
      const data = await request.arrayBuffer();
      if (data.byteLength > 1024) return reply({ error: 'invalid_request' }, 400);
      let claim;
      try { claim = JSON.parse(new TextDecoder().decode(data)); } catch { return reply({ error: 'invalid_json' }, 400); }
      if (!claim || typeof claim.replace !== 'boolean') return reply({ error: 'invalid_request' }, 400);
      const result = await rpc('claim_game_session', {p_user_id:user.id, p_session_id:sessionId, p_replace:claim.replace});
      if (!result.ok) return reply({ error: 'storage_error' }, 502);
      return await result.json() ? reply({ active: true }) : reply({ error: 'session_replaced' }, 409);
    }
    if (operation === 'ping') {
      // GS-007: the 15-second session check needs only "still the active session?" and the server clock, not the save.
      if (request.method !== 'GET') return reply({ error: 'method_not_allowed' }, 405);
      const active = await rpc('is_game_session_active', { p_user_id: user.id, p_session_id: sessionId });
      if (!active.ok) return reply({ error: 'storage_error' }, 502);
      if (!await active.json()) return reply({ error: 'session_replaced' }, 409);
      return reply({ active: true, server_time: new Date(now()).toISOString() });
    }
    if (operation === 'leaderboard') {
      if (request.method !== 'GET') return reply({ error: 'method_not_allowed' }, 405);
      const board = new URL(request.url).searchParams.get('board');
      if (board !== 'stage' && board !== 'power') return reply({ error: 'invalid_request' }, 400);
      // #92: the top-100 list is the same for every caller, so one short-lived copy per board serves every
      // request this instance handles and the database skips the scan. `me` and `near` are per caller, so they
      // are always computed. A ranking at most LEADERBOARD_TTL_MS stale is fine: saves land continuously.
      const cached = topCache.get(board);
      const fresh = cached && now() - cached.at < LEADERBOARD_TTL_MS;
      const result = await rpc('get_leaderboard', { p_board: board, p_user_id: user.id, p_with_top: !fresh });
      if (!result.ok) return reply({ error: 'storage_error' }, 502);
      const body = await result.json();
      if (fresh) body.top = cached.top;
      else topCache.set(board, { at: now(), top: body.top });
      return reply({ ...body, guest: user.is_anonymous === true });
    }
    if (operation === 'nickname') {
      // GET: the current name, made on first ask as a temporary 'u_…' name for the new-player guide.
      if (request.method === 'GET') {
        const result = await rpc('ensure_nickname', { p_user_id: user.id });
        if (!result.ok) return reply({ error: 'storage_error' }, 502);
        const nickname = await result.json();
        return reply({ nickname, temporary: tempNickname(nickname) });
      }
      if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
      // Guests may pick a name too (owner decision, reverses #34); their scores still stay off the board (scoreSave below).
      const data = await request.arrayBuffer();
      if (data.byteLength > 1024) return reply({ error: 'invalid_request' }, 400);
      let body;
      try { body = JSON.parse(new TextDecoder().decode(data)); } catch { return reply({ error: 'invalid_json' }, 400); }
      const nickname = typeof body?.nickname === 'string' ? body.nickname.trim() : '';
      const problem = nicknameError(nickname);
      if (problem) return reply({ error: 'invalid_nickname', message: problem }, 400);
      const result = await rpc('set_nickname', { p_user_id: user.id, p_nickname: nickname });
      if (!result.ok) return reply({ error: 'storage_error' }, 502);
      return await result.json() === 'taken' ? reply({ error: 'nickname_taken' }, 409) : reply({ nickname });
    }
    if (operation === 'delete_account') {
      // #34: permanent deletion. Every game table references auth.users on delete cascade, so removing
      // the auth user also removes the save, backups, sessions, activity, ranking and cheat records.
      if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
      const data = await request.arrayBuffer();
      if (data.byteLength > 1024) return reply({ error: 'invalid_request' }, 400);
      let body;
      try { body = JSON.parse(new TextDecoder().decode(data)); } catch { return reply({ error: 'invalid_json' }, 400); }
      if (body?.confirm !== 'delete') return reply({ error: 'invalid_request' }, 400);
      // A device that was logged out by a newer login cannot delete the account with its stale token.
      const active = await rpc('is_game_session_active', { p_user_id: user.id, p_session_id: sessionId });
      if (!active.ok) return reply({ error: 'storage_error' }, 502);
      if (!await active.json()) return reply({ error: 'session_replaced' }, 409);
      const removed = await fetcher(`${env.url}/auth/v1/admin/users/${user.id}`, { method: 'DELETE', headers: { apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}` } });
      if (!removed.ok && removed.status !== 404) return reply({ error: 'storage_error' }, 502);
      return reply({ deleted: true });
    }
    if (operation === 'backups') {
      // #91: the latest 10 snapshots of this save format (older formats cannot be written back over a newer save).
      if (request.method !== 'GET') return reply({ error: 'method_not_allowed' }, 405);
      const saveVer = new URL(request.url).searchParams.get('save_ver');
      if (!saveVer || !/^(0|[1-9]\d{0,8})$/.test(saveVer)) return reply({ error: 'invalid_save_version' }, 400);
      const active = await rpc('is_game_session_active', { p_user_id: user.id, p_session_id: sessionId });
      if (!active.ok) return reply({ error: 'storage_error' }, 502);
      if (!await active.json()) return reply({ error: 'session_replaced' }, 409);
      const result = await fetcher(`${env.url}/rest/v1/save_backups?user_id=eq.${user.id}&save_ver=eq.${saveVer}&select=id,data,server_saved_at&order=created_at.desc,id.desc&limit=10`, { headers: { apikey: env.anonKey, Authorization: auth } });
      if (!result.ok) return reply({ error: 'storage_error' }, 502);
      const rows = await result.json();
      return reply({ backups: rows.map(({ id, data, server_saved_at }) => {
        let power = null;
        try { power = Math.round(powerV1(data)); } catch { /* an unreadable snapshot is listed without power */ }
        return { id, saved_at: server_saved_at, stage: data?.stage ?? null, step: data?.step ?? null, power: Number.isFinite(power) ? power : null };
      }) });
    }
    if (operation === 'restore') {
      if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength > 1024) return reply({ error: 'invalid_request' }, 400);
      let body;
      try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return reply({ error: 'invalid_json' }, 400); }
      if (!body || !Number.isSafeInteger(body.backup_id) || body.backup_id <= 0 || !Number.isSafeInteger(body.base_revision) || body.base_revision < 0) return reply({ error: 'invalid_request' }, 400);
      const result = await rpc('restore_game_save', { p_user_id: user.id, p_session_id: sessionId, p_backup_id: body.backup_id, p_base_revision: body.base_revision });
      if (!result.ok) return reply({ error: 'storage_error' }, 502);
      const outcome = await result.json();
      if (outcome.error === 'backup_not_found') return reply(outcome, 404);
      if (outcome.error === 'rate_limited') return reply(outcome, 429);   // #92 applies to restores too
      // The snapshot came from the server's own history, so no currency bound or ranking runs on this write.
      return reply(outcome, outcome.conflict || outcome.error === 'session_replaced' ? 409 : 200);
    }
    if (operation === 'client_error') {
      // GS-070: an uncaught error from the player's device. Any session of the account may report (a replaced
      // device's error is still worth knowing); the database keeps one row per error and limits the rate.
      if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
      if (Number(request.headers.get('content-length') || 0) > 4096) return reply({ error: 'invalid_request' }, 400);
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength > 4096) return reply({ error: 'invalid_request' }, 400);
      let body;
      try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return reply({ error: 'invalid_json' }, 400); }
      const text = (v, max, optional = true) => (v == null && optional) || (typeof v === 'string' && v.length <= max);
      if (!body || typeof body.signature !== 'string' || !/^[0-9a-z]{1,64}$/.test(body.signature) || !text(body.message, 500, false)
        || !text(body.stack, 2000) || !text(body.app_version, 32) || !text(body.screen, 32) || !text(body.user_agent, 256)) return reply({ error: 'invalid_request' }, 400);
      const result = await rpc('record_client_error', { p_user_id: user.id, p_signature: body.signature, p_message: body.message,
        p_stack: body.stack ?? null, p_app_version: body.app_version ?? null, p_screen: body.screen ?? null, p_user_agent: body.user_agent ?? null });
      if (!result.ok) return reply({ error: 'storage_error' }, 502);
      const outcome = await result.json();
      return reply(outcome, outcome.error === 'rate_limited' ? 429 : 200);
    }
    if (operation === 'events') {
      // GS-071: a batch of behaviour events from the device. Any session of the account may send; the database
      // checks names and detail size and limits the rate.
      if (request.method !== 'POST') return reply({ error: 'method_not_allowed' }, 405);
      if (Number(request.headers.get('content-length') || 0) > 8192) return reply({ error: 'invalid_request' }, 400);
      const bytes = await request.arrayBuffer();
      if (bytes.byteLength > 8192) return reply({ error: 'invalid_request' }, 400);
      let body;
      try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return reply({ error: 'invalid_json' }, 400); }
      const events = body?.events;
      if (!Array.isArray(events) || !events.length || events.length > 50 || (body.app_version != null && (typeof body.app_version !== 'string' || body.app_version.length > 32))
        || !events.every(e => isObj(e) && GAME_EVENTS.has(e.name) && (e.detail == null || (isObj(e.detail) && JSON.stringify(e.detail).length <= 200)) && (e.at == null || typeof e.at === 'string'))) return reply({ error: 'invalid_request' }, 400);
      const result = await rpc('record_game_events', { p_user_id: user.id, p_app_version: body.app_version ?? null,
        p_events: events.map(e => ({ name: e.name, detail: e.detail ?? {}, at: typeof e.at === 'string' ? e.at.slice(0, 40) : null })) });
      if (!result.ok) return reply({ error: 'storage_error' }, 502);
      const outcome = await result.json();
      return reply(outcome, outcome.error === 'rate_limited' ? 429 : 200);
    }
    if (operation === 'purchases') {
      // #230: the account's verified purchases; the game turns each into a `purchase:<receipt>` mail once.
      if (request.method !== 'GET') return reply({ error: 'method_not_allowed' }, 405);
      const result = await rpc('list_purchase_grants', { p_user_id: user.id });
      if (!result.ok) return reply({ error: 'storage_error' }, 502);
      const rows = await result.json();
      return reply({ purchases: (Array.isArray(rows) ? rows : []).map(g => ({ receipt_id: g.receipt_id, product: g.product, rewards: g.rewards, granted_at: g.granted_at })) });
    }
    if (operation !== null) return reply({ error: 'invalid_request' }, 400);
    if (request.method === 'GET') {
      const active = await rpc('is_game_session_active', {p_user_id:user.id, p_session_id:sessionId});
      if (!active.ok) return reply({ error: 'storage_error' }, 502);
      if (!await active.json()) return reply({ error: 'session_replaced' }, 409);
      const clientVersion = new URL(request.url).searchParams.get('save_ver');
      if (!clientVersion || !/^(0|[1-9]\d*)$/.test(clientVersion) || !Number.isSafeInteger(Number(clientVersion))) return reply({ error: 'invalid_save_version' }, 400);
      const result = await fetcher(`${env.url}/rest/v1/saves?user_id=eq.${user.id}&select=revision,save_ver,data,device_id,server_saved_at`, { headers: { apikey: env.anonKey, Authorization: auth } });
      if (!result.ok) return reply({ error: 'storage_error' }, 502);
      const rows = await result.json();
      if (rows[0] && rows[0].save_ver > Number(clientVersion)) return reply({ error: 'newer_save_version', server_time: new Date().toISOString() }, 409);
      return reply({ save: rows[0] ?? null, server_time: new Date().toISOString() });
    }
    if (Number(request.headers.get('content-length') || 0) > 65536) return reply({ error: 'save_too_large' }, 413);
    const bytes = await request.arrayBuffer();
    if (bytes.byteLength > 65536) return reply({ error: 'save_too_large' }, 413);
    let body;
    try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return reply({ error: 'invalid_json' }, 400); }
    if (!body || !Number.isSafeInteger(body.base_revision) || body.base_revision < 0 || !Number.isSafeInteger(body.save_ver) || body.save_ver < 0 || !body.data || typeof body.data !== 'object' || Array.isArray(body.data) || body.data.ver !== body.save_ver || (body.device_id != null && (typeof body.device_id !== 'string' || body.device_id.length > 128))) return reply({ error: 'invalid_save' }, 400);
    // #37: old app builds must not overwrite saves written by a newer format; they are told to update.
    if (!clientVersionSupported(body.client_version)) return reply({ error: 'CLIENT_VERSION_UNSUPPORTED', minClientVersion: MIN_CLIENT_VERSION }, 426);
    if (!validGameData(body.data)) return reply({ error: 'invalid_game_data' }, 422);
    // GS-006 (#146): the currency bound runs before the write. At ECON_REJECT_FACTOR times the bound or more the save
    // is refused (the device keeps it queued; it fits once enough real time has passed), below that it only flags.
    const { econ, pace, train, purchases } = await saveFlags(env, auth, user.id, body.data, new Date(now()).toISOString(), fetcher, user.is_anonymous !== true);
    if (econ && econ[1].gain >= ECON_REJECT_FACTOR * econ[1].limit) {
      await rpc('record_cheat_flag', { p_user_id: user.id, p_rule: econ[0], p_detail: { ...econ[1], rejected: true } }).catch(() => {});
      return reply({ error: 'economy_rejected' }, 422);
    }
    const result = await rpc('write_game_save', { p_user_id: user.id, p_session_id: sessionId, p_base_revision: body.base_revision, p_save_ver: body.save_ver, p_data: body.data, p_device_id: body.device_id ?? null });
    if (!result.ok) return reply({ error: 'storage_error' }, 502);
    const outcome = await result.json();
    if (!outcome.conflict && !outcome.error) {
      // #230: stamp the credited purchases with this save's server time, so a later save cannot be credited for
      // them again against a newer baseline. Best effort like the rest: the save has landed.
      // A failed stamp leaves credited_at null (credited again until stamped), so it is logged; the next save that
      // is credited for the grant stamps it again.
      if (purchases.length) {
        const stamp = await rpc('mark_purchases_credited', { p_user_id: user.id, p_receipt_ids: purchases, p_at: outcome.server_time ?? new Date(now()).toISOString() }).catch(() => null);
        if (!stamp || !stamp.ok) console.error('mark_purchases_credited failed', purchases);
      }
      // Ranking and cheat flags are best effort: a failure here must never fail the save that already landed.
      for (const f of [econ, pace, train]) if (f) await rpc('record_cheat_flag', { p_user_id: user.id, p_rule: f[0], p_detail: f[1] }).catch(() => {});
      const score = user.is_anonymous !== true && scoreSave(body.data);
      const flag = score && (score.flag || econ || pace || train);
      if (score) await rpc('record_scores', { p_user_id: user.id, p_stage: score.stage, p_power: score.power, p_detail: score.detail,
        p_flag: flag ? flag[0] : null, p_flag_detail: flag ? flag[1] : null }).catch(() => {});
    }
    if (outcome.error === 'rate_limited') return reply(outcome, 429);   // #92: frequency limit, not a cheat verdict
    return reply(outcome, outcome.conflict || outcome.error === 'session_replaced' ? 409 : 200);
  } catch (err) {
    // #103: leave a line in the function log; the reply stays generic so nothing internal leaks.
    console.error('save handler failed:', err);
    return reply({ error: 'service_unavailable' }, 503);
  }
}
