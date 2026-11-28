\set ON_ERROR_STOP on
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-0000000000c1');
insert into auth.sessions(id,user_id) values ('10000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000c1');
select public.claim_game_session('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-0000000000c1',true);
do $$ declare i integer; result jsonb; oldest bigint; target bigint; begin
 for i in 0..14 loop
  -- #92: step past the per-account save interval before each write.
  update public.saves set server_saved_at = server_saved_at - interval '1 minute' where user_id = '00000000-0000-0000-0000-0000000000c1';
  perform public.write_game_save('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-0000000000c1',i,4,jsonb_build_object('ver',4,'value',i),null);
 end loop;
 -- 15 saves: revision 15 is live, revisions 1..14 are snapshots; only the latest 10 (5..14) can be restored
 select id into oldest from public.save_backups where user_id='00000000-0000-0000-0000-0000000000c1' and revision = 4;
 result := public.restore_game_save('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-0000000000c1',oldest,15);
 if result->>'error' <> 'backup_not_found' then raise exception 'restored outside the latest 10: %', result; end if;
 select id into target from public.save_backups where user_id='00000000-0000-0000-0000-0000000000c1' and revision = 7;
 result := public.restore_game_save('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-0000000000c1',target,15);
 if result->>'error' <> 'rate_limited' then raise exception 'restore skipped the save interval: %', result; end if;
 update public.saves set server_saved_at = server_saved_at - interval '1 minute' where user_id = '00000000-0000-0000-0000-0000000000c1';
 result := public.restore_game_save('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-0000000000c1',target,14);
 if (result->>'conflict')::boolean is not true then raise exception 'stale revision not refused: %', result; end if;
 result := public.restore_game_save('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-0000000000c1',target,15);
 if (result->>'revision')::int <> 16 or (result->'data'->>'value')::int <> 6 then raise exception 'bad restore: %', result; end if;
 if (select (data->>'value')::int from public.saves where user_id='00000000-0000-0000-0000-0000000000c1') <> 6 then raise exception 'save not restored'; end if;
 if not exists (select 1 from public.save_backups where user_id='00000000-0000-0000-0000-0000000000c1' and revision = 15 and (data->>'value')::int = 14) then raise exception 'replaced progress not kept'; end if;
 if (select restored_at from public.profiles where user_id='00000000-0000-0000-0000-0000000000c1') is null then raise exception 'restored_at not set'; end if;
 -- a session replaced by another device cannot restore
 insert into auth.sessions(id,user_id) values ('10000000-0000-0000-0000-0000000000c2','00000000-0000-0000-0000-0000000000c1');
 perform public.claim_game_session('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-0000000000c2',true);
 result := public.restore_game_save('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-0000000000c1',target,16);
 if result->>'error' <> 'session_replaced' then raise exception 'replaced session restored: %', result; end if;
end $$;
rollback;
