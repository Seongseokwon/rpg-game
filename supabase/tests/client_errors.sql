\set ON_ERROR_STOP on
-- GS-070: one row per account and error, 10 new errors per account per hour, 100 kept, no client access.
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000070'), ('00000000-0000-0000-0000-000000000071');
do $$ declare u uuid := '00000000-0000-0000-0000-000000000070'; v uuid := '00000000-0000-0000-0000-000000000071'; r jsonb; begin
 r := public.record_client_error(u, 'aaaa', 'TypeError: boom', 'at frame', '0.1.38', 'battle', 'Mozilla/5.0');
 if r->>'recorded' <> 'true' then raise exception 'first report not recorded: %', r; end if;
 r := public.record_client_error(u, 'aaaa', 'TypeError: boom', 'at frame', '0.1.38', 'battle', 'Mozilla/5.0');
 if r->>'recorded' <> 'false' or r->>'reason' <> 'duplicate' then raise exception 'duplicate recorded: %', r; end if;
 r := public.record_client_error(v, 'aaaa', 'TypeError: boom', null, null, null, null);
 if r->>'recorded' <> 'true' then raise exception 'other account blocked: %', r; end if;
 for i in 2..10 loop r := public.record_client_error(u, 'e' || i, 'err', null, null, null, null); end loop;
 r := public.record_client_error(u, 'e11', 'err', null, null, null, null);
 if r->>'error' <> 'rate_limited' then raise exception '11th error in an hour not limited: %', r; end if;
 if (select count(*) from public.client_errors where user_id = u) <> 10 then raise exception 'limited report wrote a row'; end if;
 update public.client_errors set created_at = created_at - interval '2 hours' where user_id = u;
 r := public.record_client_error(u, 'e11', 'err', null, null, null, null);
 if r->>'recorded' <> 'true' then raise exception 'report after an hour refused: %', r; end if;
 begin
   perform public.record_client_error(u, 'BAD', 'err', null, null, null, null);
   raise exception 'invalid signature accepted';
 exception when sqlstate '22023' then null; end;
 begin
   perform public.record_client_error(u, 'ok', repeat('m', 501), null, null, null, null);
   raise exception 'long message accepted';
 exception when sqlstate '22023' then null; end;
 -- At most 100 rows are kept per account, the newest ones.
 update public.client_errors set created_at = created_at - interval '1 day' where user_id = u;
 for i in 1..95 loop
   r := public.record_client_error(u, 'f' || i, 'err', null, null, null, null);
   update public.client_errors set created_at = created_at - interval '2 hours' where user_id = u and signature = 'f' || i;
 end loop;
 if (select count(*) from public.client_errors where user_id = u) <> 100 then raise exception 'more than 100 kept: %', (select count(*) from public.client_errors where user_id = u); end if;
 if exists (select 1 from public.client_errors where user_id = u and signature = 'aaaa') then raise exception 'oldest row kept'; end if;
 -- Rows older than 90 days go when a new error arrives.
 update public.client_errors set created_at = now() - interval '91 days' where user_id = v;
 r := public.record_client_error(u, 'g1', 'err', null, null, null, null);
 if exists (select 1 from public.client_errors where user_id = v) then raise exception 'old row kept'; end if;
end $$;
set local role authenticated;
do $$ begin
  perform 1 from public.client_errors;
  raise exception 'clients can read client_errors';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform public.record_client_error('00000000-0000-0000-0000-000000000070', 'zz', 'x', null, null, null, null);
  raise exception 'clients can call record_client_error';
exception when insufficient_privilege then null; end $$;
reset role;
-- Deleting the account removes its errors.
delete from auth.users where id = '00000000-0000-0000-0000-000000000070';
do $$ begin if exists (select 1 from public.client_errors) then raise exception 'errors survived account deletion'; end if; end $$;
rollback;
