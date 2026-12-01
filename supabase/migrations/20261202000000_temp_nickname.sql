-- New-player guide: every account gets a temporary nickname 'u_' + Seoul yyyymmdd + 6 digits until the player picks
-- one. Chosen names cannot contain '_' (src/rules.js nicknameError), so a temporary name never collides with them.
-- Returns the current nickname, making the temporary one on first call.
create or replace function public.ensure_nickname(p_user_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  insert into public.profiles (user_id) values (p_user_id) on conflict (user_id) do nothing;
  select nickname into v_name from public.profiles where user_id = p_user_id;
  while v_name is null loop
    begin
      update public.profiles
         set nickname = 'u_' || to_char(clock_timestamp() at time zone 'Asia/Seoul', 'YYYYMMDD') || lpad(floor(random() * 1000000)::int::text, 6, '0')
       where user_id = p_user_id and nickname is null
      returning nickname into v_name;
      -- Another request named this account first.
      if v_name is null then select nickname into v_name from public.profiles where user_id = p_user_id; end if;
    exception when unique_violation then
      null;   -- another account drew the same digits today; draw again
    end;
  end loop;
  return v_name;
end $$;
revoke all on function public.ensure_nickname(uuid) from public, anon, authenticated;
grant execute on function public.ensure_nickname(uuid) to service_role;
