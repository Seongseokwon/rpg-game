-- #92: the two players above and below the caller, and a top-100 list the Edge Function may skip when it already
-- holds a fresh copy (the top list is the same for everyone; `me` and `near` are not).
-- The old two-argument function is dropped: with a defaulted third argument both would match a two-argument call.
drop function if exists public.get_leaderboard(text, uuid);

create or replace function public.get_leaderboard(p_board text, p_user_id uuid, p_with_top boolean default true)
returns jsonb language sql stable security definer set search_path = '' as $$
  with visible as (
    select e.user_id, e.score, e.achieved_at, e.detail, p.nickname
    from public.leaderboard_entries e join public.profiles p on p.user_id = e.user_id
    where e.board = p_board and not e.hidden and p.nickname is not null
  ), ranked as (
    select *, row_number() over (order by score desc, achieved_at, user_id) as rank from visible
  ), me as (
    -- The caller's own row and rank, hidden or not: `visible` leaves a flagged account out, but it still sees
    -- where it stands. A caller with no entry or no nickname has no rank.
    select p.nickname, e.score, e.detail,
      case when e.user_id is null or p.nickname is null then null
           else 1 + (select count(*) from visible v where v.user_id <> p_user_id
                     and (v.score > e.score or (v.score = e.score and v.achieved_at < e.achieved_at))) end as rank
    from public.profiles p
    left join public.leaderboard_entries e on e.user_id = p.user_id and e.board = p_board
    where p.user_id = p_user_id
  )
  select jsonb_build_object(
    'top', case when p_with_top then
      coalesce((select jsonb_agg(jsonb_build_object('rank', rank, 'nickname', nickname, 'score', score::text, 'detail', detail) order by rank)
                from ranked where rank <= 100), '[]'::jsonb) end,
    -- Two above and two below, the caller in the middle when they are on the board. Empty without a rank.
    'near', coalesce((select jsonb_agg(jsonb_build_object('rank', r.rank, 'nickname', r.nickname, 'score', r.score::text,
                                                          'detail', r.detail, 'me', r.user_id = p_user_id) order by r.rank)
                      from ranked r, me where me.rank is not null and r.rank between me.rank - 2 and me.rank + 2), '[]'::jsonb),
    'me', (select jsonb_build_object('nickname', nickname, 'score', score::text, 'detail', detail, 'rank', rank) from me)
  );
$$;
revoke all on function public.get_leaderboard(text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.get_leaderboard(text, uuid, boolean) to service_role;
