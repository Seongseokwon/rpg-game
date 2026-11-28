-- GS-070: uncaught errors from players' devices. Written only by the save function (service role) through
-- record_client_error; no client reads or writes the table. Rows go with the account (on delete cascade).
create table if not exists public.client_errors (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  signature text not null check (signature ~ '^[0-9a-z]{1,64}$'),
  message text not null check (length(message) <= 500),
  stack text check (length(stack) <= 2000),
  app_version text check (length(app_version) <= 32),
  screen text check (length(screen) <= 32),
  user_agent text check (length(user_agent) <= 256),
  created_at timestamptz not null default now(),
  unique (user_id, signature)
);
create index if not exists client_errors_created_idx on public.client_errors(created_at desc);
alter table public.client_errors enable row level security;
revoke all on public.client_errors from public, anon, authenticated;

-- One row per account and error signature (the device also sends each error once). At most 10 new errors per
-- account per hour and 100 kept per account; rows older than 90 days are removed as new ones arrive.
create or replace function public.record_client_error(p_user_id uuid, p_signature text, p_message text, p_stack text, p_app_version text, p_screen text, p_user_agent text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare now_at timestamptz := clock_timestamp(); inserted bigint;
begin
  if p_user_id is null or p_signature is null or p_signature !~ '^[0-9a-z]{1,64}$' or p_message is null or length(p_message) > 500
     or length(p_stack) > 2000 or length(p_app_version) > 32 or length(p_screen) > 32 or length(p_user_agent) > 256 then
    raise exception 'invalid client error' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('client_errors:' || p_user_id::text, 0));
  if exists (select 1 from public.client_errors where user_id = p_user_id and signature = p_signature) then
    return jsonb_build_object('recorded', false, 'reason', 'duplicate');
  end if;
  if (select count(*) from public.client_errors where user_id = p_user_id and created_at > now_at - interval '1 hour') >= 10 then
    return jsonb_build_object('error', 'rate_limited');
  end if;
  insert into public.client_errors(user_id, signature, message, stack, app_version, screen, user_agent, created_at)
    values (p_user_id, p_signature, p_message, p_stack, p_app_version, p_screen, p_user_agent, now_at)
    returning id into inserted;
  delete from public.client_errors where user_id = p_user_id and id in (
    select id from public.client_errors where user_id = p_user_id order by created_at desc, id desc offset 100
  );
  delete from public.client_errors where created_at < now_at - interval '90 days';
  return jsonb_build_object('recorded', true, 'id', inserted);
end;
$$;
revoke all on function public.record_client_error(uuid, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_client_error(uuid, text, text, text, text, text, text) to service_role;
