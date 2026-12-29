-- Add tracking / dispatch fields to quotes
alter table public.quotes add column if not exists driver_name varchar(120);
alter table public.quotes add column if not exists driver_phone varchar(64);
alter table public.quotes add column if not exists current_location text;
alter table public.quotes add column if not exists tracking_note text;
alter table public.quotes add column if not exists updated_at timestamptz not null default now();

drop function if exists public.get_quote_public(text);
create function public.get_quote_public(p_ref text)
returns table (ref varchar, status varchar, payment_status varchar, service_type varchar, parcel_type varchar,
  pickup_address text, dropoff_address text, distance_km numeric, total numeric, currency varchar, created_at timestamptz,
  current_location text, tracking_note text, driver_name varchar)
language sql security definer set search_path = public as $$
  select q.ref, q.status, q.payment_status, q.service_type, q.parcel_type, q.pickup_address, q.dropoff_address,
         q.distance_km, q.total, q.currency, q.created_at, q.current_location, q.tracking_note, q.driver_name
  from public.quotes q where q.ref = p_ref limit 1;
$$;
revoke all on function public.get_quote_public(text) from public;
grant execute on function public.get_quote_public(text) to anon, authenticated;