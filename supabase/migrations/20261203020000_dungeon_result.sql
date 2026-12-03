-- #228 (PR #268 review): `dungeon_result` (detail: kind, diff, won, shield, broken, sec, gaveUp) joins the behaviour
-- events, so the playtest can see how often a stone-dungeon shield is broken and how often an entry ends in defeat.
alter table public.game_events drop constraint if exists game_events_name_check;
alter table public.game_events add constraint game_events_name_check check (name in (
  'first_run', 'tutorial_step', 'stage_reach', 'boss_fail', 'summon', 'offline_claim',
  'session_start', 'session_end', 'shop_pack_view', 'shop_pack_tap', 'dungeon_enter', 'dungeon_result'));
