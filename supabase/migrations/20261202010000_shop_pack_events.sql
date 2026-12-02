-- #196: the star bead package fake shop adds two behaviour events. `shop_pack_view` is the tap rate's
-- denominator (the packages became visible), `shop_pack_tap` its numerator (detail carries the package id).
alter table public.game_events drop constraint if exists game_events_name_check;
alter table public.game_events add constraint game_events_name_check check (name in (
  'first_run', 'tutorial_step', 'stage_reach', 'boss_fail', 'summon', 'offline_claim',
  'session_start', 'session_end', 'shop_pack_view', 'shop_pack_tap'));
