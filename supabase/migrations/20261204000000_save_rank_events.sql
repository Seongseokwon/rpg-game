-- #240: `save_issue` (detail: kind = rate_limited | offline | too_large | conflict, tries) records a cloud upload
-- that failed, once per run of failures, and a revision conflict before the page reloads to the server copy.
-- #251: `rank_load` (detail: board, ms, ok, timeout) records how long the ranking panel took to load or fail.
alter table public.game_events drop constraint if exists game_events_name_check;
alter table public.game_events add constraint game_events_name_check check (name in (
  'first_run', 'tutorial_step', 'stage_reach', 'boss_fail', 'summon', 'offline_claim',
  'session_start', 'session_end', 'shop_pack_view', 'shop_pack_tap', 'dungeon_enter', 'dungeon_result',
  'save_issue', 'rank_load'));
