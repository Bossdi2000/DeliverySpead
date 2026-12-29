-- DeliverySPEED 3PL: Paystack ZAR payments, partner/driver network, dispatches, and external courier providers

alter table public.quotes add column if not exists payment_provider varchar(32) not null default 'paystack';
alter table public.quotes add column if not exists paystack_reference varchar(128);
alter table public.quotes add column if not exists dispatch_provider varchar(40);
alter table public.quotes add column if not exists partner_payout numeric(12,2);
alter table public.quotes add column if not exists external_order_ref varchar(160);

create index if not exists idx_quotes_paystack_ref on public.quotes(paystack_reference);

alter table public.payments add column if not exists paystack_reference varchar(128);
alter table public.payments add column if not exists channel varchar(64);
alter table public.payments add column if not exists paid_at timestamptz;
alter table public.payments add column if not exists raw_response jsonb;

create index if not exists idx_payments_paystack_ref on public.payments(paystack_reference);

create table if not exists public.partners (
  id              bigserial primary key,
  partner_code    varchar(32) unique not null,
  access_pin      varchar(16) not null,
  partner_type    varchar(32) not null default 'driver',
  company_name    varchar(200),
  contact_name    varchar(160) not null,
  phone           varchar(64) not null,
  email           varchar(160),
  id_number       varchar(64),
  vehicle_type    varchar(64),
  vehicle_reg     varchar(32),
  owns_vehicle    boolean not null default true,
  service_areas   text,
  base_rate       numeric(12,2) not null default 40,
  per_km_rate     numeric(12,2) not null default 7,
  min_payout      numeric(12,2) not null default 80,
  account_holder  varchar(160),
  bank_name       varchar(120),
  bank_account    varchar(64),
  bank_branch     varchar(40),
  status          varchar(24) not null default 'pending',
  notes           text,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  approved_at     timestamptz
);

create index if not exists idx_partners_status on public.partners(status);
create index if not exists idx_partners_phone on public.partners(phone);

alter table public.quotes add column if not exists assigned_partner_id bigint references public.partners(id) on delete set null;

create table if not exists public.dispatches (
  id                  bigserial primary key,
  quote_ref           varchar(32) not null references public.quotes(ref) on delete cascade,
  partner_id          bigint references public.partners(id) on delete set null,
  provider            varchar(32) not null default 'internal',
  mode                varchar(24) not null default 'manual',
  status              varchar(32) not null default 'offered',
  partner_payout      numeric(12,2),
  external_shipment_id varchar(160),
  external_response   jsonb,
  note                text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  accepted_at         timestamptz,
  completed_at        timestamptz,
  paid_out_at         timestamptz
);

create index if not exists idx_dispatches_quote_ref on public.dispatches(quote_ref);
create index if not exists idx_dispatches_partner_id on public.dispatches(partner_id);
create index if not exists idx_dispatches_status on public.dispatches(status);

create table if not exists public.partner_providers (
  code                varchar(32) primary key,
  name                varchar(120) not null,
  priority            int not null default 10,
  enabled             boolean not null default false,
  commercial_approved boolean not null default false,
  mode                varchar(16) not null default 'sandbox',
  base_url_override   varchar(255),
  account_ref         varchar(160),
  contact_email       varchar(160),
  onboarding_url      text,
  terms_summary       text,
  notes               text,
  updated_at          timestamptz not null default now()
);

insert into public.partner_providers (code, name, priority, onboarding_url, terms_summary, notes) values
  ('droppa', 'Droppa', 1, 'https://admin.droppa.co.za/droppa/developers-portal',
   'Step 1: create Droppa business account. Step 2: contact Droppa for activation. Step 3: request API key + serviceID (test and production). Confirm resale/branded-service permission and commercial rates.',
   'Secrets: DROPPA_API_KEY, DROPPA_SERVICE_ID (auth Bearer API_KEY:SERVICE_ID). Optional DROPPA_BASE_URL (default https://api.droppergroup.co.za/droppa/services/v1). Contact: info@droppa.co.za / 0128802159.'),
  ('bobgo', 'Bob Go', 2, 'https://developer.bobgo.co.za/',
   'Multi-courier aggregator (Bob Box, Pargo, courier network). Sign up on sandbox.bobgo.co.za (pre-loaded test credit) and create an API key under Settings -> API keys. Confirm resale/white-label & margin rules with Bob Go before going live.',
   'Secrets: BOBGO_API_TOKEN, optional BOBGO_MODE=sandbox|live (default sandbox: https://api.sandbox.bobgo.co.za/v2). Bearer token auth. Endpoints: /rates, /shipments, /tracking-events.'),
  ('picup', 'Picup', 3, 'https://integrate.picup.co.za/',
   'Approach after Droppa & Bob Go. Crowd-sourced last-mile + multi-courier platform. Request business API key and production integration URL; confirm resale/white-label terms and webhook tracking format.',
   'Secrets: PICUP_API_KEY (header api-key), PICUP_BASE_URL (production URL issued by Picup), PICUP_BUSINESS_ID optional. Sandbox QA: https://picupdev-webapi.azurewebsites.net. Contact: info@picup.co.za.'),
  ('wumdrop', 'WumDrop', 4, 'https://za.wumdrop.com/partner-apply',
   'Partnerships for vehicle/fleet owners (partner), owner-drivers (driver partner) and non-vehicle drivers, plus business delivery API. Confirm merchant account & customerIdentifier, resale permission, and API key.',
   'Secrets: WUMDROP_API_KEY (header ApiKey or Bearer token). Base: https://public.wumdrop.com/api/v1. Endpoints: /Deliveries/{code} (POST create, POST estimate, GET track), /Deliveries/{code}/{id} DELETE cancel.')
on conflict (code) do nothing;

alter table public.partners enable row level security;
alter table public.dispatches enable row level security;
alter table public.partner_providers enable row level security;
