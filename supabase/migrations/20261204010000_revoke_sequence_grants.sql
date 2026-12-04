-- #248 (permission review): every game table already revokes all privileges from public, anon and authenticated,
-- but the sequences behind their id columns (identity and bigserial) can keep Supabase's default grants, which let
-- any API key call nextval() on them. Only the SECURITY DEFINER functions (run as the owner) insert rows, so the
-- client roles need no sequence privileges at all.
do $$
declare s record;
begin
  for s in select sequence_schema, sequence_name from information_schema.sequences where sequence_schema = 'public' loop
    execute format('revoke all on sequence %I.%I from public, anon, authenticated', s.sequence_schema, s.sequence_name);
  end loop;
end $$;
