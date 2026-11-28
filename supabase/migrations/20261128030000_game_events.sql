-- GS-071: player behaviour events for the MVP funnel (first run, guide steps, stage reached, boss failed, summon,
-- offline reward, session start and end). Only the account id identifies the player. Written only by the save
-- function (service role) through record_game_events; no client reads or writes the table. Rows go with the account.
create table if not exists public.game_events (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (name in ('first_run', 'tutorial_step', 'stage_reach', 'boss_fail', 'summon', 'offline_claim', 'session_start', 'session_end')),
  detail jsonb not null default '{}'::jsonb check (jsonb_typeof(detail) = 'object' and length(detail::text) <= 200),
  app_version text check (length(app_version) <= 32),
  occurred_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists game_events_name_time_idx on public.game_events(name, occurred_at desc);
create index if not exists game_events_user_time_idx on public.game_events(user_id, created_at desc);
create index if not exists game_events_created_idx on public.game_events(created_at);
alter table public.game_events enable row level security;
revoke all on public.game_events from public, anon, authenticated;

-- One batch from a device: at most 50 events, at most 300 events per account per hour, kept 90 days. The device
-- clock may be off or the batch may have waited offline, so occurred_at outside the last 7 days becomes now.
create or replace function public.record_game_events(p_user_id uuid, p_app_version text, p_events jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare now_at timestamptz := clock_timestamp(); n int; e jsonb; at timestamptz;
begin
  if p_user_id is null or length(p_app_version) > 32 or jsonb_typeof(p_events) is distinct from 'array' then
    raise exception 'invalid game events' using errcode = '22023';
  end if;
  n := jsonb_array_length(p_events);
  if n = 0 or n > 50 then raise exception 'invalid game events' using errcode = '22023'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('game_events:' || p_user_id::text, 0));
  if (select count(*) from public.game_events where user_id = p_user_id and created_at > now_at - interval '1 hour') + n > 300 then
    return jsonb_build_object('error', 'rate_limited');
  end if;
  for e in select * from jsonb_array_elements(p_events) loop
    begin at := (e->>'at')::timestamptz; exception when others then at := null; end;
    if at is null or at > now_at + interval '5 minutes' or at < now_at - interval '7 days' then at := now_at; end if;
    -- Table checks reject an unknown name or an oversized detail, failing the whole batch.
    insert into public.game_events(user_id, name, detail, app_version, occurred_at, created_at)
      values (p_user_id, e->>'name', coalesce(e->'detail', '{}'::jsonb), p_app_version, at, now_at);
  end loop;
  delete from public.game_events where created_at < now_at - interval '90 days';
  return jsonb_build_object('recorded', n);
end;
$$;
revoke all on function public.record_game_events(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_game_events(uuid, text, jsonb) to service_role;
