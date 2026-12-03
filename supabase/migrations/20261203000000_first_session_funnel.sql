-- #228: first-session funnel and D1/D7 for new cloud accounts.
-- 1. `dungeon_enter` (detail: kind, diff) joins the behaviour events: the funnel's third step.
alter table public.game_events drop constraint if exists game_events_name_check;
alter table public.game_events add constraint game_events_name_check check (name in (
  'first_run', 'tutorial_step', 'stage_reach', 'boss_fail', 'summon', 'offline_claim',
  'session_start', 'session_end', 'shop_pack_view', 'shop_pack_tap', 'dungeon_enter'));

-- 2. One report row for the new cloud accounts whose first play falls in [p_from, p_to] (Seoul dates).
--    New account: it sent `first_run` (the game sends it only when the account has no save yet, so an
--    existing account on a new device is not new). Its first `first_run` sets day 0 and, with p_app_version,
--    the version it started on. Device-only play sends no events and is not counted.
--    Funnel: the account ever summoned, cleared the first stage boss (reached stage 2) and entered a dungeon.
--    D1/D7: the account saved on day 0 + 1 / day 0 + 7 (activity_days, Seoul days). An account is in a
--    denominator only once that day has fully passed in Seoul, so young accounts do not pull the rate down.
--    Each count is distinct accounts. Events are kept 90 days, so p_from should be within the last 90 days.
create or replace function public.first_session_report(p_from date, p_to date, p_app_version text default null)
returns table (
  new_accounts bigint, first_summon bigint, first_boss bigint, first_dungeon bigint,
  d1_eligible bigint, d1_returned bigint, d7_eligible bigint, d7_returned bigint
) language sql stable security definer set search_path = '' as $$
  with starts as (
    select distinct on (e.user_id) e.user_id, (e.occurred_at at time zone 'Asia/Seoul')::date as day0, e.app_version
    from public.game_events e where e.name = 'first_run'
    order by e.user_id, e.occurred_at, e.id
  ), cohort as (
    select s.user_id, s.day0 from starts s
    where s.day0 between p_from and p_to and (p_app_version is null or s.app_version = p_app_version)
  ), today as (select (now() at time zone 'Asia/Seoul')::date as d), flags as (
    select
      exists (select 1 from public.game_events e where e.user_id = c.user_id and e.name = 'summon') as summon,
      exists (select 1 from public.game_events e where e.user_id = c.user_id and e.name = 'stage_reach'
        and jsonb_typeof(e.detail->'stage') = 'number' and (e.detail->>'stage')::numeric >= 2) as boss,
      exists (select 1 from public.game_events e where e.user_id = c.user_id and e.name = 'dungeon_enter') as dungeon,
      c.day0 + 1 < t.d as d1_ok,
      exists (select 1 from public.activity_days a where a.user_id = c.user_id and a.day = c.day0 + 1) as d1,
      c.day0 + 7 < t.d as d7_ok,
      exists (select 1 from public.activity_days a where a.user_id = c.user_id and a.day = c.day0 + 7) as d7
    from cohort c cross join today t
  )
  select count(*), count(*) filter (where summon), count(*) filter (where boss), count(*) filter (where dungeon),
    count(*) filter (where d1_ok), count(*) filter (where d1_ok and d1),
    count(*) filter (where d7_ok), count(*) filter (where d7_ok and d7)
  from flags;
$$;
revoke all on function public.first_session_report(date, date, text) from public, anon, authenticated;
grant execute on function public.first_session_report(date, date, text) to service_role;
