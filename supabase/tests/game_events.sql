\set ON_ERROR_STOP on
-- GS-071: batches of known events, 300 per account per hour, 90 days kept, no client access, removed with the account.
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000072'), ('00000000-0000-0000-0000-000000000073');
do $$ declare u uuid := '00000000-0000-0000-0000-000000000072'; v uuid := '00000000-0000-0000-0000-000000000073'; r jsonb; ok boolean; begin
 r := public.record_game_events(u, '0.1.44', '[{"name":"first_run","detail":{},"at":"2001-01-01T00:00:00Z"},{"name":"stage_reach","detail":{"stage":2},"at":"bad"}]');
 if (r->>'recorded')::int <> 2 then raise exception 'batch not recorded: %', r; end if;
 if exists (select 1 from public.game_events where user_id = u and occurred_at < now() - interval '1 day') then raise exception 'old client time kept'; end if;
 ok := false; begin perform public.record_game_events(u, null, '[{"name":"purchase"}]'); exception when check_violation then ok := true; end;
 if not ok then raise exception 'unknown event accepted'; end if;
 ok := false; begin perform public.record_game_events(u, null, jsonb_build_array(jsonb_build_object('name','summon','detail',jsonb_build_object('p',repeat('p',200))))); exception when check_violation then ok := true; end;
 if not ok then raise exception 'oversized detail accepted'; end if;
 ok := false; begin perform public.record_game_events(u, null, '[]'); exception when sqlstate '22023' then ok := true; end;
 if not ok then raise exception 'empty batch accepted'; end if;
 for i in 1..5 loop perform public.record_game_events(u, null, (select jsonb_agg(jsonb_build_object('name','summon')) from generate_series(1,50))); end loop;
 r := public.record_game_events(u, null, (select jsonb_agg(jsonb_build_object('name','summon')) from generate_series(1,49)));
 if r->>'error' <> 'rate_limited' then raise exception 'over 300 per hour accepted: %', r; end if;
 if (select count(*) from public.game_events where user_id = u) <> 252 then raise exception 'unexpected rows: %', (select count(*) from public.game_events where user_id = u); end if;
 insert into public.game_events(user_id, name, occurred_at, created_at) values (v, 'summon', now(), now() - interval '91 days');
 update public.game_events set created_at = created_at - interval '2 hours' where user_id = u;
 r := public.record_game_events(u, null, '[{"name":"summon"}]');
 if r->>'recorded' <> '1' then raise exception 'limit did not reset: %', r; end if;
 if exists (select 1 from public.game_events where user_id = v) then raise exception 'old row kept'; end if;
end $$;
set local role authenticated;
do $$ declare ok boolean := false; begin
 begin perform 1 from public.game_events; exception when insufficient_privilege then ok := true; end;
 if not ok then raise exception 'client can read events'; end if;
 ok := false;
 begin perform public.record_game_events('00000000-0000-0000-0000-000000000072', null, '[{"name":"summon"}]'); exception when insufficient_privilege then ok := true; end;
 if not ok then raise exception 'client can write events'; end if;
end $$;
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-000000000072';
do $$ begin if exists (select 1 from public.game_events) then raise exception 'events survived account deletion'; end if; end $$;
rollback;
