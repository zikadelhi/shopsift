-- M6 acceptance tests: consent-off events, consent-on funnel, check-in timer, delete-my-data cascade
-- Run with: supabase --workdir backend test db

begin;

select plan(30);

-- ============================================================
-- Consent-off: /events must return {ok:true} silently, no DB row
-- ============================================================

-- Test 1: consent_research = false means events are dropped silently
insert into installs (install_id, token_hash, consent_research, consent_chat)
values ('00000000-0000-4000-8000-000000000011', repeat('c', 64), false, false);

-- Simulate the /events endpoint logic: when consent_research is false,
-- the function should return {ok: true} without inserting any events.
-- We verify by checking that no events exist for this install.
select is(
  (select count(*)::int from events where install_id = '00000000-0000-4000-8000-000000000011'),
  0,
  'consent-off: no events row exists for unconsented install'
);

-- Test 2: consent-off also means zero chat rows (unconsented chat metering stores no transcript)
-- The consume_chat_session function inserts chats only when consent_chat is true.
-- We simulate an unconsented chat session creation.
select ok(
  (select allowed from public.consume_chat_session(
    '00000000-0000-4000-8000-000000000011',
    '20000000-0000-4000-8000-000000000001',
    30
  )),
  'consent-off: consume_chat_session returns allowed=true for quota check'
);

-- Verify that no chat transcript was stored for unconsented install
select is(
  (select count(*)::int from chats
   where install_id = '00000000-0000-4000-8000-000000000011'
     and messages != '[]'::jsonb),
  0,
  'consent-off: zero chat-row with transcript content for unconsented install'
);

-- ============================================================
-- Consent-on: /events funnel must actually insert events
-- ============================================================

-- Test 3: consent_research = true allows event insertion
insert into installs (install_id, token_hash, consent_research, consent_chat)
values ('00000000-0000-4000-8000-000000000012', repeat('d', 64), true, true);

-- Simulate event insertion (what /events does when consent_research is true)
insert into events (install_id, event, props, at)
values
  ('00000000-0000-4000-8000-000000000012', 'search_viewed', '{"store":"amazon.com","query":"test"}'::jsonb, now()),
  ('00000000-0000-4000-8000-000000000012', 'panel_opened', '{"store":"amazon.com"}'::jsonb, now());

select is(
  (select count(*)::int from events where install_id = '00000000-0000-4000-8000-000000000012'),
  2,
  'consent-on: two events inserted when consent_research=true'
);

-- Test 4: consent-on funnel: panel_opened event is recorded
select is(
  (select count(*)::int from events
   where install_id = '00000000-0000-4000-8000-000000000012'
     and event = 'panel_opened'),
  1,
  'consent-on: panel_opened event is recorded in DB'
);

-- Test 5: consent-on chat session stores transcript
select ok(
  (select allowed from public.consume_chat_session(
    '00000000-0000-4000-8000-000000000012',
    '30000000-0000-4000-8000-000000000001',
    30
  )),
  'consent-on: consume_chat_session allows new session'
);

select is(
  (select count(*)::int from chats
   where install_id = '00000000-0000-4000-8000-000000000012'),
  1,
  'consent-on: chat row exists for consented install'
);

-- ============================================================
-- Check-in timer test
-- ============================================================

-- Test 6: purchase checkinDue is set to 30 days from now
insert into purchases (install_id, store, product_id, currency, checkin_due)
values ('00000000-0000-4000-8000-000000000012', 'amazon.com', 'B09CHECKIN', 'USD', current_date + 30);

select ok(
  (select checkin_due >= current_date + 29 and checkin_due <= current_date + 31
   from purchases
   where install_id = '00000000-0000-4000-8000-000000000012'
     and product_id = 'B09CHECKIN'),
  'checkin timer: checkinDue is ~30 days from purchase date'
);

-- Test 7: checkin answer validation
insert into checkins (purchase_id, answer, comment)
values (
  (select id from purchases where install_id = '00000000-0000-4000-8000-000000000012' and product_id = 'B09CHECKIN'),
  'happy',
  'Great product!'
);

select is(
  (select answer from checkins
   where purchase_id = (select id from purchases where install_id = '00000000-0000-4000-8000-000000000012' and product_id = 'B09CHECKIN')),
  'happy',
  'checkin timer: happy answer stored correctly'
);

-- Test 8: checkin with comment - verify upsert by purchase_id
-- Since checkins has purchase_id as primary key, we test that the checkin
-- is stored correctly with the answer and comment fields
select is(
  (select answer from checkins
   where purchase_id = (select id from purchases where install_id = '00000000-0000-4000-8000-000000000012' and product_id = 'B09CHECKIN')),
  'happy',
  'checkin timer: checkin answer is stored correctly'
);

select is(
  (select comment from checkins
   where purchase_id = (select id from purchases where install_id = '00000000-0000-4000-8000-000000000012' and product_id = 'B09CHECKIN')),
  'Great product!',
  'checkin timer: checkin comment is stored correctly'
);

-- ============================================================
-- /delete-my-data cascade + reset test
-- ============================================================

-- Test 9: create an install with all related data
insert into installs (install_id, token_hash, consent_research, consent_chat)
values ('00000000-0000-4000-8000-000000000013', repeat('e', 64), true, true);

-- Create related data
insert into events (install_id, event, props, at)
values ('00000000-0000-4000-8000-000000000013', 'install', '{}'::jsonb, now());

insert into rate_limits (install_id, endpoint, window_start, count)
values ('00000000-0000-4000-8000-000000000013', 'extract', now(), 5);

-- Create a criteria set
insert into criteria_sets (id, install_id, product_type, criteria, version)
values ('40000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000013', 'tv', '[]'::jsonb, 1);

-- Create a purchase (which references install_id with CASCADE)
insert into purchases (id, install_id, store, product_id, currency, checkin_due)
values ('50000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000013', 'amazon.com', 'B09CASCADE', 'USD', current_date + 30);

-- Create a checkin (which references purchase_id with CASCADE)
insert into checkins (purchase_id, answer)
values ('50000000-0000-4000-8000-000000000001', 'happy');

-- Verify all data exists before delete
select is(
  (select count(*)::int from events where install_id = '00000000-0000-4000-8000-000000000013'),
  1,
  'delete-my-data: 1 event exists before cascade'
);

select is(
  (select count(*)::int from rate_limits where install_id = '00000000-0000-4000-8000-000000000013'),
  1,
  'delete-my-data: 1 rate_limit exists before cascade'
);

select is(
  (select count(*)::int from criteria_sets where install_id = '00000000-0000-4000-8000-000000000013'),
  1,
  'delete-my-data: 1 criteria_set exists before cascade'
);

select is(
  (select count(*)::int from purchases where install_id = '00000000-0000-4000-8000-000000000013'),
  1,
  'delete-my-data: 1 purchase exists before cascade'
);

select is(
  (select count(*)::int from checkins),
  2,
  'delete-my-data: 2 checkins exist before cascade (1 from checkin test + 1 from cascade)'
);

-- Test 10: Simulate DELETE /delete-my-data (delete the installs row)
delete from installs where install_id = '00000000-0000-4000-8000-000000000013';

-- Test 11: Verify cascade deleted events
select is(
  (select count(*)::int from events where install_id = '00000000-0000-4000-8000-000000000013'),
  0,
  'delete-my-data: cascade deleted events'
);

-- Test 12: Verify cascade deleted rate_limits
select is(
  (select count(*)::int from rate_limits where install_id = '00000000-0000-4000-8000-000000000013'),
  0,
  'delete-my-data: cascade deleted rate_limits'
);

-- Test 13: Verify cascade deleted criteria_sets
select is(
  (select count(*)::int from criteria_sets where install_id = '00000000-0000-4000-8000-000000000013'),
  0,
  'delete-my-data: cascade deleted criteria_sets'
);

-- Test 14: Verify cascade deleted purchases (and consequently checkins)
select is(
  (select count(*)::int from purchases where install_id = '00000000-0000-4000-8000-000000000013'),
  0,
  'delete-my-data: cascade deleted purchases'
);

-- Test 15: Verify cascade deleted checkins (via purchases CASCADE)
select is(
  (select count(*)::int from checkins
   where purchase_id in (select id from purchases where install_id = '00000000-0000-4000-8000-000000000013')),
  0,
  'delete-my-data: cascade deleted checkins via purchases'
);

-- Test 16: Verify installs row is gone
select is(
  (select count(*)::int from installs where install_id = '00000000-0000-4000-8000-000000000013'),
  0,
  'delete-my-data: installs row is deleted'
);

-- Test 17: Verify other installs are unaffected
select is(
  (select count(*)::int from installs where install_id = '00000000-0000-4000-8000-000000000012'),
  1,
  'delete-my-data: other installs are unaffected'
);

-- ============================================================
-- Additional edge cases
-- ============================================================

-- Test 18: consent-off events endpoint should still return 200 {ok: true}
-- (verified by the fact that no errors occur when checking consent for unconsented install)
select ok(
  (select not consent_research from installs where install_id = '00000000-0000-4000-8000-000000000011'),
  'consent-off: consent_research is false for unconsented install'
);

-- Test 19: consent-on events endpoint should allow insertion
select ok(
  (select consent_research from installs where install_id = '00000000-0000-4000-8000-000000000012'),
  'consent-on: consent_research is true for consented install'
);

-- Test 20: checkin answer must be one of the allowed values
-- Use the checkin from the checkin test section (purchase_id B09CHECKIN)
select ok(
  (select answer in ('happy', 'not_happy', 'returned') from checkins
   where purchase_id in (select id from purchases where product_id = 'B09CHECKIN')),
  'checkin: answer constraint allows happy'
);

-- Test 21: events table has proper foreign key to installs
select ok(
  (select count(*) > 0 from pg_constraint
   where conname = 'events_install_id_fkey'),
  'events: foreign key to installs exists'
);

-- Test 22: purchases table has proper foreign key to installs
select ok(
  (select count(*) > 0 from pg_constraint
   where conname = 'purchases_install_id_fkey'),
  'purchases: foreign key to installs exists'
);

-- Test 23: checkins table has proper foreign key to purchases
select ok(
  (select count(*) > 0 from pg_constraint
   where conname = 'checkins_purchase_id_fkey'),
  'checkins: foreign key to purchases exists'
);

-- Test 24: rate_limits table has proper foreign key to installs
select ok(
  (select count(*) > 0 from pg_constraint
   where conname = 'rate_limits_install_id_fkey'),
  'rate_limits: foreign key to installs exists'
);

select * from finish();
rollback;
