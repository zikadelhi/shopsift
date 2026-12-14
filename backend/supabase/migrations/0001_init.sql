create table installs (
  install_id uuid primary key,
  token_hash text not null,
  created_at timestamptz not null default now(),
  browser text,
  country text,
  consent_research boolean not null default false,
  consent_chat boolean not null default false,
  consent_at timestamptz,
  chat_sessions_used int not null default 0,
  period_start date not null default current_date
);

create table product_specs (
  store text not null,
  product_id text not null,
  title text not null,
  specs jsonb not null,
  mismatches jsonb not null default '[]'::jsonb,
  page_hash text not null,
  extracted_at timestamptz not null default now(),
  primary key (store, product_id)
);

create table criterion_matches (
  store text not null,
  product_id text not null,
  criterion_hash text not null,
  status text not null check (status in ('yes', 'no', 'unknown')),
  confidence real not null,
  evidence text,
  page_hash text not null,
  model text not null,
  created_at timestamptz not null default now(),
  primary key (store, product_id, criterion_hash)
);

create table criteria_sets (
  id uuid primary key,
  install_id uuid not null references installs on delete cascade,
  product_type text not null,
  criteria jsonb not null,
  version int not null,
  created_at timestamptz not null default now()
);

create table chats (
  id uuid primary key,
  install_id uuid not null references installs on delete cascade,
  product_type text,
  messages jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table purchases (
  id uuid primary key default gen_random_uuid(),
  install_id uuid not null references installs on delete cascade,
  store text not null,
  product_id text not null,
  price_minor int,
  currency text,
  criteria_set_id uuid,
  created_at timestamptz not null default now(),
  checkin_due date not null
);

create table checkins (
  purchase_id uuid primary key references purchases on delete cascade,
  answer text not null check (answer in ('happy', 'not_happy', 'returned')),
  comment text,
  answered_at timestamptz not null default now()
);

create table events (
  id bigserial primary key,
  install_id uuid not null references installs on delete cascade,
  event text not null,
  props jsonb not null,
  at timestamptz not null
);

create table rate_limits (
  install_id uuid not null references installs on delete cascade,
  endpoint text not null,
  window_start timestamptz not null,
  count int not null default 0,
  primary key (install_id, endpoint, window_start)
);

alter table installs enable row level security;
alter table rate_limits enable row level security;
alter table product_specs enable row level security;
alter table criterion_matches enable row level security;
alter table criteria_sets enable row level security;
alter table chats enable row level security;
alter table purchases enable row level security;
alter table checkins enable row level security;
alter table events enable row level security;
