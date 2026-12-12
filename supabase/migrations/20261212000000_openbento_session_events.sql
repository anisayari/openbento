-- Keep existing page views and clicks while accepting the exporter's session metadata.
alter table public.openbento_analytics_events
  add column if not exists visitor_id text,
  add column if not exists session_id text,
  add column if not exists viewport_w integer,
  add column if not exists viewport_h integer,
  add column if not exists timezone text,
  add column if not exists duration_seconds integer,
  add column if not exists scroll_depth integer,
  add column if not exists engaged boolean,
  add column if not exists block_title text;

alter table public.openbento_analytics_events
  drop constraint if exists openbento_analytics_events_event_type_check;
alter table public.openbento_analytics_events
  add constraint openbento_analytics_events_event_type_check
  check (event_type in ('page_view', 'click', 'session_end'));
