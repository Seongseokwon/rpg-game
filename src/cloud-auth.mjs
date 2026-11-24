/** Authentication adapter for an injected, pinned Supabase JS client.
 * An existing/invalid session must never be replaced with a new guest silently.
 */
export function createCloudAuth(client) {
  if (!client?.auth?.getSession || !client?.auth?.signInAnonymously) throw new TypeError('missing_supabase_client');
  let opening = null;
  async function session() {
    const { data, error } = await client.auth.getSession();
    if (error) throw new Error('session_unavailable', { cause: error });
    const s = data?.session ?? null;
    if (s && (!s.access_token || !s.user?.id)) throw new Error('invalid_session');
    return s;
  }
  async function guest() {
    if (opening) return opening;
    opening = (async () => {
      const current = await session();
      if (current) return current;
      const { data, error } = await client.auth.signInAnonymously();
      if (error) throw new Error('guest_login_failed', { cause: error });
      const created = data?.session;
      if (!created?.access_token || !created.user?.id || created.user.is_anonymous !== true) throw new Error('invalid_guest_session');
      return created;
    })();
    try { return await opening; } finally { opening = null; }
  }
  async function tokenFor(accountId) {
    const current = await session();
    if (!current) throw new Error('auth_required');
    // A queued snapshot must never be sent with another account's token.
    if (current.user.id !== accountId) throw new Error('account_changed');
    return current.access_token;
  }
  return { session, guest, tokenFor };
}
