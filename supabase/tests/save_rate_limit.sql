\set ON_ERROR_STOP on
-- #92: one save per 2 s per account; a refused save changes nothing and says how long to wait.
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000097');
insert into auth.sessions(id,user_id) values ('10000000-0000-0000-0000-000000000097','00000000-0000-0000-0000-000000000097');
select public.claim_game_session('00000000-0000-0000-0000-000000000097','10000000-0000-0000-0000-000000000097',true);
do $$ declare u uuid := '00000000-0000-0000-0000-000000000097'; s uuid := '10000000-0000-0000-0000-000000000097'; r jsonb; begin
 r := public.write_game_save(u,s,0,4,jsonb_build_object('ver',4,'gold',1),null);
 if (r->>'revision')::int <> 1 then raise exception 'first save failed: %', r; end if;
 r := public.write_game_save(u,s,1,4,jsonb_build_object('ver',4,'gold',2),null);
 if r->>'error' <> 'rate_limited' or (r->>'retry_after_ms')::int not between 1 and 2000 then raise exception 'second save not limited: %', r; end if;
 if (select revision from public.saves where user_id=u) <> 1 or (select data->>'gold' from public.saves where user_id=u) <> '1' then raise exception 'limited save changed the row'; end if;
 if exists (select 1 from public.save_backups where user_id=u) then raise exception 'limited save wrote a backup'; end if;
 update public.saves set server_saved_at = server_saved_at - interval '2001 milliseconds' where user_id=u;
 r := public.write_game_save(u,s,1,4,jsonb_build_object('ver',4,'gold',2),null);
 if (r->>'revision')::int <> 2 then raise exception 'save after the interval failed: %', r; end if;
end $$;
rollback;
