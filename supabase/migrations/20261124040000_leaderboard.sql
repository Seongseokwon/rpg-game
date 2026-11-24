-- Leaderboard (#34): nickname on profiles, best score per board, cheat flags. All writes go through the
-- save Edge Function (service role); clients get rankings only via get_leaderboard().
alter table public.profiles add column nickname text, add column nickname_changed_at timestamptz;
create unique index profiles_nickname_lower_key on public.profiles (lower(nickname));

create table public.leaderboard_entries (
  board text not null check (board in ('stage', 'power')),
  user_id uuid not null references auth.users(id) on delete cascade,
  score numeric(24,0) not null,          -- power may outgrow bigint (owner decision)
  achieved_at timestamptz not null,
  detail jsonb not null default '{}'::jsonb,
  hidden boolean not null default false, -- shadow-hidden from others; only an operator unhides
  primary key (board, user_id)
);
create index leaderboard_rank_idx on public.leaderboard_entries (board, score desc, achieved_at) where not hidden;

create table public.cheat_flags (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  rule text not null,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.leaderboard_entries enable row level security;
alter table public.cheat_flags enable row level security;
revoke all on public.leaderboard_entries, public.cheat_flags from public, anon, authenticated;

-- Keeps the best score per board; a flag hides the account from others (sticky) and is logged once per rule.
create or replace function public.record_scores(p_user_id uuid, p_stage numeric, p_power numeric, p_detail jsonb, p_flag text, p_flag_detail jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare now_at timestamptz := clock_timestamp();
begin
  insert into public.leaderboard_entries as e (board, user_id, score, achieved_at, detail, hidden)
  values ('stage', p_user_id, p_stage, now_at, p_detail, p_flag is not null),
         ('power', p_user_id, p_power, now_at, p_detail, p_flag is not null)
  on conflict (board, user_id) do update set
    achieved_at = case when excluded.score > e.score then excluded.achieved_at else e.achieved_at end,
    detail = case when excluded.score > e.score then excluded.detail else e.detail end,
    score = greatest(e.score, excluded.score),
    hidden = e.hidden or excluded.hidden;
  if p_flag is not null and not exists (select 1 from public.cheat_flags where user_id = p_user_id and rule = p_flag) then
    insert into public.cheat_flags (user_id, rule, detail) values (p_user_id, p_flag, coalesce(p_flag_detail, '{}'::jsonb));
  end if;
end $$;
revoke all on function public.record_scores(uuid, numeric, numeric, jsonb, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_scores(uuid, numeric, numeric, jsonb, text, jsonb) to service_role;

-- Returns 'ok' or 'taken'. Format rules are checked in the Edge Function (shared src/rules.js).
create or replace function public.set_nickname(p_user_id uuid, p_nickname text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (user_id) values (p_user_id) on conflict (user_id) do nothing;
  update public.profiles set nickname = p_nickname, nickname_changed_at = clock_timestamp() where user_id = p_user_id;
  return 'ok';
exception when unique_violation then
  return 'taken';
end $$;
revoke all on function public.set_nickname(uuid, text) from public, anon, authenticated;
grant execute on function public.set_nickname(uuid, text) to service_role;

-- Top 100 visible entries with a nickname, plus the caller's own row and rank (hidden callers still see theirs).
create or replace function public.get_leaderboard(p_board text, p_user_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  with visible as (
    select e.user_id, e.score, e.achieved_at, e.detail, p.nickname
    from public.leaderboard_entries e join public.profiles p on p.user_id = e.user_id
    where e.board = p_board and not e.hidden and p.nickname is not null
  ), ranked as (
    select *, row_number() over (order by score desc, achieved_at, user_id) as rank from visible
  )
  select jsonb_build_object(
    'top', coalesce((select jsonb_agg(jsonb_build_object('rank', rank, 'nickname', nickname, 'score', score::text, 'detail', detail) order by rank)
                     from ranked where rank <= 100), '[]'::jsonb),
    'me', (select jsonb_build_object(
             'nickname', p.nickname,
             'score', e.score::text,
             'detail', e.detail,
             'rank', case when e.user_id is null or p.nickname is null then null
                          else 1 + (select count(*) from visible v where v.user_id <> p_user_id
                                    and (v.score > e.score or (v.score = e.score and v.achieved_at < e.achieved_at))) end)
           from public.profiles p
           left join public.leaderboard_entries e on e.user_id = p.user_id and e.board = p_board
           where p.user_id = p_user_id)
  );
$$;
revoke all on function public.get_leaderboard(text, uuid) from public, anon, authenticated;
grant execute on function public.get_leaderboard(text, uuid) to service_role;
