-- One row per account per Seoul day, filled from cloud saves: enough for D1/D7 retention and drop-off stage.
-- Server-only (no client grants); holds no save contents beyond the stage number.
create table public.activity_days (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  saves integer not null default 1,
  max_stage integer,
  primary key (user_id, day)
);
alter table public.activity_days enable row level security;
revoke all on public.activity_days from public, anon, authenticated;

create or replace function public.record_activity_day() returns trigger
language plpgsql security definer set search_path = '' as $$
declare stage integer;
begin
  -- Never fail the save over a malformed stage value.
  stage := case when jsonb_typeof(new.data->'stage') = 'number' then floor((new.data->>'stage')::numeric)::integer end;
  insert into public.activity_days(user_id, day, max_stage)
    values (new.user_id, (now() at time zone 'Asia/Seoul')::date, stage)
  on conflict (user_id, day) do update
    set saves = public.activity_days.saves + 1,
        max_stage = greatest(public.activity_days.max_stage, excluded.max_stage);
  return new;
end $$;
revoke all on function public.record_activity_day() from public, anon, authenticated;

create trigger saves_record_activity_day after insert or update on public.saves
  for each row execute function public.record_activity_day();
