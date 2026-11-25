-- #67 B-1: the save Edge Function bounds how much gold, stone and star a save may gain (src/rules.js
-- economyViolation). A save over the bound still lands; this logs the rule once per account, guests included,
-- and hides the account's leaderboard rows the same way record_scores treats a cheat rule.
create or replace function public.record_cheat_flag(p_user_id uuid, p_rule text, p_detail jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user_id is null or p_rule is null then
    raise exception 'invalid cheat flag' using errcode = '22023';
  end if;
  update public.leaderboard_entries set hidden = true where user_id = p_user_id and not hidden;
  if not exists (select 1 from public.cheat_flags where user_id = p_user_id and rule = p_rule) then
    insert into public.cheat_flags (user_id, rule, detail) values (p_user_id, p_rule, coalesce(p_detail, '{}'::jsonb));
  end if;
end $$;
revoke all on function public.record_cheat_flag(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.record_cheat_flag(uuid, text, jsonb) to service_role;
