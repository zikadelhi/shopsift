create extension if not exists pg_cron;

-- Every 15 minutes: purge rate-limit windows older than 1 hour
select cron.schedule(
  'purge_rate_limits',
  '*/15 * * * *',
  $$ delete from rate_limits where window_start < now() - interval '1 hour' $$
);

-- Daily 03:00 UTC: purge chat transcripts older than 12 months
select cron.schedule(
  'purge_chats',
  '0 3 * * *',
  $$ delete from chats where updated_at < now() - interval '12 months' $$
);

-- Daily 03:10 UTC: purge events older than 24 months
select cron.schedule(
  'purge_events',
  '10 3 * * *',
  $$ delete from events where at < now() - interval '24 months' $$
);
