import { SAVE_MIN_INTERVAL_MS } from './rules.js';
// The save server refuses uploads over 64 KB; #246: past 80% the runtime reports a warning once per page.
export const SAVE_LIMIT_BYTES = 65536;
export const SAVE_WARN_BYTES = Math.floor(SAVE_LIMIT_BYTES * 0.8);
// #240: a 429 is waited out and resent up to this many times, each wait capped at twice the previous one.
export const SAVE_429_RETRIES = 3;
/** Conflict-safe storage transport. The caller owns authentication and conflict UI. */
export function createCloudSync({ endpoint, apiKey, accountId, accessToken, storage, fetcher = fetch, prefix = 'goddess-spring-cloud-v1', clientVersion = null, wait = ms => new Promise(r => setTimeout(r, ms)) }) {
  if (!endpoint || !apiKey || !accountId || !accessToken || !storage) throw new TypeError('missing cloud configuration');
  // Never share pending state or revision between accounts or projects.
  const namespace = `${prefix}:${encodeURIComponent(endpoint)}:${encodeURIComponent(accountId)}`;
  const key = `${namespace}:pending`;
  const metaKey = `${namespace}:meta`;
  // The last upload whose response has not been handled yet (see acknowledgeLanded).
  const sentKey = `${namespace}:sent`;
  let inFlight = null;
  let lastBytes = 0;   // size of the last upload body (#246)
  let meta;
  try { meta = JSON.parse(storage.getItem(metaKey) || '{}'); } catch { meta = {}; }
  if (!Number.isSafeInteger(meta.revision) || meta.revision < 0) meta.revision = 0;
  function saveMeta() { storage.setItem(metaKey, JSON.stringify(meta)); }
  async function headers() {
    const token = await accessToken();
    if (!token) throw new Error('auth_required');
    return { apikey: apiKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  }
  function pending() {
    const raw = storage.getItem(key);
    if (!raw) return null;
    try {
      const value = JSON.parse(raw);
      if (!value || !value.data || typeof value.data !== 'object' || Array.isArray(value.data) || !Number.isSafeInteger(value.data.ver)) throw new Error();
      return value;
    } catch { throw new Error('invalid_pending_save'); }
  }
  function stage(data, deviceId = null) {
    if (!data || typeof data !== 'object' || Array.isArray(data) || !Number.isSafeInteger(data.ver) || data.ver < 0) throw new TypeError('invalid_save');
    // Serialize before storing so later mutation cannot alter an in-flight snapshot.
    const raw = JSON.stringify({ data, deviceId });
    storage.setItem(key, raw);
  }
  async function activate(replace) {
    if (typeof replace !== 'boolean') throw new TypeError('invalid_session_claim');
    const r = await fetcher(`${endpoint}?operation=activate`, { method:'POST', headers:await headers(), body:JSON.stringify({replace}) });
    if (r.status === 409) throw new Error('session_replaced');
    if (!r.ok) throw new Error(`cloud_activate_${r.status}`);
    const result = await r.json();
    if (result.active !== true) throw new Error('invalid_activation_response');
    return result;
  }
  async function readServer(saveVer) {
    if (!Number.isSafeInteger(saveVer) || saveVer < 0) throw new TypeError('invalid_save_version');
    const r = await fetcher(`${endpoint}?save_ver=${saveVer}`, { headers: await headers() });
    if (!r.ok) {
      if (r.status === 409) { const result = await r.json(); throw new Error(result.error === 'session_replaced' ? 'session_replaced' : 'newer_save_version'); }
      throw new Error(`cloud_read_${r.status}`);
    }
    return await r.json();
  }
  // GS-007: the periodic session check. Resolves { active, server_time } without the save data.
  async function ping() {
    const r = await fetcher(`${endpoint}?operation=ping`, { headers: await headers() });
    if (r.status === 409) throw new Error('session_replaced');
    if (!r.ok) throw new Error(`cloud_ping_${r.status}`);
    const result = await r.json();
    if (result.active !== true) throw new Error('invalid_ping_response');
    return result;
  }
  async function flush({ keepalive = false } = {}) {
    if (inFlight) return inFlight;
    const raw = storage.getItem(key);
    if (!raw) return { status: 'clean', revision: meta.revision };
    const entry = pending();
    // client_version is the app build (#37), separate from save_ver; the server refuses builds below its minimum.
    const payload = JSON.stringify({ base_revision: meta.revision, save_ver: entry.data.ver, data: entry.data, device_id: entry.deviceId, ...(clientVersion ? { client_version: clientVersion } : {}) });
    lastBytes = new TextEncoder().encode(payload).byteLength;
    if (lastBytes > SAVE_LIMIT_BYTES) throw new Error('save_too_large');
    inFlight = (async () => {
      const init = { method: 'POST', headers: await headers(), body: payload, keepalive };
      try { storage.setItem(sentKey, payload); } catch { /* Recognition is best effort; the upload still proceeds. */ }
      let r = await fetcher(endpoint, init);
      // #92/#240: too soon after the last save. Wait out what the server says is left and send again, up to
      // SAVE_429_RETRIES times; the n-th wait is capped at SAVE_MIN_INTERVAL_MS * 2^n (2 s, 4 s, 8 s), so a burst
      // of taps backs off instead of giving up. A refusal after the last try throws below and the snapshot stays
      // queued for the runtime's next attempt.
      for (let attempt = 0; r.status === 429 && attempt < SAVE_429_RETRIES; attempt++) {
        const limited = await r.json().catch(() => ({}));
        const ms = Number(limited.retry_after_ms);
        const cap = SAVE_MIN_INTERVAL_MS * 2 ** attempt;
        await wait(Number.isFinite(ms) && ms >= 0 ? Math.min(ms, cap) : cap);
        r = await fetcher(endpoint, { ...init, headers: await headers() });
      }
      if (storage.getItem(sentKey) === payload) storage.removeItem(sentKey);
      if (r.status === 409) { const result = await r.json(); return { ...result, status: result.error === 'session_replaced' ? 'session_replaced' : 'conflict' }; }
      if (r.status === 426) {
        // The pending snapshot stays queued for the updated build to upload; never retry from this build.
        const result = await r.json().catch(() => ({}));
        if (result.error === 'CLIENT_VERSION_UNSUPPORTED') return { status: 'client_outdated', minClientVersion: result.minClientVersion };
      }
      if (!r.ok) throw new Error(`cloud_write_${r.status}`);
      const result = await r.json();
      if (!Number.isSafeInteger(result.revision) || result.revision <= meta.revision) throw new Error('invalid_server_revision');
      meta.revision = result.revision;
      // Persist revision first: if storage fails, the pending data remains for recovery.
      saveMeta();
      if (storage.getItem(key) === raw) storage.removeItem(key);
      return { status: storage.getItem(key) ? 'pending' : 'synced', revision: meta.revision, serverTime: result.server_time };
    })();
    try { return await inFlight; } finally { inFlight = null; }
  }
  function adoptRevision(revision) {
    if (!Number.isSafeInteger(revision) || revision < 0) throw new TypeError('invalid_server_revision');
    if (pending()) throw new Error('pending_save_exists');
    meta.revision = revision;
    saveMeta();
  }
  function rebasePending(revision) {
    if (!pending()) throw new Error('no_pending_save');
    if (!Number.isSafeInteger(revision) || revision < 0) throw new TypeError('invalid_server_revision');
    meta.revision = revision;
    saveMeta();
  }
  // A keepalive upload on page exit can land on the server after the page has unloaded, leaving
  // the queue with a stale revision. Recognize our own landed write and adopt its revision:
  // - the recorded in-flight upload was applied exactly on top of our revision with the same data;
  //   any pending snapshot was staged later on this device, so it stays queued on the new revision;
  // - or the server holds exactly the pending snapshot at a newer revision; the entry is dropped.
  // Data is compared structurally because the server stores jsonb, which may reorder object keys.
  function acknowledgeLanded(save) {
    if (!save || !Number.isSafeInteger(save.revision) || save.revision <= meta.revision) return false;
    let sent = null;
    try { sent = JSON.parse(storage.getItem(sentKey) || 'null'); } catch { /* Ignore an unreadable record. */ }
    const raw = storage.getItem(key);
    const entry = raw ? pending() : null;
    const ours = sent && sent.base_revision === meta.revision && save.revision === meta.revision + 1
      && sameJson(sent.data, save.data) && (sent.device_id ?? null) === (save.device_id ?? null);
    const same = entry && sameJson(entry.data, save.data) && (entry.deviceId ?? null) === (save.device_id ?? null);
    if (!ours && !same) return false;
    meta.revision = save.revision;
    saveMeta();
    storage.removeItem(sentKey);
    if (same && storage.getItem(key) === raw) storage.removeItem(key);
    return true;
  }
  function discardPending() { storage.removeItem(key); }
  async function leaderboard(board) {
    const r = await fetcher(`${endpoint}?operation=leaderboard&board=${encodeURIComponent(board)}`, { headers: await headers() });
    if (!r.ok) throw new Error(`cloud_leaderboard_${r.status}`);
    return await r.json();
  }
  // Resolves { nickname, temporary }; the server makes a temporary 'u_…' name on the first ask.
  async function nickname() {
    const r = await fetcher(`${endpoint}?operation=nickname`, { headers: await headers() });
    if (!r.ok) throw new Error(`cloud_nickname_${r.status}`);
    return await r.json();
  }
  // Resolves { nickname } or { error, message? }; the server owns the naming rules.
  async function setNickname(nickname) {
    const r = await fetcher(`${endpoint}?operation=nickname`, { method: 'POST', headers: await headers(), body: JSON.stringify({ nickname }) });
    const result = await r.json().catch(() => ({}));
    return r.ok ? result : { error: result.error || `http_${r.status}`, message: result.message };
  }
  // #34: permanent deletion on the server, then this device forgets the account's queue and revision.
  async function deleteAccount() {
    const r = await fetcher(`${endpoint}?operation=delete_account`, { method: 'POST', headers: await headers(), body: JSON.stringify({ confirm: 'delete' }) });
    if (r.status === 409) throw new Error('session_replaced');
    if (!r.ok) throw new Error(`cloud_delete_${r.status}`);
    const result = await r.json();
    if (result.deleted !== true) throw new Error('invalid_delete_response');
    for (const k of [key, metaKey, sentKey]) storage.removeItem(k);
    return true;
  }
  // #91: the latest 10 server snapshots of this save format, newest first: [{ id, saved_at, stage, step, power }].
  async function backups(saveVer) {
    if (!Number.isSafeInteger(saveVer) || saveVer < 0) throw new TypeError('invalid_save_version');
    const r = await fetcher(`${endpoint}?operation=backups&save_ver=${saveVer}`, { headers: await headers() });
    if (r.status === 409) throw new Error('session_replaced');
    if (!r.ok) throw new Error(`cloud_backups_${r.status}`);
    const result = await r.json();
    if (!Array.isArray(result.backups)) throw new Error('invalid_backups_response');
    return result.backups;
  }
  // #91: the server writes the snapshot over the save at our revision; the replaced progress becomes a snapshot.
  // Resolves the restored save data; the caller replaces the local copy and reloads.
  async function restore(backupId) {
    if (pending()) throw new Error('pending_save_exists');
    const body = JSON.stringify({ backup_id: backupId, base_revision: meta.revision });
    let r = await fetcher(`${endpoint}?operation=restore`, { method: 'POST', headers: await headers(), body });
    if (r.status === 429) {
      // #92: the restore usually follows the upload of current progress within the save interval; wait it out once.
      const limited = await r.json().catch(() => ({}));
      const ms = Number(limited.retry_after_ms);
      await wait(Number.isFinite(ms) && ms >= 0 ? Math.min(ms, SAVE_MIN_INTERVAL_MS) : SAVE_MIN_INTERVAL_MS);
      r = await fetcher(`${endpoint}?operation=restore`, { method: 'POST', headers: await headers(), body });
    }
    const result = await r.json().catch(() => ({}));
    if (r.status === 409) throw new Error(result.error === 'session_replaced' ? 'session_replaced' : 'conflict');
    if (!r.ok) throw new Error(`cloud_restore_${r.status}`);
    if (!Number.isSafeInteger(result.revision) || result.revision <= meta.revision || !result.data || typeof result.data !== 'object') throw new Error('invalid_server_revision');
    meta.revision = result.revision;
    saveMeta();
    return result.data;
  }
  // #230: the account's verified purchases, [{ receipt_id, product, rewards, granted_at }].
  async function purchases() {
    const r = await fetcher(`${endpoint}?operation=purchases`, { headers: await headers() });
    if (!r.ok) throw new Error(`cloud_purchases_${r.status}`);
    const result = await r.json();
    if (!Array.isArray(result.purchases)) throw new Error('invalid_purchases_response');
    return result.purchases;
  }
  // GS-070: one uncaught error report. Resolves true when the server answered for good (recorded, already known,
  // refused or rate limited), so the device does not send it again; false when it should try another time.
  async function reportError(report) {
    const r = await fetcher(`${endpoint}?operation=client_error`, { method: 'POST', headers: await headers(), body: JSON.stringify(report), keepalive: true });
    return r.status < 500;
  }
  // GS-071: one batch of behaviour events, same answer rule as reportError.
  async function sendEvents(batch) {
    const r = await fetcher(`${endpoint}?operation=events`, { method: 'POST', headers: await headers(), body: JSON.stringify(batch), keepalive: true });
    return r.status < 500;
  }
  return { stage, pending, activate, ping, reportError, sendEvents, deleteAccount, backups, restore, readServer, flush, adoptRevision, rebasePending, acknowledgeLanded, discardPending, leaderboard, nickname, setNickname, purchases, revision: () => meta.revision, lastUploadBytes: () => lastBytes, uploadLimit: SAVE_LIMIT_BYTES, uploadWarn: SAVE_WARN_BYTES };
}

// Exported for the runtime's load check: the server stores jsonb, which may reorder object keys.
export function sameJson(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && sameJson(a[k], b[k]));
}
