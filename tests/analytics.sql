-- Run only on an empty, disposable PostgreSQL cluster with pgcrypto available.
\set ON_ERROR_STOP 1
begin;
create role anon nologin;
\ir ../supabase/migrations/20251230170000_openbento_analytics.sql
insert into public.openbento_analytics_events (site_id, event_type, block_id)
values ('legacy', 'page_view', null), ('legacy', 'click', 'first');

\ir ../supabase/migrations/20261212000000_openbento_session_events.sql
-- Even an existing table grant must not bypass the default RLS configuration.
grant insert on public.openbento_analytics_events to anon;
set local role anon;
do $$
begin
  insert into public.openbento_analytics_events (site_id, event_type)
    values ('disabled', 'page_view');
  raise exception 'Direct inserts enabled without opting in';
exception when insufficient_privilege then null;
end $$;
reset role;
revoke insert on public.openbento_analytics_events from anon;

\ir ../supabase/analytics-exports.sql
set local role anon;
insert into public.openbento_analytics_events
  (site_id, event_type, visitor_id, session_id, viewport_w, viewport_h, timezone,
   duration_seconds, scroll_depth, engaged, block_title)
values ('active', 'session_end', 'visitor', 'session', 375, 640, 'UTC', 17, 40, true, null);
reset role;

-- Rerun the complete setup and simulate installations with broad table grants.
\ir ../supabase/migrations/20251230170000_openbento_analytics.sql
\ir ../supabase/migrations/20261212000000_openbento_session_events.sql
\ir ../supabase/analytics-exports.sql
grant select, update, delete on public.openbento_analytics_events to anon;
set local role anon;
do $$
begin
  if exists (select 1 from public.openbento_analytics_events) then
    raise exception 'Anonymous reads allowed';
  end if;
  update public.openbento_analytics_events set site_id = 'changed';
  if found then raise exception 'Anonymous updates allowed'; end if;
  delete from public.openbento_analytics_events;
  if found then raise exception 'Anonymous deletion allowed'; end if;
end $$;
reset role;

do $$
begin
  if (select count(*) from public.openbento_analytics_events where site_id = 'legacy') <> 2
    or not exists (select 1 from public.openbento_analytics_events
                   where site_id = 'active' and event_type = 'session_end' and engaged) then
    raise exception 'Events lost during upgrade';
  end if;
end $$;
rollback;
