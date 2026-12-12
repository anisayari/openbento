-- Opt-in setup for static sites. Keep this outside the CLI migrations.
-- RLS policies filter rows but do not grant the underlying table privilege.
grant insert on table public.openbento_analytics_events to anon;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'openbento_analytics_events'
      and policyname = 'Allow public inserts'
  ) then
    create policy "Allow public inserts" on public.openbento_analytics_events
      for insert to anon with check (true);
  end if;
end $$;
