-- #91: restore one of the account's latest 10 automatic snapshots. The write goes through write_game_save, so the
-- active-session gate, the revision check and history stay as they are: the progress being replaced becomes a
-- snapshot like on any save. restored_at lets the save function's currency bound skip history from before it.
alter table public.profiles add column restored_at timestamptz;

create function public.restore_game_save(p_user_id uuid, p_session_id uuid, p_backup_id bigint, p_base_revision bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare picked public.save_backups%rowtype; outcome jsonb;
begin
  if p_user_id is null or p_session_id is null or p_backup_id is null or p_base_revision is null then
    raise exception 'invalid restore request' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0));
  select b.* into picked from (
    select * from public.save_backups where user_id = p_user_id order by created_at desc, id desc limit 10
  ) b where b.id = p_backup_id;
  if not found then
    return jsonb_build_object('error', 'backup_not_found');
  end if;
  outcome := public.write_game_save(p_user_id, p_session_id, p_base_revision, picked.save_ver, picked.data, picked.device_id);
  if outcome ? 'error' or (outcome->>'conflict')::boolean then
    return outcome;
  end if;
  update public.profiles set restored_at = (outcome->>'server_time')::timestamptz where user_id = p_user_id;
  return outcome || jsonb_build_object('data', picked.data);
end $$;
revoke all on function public.restore_game_save(uuid, uuid, bigint, bigint) from public, anon, authenticated;
grant execute on function public.restore_game_save(uuid, uuid, bigint, bigint) to service_role;
