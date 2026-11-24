\set ON_ERROR_STOP on
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000001');
insert into auth.sessions(id,user_id) values
('10000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001'),
('10000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001');
set role service_role;
do $$ begin
 if not public.claim_game_session('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',false) then raise exception 'first claim failed'; end if;
 if public.claim_game_session('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002',false) then raise exception 'restore replaced session'; end if;
 if not public.claim_game_session('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002',true) then raise exception 'new login failed'; end if;
 if public.claim_game_session('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',true) then raise exception 'retired session reactivated'; end if;
 if public.is_game_session_active('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001') then raise exception 'old session active'; end if;
 if (public.write_game_save('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',0,4,'{"ver":4}',null)->>'error') <> 'session_replaced' then raise exception 'old write permitted'; end if;
 if (public.write_game_save('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002',0,4,'{"ver":4}',null)->>'revision')::int <> 1 then raise exception 'new write failed'; end if;
end $$;

reset role;
\set ON_ERROR_STOP on
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001', false);
select set_config('request.jwt.claim.session_id','10000000-0000-0000-0000-000000000001', false);
do $$ begin if (select count(*) from public.saves) <> 0 then raise exception 'old session can read'; end if; end $$;
select set_config('request.jwt.claim.session_id','10000000-0000-0000-0000-000000000002', false);
do $$ begin if (select count(*) from public.saves) <> 1 then raise exception 'active session cannot read'; end if; end $$;
