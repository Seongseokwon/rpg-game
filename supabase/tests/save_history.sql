\set ON_ERROR_STOP on
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000099');
insert into auth.sessions(id,user_id) values ('10000000-0000-0000-0000-000000000099','00000000-0000-0000-0000-000000000099');
select public.claim_game_session('00000000-0000-0000-0000-000000000099','10000000-0000-0000-0000-000000000099',true);
do $$ declare i integer; result jsonb; begin
 for i in 0..725 loop
  -- #92: step past the per-account save interval before each write.
  update public.saves set server_saved_at = server_saved_at - interval '1 minute' where user_id = '00000000-0000-0000-0000-000000000099';
  result := public.write_game_save('00000000-0000-0000-0000-000000000099','10000000-0000-0000-0000-000000000099',i,4,jsonb_build_object('ver',4,'value',i),null);
  if (result->>'revision')::int <> i+1 then raise exception 'bad revision %', result; end if;
 end loop;
 if (select count(*) from public.save_backups where user_id='00000000-0000-0000-0000-000000000099') <> 720 then raise exception 'backup retention failed'; end if;
 if (select min(revision) from public.save_backups where user_id='00000000-0000-0000-0000-000000000099') <> 6 then raise exception 'incorrect snapshots retained'; end if;
end $$;
rollback;
