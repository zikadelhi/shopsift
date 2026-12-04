-- Backoffice telemetry: alerts table, materialized views, refresh & retention

create extension if not exists pg_cron;

-- ============================================================================
-- 1. Alerts table
-- ============================================================================

create table backoffice_alerts (
  id bigserial primary key,
  severity text not null check (severity in ('info', 'warning', 'critical')),
  store text check (store in ('amazon.co.uk', 'amazon.com', 'amazon.de')) null,
  alert_type text not null,
  message text not null,
  details jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  acknowledged boolean not null default false,
  acknowledged_at timestamptz null,
  acknowledged_by text null,
  resolved_at timestamptz null,
  created_at timestamptz not null default now()
);

alter table backoffice_alerts enable row level security;

-- ============================================================================
-- 2. Materialized view: parse health daily
-- ============================================================================

create materialized view mv_parse_health_daily as
select
  date_trunc('day', e.at)::date as day,
  e.props->>'store' as store,
  count(*) as total_events,
  count(*) filter (where (e.props->>'success')::boolean = true) as successful,
  round(
    100.0 * count(*) filter (where (e.props->>'success')::boolean = true)
      / nullif(count(*), 0),
    2
  ) as success_rate_pct,
  round(avg((e.props->>'duration_ms')::numeric), 1) as avg_duration_ms,
  percentile_cont(0.5) within group (
    order by (e.props->>'duration_ms')::numeric
  ) as p50_ms,
  percentile_cont(0.9) within group (
    order by (e.props->>'duration_ms')::numeric
  ) as p90_ms,
  percentile_cont(0.99) within group (
    order by (e.props->>'duration_ms')::numeric
  ) as p99_ms
from events e
where e.event = 'parse_health'
  and e.at >= now() - interval '6 months'
group by date_trunc('day', e.at)::date, e.props->>'store'
with data;

-- ============================================================================
-- 3. Materialized view: store usage daily
-- ============================================================================

create materialized view mv_store_usage_daily as
select
  date_trunc('day', e.at)::date as day,
  e.props->>'store' as store,
  count(distinct e.install_id) as unique_install_ids,
  count(*) as total_events,
  count(*) filter (where e.event = 'panel_opened') as panel_opens,
  count(*) filter (where e.event = 'search_viewed') as search_views
from events e
where e.at >= now() - interval '6 months'
group by date_trunc('day', e.at)::date, e.props->>'store'
with data;

-- ============================================================================
-- 4. Refresh function
-- ============================================================================

create or replace function refresh_backoffice_views()
returns void
language plpgsql
as $$
begin
  refresh materialized view mv_parse_health_daily;
  refresh materialized view mv_store_usage_daily;
end;
$$;

-- ============================================================================
-- 5. Cron jobs
-- ============================================================================

-- Refresh materialized views every 6 hours
select cron.schedule(
  'refresh_backoffice_views',
  '0 */6 * * *',
  $$ select refresh_backoffice_views() $$
);

-- ============================================================================
-- 6. Update existing retention policies (override 0005_housekeeping)
-- ============================================================================

-- Purge events older than 6 months (was 24)
select cron.schedule(
  'purge_events',
  '10 3 * * *',
  $$ delete from events where at < now() - interval '6 months' $$
);

-- Purge chats older than 6 months (was 12)
select cron.schedule(
  'purge_chats',
  '0 3 * * *',
  $$ delete from chats where updated_at < now() - interval '6 months' $$
);

-- Purge alerts older than 6 months
select cron.schedule(
  'purge_alerts',
  '20 3 * * *',
  $$ delete from backoffice_alerts where created_at < now() - interval '6 months' $$
);
