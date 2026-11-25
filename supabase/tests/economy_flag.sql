\set ON_ERROR_STOP on
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000b1'), ('00000000-0000-0000-0000-0000000000b2');
do $$ begin
 -- b1 is ranked; b2 is a guest with no leaderboard rows
 perform public.record_scores('00000000-0000-0000-0000-0000000000b1', 1202, 5000, '{}', null, null);
 perform public.record_cheat_flag('00000000-0000-0000-0000-0000000000b1', 'economy_gain', '{"currency":"star"}');
 perform public.record_cheat_flag('00000000-0000-0000-0000-0000000000b1', 'economy_gain', '{"currency":"gold"}');
 perform public.record_cheat_flag('00000000-0000-0000-0000-0000000000b2', 'economy_gain', '{"currency":"gold"}');
 if exists (select 1 from public.leaderboard_entries where user_id='00000000-0000-0000-0000-0000000000b1' and not hidden) then raise exception 'flagged rows not hidden'; end if;
 if (select count(*) from public.cheat_flags where rule='economy_gain') <> 2 then raise exception 'flag not logged once per account'; end if;
 -- a later clean save keeps the account hidden
 perform public.record_scores('00000000-0000-0000-0000-0000000000b1', 1303, 6000, '{}', null, null);
 if exists (select 1 from public.leaderboard_entries where user_id='00000000-0000-0000-0000-0000000000b1' and not hidden) then raise exception 'hidden not sticky'; end if;
end $$;
rollback;
