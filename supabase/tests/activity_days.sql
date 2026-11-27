\set ON_ERROR_STOP on
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000098');
insert into auth.sessions(id,user_id) values ('10000000-0000-0000-0000-000000000098','00000000-0000-0000-0000-000000000098');
select public.claim_game_session('00000000-0000-0000-0000-000000000098','10000000-0000-0000-0000-000000000098',true);
do $$ declare r public.activity_days%rowtype; begin
 perform public.write_game_save('00000000-0000-0000-0000-000000000098','10000000-0000-0000-0000-000000000098',0,4,jsonb_build_object('ver',4,'stage',12),null);
 -- #92: step past the save interval without the backdate itself counting as a save (it fires the trigger).
 alter table public.saves disable trigger saves_record_activity_day;
 update public.saves set server_saved_at = server_saved_at - interval '1 minute' where user_id='00000000-0000-0000-0000-000000000098';
 alter table public.saves enable trigger saves_record_activity_day;
 perform public.write_game_save('00000000-0000-0000-0000-000000000098','10000000-0000-0000-0000-000000000098',1,4,jsonb_build_object('ver',4,'stage',9),null);
 -- #92: step past the save interval without the backdate itself counting as a save (it fires the trigger).
 alter table public.saves disable trigger saves_record_activity_day;
 update public.saves set server_saved_at = server_saved_at - interval '1 minute' where user_id='00000000-0000-0000-0000-000000000098';
 alter table public.saves enable trigger saves_record_activity_day;
 perform public.write_game_save('00000000-0000-0000-0000-000000000098','10000000-0000-0000-0000-000000000098',2,4,jsonb_build_object('ver',4,'stage','bad'),null);
 select * into r from public.activity_days where user_id='00000000-0000-0000-0000-000000000098';
 if r.saves <> 3 or r.max_stage <> 12 or r.day <> (now() at time zone 'Asia/Seoul')::date then raise exception 'activity day wrong: %', row_to_json(r); end if;
end $$;
rollback;
