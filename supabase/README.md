# DeliverySPEED – Supabase backend (3PL / courier aggregation, ZAR)

## Business model
Customer quotes, books, and pays **DeliverySPEED** in ZAR via **Paystack**. DeliverySPEED fulfils each order either through:
1. **Own partner network** — independent drivers, vehicle owners, and courier companies who apply at `/partner.html`, log in with Partner Code + PIN, accept jobs, update statuses/location, and get paid a `partner_payout` set by DeliverySPEED.
2. **External courier partners** — Droppa, Bob Go, Picup, WumDrop (manual/coordinated booking by default; Live API booking gated behind keys + commercial resale approval).

Customer price (`quotes.total`) is kept strictly separate from courier/partner payout (`dispatches.partner_payout`). Margin = `total - partner_payout`. Partners never see `quote.total` and the public tracking endpoint never exposes partner payouts or PINs.

## Postgres tables (RLS enabled)
- `quotes` — customer quotes & orders, status (`quoted`, `confirmed`, `collected`, `in_transit`, `delivered`, `cancelled`, `paid`), payment status (`payment_status`, `payment_provider`, `paystack_reference`), dispatch summary (`dispatch_provider`, `external_order_ref`, `assigned_partner_id`, `partner_payout`), live tracking (`current_location`, `current_lat`, `current_lng`, `tracking_note`, `driver_name`, `driver_phone`).
- `payments` — payment attempts and verified Paystack transactions (`provider`, `paystack_reference`, `amount_gross`, `payment_status`, `channel`, `paid_at`, `verified`).
- `partners` — drivers, vehicle owners, courier companies (`partner_code`, `access_pin`, `partner_type`, `contact_name`, `company_name`, `phone`, vehicle/ID/bank details, `base_rate`, `per_km_rate`, `min_payout`, `status`: `pending` | `approved` | `suspended` | `rejected`).
- `dispatches` — job offers/bookings per order (`quote_ref`, `partner_id`, `provider`: `internal` | `droppa` | `bobgo` | `picup` | `wumdrop`, `mode`: `portal` | `manual` | `api`, `status`: `open` | `offered` | `accepted` | `collected` | `in_transit` | `delivered` | `declined` | `cancelled`, `partner_payout`, `external_shipment_id`, `note`, `paid_out_at`).
- `partner_providers` — per-provider configuration (`code`, `enabled`, `commercial_approved`, `mode`: `sandbox` | `live`, `priority`, `base_url_override`, `account_ref`, `contact_email`, `terms_summary`, `notes`).
- `admin_settings` — pricing override copy (note: live quote pricing is read from `supabase/functions/_shared/pricing.ts`).

## Edge Functions
- `quote` — road distance (via geocoding below + OSRM), hybrid ZAR quote (`_shared/pricing.ts`), saves quote; `?ref=` public tracking lookup (non-sensitive fields only).
- `geocode` — address lookup (Photon → Open-Meteo ZA-filtered → Nominatim fallback; no `GOOGLE_MAPS_API_KEY` required).
- `booking` — confirms booking (idempotent; never regresses status after `collected`/`in_transit`/`delivered`).
- `paystack-initiate` — creates a Paystack transaction (`PAYSTACK_SECRET_KEY`) in `PAYSTACK_CURRENCY` (default `ZAR`), stores pending payment row, returns `access_code` + `authorization_url` + `reference`. The customer site opens Paystack **InlineJS v2 directly on the page** (`new PaystackPop().newTransaction({ accessCode, ... })` — Card, Bank Transfer account details, USSD, etc. from Paystack's own interface, **no redirect to `checkout.paystack.com`**). `access_code` is embedded from our server-initialized transaction so the secret key never touches the browser and no public key is required. `onSuccess`/`onCancel`/`onBankTransferConfirmationPending` all verify server-side via `paystack-verify` and poll every 10s until confirmed (bank transfers also confirm via `paystack-webhook`). `authorization_url` is only a manual new-tab fallback if InlineJS cannot load. `callback_url` = `<origin>/` handles any external return with `?reference=...&trxref=...`.
- `paystack-verify` — verifies transaction with Paystack (`/transaction/verify/:reference`), checks `status === "success"`, `currency === PAYSTACK_CURRENCY` (default `ZAR`), and `amount === quote.total * 100` subunits (ZAR cents or NGN kobo), records payment, marks quote paid (moves `quoted`/`paid` → `confirmed`, never regresses further statuses).
- `paystack-webhook` — public webhook (`--no-verify-jwt`), verifies HMAC-SHA512 `x-paystack-signature` using `PAYSTACK_SECRET_KEY`, handles `charge.success` via `applyPaystackTransaction` (idempotent).
- `partners` — public-facing partner API:
  - `apply` (new application → `pending`, returns `partner_code` & `access_pin` shown once to applicant)
  - `login` (`partnerCode` + `pin` → partner profile, status, jobs, stats)
  - `jobs` (`partnerCode` + `pin` → open-network jobs + own assigned jobs + stats; no customer `total`)
  - `update` (`partnerCode` + `pin`, `dispatchId`, `jobAction`: `accept` | `decline` | `status` | `location`, plus `status` / `location`+`lat`+`lng`+`note`). Non-approved partners receive `403 PARTNER_NOT_APPROVED` on `update` and see no jobs.
- `admin` — protected by `x-admin-token: ADMIN_TOKEN` (`_shared/supabase.ts` `requireAdmin`) plus Supabase JWT verification (browser sends anon key + admin token):
  - `GET /stats`, `GET /pricing`, `POST /pricing`
  - `GET /quotes?status=&q=`, `GET /quotes/:ref` (`{quote, payments, dispatches}` with `partner` info)
  - `POST /quotes/:ref/tracking` — manual customer tracking update (status, payment_status, location/lat/lng, note, driver)
  - `GET /partners`, `POST /partners` — create partner (omit `id`: `contact_name` & `phone` required; default `status` `approved`, pass `status:'pending'` if desired) or update partner (pass numeric `id`, plus fields incl. `status`, `access_pin`, rates, bank details). Always send a valid numeric `id` when updating.
  - `POST /quotes/:ref/assign`:
    - Internal: `{provider:'internal', partner_id:<approved partner id or null for Open network>, partner_payout?, note?, customer_note?, origin?}` → inserts `dispatches` row and returns `whatsapp_url` (specific partner, plus `offer_text`) or `whatsapp_broadcast_url` (open network). Competing open/offered internal offers are auto-cancelled.
    - External manual (default): `{provider:'droppa'|'bobgo'|'picup'|'wumdrop', useApi:false, waybill?, partner_payout?, note?, customer_note?, notify_phone?, ...options}` → status `accepted` if waybill given else `offered`, propagates waybill to customer order (forward-only), returns `manual_package` and optional `whatsapp_url`.
    - External Live API: `{provider, useApi:true, ...options}` → returns `400 API_LOCKED` with `manual_package` unless `enabled && commercial_approved` are ON; calls `providerBook`, returns `502` with `manual_package` on provider failure (no dispatch inserted on failure). Options whitelist: `provider_slug`, `service_level_code`, `selected_rate_request_id`, `quotes_id`, `quote_id`, `slaType`, `handlingType`, `vehicle_id`, `type`, `vehicleType`, `quote_kind`, `delivery_contact_name`, `delivery_phone`, `dropoff_instructions` (plus arbitrary keys via `provider_options` object).
  - `GET /dispatches?ref=` — list dispatches (omit `ref` for latest 500).
  - `POST /dispatches/:id` — update `status`, `partner_payout`, `external_shipment_id`, `note`, `mode`, `mark_paid_out:true` or `paid_out:true|false`, `propagate:false` to skip customer order push (default propagates forward-only).
  - `GET /providers` — returns enriched `{providers, paystack:{configured, webhook_url}}` where each provider includes `catalog`, `missing_secrets`, `keys_configured`, and `can_live_api` (`enabled && commercial_approved && keys_configured`).
  - `POST /providers/:code` — body `{...settings}` saves provider config; `{test:true}` runs `providerTestConnection`; `{action:'quote', ref, options}` runs `providerQuote` (sandbox mode allowed without commercial approval; live mode requires `commercial_approved`); `{action:'sync', ref, dispatch_id?}` runs `providerTrack` and pushes mapped status/location/driver forward-only to customer order (re-fetch `/quotes/:ref` after sync).
  - `GET /payouts` — summary (`revenue_paid`, `revenue_all_active`, `payouts_committed`, `payouts_offered`, `margin_est`, `margin_paid`, `payout_outstanding`, `partner_payouts_owed_delivered`, `unassigned_paid_count`, partner counts) and per-partner balances (`owed_completed`, `committed_active`, `paid_out_total`).

## 1) Apply DB migrations
```bash
supabase db push
```
Migrations in `supabase/migrations/` create `quotes`/`payments` and add tracking, geo, partners, dispatches, provider config, and Paystack columns.

## 2) Set Edge Function secrets
```powershell
$env:SUPABASE_ACCESS_TOKEN = "<your-supabase-access-token>"
supabase secrets set PAYSTACK_SECRET_KEY=sk_live_your_key --project-ref mnmnsrzebufydycdbvjj
supabase secrets set ADMIN_TOKEN=change-this-to-a-long-random-secret --project-ref mnmnsrzebufydycdbvjj
supabase secrets set PUBLIC_BASE_URL=https://your-site-domain --project-ref mnmnsrzebufydycdbvjj
```
External courier secrets (set per provider once accounts are issued; never needed for manual dispatch):
- Droppa: `DROPPA_API_KEY` and `DROPPA_SERVICE_ID` (or `account_ref` on provider row as serviceId fallback).
- Bob Go: `BOBGO_API_TOKEN` (`BOBGO_MODE=live` optional — provider row `mode` also controls endpoint).
- Picup: `PICUP_API_KEY` (`PICUP_BASE_URL` required for live mode if `base_url_override` is blank; `PICUP_BUSINESS_ID` or provider `account_ref` needed for Test connection).
- WumDrop: `WUMDROP_API_KEY` (or `WUMDROP_BEARER_TOKEN`) and `WUMDROP_CUSTOMER_CODE` (or provider `account_ref`).

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically by Supabase.

## 3) Paystack dashboard webhook
In Paystack Dashboard → **Settings → API Keys & Webhooks**, set:
- **Webhook URL**: `https://mnmnsrzebufydycdbvjj.supabase.co/functions/v1/paystack-webhook`
- Enable ZAR payment channels (Card, Instant EFT, Capitec Pay, Apple Pay / Google Pay as available in your account).
- Webhook signature is HMAC-SHA512 of the raw body using your **secret key** (`PAYSTACK_SECRET_KEY`) — no separate webhook secret is needed.

## 4) Deploy functions
```bash
supabase functions deploy quote geocode booking admin partners
supabase functions deploy paystack-initiate paystack-verify
supabase functions deploy paystack-webhook --no-verify-jwt
```
`paystack-webhook` must be reachable by Paystack without a Supabase JWT. `partners` and `paystack-*` initiate/verify are called from the browser with `apikey` + `Authorization: Bearer <anon JWT>`.

Note: legacy `payfast-initiate` / `payfast-itn` folders are no longer used by the frontend (Paystack replaced PayFast). Remove or leave undeployed as appropriate.

## 5) Frontend & portals
`.env` (used by Vite, with baked-in fallbacks so admin auto-connects without setup):
```env
VITE_SUPABASE_URL=https://mnmnsrzebufydycdbvjj.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
VITE_ADMIN_TOKEN=YOUR_ADMIN_TOKEN
```
Pages (Vite dev on port `5175`):
- `/` — Customer site: quote → book → pay via Paystack → live tracking & Paystack return handling.
- `/partner.html` (or `/partner`) — Partner Portal: apply, login with code + PIN, see open-network and assigned jobs, accept/decline, update status & GPS location.
- `/admin.html` (or `/admin`) — Admin UI: auto-connects (no login form), tabs for **Orders & Dispatch**, **Partners**, **Providers & Paystack**, **Payouts & Margin**.

## Security notes
- Never expose `SUPABASE_SERVICE_ROLE_KEY`, `PAYSTACK_SECRET_KEY`, `ADMIN_TOKEN`, or courier API keys to the browser.
- Server-side amount verification always compares Paystack's verified `amount` (in currency subunits) to `Math.round(quote.total * 100)`.
- **Currency switch (`PAYSTACK_CURRENCY`)**: controlled by the Supabase Edge Function secret `PAYSTACK_CURRENCY` (`_shared/currency.ts`). Defaults to `ZAR` (`R`) when unset. `NGN` uses symbol `₦`. Quotes (`pricingConfig.currency`/`currencySymbol`), Paystack initialize currency, verify/webhook currency check, public tracking response, partner API responses, WhatsApp offer text, and customer/admin/partner UI currency labels all follow it dynamically. No FX conversion is applied — numeric `quote.total` is charged in the active currency's units. To switch to NGN: `supabase secrets set PAYSTACK_CURRENCY=NGN`. To switch back to ZAR: `supabase secrets set PAYSTACK_CURRENCY=ZAR` (plus `PAYSTACK_SECRET_KEY` for a ZAR-enabled account, and confirm that account's webhook URL is set in its Paystack dashboard).
- **Location region (`activeCountryCode()` / `DELIVERY_COUNTRY`)**: geocoding (`_shared/geocode.ts`) and routing (`_shared/distance.ts`) default to the active currency's country — `NGN` → Nigeria (`NG`), `ZAR` → South Africa (`ZA`). Set `DELIVERY_COUNTRY` (2-letter ISO code, e.g. `NG` or `ZA`) to override independently. Country bias uses bounding-box + `countryCode`/`countrycodes` filtering with state matching and global fallback (so explicit foreign addresses like `"Gauteng"` still resolve). Customer/admin/partner map defaults and address/phone/area/ID/bank placeholders follow the active currency (`NGN` → Nigerian examples, `+234`, Nigerian banks/NIN; `ZAR` → South African examples, `+27`, SA banks/ID) and revert automatically when `PAYSTACK_CURRENCY=ZAR`. External courier integrations (Droppa, Bob Go, Picup, WumDrop) remain South Africa-only carriers.
- Customer order status never regresses automatically (e.g. `in_transit` is not overwritten back to `confirmed` by a late offer or sync).
