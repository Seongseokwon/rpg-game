\set ON_ERROR_STOP on
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002');
set role service_role;
select public.write_game_save('00000000-0000-0000-0000-000000000001', 0, 4, '{"ver":4,"gold":20}', 'a');
select public.write_game_save('00000000-0000-0000-0000-000000000001', 1, 4, '{"ver":4,"gold":30}', 'a');
select public.write_game_save('00000000-0000-0000-0000-000000000001', 1, 4, '{"ver":4,"gold":99}', 'b');
select public.write_game_save('00000000-0000-0000-0000-000000000001', 2, 3, '{"ver":3,"gold":99}', 'b');
reset role;
do $$ begin
 if (select revision from public.saves where user_id='00000000-0000-0000-0000-000000000001') <> 2 then raise exception 'bad revision'; end if;
 if (select data->>'gold' from public.saves where user_id='00000000-0000-0000-0000-000000000001') <> '30' then raise exception 'conflict overwrote save'; end if;
 if (select count(*) from public.save_backups) <> 1 then raise exception 'missing backup'; end if;
 if has_function_privilege('authenticated','public.write_game_save(uuid,bigint,integer,jsonb,text)','execute') then raise exception 'write function is public'; end if;
 if has_table_privilege('authenticated','public.saves','update') then raise exception 'direct updates allowed'; end if;
end $$;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002', false);
do $$ begin if (select count(*) from public.saves) <> 0 then raise exception 'RLS exposed another user'; end if; end $$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false);
do $$ begin if (select count(*) from public.saves) <> 1 then raise exception 'RLS hides own save'; end if; end $$;
reset role;
