-- #243: bounded game event names; deploy before enabling VITE_FUNNEL_EVENTS_V2.
alter table public.game_events drop constraint if exists game_events_name_check;
alter table public.game_events add constraint game_events_name_check check (name in (
  'first_run', 'tutorial_step', 'stage_reach', 'boss_fail', 'summon', 'offline_claim',
  'session_start', 'session_end', 'shop_pack_view', 'shop_pack_tap', 'dungeon_enter', 'dungeon_result',
  'save_issue', 'rank_load', 'mission_claim', 'tab_view'));
