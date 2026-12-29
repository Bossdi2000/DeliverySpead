import { adminClient, corsHeaders, json, requireAdmin } from "../_shared/supabase.ts";
import { pricingConfig } from "../_shared/pricing.ts";
import { activeCurrency, activeCurrencySymbol } from "../_shared/currency.ts";
import {
  PARTNER_STATUSES,
  PARTNER_TYPES,
  buildPartnerOfferText,
  estimatePartnerPayout,
  generatePartnerCode,
  generatePin,
  makeWhatsAppLink,
  mapExternalStatus,
  pushTrackingToQuote,
  round2
} from "../_shared/partners.ts";
import {
  PROVIDER_CATALOG,
  buildManualPackage,
  getProvidersOverview,
  missingSecretsFor,
  providerBook,
  providerQuote,
  providerTestConnection,
  providerTrack
} from "../_shared/couriercat.ts";

type Sb = ReturnType<typeof adminClient>;

function cleanStr(v: unknown, max = 500): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}

function numOrNull(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function attachPartnerInfo(sb: Sb, dispatches: Array<Record<string, unknown>>) {
  const ids = Array.from(new Set(dispatches.map(d => d.partner_id).filter(v => v !== null && v !== undefined).map(Number)));
  const map = new Map<number, Record<string, unknown>>();
  if (ids.length) {
    const { data } = await sb.from("partners").select("id,partner_code,partner_type,contact_name,company_name,phone,status").in("id", ids);
    for (const p of (data || [])) map.set(Number(p.id), p);
  }
  return dispatches.map(d => ({ ...d, partner: d.partner_id != null ? (map.get(Number(d.partner_id)) || null) : null }));
}

async function cancelCompetingInternalOffers(sb: Sb, quoteRef: string, exceptId?: number | null) {
  let q = sb.from("dispatches").update({ status: "cancelled", updated_at: new Date().toISOString() })
    .eq("quote_ref", quoteRef).eq("provider", "internal").in("status", ["open", "offered"]);
  if (exceptId != null) q = q.neq("id", exceptId);
  await q;
}

function providerOptionsFromBody(body: Record<string, unknown>): Record<string, unknown> {
  const opts: Record<string, unknown> = { ...((body.provider_options && typeof body.provider_options === "object") ? body.provider_options as Record<string, unknown> : {}) };
  for (const k of ["provider_slug", "service_level_code", "selected_rate_request_id", "quotes_id", "quote_id", "slaType", "handlingType", "vehicle_id", "type", "vehicleType", "quote_kind", "delivery_contact_name", "delivery_phone", "dropoff_instructions"]) {
    if (body[k] !== undefined) opts[k] = body[k];
  }
  return opts;
}

function activeDispatchForQuote(ds: Array<Record<string, unknown>>) {
  const valid = ds.filter(d => !["cancelled", "declined"].includes(String(d.status)));
  if (!valid.length) return null;
  const rank = (d: Record<string, unknown>) => {
    const s = String(d.status);
    if (["delivered", "in_transit", "collected"].includes(s)) return 5;
    if (s === "accepted") return 4;
    if (d.provider !== "internal") return 3;
    if (s === "offered") return 2;
    return 1;
  };
  return valid.slice().sort((a, b) => {
    const ra = rank(a), rb = rank(b);
    if (ra !== rb) return rb - ra;
    return String(b.created_at).localeCompare(String(a.created_at));
  })[0];
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!requireAdmin(req)) return json({ error: "Unauthorized" }, 401);

  const url = new URL(req.url);
  const path = url.pathname.replace(/.*\/admin\/?/, "").replace(/^\/+|\/+$/g, ""); // after /admin
  const segs = path ? path.split("/").map(decodeURIComponent) : [];
  const sb = adminClient();

  try {
    // GET /admin/stats
    if (req.method === "GET" && (segs[0] === "stats" || url.searchParams.get("action") === "stats")) {
      const { data, error } = await sb.from("quotes").select("ref,total,payment_status,status,assigned_partner_id,dispatch_provider");
      if (error) throw error;
      const rows = data || [];
      const paid = rows.filter(r => r.payment_status === "paid");
      const active = rows.filter(r => ["confirmed","collected","in_transit"].includes(String(r.status)));

      let partnersTotal = 0, partnersPending = 0, partnersApproved = 0, activeDispatches = 0, unassignedActivePaid = 0;
      try {
        const { data: ps } = await sb.from("partners").select("status");
        partnersTotal = (ps || []).length;
        partnersPending = (ps || []).filter(p => p.status === "pending").length;
        partnersApproved = (ps || []).filter(p => p.status === "approved").length;
        const { data: ds } = await sb.from("dispatches").select("quote_ref,status,provider").in("status", ["open", "offered", "accepted", "collected", "in_transit"]);
        const activeList = ds || [];
        activeDispatches = activeList.filter(d => d.status !== "open" && d.status !== "offered").length;
        const refsWithDispatch = new Set(activeList.map(d => String(d.quote_ref)));
        unassignedActivePaid = paid.filter(r => ["confirmed", "paid"].includes(String(r.status)) && !refsWithDispatch.has(String((r as Record<string, unknown>).ref || ""))).length;
      } catch (_) {}

      return json({
        ok: true,
        currency: activeCurrency(),
        currency_symbol: activeCurrencySymbol(),
        stats: {
          total_quotes: rows.length,
          paid_count: paid.length,
          unpaid_count: rows.length - paid.length,
          active_count: active.length,
          delivered_count: rows.filter(r => r.status === "delivered").length,
          revenue_paid: Number(paid.reduce((s, r) => s + Number(r.total || 0), 0).toFixed(2)),
          revenue_quoted: Number(rows.reduce((s, r) => s + Number(r.total || 0), 0).toFixed(2)),
          partners_total: partnersTotal,
          partners_pending: partnersPending,
          partners_approved: partnersApproved,
          active_dispatches_count: activeDispatches,
          unassigned_paid_count: unassignedActivePaid
        }
      });
    }

    // GET /admin/pricing
    if (req.method === "GET" && segs[0] === "pricing") {
      return json({ ok: true, currency: activeCurrency(), currency_symbol: activeCurrencySymbol(), pricing: pricingConfig, source: "supabase/functions/_shared/pricing.ts (currency set by PAYSTACK_CURRENCY secret)" });
    }

    // GET /admin/quotes or /admin/quotes/:ref
    if (req.method === "GET" && (segs[0] === "quotes" || segs.length === 0 || url.searchParams.get("action") === "quotes")) {
      const ref = segs[1] || url.searchParams.get("ref");
      if (ref) {
        const { data: quote, error } = await sb.from("quotes").select("*").eq("ref", ref).maybeSingle();
        if (error) throw error;
        if (!quote) return json({ error: "Not found" }, 404);
        const { data: payments } = await sb.from("payments").select("*").eq("quote_ref", ref).order("created_at", { ascending: false });
        const { data: dRows } = await sb.from("dispatches").select("*").eq("quote_ref", ref).order("created_at", { ascending: false });
        const dispatches = await attachPartnerInfo(sb, dRows || []);
        return json({ ok: true, currency: activeCurrency(), currency_symbol: activeCurrencySymbol(), quote, payments: payments || [], dispatches });
      }
      const status = url.searchParams.get("status");
      const qtext = (url.searchParams.get("q") || "").trim();
      let q = sb.from("quotes").select("id,ref,created_at,status,payment_status,payment_provider,paystack_reference,service_type,parcel_type,pickup_address,dropoff_address,distance_km,total,currency,customer_name,customer_phone,customer_email,driver_name,dispatch_provider,external_order_ref,assigned_partner_id,partner_payout,current_location,tracking_note,updated_at").order("created_at", { ascending: false }).limit(300);
      if (status) q = q.eq("status", status);
      if (qtext) q = q.or(`ref.ilike.%${qtext}%,customer_name.ilike.%${qtext}%,customer_phone.ilike.%${qtext}%,pickup_address.ilike.%${qtext}%,dropoff_address.ilike.%${qtext}%`);
      const { data, error } = await q;
      if (error) throw error;
      return json({ ok: true, currency: activeCurrency(), currency_symbol: activeCurrencySymbol(), quotes: data || [] });
    }

    // POST /admin/pricing
    if (req.method === "POST" && segs[0] === "pricing") {
      const body = await req.json().catch(() => null);
      if (!body || typeof body !== "object") return json({ error: "Invalid pricing payload" }, 400);
      const { error } = await sb.from("admin_settings").upsert({ key: "pricing_override", value: body, updated_at: new Date().toISOString() });
      if (error) throw error;
      return json({ ok: true, saved: true, note: "Saved to DB. The live edge function uses _shared/pricing.ts; redeploy to apply file config." });
    }

    // POST /admin/quotes/:ref/status
    if (req.method === "POST" && segs[0] === "quotes" && segs[2] === "status") {
      const ref = segs[1];
      const body = await req.json().catch(() => ({}));
      const status = body.status;
      const allowed = ["quoted", "confirmed", "collected", "in_transit", "delivered", "cancelled", "paid"];
      if (!allowed.includes(status)) return json({ error: "Invalid status", allowed }, 400);
      const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
      if (body.payment_status) patch.payment_status = String(body.payment_status);
      if (status === "paid") { patch.payment_status = "paid"; patch.paid_at = new Date().toISOString(); }
      const { data, error } = await sb.from("quotes").update(patch).eq("ref", ref).select("ref,status,payment_status").maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "Not found" }, 404);
      if (data.status === "cancelled") {
        await sb.from("dispatches").update({ status: "cancelled", updated_at: new Date().toISOString() })
          .eq("quote_ref", ref).in("status", ["open", "offered", "accepted", "collected", "in_transit"]);
      }
      return json({ ok: true, ...data });
    }

    // POST /admin/quotes/:ref/tracking (driver/location/note - visible to customer tracking)
    if (req.method === "POST" && segs[0] === "quotes" && segs[2] === "tracking") {
      const ref = segs[1];
      const body = await req.json().catch(() => ({}));
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (body.status) {
        const allowed = ["quoted","confirmed","collected","in_transit","delivered","cancelled","paid"];
        if (!allowed.includes(body.status)) return json({ error: "Invalid status" }, 400);
        patch.status = body.status;
      }
      if (body.payment_status) patch.payment_status = String(body.payment_status);
      if (body.driver_name !== undefined) patch.driver_name = String(body.driver_name);
      if (body.driver_phone !== undefined) patch.driver_phone = String(body.driver_phone);
      if (body.current_location !== undefined) patch.current_location = String(body.current_location);
      if (body.tracking_note !== undefined) patch.tracking_note = String(body.tracking_note);
      if (body.current_lat !== undefined && body.current_lat !== "") patch.current_lat = Number(body.current_lat);
      if (body.current_lng !== undefined && body.current_lng !== "") patch.current_lng = Number(body.current_lng);
      if (body.current_lat === "" || body.current_lat === null) patch.current_lat = null;
      if (body.current_lng === "" || body.current_lng === null) patch.current_lng = null;
      if (body.current_lat !== undefined || body.current_lng !== undefined || body.current_location !== undefined) patch.location_updated_at = new Date().toISOString();
      if (patch.status === "paid") { patch.payment_status = "paid"; patch.paid_at = new Date().toISOString(); }
      const { data, error } = await sb.from("quotes").update(patch).eq("ref", ref).select("*").maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "Not found" }, 404);
      if (data.status === "cancelled") {
        await sb.from("dispatches").update({ status: "cancelled", updated_at: new Date().toISOString() })
          .eq("quote_ref", ref).in("status", ["open", "offered", "accepted", "collected", "in_transit"]);
      }
      return json({ ok: true, quote: data });
    }

    // Partners CRUD (admin)
    if (segs[0] === "partners") {
      if (req.method === "GET") {
        const status = url.searchParams.get("status");
        const qtext = (url.searchParams.get("q") || "").trim();
        let q = sb.from("partners").select("*").order("created_at", { ascending: false }).limit(500);
        if (status) q = q.eq("status", status);
        if (qtext) q = q.or(`partner_code.ilike.%${qtext}%,contact_name.ilike.%${qtext}%,company_name.ilike.%${qtext}%,phone.ilike.%${qtext}%`);
        const { data, error } = await q;
        if (error) throw error;
        return json({ ok: true, partners: data || [] });
      }

      if (req.method === "POST") {
        const body = await req.json().catch(() => ({}));
        const nowIso = new Date().toISOString();

        if (body.id) {
          const { data: existing, error: exErr } = await sb.from("partners").select("*").eq("id", Number(body.id)).maybeSingle();
          if (exErr) throw exErr;
          if (!existing) return json({ error: "Partner not found" }, 404);
          const patch: Record<string, unknown> = { updated_at: nowIso };
          const strFields: Array<[string, number]> = [
            ["company_name", 200], ["contact_name", 160], ["phone", 64], ["email", 160], ["id_number", 64],
            ["vehicle_type", 64], ["vehicle_reg", 32], ["service_areas", 500], ["account_holder", 160],
            ["bank_name", 120], ["bank_account", 64], ["bank_branch", 40], ["notes", 1500]
          ];
          for (const [k, max] of strFields) if (body[k] !== undefined) patch[k] = cleanStr(body[k], max);
          if (body.partner_type !== undefined) {
            if (!PARTNER_TYPES.includes(body.partner_type)) return json({ error: "Invalid partner_type" }, 400);
            patch.partner_type = body.partner_type;
          }
          if (body.owns_vehicle !== undefined) patch.owns_vehicle = Boolean(body.owns_vehicle);
          for (const k of ["base_rate", "per_km_rate", "min_payout"]) {
            if (body[k] !== undefined) {
              const n = numOrNull(body[k]);
              if (n === null || n < 0) return json({ error: `${k} must be a non-negative number` }, 400);
              patch[k] = round2(n);
            }
          }
          if (body.access_pin !== undefined) {
            const p = cleanStr(body.access_pin, 16);
            if (!p || p.length < 4) return json({ error: "PIN must be at least 4 characters" }, 400);
            patch.access_pin = p;
          }
          if (body.status !== undefined) {
            if (!PARTNER_STATUSES.includes(body.status)) return json({ error: "Invalid status", allowed: PARTNER_STATUSES }, 400);
            patch.status = body.status;
            if (body.status === "approved" && (!existing.approved_at || existing.status !== "approved")) patch.approved_at = nowIso;
          }
          const { data, error } = await sb.from("partners").update(patch).eq("id", existing.id).select("*").single();
          if (error) throw error;
          return json({ ok: true, partner: data });
        }

        const partnerType = String(body.partner_type || "driver").toLowerCase();
        if (!PARTNER_TYPES.includes(partnerType as typeof PARTNER_TYPES[number])) return json({ error: "Invalid partner_type" }, 400);
        const contactName = cleanStr(body.contact_name, 160);
        const phone = cleanStr(body.phone, 64);
        if (!contactName || !phone) return json({ error: "contact_name and phone are required" }, 400);
        const status = body.status || "approved";
        if (!PARTNER_STATUSES.includes(status)) return json({ error: "Invalid status" }, 400);

        let code = cleanStr(body.partner_code, 32)?.toUpperCase() || "";
        for (let i = 0; i < 8 && !code; i++) {
          const cand = generatePartnerCode();
          const { data: ex } = await sb.from("partners").select("id").eq("partner_code", cand).maybeSingle();
          if (!ex) code = cand;
        }
        if (!code) return json({ error: "Could not allocate partner code" }, 500);

        const row = {
          partner_code: code,
          access_pin: cleanStr(body.access_pin, 16) || generatePin(),
          partner_type: partnerType,
          company_name: cleanStr(body.company_name, 200),
          contact_name: contactName,
          phone,
          email: cleanStr(body.email, 160),
          id_number: cleanStr(body.id_number, 64),
          vehicle_type: cleanStr(body.vehicle_type, 64),
          vehicle_reg: cleanStr(body.vehicle_reg, 32),
          owns_vehicle: body.owns_vehicle !== undefined ? Boolean(body.owns_vehicle) : true,
          service_areas: cleanStr(body.service_areas, 500),
          base_rate: numOrNull(body.base_rate) ?? 40,
          per_km_rate: numOrNull(body.per_km_rate) ?? 7,
          min_payout: numOrNull(body.min_payout) ?? 80,
          account_holder: cleanStr(body.account_holder, 160),
          bank_name: cleanStr(body.bank_name, 120),
          bank_account: cleanStr(body.bank_account, 64),
          bank_branch: cleanStr(body.bank_branch, 40),
          status,
          notes: cleanStr(body.notes, 1500),
          approved_at: status === "approved" ? nowIso : null
        };
        const { data, error } = await sb.from("partners").insert(row).select("*").single();
        if (error) throw error;
        return json({ ok: true, partner: data });
      }
    }

    // List dispatches
    if (req.method === "GET" && segs[0] === "dispatches") {
      let q = sb.from("dispatches").select("*").order("created_at", { ascending: false }).limit(500);
      const ref = url.searchParams.get("ref");
      if (ref) q = q.eq("quote_ref", ref);
      const { data, error } = await q;
      if (error) throw error;
      const dispatches = await attachPartnerInfo(sb, data || []);
      return json({ ok: true, dispatches });
    }

    // Update a dispatch
    if (req.method === "POST" && segs[0] === "dispatches" && segs[1] && segs.length === 2) {
      const id = Number(segs[1]);
      const body = await req.json().catch(() => ({}));
      const { data: existing, error: exErr } = await sb.from("dispatches").select("*").eq("id", id).maybeSingle();
      if (exErr) throw exErr;
      if (!existing) return json({ error: "Dispatch not found" }, 404);
      const nowIso = new Date().toISOString();
      const patch: Record<string, unknown> = { updated_at: nowIso };
      if (body.status !== undefined) {
        const allowed = ["open", "offered", "accepted", "collected", "in_transit", "delivered", "declined", "cancelled"];
        if (!allowed.includes(body.status)) return json({ error: "Invalid dispatch status", allowed }, 400);
        patch.status = body.status;
        if (body.status === "accepted" && !existing.accepted_at) patch.accepted_at = nowIso;
        if (body.status === "delivered" && !existing.completed_at) patch.completed_at = nowIso;
      }
      if (body.partner_payout !== undefined) patch.partner_payout = numOrNull(body.partner_payout);
      if (body.external_shipment_id !== undefined) patch.external_shipment_id = cleanStr(body.external_shipment_id, 160);
      if (body.note !== undefined) patch.note = cleanStr(body.note, 1000);
      if (body.mode !== undefined) patch.mode = cleanStr(body.mode, 24);
      if (body.mark_paid_out === true || body.paid_out === true) patch.paid_out_at = nowIso;
      if (body.paid_out === false) patch.paid_out_at = null;

      const { data: updated, error } = await sb.from("dispatches").update(patch).eq("id", id).select("*").single();
      if (error) throw error;

      if (body.propagate !== false) {
        const { data: quote } = await sb.from("quotes").select("ref,status,assigned_partner_id").eq("ref", updated.quote_ref).maybeSingle();
        if (quote) {
          const mapped = mapExternalStatus(updated.status) || (updated.status === "accepted" ? "confirmed" : null);
          await pushTrackingToQuote(sb, updated.quote_ref, {
            status: mapped,
            forwardOnly: body.forceStatus !== true,
            note: body.customer_note !== undefined ? cleanStr(body.customer_note, 500) : undefined,
            externalRef: updated.external_shipment_id || undefined,
            dispatchProvider: updated.provider !== "internal" ? updated.provider : undefined,
            partnerPayout: updated.partner_payout != null ? Number(updated.partner_payout) : undefined
          });
          if (updated.status === "cancelled" && quote.assigned_partner_id && Number(quote.assigned_partner_id) === Number(updated.partner_id)) {
            await sb.from("quotes").update({ assigned_partner_id: null, updated_at: nowIso }).eq("ref", updated.quote_ref);
          }
        }
      }

      return json({ ok: true, dispatch: updated });
    }

    // Assign internal partner / open network / external courier
    if (req.method === "POST" && segs[0] === "quotes" && segs[2] === "assign") {
      const ref = segs[1];
      const body = await req.json().catch(() => ({}));
      const { data: quote, error: qErr } = await sb.from("quotes").select("*").eq("ref", ref).maybeSingle();
      if (qErr) throw qErr;
      if (!quote) return json({ error: "Quote/order not found" }, 404);
      const nowIso = new Date().toISOString();
      const origin = String(body.origin || Deno.env.get("PUBLIC_BASE_URL") || "http://localhost:5175").replace(/\/+$/, "");
      const portalUrl = origin + "/partner.html";

      const provider = cleanStr(body.provider, 40) || "internal";

      if (provider === "internal") {
        const partnerIdRaw = body.partner_id !== undefined ? body.partner_id : body.partnerId;
        const specificPartner = partnerIdRaw !== undefined && partnerIdRaw !== null && partnerIdRaw !== "";

        if (specificPartner) {
          const { data: partner, error: pErr } = await sb.from("partners").select("*").eq("id", Number(partnerIdRaw)).maybeSingle();
          if (pErr) throw pErr;
          if (!partner) return json({ error: "Partner not found" }, 404);
          if (partner.status !== "approved") return json({ error: `Partner ${partner.partner_code} is ${partner.status}, not approved.` }, 400);

          const payout = estimatePartnerPayout(partner, quote.distance_km, body.partner_payout);
          await cancelCompetingInternalOffers(sb, ref);
          const { data: dispatch, error: dErr } = await sb.from("dispatches").insert({
            quote_ref: ref, partner_id: partner.id, provider: "internal", mode: "portal", status: "offered",
            partner_payout: payout, note: cleanStr(body.note, 1000)
          }).select("*").single();
          if (dErr) throw dErr;

          await pushTrackingToQuote(sb, ref, {
            status: quote.status === "quoted" ? "confirmed" : undefined,
            forwardOnly: true,
            dispatchProvider: "internal",
            partnerId: Number(partner.id),
            partnerPayout: payout,
            driverName: partner.company_name || partner.contact_name,
            driverPhone: partner.phone,
            note: body.customer_note !== undefined ? cleanStr(body.customer_note, 500) : "Courier partner assigned"
          });

          const text = buildPartnerOfferText({
            ref, partnerName: partner.company_name || partner.contact_name,
            pickup: quote.pickup_address, dropoff: quote.dropoff_address,
            payout, portalUrl, partnerCode: partner.partner_code, note: body.note ? String(body.note) : undefined
          });

          return json({ ok: true, dispatch, whatsapp_url: makeWhatsAppLink(partner.phone, text), offer_text: text });
        }

        const payout = estimatePartnerPayout({ base_rate: 40, per_km_rate: 7, min_payout: 80 }, quote.distance_km, body.partner_payout);
        await cancelCompetingInternalOffers(sb, ref);
        const { data: dispatch, error: dErr } = await sb.from("dispatches").insert({
          quote_ref: ref, partner_id: null, provider: "internal", mode: "portal", status: "open",
          partner_payout: payout, note: cleanStr(body.note, 1000)
        }).select("*").single();
        if (dErr) throw dErr;

        await pushTrackingToQuote(sb, ref, {
          status: quote.status === "quoted" ? "confirmed" : undefined,
          forwardOnly: true,
          dispatchProvider: "internal",
          partnerId: null,
          partnerPayout: payout,
          note: body.customer_note !== undefined ? cleanStr(body.customer_note, 500) : "Courier being assigned"
        });

        const broadcastText = `DeliverySPEED Open Courier Job (${ref})\nPickup: ${quote.pickup_address}\nDrop-off: ${quote.dropoff_address}\nPayout: R${payout.toFixed(2)}\nLog in to Partner Portal to claim: ${portalUrl}`;
        return json({ ok: true, dispatch, whatsapp_broadcast_url: `https://wa.me/?text=${encodeURIComponent(broadcastText)}` });
      }

      // External courier provider
      if (!PROVIDER_CATALOG[provider]) return json({ error: "Unknown provider '" + provider + "'. Use internal, droppa, bobgo, picup, or wumdrop." }, 400);
      const { data: provRow, error: prErr } = await sb.from("partner_providers").select("*").eq("code", provider).maybeSingle();
      if (prErr) throw prErr;
      if (!provRow) return json({ error: "Provider configuration missing for " + provider }, 404);

      const opts = providerOptionsFromBody(body);
      const manualPackage = buildManualPackage(provider, quote, opts);
      const useApi = body.useApi === true || body.use_api === true;

      if (useApi) {
        if (!provRow.commercial_approved || !provRow.enabled) {
          return json({
            ok: false, code: "API_LOCKED",
            error: `${PROVIDER_CATALOG[provider].name} live API booking is locked until BOTH commercial_approved and enabled are ON (plus API secrets configured). Use manual dispatch or review settings in Providers.`,
            manual_package: manualPackage
          }, 400);
        }
        const result = await providerBook(provider, provRow, quote, opts);
        if (!result.ok) {
          return json({
            ok: false, code: result.code || "PROVIDER_API_ERROR",
            error: result.error || "Provider API booking failed",
            detail: (result as Record<string, unknown>).detail || null,
            manual_package: manualPackage
          }, 502);
        }

        const cost = body.partner_payout !== undefined && body.partner_payout !== null && body.partner_payout !== ""
          ? numOrNull(body.partner_payout)
          : (result.cost != null ? round2(Number(result.cost)) : null);
        const extId = cleanStr(result.externalId, 160);
        const waybill = cleanStr(result.waybill, 160) || extId;

        await cancelCompetingInternalOffers(sb, ref);
        const { data: dispatch, error: dErr } = await sb.from("dispatches").insert({
          quote_ref: ref, partner_id: null, provider, mode: "api", status: "accepted",
          partner_payout: cost, external_shipment_id: extId, external_response: result.raw ?? result,
          note: cleanStr(body.note, 1000)
        }).select("*").single();
        if (dErr) throw dErr;

        await pushTrackingToQuote(sb, ref, {
          status: quote.status === "quoted" ? "confirmed" : undefined,
          forwardOnly: true,
          dispatchProvider: provider,
          externalRef: waybill || extId,
          partnerPayout: cost,
          partnerId: null,
          note: `Booked with ${PROVIDER_CATALOG[provider].name}${waybill ? ` (waybill ${waybill})` : ""}`
        });

        return json({ ok: true, dispatch, mode: "api", waybill, external_id: extId, cost, tracking_url: (result as Record<string, unknown>).trackingUrl || null, manual_package: manualPackage });
      }

      const waybill = cleanStr(body.external_shipment_id || body.waybill, 160);
      const cost = body.partner_payout !== undefined ? numOrNull(body.partner_payout) : null;
      await cancelCompetingInternalOffers(sb, ref);
      const { data: dispatch, error: dErr } = await sb.from("dispatches").insert({
        quote_ref: ref, partner_id: null, provider, mode: "manual", status: waybill ? "accepted" : "offered",
        partner_payout: cost, external_shipment_id: waybill, note: cleanStr(body.note, 1000)
      }).select("*").single();
      if (dErr) throw dErr;

      await pushTrackingToQuote(sb, ref, {
        status: quote.status === "quoted" && waybill ? "confirmed" : undefined,
        forwardOnly: true,
        dispatchProvider: provider,
        externalRef: waybill || undefined,
        partnerPayout: cost,
        note: body.customer_note !== undefined ? cleanStr(body.customer_note, 500) : (waybill ? `Handed to ${PROVIDER_CATALOG[provider].name} (waybill ${waybill})` : undefined)
      });

      const notifyPhone = cleanStr(body.notify_phone, 32);
      const waText = `DeliverySPEED Booking Request to ${PROVIDER_CATALOG[provider].name}\nRef: ${ref}\nPickup: ${quote.pickup_address}\nDrop-off: ${quote.dropoff_address}\nParcel: ${quote.parcel_type || "Parcel"} | Service: ${quote.service_type}\nPhone: ${quote.customer_phone || ""}`;
      return json({
        ok: true, dispatch, mode: "manual", manual_package: manualPackage,
        whatsapp_url: notifyPhone ? makeWhatsAppLink(notifyPhone, waText) : null
      });
    }

    // Providers config & operations
    if (segs[0] === "providers") {
      if (req.method === "GET") {
        const overview = await getProvidersOverview(sb);
        return json({ ok: true, ...overview });
      }
      if (req.method === "POST" && segs[1]) {
        const code = segs[1].toLowerCase();
        if (!PROVIDER_CATALOG[code]) return json({ error: "Unknown provider code" }, 404);
        const body = await req.json().catch(() => ({}));
        const { data: row, error: rErr } = await sb.from("partner_providers").select("*").eq("code", code).maybeSingle();
        if (rErr) throw rErr;
        const provRow = row || { code, mode: "sandbox", enabled: false, commercial_approved: false };

        if (body.test === true) {
          const result = await providerTestConnection(code, provRow);
          return json({ ok: result.ok, ...result });
        }

        if (body.action === "quote") {
          const ref = cleanStr(body.ref, 32);
          if (!ref) return json({ error: "ref is required for provider quote" }, 400);
          const { data: quote } = await sb.from("quotes").select("*").eq("ref", ref).maybeSingle();
          if (!quote) return json({ error: "Quote not found" }, 404);
          const isSandbox = String(provRow.mode || "sandbox").toLowerCase() !== "live";
          if (!isSandbox && !provRow.commercial_approved) {
            return json({ ok: false, code: "COMMERCIAL_NOT_APPROVED", error: "Provider is in live mode — tick commercial_approved before calling live quote APIs." }, 400);
          }
          const result = await providerQuote(code, provRow, quote, (body.options && typeof body.options === "object") ? body.options : body);
          return json({ ok: result.ok, ...result }, result.ok ? 200 : 400);
        }

        if (body.action === "sync") {
          const ref = cleanStr(body.ref, 32);
          if (!ref) return json({ error: "ref is required for tracking sync" }, 400);
          const { data: quote } = await sb.from("quotes").select("*").eq("ref", ref).maybeSingle();
          if (!quote) return json({ error: "Quote not found" }, 404);
          const missing = missingSecretsFor(code);
          if (missing.length) return json({ ok: false, code: "MISSING_SECRETS", error: `Missing Supabase secrets: ${missing.join(", ")}` }, 400);

          let dispatch = null;
          if (body.dispatch_id) {
            const { data } = await sb.from("dispatches").select("*").eq("id", Number(body.dispatch_id)).maybeSingle();
            dispatch = data;
          } else {
            const { data } = await sb.from("dispatches").select("*").eq("quote_ref", ref).eq("provider", code)
              .not("status", "in", "(cancelled,declined)").order("created_at", { ascending: false }).limit(1);
            dispatch = data?.[0] || null;
          }

          const result = await providerTrack(code, provRow, quote, dispatch) as Record<string, unknown>;
          if (!result.ok) return json({ ok: false, error: result.error || "Provider tracking failed", detail: result.detail || null }, 400);

          const mapped = mapExternalStatus(result.status || result.rawStatus);
          const nowIso = new Date().toISOString();
          if (dispatch) {
            const dpatch: Record<string, unknown> = { updated_at: nowIso };
            if (mapped) dpatch.status = mapped;
            if (result.waybill && !dispatch.external_shipment_id) dpatch.external_shipment_id = result.waybill;
            if (mapped === "delivered" && !dispatch.completed_at) dpatch.completed_at = nowIso;
            if (result.cost != null && (dispatch.partner_payout == null || Number(dispatch.partner_payout) === 0)) dpatch.partner_payout = result.cost;
            await sb.from("dispatches").update(dpatch).eq("id", dispatch.id);
          }

          const updated = await pushTrackingToQuote(sb, ref, {
            status: mapped,
            forwardOnly: true,
            externalRef: (result.waybill as string) || undefined,
            note: result.rawStatus || result.status ? `Provider update: ${String(result.rawStatus || result.status)}` : undefined,
            lat: result.lat as number | null | undefined,
            lng: result.lng as number | null | undefined,
            driverName: (result.driver as string) || undefined,
            driverPhone: (result.driverPhone as string) || undefined
          });

          return json({ ok: true, mapped_status: mapped, sync: { ...result, raw: undefined }, quote: updated });
        }

        const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
        for (const k of ["enabled", "commercial_approved"]) if (body[k] !== undefined) patch[k] = Boolean(body[k]);
        for (const k of ["base_url_override", "account_ref", "contact_email", "terms_summary", "notes", "onboarding_url"]) {
          if (body[k] !== undefined) patch[k] = cleanStr(body[k], k === "notes" || k === "terms_summary" ? 2000 : 300);
        }
        if (body.mode !== undefined) {
          const m = String(body.mode).toLowerCase();
          if (!["sandbox", "live"].includes(m)) return json({ error: "mode must be sandbox or live" }, 400);
          patch.mode = m;
        }
        if (body.priority !== undefined && Number.isFinite(Number(body.priority))) patch.priority = Number(body.priority);

        const { data: saved, error: sErr } = await sb.from("partner_providers")
          .upsert({ code, name: PROVIDER_CATALOG[code].name, ...patch }, { onConflict: "code" })
          .select("*").single();
        if (sErr) throw sErr;

        const overview = await getProvidersOverview(sb);
        const updatedRow = overview.providers.find(p => p.code === code) || saved;
        return json({ ok: true, provider: updatedRow });
      }
    }

    // Payouts summary & per-partner totals
    if (req.method === "GET" && segs[0] === "payouts") {
      const [{ data: partners, error: pErr }, { data: dispatches, error: dErr }, { data: quotes, error: qErr }] = await Promise.all([
        sb.from("partners").select("*").order("contact_name", { ascending: true }),
        sb.from("dispatches").select("*").limit(5000),
        sb.from("quotes").select("ref,total,payment_status,status,partner_payout,assigned_partner_id").limit(5000)
      ]);
      if (pErr) throw pErr;
      if (dErr) throw dErr;
      if (qErr) throw qErr;

      const ds = dispatches || [];
      const partnerSummaries = (partners || []).map(p => {
        const mine = ds.filter(d => Number(d.partner_id) === Number(p.id) && !["declined", "cancelled"].includes(String(d.status)));
        const sum = (fn: (d: Record<string, unknown>) => boolean) => round2(mine.filter(fn).reduce((s, d) => s + Number(d.partner_payout || 0), 0));
        return {
          id: p.id,
          partner_code: p.partner_code,
          partner_type: p.partner_type,
          contact_name: p.contact_name,
          company_name: p.company_name,
          phone: p.phone,
          status: p.status,
          base_rate: Number(p.base_rate), per_km_rate: Number(p.per_km_rate), min_payout: Number(p.min_payout),
          bank_name: p.bank_name, account_holder: p.account_holder, bank_account: p.bank_account, bank_branch: p.bank_branch,
          offered_count: mine.filter(d => d.status === "offered").length,
          active_count: mine.filter(d => ["accepted", "collected", "in_transit"].includes(String(d.status))).length,
          delivered_count: mine.filter(d => d.status === "delivered").length,
          owed_completed: sum(d => d.status === "delivered" && !d.paid_out_at),
          committed_active: sum(d => ["accepted", "collected", "in_transit"].includes(String(d.status))),
          paid_out_total: sum(d => Boolean(d.paid_out_at)),
          paid_out_count: mine.filter(d => Boolean(d.paid_out_at)).length
        };
      });

      const nonCancelled = (quotes || []).filter(q => q.status !== "cancelled");
      let payoutsCommitted = 0, payoutsOffered = 0, payoutsDeliveredUnpaid = 0;
      for (const q of nonCancelled) {
        const qds = ds.filter(d => d.quote_ref === q.ref);
        const primary = activeDispatchForQuote(qds);
        const cost = primary && primary.partner_payout != null ? Number(primary.partner_payout) : 0;
        if (primary) {
          if (["accepted", "collected", "in_transit", "delivered"].includes(String(primary.status)) || primary.provider !== "internal") payoutsCommitted += cost;
          else payoutsOffered += cost;
          if (primary.status === "delivered" && !primary.paid_out_at) payoutsDeliveredUnpaid += cost;
        }
      }

      const paidQuotes = nonCancelled.filter(q => q.payment_status === "paid");
      const revenuePaid = round2(paidQuotes.reduce((s, q) => s + Number(q.total || 0), 0));
      const revenueActiveAll = round2(nonCancelled.reduce((s, q) => s + Number(q.total || 0), 0));
      const hasCoverage = new Set(ds.filter(d => !["cancelled", "declined", "offered", "open"].includes(String(d.status)) || d.provider !== "internal").map(d => String(d.quote_ref)));
      const unassignedPaid = paidQuotes.filter(q => !["delivered", "cancelled"].includes(String(q.status)) && !hasCoverage.has(String(q.ref))).length;

      return json({
        ok: true,
        summary: {
          revenue_paid: revenuePaid,
          revenue_all_active: revenueActiveAll,
          payouts_committed: round2(payoutsCommitted),
          payouts_offered: round2(payoutsOffered),
          margin_est: round2(revenueActiveAll - payoutsCommitted),
          margin_paid: round2(revenuePaid - payoutsCommitted),
          payout_outstanding: round2(payoutsDeliveredUnpaid),
          partner_payouts_owed_delivered: round2(partnerSummaries.reduce((s, p) => s + p.owed_completed, 0)),
          unassigned_paid_count: unassignedPaid,
          partners_count: (partners || []).length,
          partners_approved: (partners || []).filter(p => p.status === "approved").length,
          partners_pending: (partners || []).filter(p => p.status === "pending").length
        },
        partners: partnerSummaries
      });
    }

    return json({ error: "Not found", path: segs }, 404);
  } catch (err) {
    console.error("admin error", err);
    return json({ error: "Admin request failed", detail: String((err as Error).message || err) }, 500);
  }
});
