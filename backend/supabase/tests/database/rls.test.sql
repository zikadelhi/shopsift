begin;

select plan(35);

select has_table('public', 'installs', 'installs table exists');
select has_table('public', 'product_specs', 'product_specs table exists');
select has_column(
  'public',
  'product_specs',
  'source_bullets',
  'product_specs retains source bullets for match grounding'
);
select has_table('public', 'criterion_matches', 'criterion_matches table exists');
select has_table('public', 'criteria_sets', 'criteria_sets table exists');
select has_table('public', 'chats', 'chats table exists');
select has_table('public', 'purchases', 'purchases table exists');
select has_table('public', 'checkins', 'checkins table exists');
select has_table('public', 'events', 'events table exists');
select has_table('public', 'rate_limits', 'rate_limits table exists');
select ok((select relrowsecurity from pg_class where oid = 'public.installs'::regclass), 'RLS enabled on installs');
select ok((select relrowsecurity from pg_class where oid = 'public.product_specs'::regclass), 'RLS enabled on product_specs');
select ok((select relrowsecurity from pg_class where oid = 'public.criterion_matches'::regclass), 'RLS enabled on criterion_matches');
select ok((select relrowsecurity from pg_class where oid = 'public.criteria_sets'::regclass), 'RLS enabled on criteria_sets');
select ok((select relrowsecurity from pg_class where oid = 'public.chats'::regclass), 'RLS enabled on chats');
select ok((select relrowsecurity from pg_class where oid = 'public.purchases'::regclass), 'RLS enabled on purchases');
select ok((select relrowsecurity from pg_class where oid = 'public.checkins'::regclass), 'RLS enabled on checkins');
select ok((select relrowsecurity from pg_class where oid = 'public.events'::regclass), 'RLS enabled on events');
select ok((select relrowsecurity from pg_class where oid = 'public.rate_limits'::regclass), 'RLS enabled on rate_limits');
select ok(
  (select count(*) = 0 from pg_policies
   where schemaname = 'public'
     and tablename in (
       'installs', 'product_specs', 'criterion_matches', 'criteria_sets',
       'chats', 'purchases', 'checkins', 'events', 'rate_limits'
     )),
  'no public RLS policies grant direct table access'
);
select ok(
  not has_function_privilege(
    'anon',
    'public.consume_rate_limit(uuid,text,timestamp with time zone,integer)',
    'EXECUTE'
  )
  and not has_function_privilege(
    'authenticated',
    'public.consume_rate_limit(uuid,text,timestamp with time zone,integer)',
    'EXECUTE'
  ),
  'only trusted backend roles can consume rate limits'
);
select ok(
  has_function_privilege(
    'service_role',
    'public.consume_rate_limit(uuid,text,timestamp with time zone,integer)',
    'EXECUTE'
  ),
  'service role can consume rate limits'
);
select ok(
  not has_function_privilege(
    'anon',
    'public.consume_chat_session(uuid,uuid,integer)',
    'EXECUTE'
  )
  and not has_function_privilege(
    'authenticated',
    'public.consume_chat_session(uuid,uuid,integer)',
    'EXECUTE'
  ),
  'only trusted backend roles can consume chat sessions'
);
select ok(
  has_function_privilege(
    'service_role',
    'public.consume_chat_session(uuid,uuid,integer)',
    'EXECUTE'
  ),
  'service role can consume chat sessions'
);

insert into public.installs (install_id, token_hash)
values ('00000000-0000-4000-8000-000000000099', repeat('a', 64));

select ok(
  public.consume_rate_limit(
    '00000000-0000-4000-8000-000000000099',
    'extract',
    date_trunc('minute', now()),
    1
  ),
  'first request is within the rate limit'
);
select ok(
  not public.consume_rate_limit(
    '00000000-0000-4000-8000-000000000099',
    'extract',
    date_trunc('minute', now()),
    1
  ),
  'request over the limit is rejected'
);
select is(
  (select count from public.rate_limits
   where install_id = '00000000-0000-4000-8000-000000000099'
     and endpoint = 'extract'),
  2,
  'rate limit counter increments atomically'
);

insert into public.installs (install_id, token_hash)
values ('00000000-0000-4000-8000-000000000098', repeat('b', 64));

select ok(
  (select allowed from public.consume_chat_session(
    '00000000-0000-4000-8000-000000000098',
    '10000000-0000-4000-8000-000000000001',
    1
  )),
  'a new chat session is allowed within quota'
);
select is(
  (select chat_sessions_used from public.installs
   where install_id = '00000000-0000-4000-8000-000000000098'),
  1,
  'a new chat session consumes one monthly allowance'
);
select ok(
  (select allowed from public.consume_chat_session(
    '00000000-0000-4000-8000-000000000098',
    '10000000-0000-4000-8000-000000000001',
    1
  )),
  'continuing an existing chat remains allowed'
);
select is(
  (select chat_sessions_used from public.installs
   where install_id = '00000000-0000-4000-8000-000000000098'),
  1,
  'continuing an existing chat does not consume another allowance'
);
select ok(
  not (select allowed from public.consume_chat_session(
    '00000000-0000-4000-8000-000000000098',
    '10000000-0000-4000-8000-000000000002',
    1
  )),
  'a new chat is refused after the monthly allowance is exhausted'
);
update public.installs
   set period_start = date_trunc('month', now() at time zone 'UTC')::date - 1,
       chat_sessions_used = 1
 where install_id = '00000000-0000-4000-8000-000000000098';
select ok(
  (select allowed from public.consume_chat_session(
    '00000000-0000-4000-8000-000000000098',
    '10000000-0000-4000-8000-000000000003',
    1
  )),
  'a new calendar month resets the chat allowance'
);
select is(
  (select chat_sessions_used from public.installs
   where install_id = '00000000-0000-4000-8000-000000000098'),
  1,
  'calendar-month reset starts usage at one for the new session'
);
select ok(
  (select count(*) = 2 and bool_and(messages = '[]'::jsonb)
   from public.chats
   where install_id = '00000000-0000-4000-8000-000000000098'),
  'unconsented chat metering stores no transcript content'
);

select * from finish();
rollback;
