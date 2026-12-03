\set ON_ERROR_STOP on
-- #228: first-session funnel and D1/D7 for new cloud accounts, deduplicated per account, young accounts left out.
begin;
insert into auth.users(id) select ('00000000-0000-0000-0000-0000000228' || n)::uuid from generate_series(10, 16) n;
do $$
declare
  t date := (now() at time zone 'Asia/Seoul')::date;
  a uuid := '00000000-0000-0000-0000-000000022810';  -- day -10: summon, boss, dungeon, back on D1 and D7
  b uuid := '00000000-0000-0000-0000-000000022811';  -- day -10: summon only, back on D1 only, two first_run rows
  c uuid := '00000000-0000-0000-0000-000000022812';  -- day -3: D1 observed (no return), D7 not yet
  d uuid := '00000000-0000-0000-0000-000000022813';  -- day -1: D1 day not over yet, so not in D1
  e uuid := '00000000-0000-0000-0000-000000022814';  -- an existing account: no first_run, not new
  f uuid := '00000000-0000-0000-0000-000000022815';  -- day -40: outside the range
  g uuid := '00000000-0000-0000-0000-000000022816';  -- day -3 on another version
  noon time := '12:00';
  r record;
  ev jsonb;
begin
  -- Events land through the server function, as the save function sends them (times within the last 7 days
  -- are kept; older ones are inserted directly, as a batch sent then would have been).
  insert into public.game_events(user_id, name, detail, app_version, occurred_at) values
    (a, 'first_run', '{}', '0.1.79', ((t - 10) + noon) at time zone 'Asia/Seoul'),
    (a, 'summon', '{"count":1}', '0.1.79', ((t - 10) + noon) at time zone 'Asia/Seoul'),
    (a, 'stage_reach', '{"stage":2}', '0.1.79', ((t - 10) + noon) at time zone 'Asia/Seoul'),
    (a, 'dungeon_enter', '{"kind":"gold","diff":1}', '0.1.79', ((t - 9) + noon) at time zone 'Asia/Seoul'),
    (b, 'first_run', '{}', '0.1.79', ((t - 10) + noon) at time zone 'Asia/Seoul'),
    (b, 'first_run', '{}', '0.1.79', ((t - 8) + noon) at time zone 'Asia/Seoul'),
    (b, 'summon', '{"count":1}', '0.1.79', ((t - 10) + noon) at time zone 'Asia/Seoul'),
    (b, 'summon', '{"count":10}', '0.1.79', ((t - 10) + noon) at time zone 'Asia/Seoul'),
    (b, 'stage_reach', '{"stage":"2"}', '0.1.79', ((t - 10) + noon) at time zone 'Asia/Seoul'),
    (e, 'summon', '{}', '0.1.79', ((t - 10) + noon) at time zone 'Asia/Seoul'),
    (f, 'first_run', '{}', '0.1.79', ((t - 40) + noon) at time zone 'Asia/Seoul');
  ev := jsonb_build_array(jsonb_build_object('name', 'first_run', 'at', (((t - 3) + noon) at time zone 'Asia/Seoul')));
  perform public.record_game_events(c, '0.1.79', ev);
  perform public.record_game_events(g, '0.1.78', ev);
  ev := jsonb_build_array(jsonb_build_object('name', 'first_run', 'at', (((t - 1) + noon) at time zone 'Asia/Seoul')),
    jsonb_build_object('name', 'dungeon_enter', 'detail', jsonb_build_object('kind', 'shard', 'diff', 'normal')));
  if (public.record_game_events(d, '0.1.79', ev)->>'recorded') <> '2' then raise exception 'dungeon_enter not accepted'; end if;
  insert into public.activity_days(user_id, day) values
    (a, t - 10), (a, t - 9), (a, t - 3), (b, t - 10), (b, t - 9), (b, t - 2), (c, t - 3), (d, t - 1), (d, t), (e, t - 9), (g, t - 3), (g, t - 2);

  select * into r from public.first_session_report(t - 30, t);
  if r.new_accounts <> 5 then raise exception 'new accounts: % (existing or out-of-range counted?)', r; end if;
  if (r.first_summon, r.first_boss, r.first_dungeon) <> (2::bigint, 1::bigint, 2::bigint) then raise exception 'funnel: %', r; end if;
  -- D1: a, b, c, g are past day0+1 (d is not); a, b, g came back.
  if (r.d1_eligible, r.d1_returned) <> (4::bigint, 3::bigint) then raise exception 'D1: %', r; end if;
  -- D7: only a and b are past day0+7; a came back on day 7 (t-3), b did not (b's later day is t-2 = day 8).
  if (r.d7_eligible, r.d7_returned) <> (2::bigint, 1::bigint) then raise exception 'D7: %', r; end if;

  select * into r from public.first_session_report(t - 30, t, '0.1.78');
  if (r.new_accounts, r.d1_eligible, r.d1_returned) <> (1::bigint, 1::bigint, 1::bigint) then raise exception 'version filter: %', r; end if;
  select * into r from public.first_session_report(t - 5, t);
  if r.new_accounts <> 3 then raise exception 'date range: %', r; end if;
end $$;
set local role authenticated;
do $$ declare ok boolean := false; begin
  begin perform public.first_session_report(current_date - 7, current_date); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'client can read the report'; end if;
end $$;
reset role;
rollback;
