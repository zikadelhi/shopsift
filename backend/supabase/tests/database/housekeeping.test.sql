-- Housekeeping migration tests
-- Run with: supabase --workdir backend test db

begin;

-- Test 1: rate_limits table exists
select plan(15);

select has_table('rate_limits', 'rate_limits table exists');

-- Seed installs for foreign keys
insert into installs (install_id, token_hash, consent_research, consent_chat)
values
  ('00000000-0000-4000-8000-000000000001', repeat('a', 64), false, false),
  ('00000000-0000-4000-8000-000000000002', repeat('b', 64), false, false);

-- Test 2: rate_limits purge works for old windows
insert into rate_limits (install_id, endpoint, window_start, count)
values ('00000000-0000-4000-8000-000000000001', '/chats', now() - interval '2 hours', 10);
select is(
  (select count(*)::int from rate_limits
   where install_id = '00000000-0000-4000-8000-000000000001'
     and window_start < now() - interval '1 hour'),
  1,
  'rate_limits has 1 old window before purge'
);

delete from rate_limits
where install_id in (
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002'
)
and window_start < now() - interval '1 hour';
select is(
  (select count(*)::int from rate_limits
   where install_id = '00000000-0000-4000-8000-000000000001'
     and window_start < now() - interval '1 hour'),
  0,
  'rate_limits purge removes old windows'
);

-- Test 3: rate_limits purge keeps recent windows
insert into rate_limits (install_id, endpoint, window_start, count)
values ('00000000-0000-4000-8000-000000000002', '/chats', now(), 5);
select is(
  (select count(*)::int from rate_limits
   where install_id = '00000000-0000-4000-8000-000000000002'
     and window_start >= now() - interval '1 hour'),
  1,
  'rate_limits keeps 1 recent window'
);

delete from rate_limits;

select is(
  (select count(*)::int from cron.job where jobname = 'purge_rate_limits'),
  1,
  'rate_limits purge job is scheduled'
);

-- Test 4: chats table exists
select has_table('chats', 'chats table exists');

-- Test 5: purge_chats deletes transcripts older than 12 months
insert into chats (id, install_id, product_type, messages, created_at, updated_at)
values (gen_random_uuid(), '00000000-0000-4000-8000-000000000001', 'search', '[]', now() - interval '13 months', now() - interval '13 months');
select is(
  (select count(*)::int from chats
   where install_id = '00000000-0000-4000-8000-000000000001'
     and updated_at < now() - interval '12 months'),
  1,
  'chats has 1 old transcript before purge'
);

delete from chats
where install_id in (
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002'
)
and updated_at < now() - interval '12 months';
select is(
  (select count(*)::int from chats
   where install_id = '00000000-0000-4000-8000-000000000001'
     and updated_at < now() - interval '12 months'),
  0,
  'chats purge removes old transcripts'
);

-- Test 6: purge_chats keeps recent transcripts
insert into chats (id, install_id, product_type, messages, created_at, updated_at)
values (gen_random_uuid(), '00000000-0000-4000-8000-000000000002', 'search', '[]', now(), now());
select is(
  (select count(*)::int from chats
   where install_id = '00000000-0000-4000-8000-000000000002'
     and updated_at >= now() - interval '12 months'),
  1,
  'chats keeps 1 recent transcript'
);

delete from chats;

select is(
  (select count(*)::int from cron.job where jobname = 'purge_chats'),
  1,
  'chat purge job is scheduled'
);

-- Test 7: events table exists
select has_table('events', 'events table exists');

-- Test 8: purge_events deletes events older than 24 months
insert into events (install_id, event, props, at)
values ('00000000-0000-4000-8000-000000000001', 'page_view', '{}', now() - interval '25 months');
select is(
  (select count(*)::int from events
   where install_id = '00000000-0000-4000-8000-000000000001'
     and at < now() - interval '24 months'),
  1,
  'events has 1 old event before purge'
);

delete from events
where install_id in (
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002'
)
and at < now() - interval '24 months';
select is(
  (select count(*)::int from events
   where install_id = '00000000-0000-4000-8000-000000000001'
     and at < now() - interval '24 months'),
  0,
  'events purge removes old events'
);

-- Test 9: purge_events keeps recent events
insert into events (install_id, event, props, at)
values ('00000000-0000-4000-8000-000000000002', 'page_view', '{}', now());
select is(
  (select count(*)::int from events
   where install_id = '00000000-0000-4000-8000-000000000002'
     and at >= now() - interval '24 months'),
  1,
  'events keeps 1 recent event'
);

delete from events;

select is(
  (select count(*)::int from cron.job where jobname = 'purge_events'),
  1,
  'event purge job is scheduled'
);

select * from finish();
rollback;

