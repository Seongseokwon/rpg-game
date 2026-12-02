\set ON_ERROR_STOP on
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000a2'), ('00000000-0000-0000-0000-0000000000a3'), ('00000000-0000-0000-0000-0000000000a4');
do $$ declare r jsonb; n text; begin
 -- nicknames: unique ignoring case
 if public.set_nickname('00000000-0000-0000-0000-0000000000a1', 'Roro2026') <> 'ok' then raise exception 'nickname a1'; end if;
 if public.set_nickname('00000000-0000-0000-0000-0000000000a2', 'roro2026') <> 'taken' then raise exception 'case-insensitive duplicate allowed'; end if;
 if public.set_nickname('00000000-0000-0000-0000-0000000000a2', '샘빛') <> 'ok' then raise exception 'nickname a2'; end if;
 if public.set_nickname('00000000-0000-0000-0000-0000000000a3', '숨은이') <> 'ok' then raise exception 'nickname a3'; end if;
 -- temporary names: made once and kept; a chosen name is returned as is
 n := public.ensure_nickname('00000000-0000-0000-0000-0000000000a4');
 if n !~ '^u_[0-9]{14}$' or public.ensure_nickname('00000000-0000-0000-0000-0000000000a4') <> n then raise exception 'temporary name wrong: %', n; end if;
 if public.ensure_nickname('00000000-0000-0000-0000-0000000000a1') <> 'Roro2026' then raise exception 'chosen name replaced'; end if;
 -- best score kept; a3 flagged and hidden from others
 perform public.record_scores('00000000-0000-0000-0000-0000000000a1', 1202, 5000, '{}', null, null);
 perform public.record_scores('00000000-0000-0000-0000-0000000000a1', 1101, 4000, '{}', null, null);
 perform public.record_scores('00000000-0000-0000-0000-0000000000a2', 1505, 3000, '{}', null, null);
 perform public.record_scores('00000000-0000-0000-0000-0000000000a3', 3901, 90000000, '{}', 'power_ceiling', '{"power":90000000}');
 perform public.record_scores('00000000-0000-0000-0000-0000000000a3', 100, 10, '{}', null, null);
 if (select score from public.leaderboard_entries where board='stage' and user_id='00000000-0000-0000-0000-0000000000a1') <> 1202 then raise exception 'best score lost'; end if;
 if not (select hidden from public.leaderboard_entries where board='power' and user_id='00000000-0000-0000-0000-0000000000a3') then raise exception 'hidden not sticky'; end if;
 if (select count(*) from public.cheat_flags) <> 1 then raise exception 'flag not logged once'; end if;
 r := public.get_leaderboard('stage', '00000000-0000-0000-0000-0000000000a1');
 if jsonb_array_length(r->'top') <> 2 or r->'top'->0->>'nickname' <> '샘빛' or (r->'me'->>'rank')::int <> 2 then raise exception 'stage board wrong: %', r; end if;
 -- #92: the caller's neighbours, the caller marked. Only two are on the board here, so both rows come back.
 if jsonb_array_length(r->'near') <> 2 or not (r->'near' @> '[{"nickname":"Roro2026","me":true}]')
    or not (r->'near' @> '[{"nickname":"샘빛","me":false}]') then raise exception 'neighbours wrong: %', r; end if;
 r := public.get_leaderboard('power', '00000000-0000-0000-0000-0000000000a3');
 if r->'top' @> '[{"nickname":"숨은이"}]' or (r->'me'->>'rank')::int <> 1 then raise exception 'shadow hide wrong: %', r; end if;
 if r->'top'->0->>'score' <> '5000' then raise exception 'score not text: %', r; end if;
 -- A hidden caller is not on the public board but still sees who is around its rank, and is not among them.
 if jsonb_array_length(r->'near') <> 2 or r->'near' @> '[{"nickname":"숨은이"}]' then raise exception 'hidden neighbours wrong: %', r; end if;
 -- #92: the Edge Function may skip the shared top list; `me` and `near` must still come back.
 r := public.get_leaderboard('stage', '00000000-0000-0000-0000-0000000000a1', false);
 if r->'top' <> 'null'::jsonb or (r->'me'->>'rank')::int <> 2 or jsonb_array_length(r->'near') <> 2
   then raise exception 'top skipped wrong: %', r; end if;
 -- A caller with no entry has a null rank and no neighbours.
 r := public.get_leaderboard('stage', '00000000-0000-0000-0000-0000000000a4');
 if r->'me'->>'rank' is not null or jsonb_array_length(r->'near') <> 0 then raise exception 'no entry wrong: %', r; end if;
end $$;
rollback;
