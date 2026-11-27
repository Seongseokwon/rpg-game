-- #92: per-account save rate limit inside write_game_save (same signature, so the deployed function keeps working
-- while this migration lands first). Everything else is unchanged from 20261124020000_bound_save_history.sql.
create or replace function public.write_game_save(p_user_id uuid, p_session_id uuid, p_base_revision bigint, p_save_ver integer, p_data jsonb, p_device_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare existing public.saves%rowtype; new_revision bigint; now_at timestamptz := clock_timestamp();
begin
  if p_user_id is null or p_session_id is null or p_base_revision is null or p_base_revision < 0 or p_save_ver is null or p_save_ver < 0
     or p_data is null or jsonb_typeof(p_data) <> 'object' or octet_length(p_data::text) > 65536
     or (p_device_id is not null and length(p_device_id) > 128) then
    raise exception 'invalid save request' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));
  if not exists (select 1 from public.profiles p join auth.sessions s on s.id = p.active_session_id and s.user_id = p.user_id where p.user_id = p_user_id and p.active_session_id = p_session_id) then
    return jsonb_build_object('error', 'session_replaced');
  end if;
  select * into existing from public.saves where user_id = p_user_id for update;
  if found then
    -- #92: at most one save per SAVE_MIN_INTERVAL_MS (src/rules.js) per account. The device keeps the snapshot
    -- queued and sends it again, so nothing is lost; this only stops scripted floods of writes.
    if now_at < existing.server_saved_at + interval '2000 milliseconds' then
      return jsonb_build_object('error', 'rate_limited', 'server_time', now_at, 'retry_after_ms',
        ceil(extract(epoch from (existing.server_saved_at + interval '2000 milliseconds' - now_at)) * 1000)::int);
    end if;
    if existing.save_ver > p_save_ver then
      return jsonb_build_object('conflict', true, 'reason', 'newer_save_version', 'revision', existing.revision, 'server_time', now_at);
    end if;
    if existing.revision <> p_base_revision then
      return jsonb_build_object('conflict', true, 'revision', existing.revision, 'server_time', now_at);
    end if;
    insert into public.save_backups(user_id, revision, save_ver, data, device_id, server_saved_at)
      values (existing.user_id, existing.revision, existing.save_ver, existing.data, existing.device_id, existing.server_saved_at);
    -- Bound automatic history per account. Conflict-choice backups need separate retention.
    delete from public.save_backups where user_id = p_user_id and id in (
      select id from public.save_backups where user_id = p_user_id
      order by created_at desc, id desc offset 720
    );
    new_revision := existing.revision + 1;
    update public.saves set revision = new_revision, save_ver = p_save_ver, data = p_data,
      device_id = p_device_id, server_saved_at = now_at where user_id = p_user_id;
  else
    if p_base_revision <> 0 then
      return jsonb_build_object('conflict', true, 'revision', 0, 'server_time', now_at);
    end if;
    insert into public.profiles(user_id) values (p_user_id) on conflict (user_id) do nothing;
    new_revision := 1;
    insert into public.saves(user_id, revision, save_ver, data, device_id, server_saved_at)
      values (p_user_id, new_revision, p_save_ver, p_data, p_device_id, now_at);
  end if;
  return jsonb_build_object('conflict', false, 'revision', new_revision, 'server_time', now_at);
end;
$$;
