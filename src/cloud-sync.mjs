/** Conflict-safe storage transport. The caller owns authentication and conflict UI. */
export function createCloudSync({ endpoint, apiKey, accountId, accessToken, storage, fetcher = fetch, prefix = 'goddess-spring-cloud-v1' }) {
  if (!endpoint || !apiKey || !accountId || !accessToken || !storage) throw new TypeError('missing cloud configuration');
  // Never share pending state or revision between accounts or projects.
  const namespace = `${prefix}:${encodeURIComponent(endpoint)}:${encodeURIComponent(accountId)}`;
  const key = `${namespace}:pending`;
  const metaKey = `${namespace}:meta`;
  let inFlight = null;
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
  async function flush({ keepalive = false } = {}) {
    if (inFlight) return inFlight;
    const raw = storage.getItem(key);
    if (!raw) return { status: 'clean', revision: meta.revision };
    const entry = pending();
    const payload = JSON.stringify({ base_revision: meta.revision, save_ver: entry.data.ver, data: entry.data, device_id: entry.deviceId });
    if (new TextEncoder().encode(payload).byteLength > 65536) throw new Error('save_too_large');
    inFlight = (async () => {
      const r = await fetcher(endpoint, { method: 'POST', headers: await headers(), body: payload, keepalive });
      if (r.status === 409) { const result = await r.json(); return { ...result, status: result.error === 'session_replaced' ? 'session_replaced' : 'conflict' }; }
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
  function discardPending() { storage.removeItem(key); }
  async function leaderboard(board) {
    const r = await fetcher(`${endpoint}?operation=leaderboard&board=${encodeURIComponent(board)}`, { headers: await headers() });
    if (!r.ok) throw new Error(`cloud_leaderboard_${r.status}`);
    return await r.json();
  }
  // Resolves { nickname } or { error, message? }; the server owns the naming rules.
  async function setNickname(nickname) {
    const r = await fetcher(`${endpoint}?operation=nickname`, { method: 'POST', headers: await headers(), body: JSON.stringify({ nickname }) });
    const result = await r.json().catch(() => ({}));
    return r.ok ? result : { error: result.error || `http_${r.status}`, message: result.message };
  }
  return { stage, pending, activate, readServer, flush, adoptRevision, rebasePending, discardPending, leaderboard, setNickname, revision: () => meta.revision };
}
