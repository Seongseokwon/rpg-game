// Pure request handler; injected dependencies make authentication and error paths testable.
export async function handleSave(request, env, fetcher = fetch) {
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
    if (!user.id || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id)) return reply({ error: 'unauthorized' }, 401);
    if (request.method === 'GET') {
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
    const result = await fetcher(`${env.url}/rest/v1/rpc/write_game_save`, {
      method: 'POST', headers: { apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_user_id: user.id, p_base_revision: body.base_revision, p_save_ver: body.save_ver, p_data: body.data, p_device_id: body.device_id ?? null })
    });
    if (!result.ok) return reply({ error: 'storage_error' }, 502);
    const outcome = await result.json();
    return reply(outcome, outcome.conflict ? 409 : 200);
  } catch {
    return reply({ error: 'service_unavailable' }, 503);
  }
}
