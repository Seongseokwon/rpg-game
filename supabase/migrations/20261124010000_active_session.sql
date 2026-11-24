-- A login session owns writes until another device explicitly logs in.
alter table public.profiles add column active_session_id uuid;
create table public.retired_game_sessions (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, session_id)
);
alter table public.retired_game_sessions enable row level security;
revoke all on public.retired_game_sessions from public, anon, authenticated;

create function public.claim_game_session(p_user_id uuid, p_session_id uuid, p_replace boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare current_session uuid;
begin
  if p_user_id is null or p_session_id is null or p_replace is null then
    raise exception 'invalid session' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));
  if exists (select 1 from public.retired_game_sessions where user_id = p_user_id and session_id = p_session_id)
     or not exists (select 1 from auth.sessions where id = p_session_id and user_id = p_user_id) then
    return false;
  end if;
  insert into public.profiles(user_id, active_session_id) values (p_user_id, p_session_id)
    on conflict (user_id) do nothing;
  select active_session_id into current_session from public.profiles where user_id = p_user_id for update;
  if current_session is null or current_session = p_session_id or p_replace then
    if current_session is not null and current_session <> p_session_id then
      insert into public.retired_game_sessions(user_id, session_id) values (p_user_id, current_session) on conflict do nothing;
    end if;
    update public.profiles set active_session_id = p_session_id where user_id = p_user_id;
    return true;
  end if;
  return false;
end;
$$;
revoke all on function public.claim_game_session(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.claim_game_session(uuid, uuid, boolean) to service_role;

create function public.is_game_session_active(p_user_id uuid, p_session_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.profiles p join auth.sessions s on s.id = p.active_session_id and s.user_id = p.user_id where p.user_id = p_user_id and p.active_session_id = p_session_id)
$$;
revoke all on function public.is_game_session_active(uuid, uuid) from public, anon, authenticated;
grant execute on function public.is_game_session_active(uuid, uuid) to service_role;

-- The original function cannot safely be left available, even to service role.
drop function public.write_game_save(uuid, bigint, integer, jsonb, text);
create function public.write_game_save(p_user_id uuid, p_session_id uuid, p_base_revision bigint, p_save_ver integer, p_data jsonb, p_device_id text)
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
    if existing.save_ver > p_save_ver then
      return jsonb_build_object('conflict', true, 'reason', 'newer_save_version', 'revision', existing.revision, 'server_time', now_at);
    end if;
    if existing.revision <> p_base_revision then
      return jsonb_build_object('conflict', true, 'revision', existing.revision, 'server_time', now_at);
    end if;
    insert into public.save_backups(user_id, revision, save_ver, data, device_id, server_saved_at)
      values (existing.user_id, existing.revision, existing.save_ver, existing.data, existing.device_id, existing.server_saved_at);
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
revoke all on function public.write_game_save(uuid, uuid, bigint, integer, jsonb, text) from public, anon, authenticated;
grant execute on function public.write_game_save(uuid, uuid, bigint, integer, jsonb, text) to service_role;

-- Supabase validates JWTs before these RLS policies evaluate the session claim.
drop policy saves_read_own on public.saves;
create policy saves_read_active_session on public.saves for select to authenticated
  using (auth.uid() = user_id and exists (
    select 1 from public.profiles p where p.user_id = auth.uid()
      and p.active_session_id::text = (auth.jwt() ->> 'session_id')
  ));
drop policy backups_read_own on public.save_backups;
create policy backups_read_active_session on public.save_backups for select to authenticated
  using (auth.uid() = user_id and exists (
    select 1 from public.profiles p where p.user_id = auth.uid()
      and p.active_session_id::text = (auth.jwt() ->> 'session_id')
  ));
