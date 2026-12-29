import { adminClient, corsHeaders, json } from "../_shared/supabase.ts";
import {
  PARTNER_TYPES,
  generatePartnerCode,
  generatePin,
  partnerPublicProfile,
  pushTrackingToQuote
} from "../_shared/partners.ts";
import { activeCurrency, activeCurrencySymbol } from "../_shared/currency.ts";

type Sb = ReturnType<typeof adminClient>;

const JOB_DISPATCH_STATUSES = ["open", "offered", "accepted", "collected", "in_transit", "delivered"];
const PARTNER_FLOW_RANK: Record<string, number> = { open: 0, offered: 0, accepted: 1, collected: 2, in_transit: 3, delivered: 4 };

function cleanStr(v: unknown, max = 500): string | null {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}

async function findPartnerByCredentials(sb: Sb, code: string, pin: string) {
  if (!code || !pin) return null;
  const { data } = await sb.from("partners").select("*").eq("partner_code", code.toUpperCase()).maybeSingle();
  if (!data || String(data.access_pin).trim() !== pin.trim()) return null;
  return data;
}

async function loadPartnerJobs(sb: Sb, partner: Record<string, unknown>) {
  const pid = Number(partner.id);
  const isApproved = partner.status === "approved";

  const assignedQ = sb.from("dispatches")
    .select("*")
    .eq("partner_id", pid)
    .in("status", ["offered", "accepted", "collected", "in_transit", "delivered"])
    .order("updated_at", { ascending: false })
    .limit(150);

  const openQ = isApproved
    ? sb.from("dispatches").select("*").eq("provider", "internal").is("partner_id", null).eq("status", "open").order("created_at", { ascending: false }).limit(60)
    : Promise.resolve({ data: [] as Record<string, unknown>[], error: null });

  const [{ data: assigned, error: aErr }, openRes] = await Promise.all([assignedQ, openQ]);
  if (aErr) throw aErr;

  const openRows = (openRes.data || []) as Array<Record<string, unknown>>;
  const dispatchMap = new Map<number, Record<string, unknown>>();
  for (const d of (assigned || [])) dispatchMap.set(Number(d.id), d);
  for (const d of openRows) if (!dispatchMap.has(Number(d.id))) dispatchMap.set(Number(d.id), d);
  const allDispatches = Array.from(dispatchMap.values());

  const refs = Array.from(new Set(allDispatches.map(d => String(d.quote_ref))));
  const quotesByRef = new Map<string, Record<string, unknown>>();
  if (refs.length) {
    const { data: quotes, error: qErr } = await sb.from("quotes")
      .select("ref,status,pickup_address,dropoff_address,service_type,parcel_type,vehicle,speed,distance_km,notes,customer_name,customer_phone,external_order_ref,current_location")
      .in("ref", refs);
    if (qErr) throw qErr;
    for (const q of (quotes || [])) quotesByRef.set(String(q.ref), q);
  }

  const jobs = allDispatches.filter(d => {
    const q = quotesByRef.get(String(d.quote_ref)) || {};
    return !(q.status === "cancelled" && d.status !== "delivered");
  }).map(d => {
    const q = quotesByRef.get(String(d.quote_ref)) || {};
    return {
      dispatch_id: d.id,
      quote_ref: d.quote_ref,
      provider: d.provider,
      mode: d.mode,
      dispatch_status: d.status,
      status: d.status,
      kind: d.partner_id ? "assigned" : "open",
      partner_payout: d.partner_payout != null ? Number(d.partner_payout) : null,
      note: d.note || null,
      created_at: d.created_at,
      accepted_at: d.accepted_at,
      completed_at: d.completed_at,
      paid_out_at: d.paid_out_at,
      pickup_address: q.pickup_address || "",
      dropoff_address: q.dropoff_address || "",
      service_type: q.service_type || "",
      parcel_type: q.parcel_type || "",
      vehicle: q.vehicle || "",
      speed: q.speed || "",
      distance_km: q.distance_km != null ? Number(q.distance_km) : null,
      instructions: q.notes || "",
      customer_name: q.customer_name || "",
      customer_phone: q.customer_phone || "",
      external_order_ref: q.external_order_ref || null,
      quote_status: q.status || "confirmed"
    };
  });

  const myRows = (assigned || []) as Array<Record<string, unknown>>;
  const sumWhere = (fn: (r: Record<string, unknown>) => boolean) =>
    Math.round(myRows.filter(fn).reduce((s, r) => s + Number(r.partner_payout || 0), 0) * 100) / 100;

  const stats = {
    delivered_count: myRows.filter(r => r.status === "delivered").length,
    active_count: myRows.filter(r => ["accepted", "collected", "in_transit"].includes(String(r.status))).length,
    owed_completed: sumWhere(r => r.status === "delivered" && !r.paid_out_at),
    committed_active: sumWhere(r => ["accepted", "collected", "in_transit"].includes(String(r.status))),
    paid_out_total: sumWhere(r => Boolean(r.paid_out_at))
  };

  jobs.sort((a, b) => {
    const ra = a.kind === "assigned" ? (["offered", "accepted", "collected", "in_transit"].indexOf(String(a.status)) + 1) : 0;
    const rb = b.kind === "assigned" ? (["offered", "accepted", "collected", "in_transit"].indexOf(String(b.status)) + 1) : 0;
    const orderA = a.kind === "open" ? -2 : (a.status === "offered" ? -1 : ra === 0 ? 5 : ra);
    const orderB = b.kind === "open" ? -2 : (b.status === "offered" ? -1 : rb === 0 ? 5 : rb);
    if (orderA !== orderB) return orderA - orderB;
    return String(b.created_at).localeCompare(String(a.created_at));
  });

  return { jobs, stats };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed. Use POST." }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    if (!body || typeof body !== "object") return json({ error: "Invalid JSON body" }, 400);
    const sb = adminClient();
    const action = String(body.action || (body.partnerCode || body.partner_code ? "jobs" : "apply")).toLowerCase();

    if (action === "apply" || action === "register") {
      const partnerType = String(body.partnerType || body.partner_type || "driver").trim().toLowerCase();
      if (!PARTNER_TYPES.includes(partnerType as typeof PARTNER_TYPES[number])) {
        return json({ error: "Invalid partner type. Choose driver, vehicle_owner, or courier_company.", allowed: PARTNER_TYPES }, 400);
      }
      const contactName = cleanStr(body.contactName || body.contact_name, 160);
      const phone = cleanStr(body.phone, 64);
      if (!contactName || contactName.length < 2) return json({ error: "Contact name is required." }, 400);
      if (!phone || phone.replace(/\D/g, "").length < 9) return json({ error: "Valid phone number (at least 9 digits) is required." }, 400);
      const email = cleanStr(body.email, 160);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json({ error: "Invalid email address." }, 400);

      let partnerCode = "";
      for (let i = 0; i < 8; i++) {
        const candidate = generatePartnerCode();
        const { data: existing } = await sb.from("partners").select("id").eq("partner_code", candidate).maybeSingle();
        if (!existing) { partnerCode = candidate; break; }
      }
      if (!partnerCode) return json({ error: "Could not allocate a unique partner code. Please retry." }, 500);

      const row = {
        partner_code: partnerCode,
        access_pin: generatePin(),
        partner_type: partnerType,
        company_name: cleanStr(body.companyName || body.company_name, 200),
        contact_name: contactName,
        phone,
        email,
        id_number: cleanStr(body.idNumber || body.id_number, 64),
        vehicle_type: cleanStr(body.vehicleType || body.vehicle_type, 64),
        vehicle_reg: cleanStr(body.vehicleReg || body.vehicle_reg, 32),
        owns_vehicle: body.ownsVehicle !== undefined ? Boolean(body.ownsVehicle) : (body.owns_vehicle !== undefined ? Boolean(body.owns_vehicle) : true),
        service_areas: cleanStr(body.serviceAreas || body.service_areas, 500),
        base_rate: 40,
        per_km_rate: 7,
        min_payout: 80,
        account_holder: cleanStr(body.accountHolder || body.account_holder, 160),
        bank_name: cleanStr(body.bankName || body.bank_name, 120),
        bank_account: cleanStr(body.bankAccount || body.bank_account, 64),
        bank_branch: cleanStr(body.bankBranch || body.bank_branch, 40),
        status: "pending",
        notes: cleanStr(body.notes, 1500)
      };

      const { data, error } = await sb.from("partners").insert(row).select("*").single();
      if (error) throw error;

      return json({
        ok: true,
        currency: activeCurrency(),
        currency_symbol: activeCurrencySymbol(),
        partner_code: data.partner_code,
        access_pin: data.access_pin,
        status: data.status,
        message: "Application received. Save your Partner Code and PIN now — you will need them to log in. You can log in immediately to check approval status, but can only accept jobs once approved."
      });
    }

    const partnerCode = cleanStr(body.partnerCode || body.partner_code, 32) || "";
    const pin = cleanStr(body.pin || body.access_pin, 16) || "";
    const partner = await findPartnerByCredentials(sb, partnerCode, pin);
    if (!partner) return json({ error: "Invalid partner code or PIN." }, 401);

    if (action === "login" || action === "jobs" || action === "me") {
      const { jobs, stats } = await loadPartnerJobs(sb, partner);
      return json({
        ok: true,
        currency: activeCurrency(),
        currency_symbol: activeCurrencySymbol(),
        partner: { ...partnerPublicProfile(partner), owns_vehicle: partner.owns_vehicle },
        server_time: new Date().toISOString(),
        stats,
        jobs
      });
    }

    if (action === "update" || action === "job_update") {
      if (partner.status !== "approved") {
        return json({ error: `Your partner account is ${partner.status}. You can accept and update jobs once an admin approves your account.`, code: "PARTNER_NOT_APPROVED" }, 403);
      }
      const dispatchId = Number(body.dispatchId || body.dispatch_id);
      if (!Number.isFinite(dispatchId) || dispatchId <= 0) return json({ error: "dispatchId is required." }, 400);
      const jobAction = String(body.jobAction || body.job_action || body.type || body.kind || "").toLowerCase();
      const { data: dispatch, error: dErr } = await sb.from("dispatches").select("*").eq("id", dispatchId).maybeSingle();
      if (dErr) throw dErr;
      if (!dispatch) return json({ error: "Dispatch job not found." }, 404);

      const nowIso = new Date().toISOString();
      const isOwnDispatch = Number(dispatch.partner_id) === Number(partner.id);
      const isClaimableOpen = dispatch.partner_id === null && dispatch.provider === "internal" && dispatch.status === "open";

      if (!isOwnDispatch && !(jobAction === "accept" && isClaimableOpen)) {
        return json({ error: "This job is not assigned to you or is no longer open." }, 403);
      }
      const { data: quoteCheck } = await sb.from("quotes").select("status").eq("ref", dispatch.quote_ref).maybeSingle();
      if (quoteCheck && quoteCheck.status === "cancelled") {
        return json({ error: "This order has been cancelled by DeliverySPEED and can no longer be actioned.", code: "ORDER_CANCELLED" }, 409);
      }

      if (jobAction === "accept") {
        if (!["open", "offered", "accepted"].includes(String(dispatch.status))) {
          return json({ error: `Job cannot be accepted from status '${dispatch.status}'.` }, 409);
        }
        if (!isOwnDispatch) {
          const { data: quoteNow } = await sb.from("quotes").select("ref,status,assigned_partner_id").eq("ref", dispatch.quote_ref).maybeSingle();
          if (quoteNow?.assigned_partner_id && Number(quoteNow.assigned_partner_id) !== Number(partner.id)) {
            const { data: competing } = await sb.from("dispatches").select("id,status")
              .eq("quote_ref", dispatch.quote_ref)
              .eq("partner_id", Number(quoteNow.assigned_partner_id))
              .in("status", ["accepted", "collected", "in_transit", "delivered"]).limit(1);
            if (competing && competing.length) {
              return json({ error: "Another courier has already accepted this job.", code: "JOB_ALREADY_TAKEN" }, 409);
            }
          }
          const { data: claimedOpen } = await sb.from("dispatches").select("id,partner_id,status").eq("id", dispatchId).maybeSingle();
          if (!claimedOpen || claimedOpen.status !== "open" || (claimedOpen.partner_id !== null && Number(claimedOpen.partner_id) !== Number(partner.id))) {
            return json({ error: "Another courier has already claimed this open job.", code: "JOB_ALREADY_TAKEN" }, 409);
          }
        }

        const { data: updatedD, error: upErr } = await sb.from("dispatches").update({
          partner_id: partner.id,
          status: "accepted",
          accepted_at: dispatch.accepted_at || nowIso,
          updated_at: nowIso,
          note: body.note !== undefined ? cleanStr(body.note, 1000) : dispatch.note
        }).eq("id", dispatchId).select("*").single();
        if (upErr) throw upErr;

        await sb.from("dispatches").update({ status: "cancelled", updated_at: nowIso })
          .eq("quote_ref", dispatch.quote_ref)
          .eq("provider", "internal")
          .in("status", ["open", "offered"])
          .neq("id", dispatchId);

        await pushTrackingToQuote(sb, dispatch.quote_ref, {
          status: "confirmed",
          forwardOnly: true,
          driverName: partner.company_name || partner.contact_name,
          driverPhone: partner.phone,
          dispatchProvider: "internal",
          partnerId: Number(partner.id),
          partnerPayout: updatedD.partner_payout != null ? Number(updatedD.partner_payout) : null,
          note: "A courier partner has been assigned to your delivery."
        });

        const { jobs, stats } = await loadPartnerJobs(sb, partner);
        return json({ ok: true, message: "Job accepted. Please head to the pickup location.", dispatch: updatedD, jobs, stats });
      }

      if (!isOwnDispatch) return json({ error: "Job must be accepted by you first." }, 403);

      if (jobAction === "decline") {
        if (!["offered", "open"].includes(String(dispatch.status))) {
          return json({ error: "Only pending job offers can be declined." }, 400);
        }
        await sb.from("dispatches").update({ status: "declined", updated_at: nowIso }).eq("id", dispatchId);
        const { data: q } = await sb.from("quotes").select("assigned_partner_id").eq("ref", dispatch.quote_ref).maybeSingle();
        if (q && Number(q.assigned_partner_id) === Number(partner.id)) {
          await sb.from("quotes").update({ assigned_partner_id: null, updated_at: nowIso }).eq("ref", dispatch.quote_ref);
        }
        const { jobs, stats } = await loadPartnerJobs(sb, partner);
        return json({ ok: true, message: "Job offer declined.", jobs, stats });
      }

      if (jobAction === "status") {
        const next = String(body.status || body.value || "").trim().toLowerCase();
        if (!["accepted", "collected", "in_transit", "delivered"].includes(next)) {
          return json({ error: "Invalid status. Allowed: accepted, collected, in_transit, delivered." }, 400);
        }
        const curRank = PARTNER_FLOW_RANK[String(dispatch.status)] ?? 1;
        const nextRank = PARTNER_FLOW_RANK[next] ?? curRank;
        if (nextRank < curRank) {
          return json({ error: `Cannot move job status backwards from ${dispatch.status} to ${next}.` }, 400);
        }
        const patch: Record<string, unknown> = { status: next, updated_at: nowIso };
        if (next === "delivered" && !dispatch.completed_at) patch.completed_at = nowIso;
        if (body.note !== undefined) patch.note = cleanStr(body.note, 1000);
        await sb.from("dispatches").update(patch).eq("id", dispatchId);

        await pushTrackingToQuote(sb, dispatch.quote_ref, {
          status: next,
          forwardOnly: true,
          note: body.note !== undefined ? cleanStr(body.note, 1000) : undefined,
          driverName: partner.company_name || partner.contact_name,
          driverPhone: partner.phone
        });

        const { jobs, stats } = await loadPartnerJobs(sb, partner);
        return json({ ok: true, message: `Job marked as ${next.replace(/_/g, " ")}.`, jobs, stats });
      }

      if (jobAction === "location") {
        const loc = cleanStr(body.location || body.currentLocation || body.current_location, 300);
        const lat = body.lat !== undefined && body.lat !== "" ? Number(body.lat) : (body.current_lat !== undefined ? Number(body.current_lat) : null);
        const lng = body.lng !== undefined && body.lng !== "" ? Number(body.lng) : (body.current_lng !== undefined ? Number(body.current_lng) : null);
        const hasLat = lat !== null && Number.isFinite(lat) && Math.abs(lat) <= 90;
        const hasLng = lng !== null && Number.isFinite(lng) && Math.abs(lng) <= 180;
        if (!loc && !(hasLat && hasLng)) return json({ error: "Provide a location description or GPS coordinates (lat & lng)." }, 400);
        const updated = await pushTrackingToQuote(sb, dispatch.quote_ref, {
          location: loc,
          lat: hasLat ? lat : undefined,
          lng: hasLng ? lng : undefined,
          note: body.note !== undefined ? cleanStr(body.note, 1000) : undefined,
          forwardOnly: true
        });
        const { jobs, stats } = await loadPartnerJobs(sb, partner);
        return json({ ok: true, message: "Live location updated for customer tracking.", tracking: updated, jobs, stats });
      }

      return json({ error: "Unknown jobAction. Use accept, decline, status, or location." }, 400);
    }

    return json({ error: "Unknown action." }, 400);
  } catch (err) {
    console.error("partners error", err);
    return json({ error: "Partner request failed", detail: String((err as Error).message || err) }, 500);
  }
});
