-- Cloud save storage. Clients can read only their own rows; all writes use the service role.
create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table public.saves (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision bigint not null check (revision > 0),
  save_ver integer not null check (save_ver >= 0),
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  device_id text,
  server_saved_at timestamptz not null default now()
);
create table public.save_backups (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  revision bigint not null,
  save_ver integer not null,
  data jsonb not null,
  device_id text,
  server_saved_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index save_backups_user_created_idx on public.save_backups (user_id, created_at desc, id desc);
alter table public.profiles enable row level security;
alter table public.saves enable row level security;
alter table public.save_backups enable row level security;
revoke all on public.profiles, public.saves, public.save_backups from public, anon, authenticated;
grant select on public.profiles, public.saves, public.save_backups to authenticated;
create policy profiles_read_own on public.profiles for select to authenticated using (auth.uid() = user_id);
create policy saves_read_own on public.saves for select to authenticated using (auth.uid() = user_id);
create policy backups_read_own on public.save_backups for select to authenticated using (auth.uid() = user_id);

-- Caller must authenticate the user; only service_role can invoke this function.
-- A per-user advisory transaction lock serializes both first writes and subsequent updates.
create function public.write_game_save(p_user_id uuid, p_base_revision bigint, p_save_ver integer, p_data jsonb, p_device_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare existing public.saves%rowtype; new_revision bigint; now_at timestamptz := clock_timestamp();
begin
  if p_user_id is null or p_base_revision is null or p_base_revision < 0 or p_save_ver is null or p_save_ver < 0
     or p_data is null or jsonb_typeof(p_data) <> 'object' or octet_length(p_data::text) > 65536
     or (p_device_id is not null and length(p_device_id) > 128) then
    raise exception 'invalid save request' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));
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
revoke all on function public.write_game_save(uuid, bigint, integer, jsonb, text) from public, anon, authenticated;
grant execute on function public.write_game_save(uuid, bigint, integer, jsonb, text) to service_role;
