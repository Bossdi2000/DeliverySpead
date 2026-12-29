-- DeliverySPEED Logistics (Supabase / Postgres) - quotes, payments, admin settings
-- Hybrid pricing is calculated server-side (Edge Function) using ZAR.

create table if not exists public.quotes (
  id              bigserial primary key,
  ref             varchar(32) unique not null,
  created_at      timestamptz not null default now(),
  status          varchar(32) not null default 'quoted',
  currency        varchar(8) not null default 'ZAR',
  pickup_address  text not null,
  dropoff_address text not null,
  distance_km     numeric(10,2) not null default 0,
  duration_min    numeric(10,1),
  service_type    varchar(64) not null,
  parcel_type     varchar(64) not null,
  vehicle         varchar(64),
  speed           varchar(64),
  extra_stops     int not null default 0,
  base_fee        numeric(12,2) not null default 0,
  distance_fee    numeric(12,2) not null default 0,
  surcharges      numeric(12,2) not null default 0,
  vat             numeric(12,2) not null default 0,
  total           numeric(12,2) not null,
  breakdown       jsonb not null default '{}'::jsonb,
  customer_name   varchar(160),
  customer_phone  varchar(64),
  customer_email  varchar(160),
  notes           text,
  payment_status  varchar(32) not null default 'unpaid',
  payfast_pf_payment_id varchar(64),
  paid_at         timestamptz
);

create index if not exists idx_quotes_ref on public.quotes(ref);
create index if not exists idx_quotes_status on public.quotes(status);
create index if not exists idx_quotes_created on public.quotes(created_at desc);

create table if not exists public.payments (
  id              bigserial primary key,
  quote_ref       varchar(32) not null references public.quotes(ref) on delete cascade,
  provider        varchar(32) not null default 'payfast',
  pf_payment_id   varchar(64),
  m_payment_id    varchar(64),
  amount_gross    numeric(12,2),
  amount_fee      numeric(12,2),
  amount_net      numeric(12,2),
  payment_status  varchar(32),
  itn_raw         jsonb,
  verified        boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create index if not exists idx_payments_quote_ref on public.payments(quote_ref);

create table if not exists public.admin_settings (
  key         varchar(128) primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);

-- RLS: keep tables private. Edge Functions use service_role key (bypasses RLS).
alter table public.quotes enable row level security;
alter table public.payments enable row level security;
alter table public.admin_settings enable row level security;

-- No public policies. (Service role bypasses RLS.) 
-- Optional: allow anon to read own quote by ref via RPC if you want client-side tracking.
create or replace function public.get_quote_public(p_ref text)
returns table (ref varchar, status varchar, payment_status varchar, service_type varchar, parcel_type varchar,
  pickup_address text, dropoff_address text, distance_km numeric, total numeric, currency varchar, created_at timestamptz)
language sql security definer set search_path = public as $$
  select q.ref, q.status, q.payment_status, q.service_type, q.parcel_type, q.pickup_address, q.dropoff_address,
         q.distance_km, q.total, q.currency, q.created_at
  from public.quotes q where q.ref = p_ref limit 1;
$$;

revoke all on function public.get_quote_public(text) from public;
grant execute on function public.get_quote_public(text) to anon, authenticated;
