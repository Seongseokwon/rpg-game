-- #230: purchases the server has verified, paid to the player as a mail `purchase:<receipt_id>`.
-- The save function adds a grant's recorded amounts to the currency bound (creditedPurchases in src/rules.js), so
-- a bought pack is not refused as an unexplained gain, while a save that only edits currency or forges a mail still
-- is. A receipt is the primary key: it pays one account once. No client reads or writes the table.
create table if not exists public.purchase_grants (
  receipt_id text primary key check (length(receipt_id) between 1 and 128 and receipt_id ~ '^[A-Za-z0-9._:-]+$'),
  user_id uuid not null references auth.users(id) on delete cascade,
  product text not null check (length(product) between 1 and 32),
  -- Currency amounts only, e.g. {"star": 7000}.
  rewards jsonb not null check (jsonb_typeof(rewards) = 'object' and length(rewards::text) <= 200),
  granted_at timestamptz not null default now(),
  -- Server time of the last accepted save that the grant was credited in (null until the mail is claimed).
  credited_at timestamptz
);
create index if not exists purchase_grants_user_idx on public.purchase_grants(user_id, granted_at);
alter table public.purchase_grants enable row level security;
revoke all on public.purchase_grants from public, anon, authenticated;

-- Records one verified purchase. Called by the payment verifier or, for tests, by the operator. Idempotent per
-- receipt: the same receipt again returns granted=false and pays nothing more; a receipt already used by another
-- account is refused.
create or replace function public.grant_purchase(p_user_id uuid, p_receipt_id text, p_product text, p_rewards jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb; owner uuid;
begin
  if p_user_id is null or p_receipt_id is null or p_product is null or jsonb_typeof(p_rewards) is distinct from 'object'
     or p_rewards = '{}'::jsonb then
    raise exception 'invalid purchase' using errcode = '22023';
  end if;
  for k, v in select * from jsonb_each(p_rewards) loop
    if k not in ('gold', 'stone', 'star') or jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric <= 0
       or (v #>> '{}')::numeric <> floor((v #>> '{}')::numeric) or (v #>> '{}')::numeric > 1000000000 then
      raise exception 'invalid purchase rewards' using errcode = '22023';
    end if;
  end loop;
  insert into public.purchase_grants(receipt_id, user_id, product, rewards)
    values (p_receipt_id, p_user_id, p_product, p_rewards)
    on conflict (receipt_id) do nothing;
  if found then return jsonb_build_object('granted', true, 'receipt_id', p_receipt_id); end if;
  select user_id into owner from public.purchase_grants where receipt_id = p_receipt_id;
  if owner is distinct from p_user_id then return jsonb_build_object('error', 'receipt_used'); end if;
  return jsonb_build_object('granted', false, 'receipt_id', p_receipt_id);
end;
$$;
revoke all on function public.grant_purchase(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.grant_purchase(uuid, text, text, jsonb) to service_role;

-- The account's grants, for the save function (bound) and for the game (purchase mails). Newest 200 is far more
-- than an account buys; older ones were long since claimed.
create or replace function public.list_purchase_grants(p_user_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('receipt_id', g.receipt_id, 'product', g.product, 'rewards', g.rewards,
    'granted_at', g.granted_at, 'credited_at', g.credited_at) order by g.granted_at), '[]'::jsonb)
  from (select * from public.purchase_grants where user_id = p_user_id order by granted_at desc limit 200) g;
$$;
revoke all on function public.list_purchase_grants(uuid) from public, anon, authenticated;
grant execute on function public.list_purchase_grants(uuid) to service_role;

-- After a save that credited grants has landed, stamp them with the server time of that save.
create or replace function public.mark_purchases_credited(p_user_id uuid, p_receipt_ids text[], p_at timestamptz)
returns integer language sql security definer set search_path = '' as $$
  with done as (
    update public.purchase_grants set credited_at = p_at
    where user_id = p_user_id and receipt_id = any(p_receipt_ids) returning 1
  ) select count(*)::integer from done;
$$;
revoke all on function public.mark_purchases_credited(uuid, text[], timestamptz) from public, anon, authenticated;
grant execute on function public.mark_purchases_credited(uuid, text[], timestamptz) to service_role;
