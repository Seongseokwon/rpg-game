\set ON_ERROR_STOP on
-- #230: a receipt pays one account once, amounts are currencies only, the stamp follows the landed save, no client
-- access, and the grants go with the account.
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000230'), ('00000000-0000-0000-0000-000000000231');
do $$
declare u uuid := '00000000-0000-0000-0000-000000000230'; v uuid := '00000000-0000-0000-0000-000000000231'; r jsonb; ok boolean; list jsonb;
begin
  r := public.grant_purchase(u, 'GPA.1234-5678', 'large', '{"star":7000}');
  if r->>'granted' <> 'true' then raise exception 'first grant: %', r; end if;
  -- The same receipt again (a retried webhook, two at once) pays nothing more.
  r := public.grant_purchase(u, 'GPA.1234-5678', 'large', '{"star":7000}');
  if r->>'granted' <> 'false' then raise exception 'second grant paid: %', r; end if;
  r := public.grant_purchase(v, 'GPA.1234-5678', 'large', '{"star":7000}');
  if r->>'error' <> 'receipt_used' then raise exception 'receipt reused by another account: %', r; end if;
  if (select count(*) from public.purchase_grants) <> 1 then raise exception 'duplicate rows'; end if;
  foreach r in array array['{}', '{"star":-1}', '{"star":1.5}', '{"star":"7000"}', '{"ruby":10}', '[7000]']::jsonb[] loop
    ok := false;
    begin perform public.grant_purchase(u, 'GPA.bad', 'large', r); exception when sqlstate '22023' then ok := true; end;
    if not ok then raise exception 'bad rewards accepted: %', r; end if;
  end loop;
  ok := false;
  begin perform public.grant_purchase(u, 'bad receipt id', 'large', '{"star":1}'); exception when check_violation then ok := true; end;
  if not ok then raise exception 'receipt id with spaces accepted'; end if;

  perform public.grant_purchase(u, 'GPA.2', 'small', '{"star":600}');
  list := public.list_purchase_grants(u);
  if jsonb_array_length(list) <> 2 or list->0->>'receipt_id' <> 'GPA.1234-5678' or (list->0->'rewards'->>'star')::int <> 7000
     or list->0->'credited_at' <> 'null'::jsonb then raise exception 'list: %', list; end if;
  if jsonb_array_length(public.list_purchase_grants(v)) <> 0 then raise exception 'another account sees grants'; end if;

  if public.mark_purchases_credited(u, array['GPA.2', 'GPA.unknown'], '2026-12-03T00:00:00Z') <> 1 then raise exception 'mark count'; end if;
  if public.mark_purchases_credited(v, array['GPA.1234-5678'], now()) <> 0 then raise exception 'marked another account''s grant'; end if;
  if (select credited_at from public.purchase_grants where receipt_id = 'GPA.2') <> '2026-12-03T00:00:00Z' then raise exception 'stamp not kept'; end if;
  if (select credited_at from public.purchase_grants where receipt_id = 'GPA.1234-5678') is not null then raise exception 'unmarked grant stamped'; end if;
end $$;
set local role authenticated;
do $$ declare ok boolean := false; begin
  begin perform 1 from public.purchase_grants; exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'client can read grants'; end if;
  ok := false;
  begin perform public.grant_purchase('00000000-0000-0000-0000-000000000230', 'GPA.free', 'large', '{"star":7000}'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'client can grant itself a purchase'; end if;
  ok := false;
  begin perform public.list_purchase_grants('00000000-0000-0000-0000-000000000230'); exception when insufficient_privilege then ok := true; end;
  if not ok then raise exception 'client can list grants directly'; end if;
end $$;
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-000000000230';
do $$ begin if exists (select 1 from public.purchase_grants) then raise exception 'grants survived account deletion'; end if; end $$;
rollback;
