import { computeRoute } from "../_shared/distance.ts";

import { adminClient, corsHeaders, json } from "../_shared/supabase.ts";
import { calculateQuote, pricingConfig } from "../_shared/pricing.ts";
import { activeCurrency, activeCurrencySymbol } from "../_shared/currency.ts";

function makeRef() {
  const tail = Date.now().toString().slice(-7);
  const rnd = Math.floor(10 + Math.random() * 90);
  return `DS${tail}${rnd}`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, "");

  try {
    const sb = adminClient();

    // GET /quote?ref=DS...
    if (req.method === "GET") {
      if (path.endsWith("/pricing-config")) {
        return json({ ...pricingConfig, pricingMode: "hybrid" });
      }
      const ref = url.searchParams.get("ref");
      if (!ref) return json({ error: "ref is required" }, 400);
      const { data, error } = await sb.from("quotes")
        .select("ref,created_at,status,payment_status,payment_provider,external_order_ref,dispatch_provider,service_type,parcel_type,pickup_address,dropoff_address,distance_km,total,currency,customer_name,current_location,tracking_note,driver_name,driver_phone,vehicle,speed,current_lat,current_lng,updated_at,location_updated_at")
        .eq("ref", ref).maybeSingle();
      if (error) throw error;
      if (!data) return json({ error: "Quote not found" }, 404);
      return json({ ok: true, quote: data, currency: activeCurrency(), currency_symbol: activeCurrencySymbol() });
    }

    if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

    const body = await req.json().catch(() => ({}));
    const pickupAddress = String(body.pickupAddress || "").trim();
    const dropoffAddress = String(body.dropoffAddress || "").trim();
    if (!pickupAddress || !dropoffAddress) return json({ error: "pickupAddress and dropoffAddress are required" }, 400);

    const serviceType = String(body.serviceType || "Local Delivery");
    const parcelType = String(body.parcelType || "Small parcel");
    const vehicle = String(body.vehicle || "Motorbike");
    const speed = String(body.speed || "Standard");
    const extraStops = Math.max(0, Number(body.extraStops || 0));

    const route = await computeRoute(pickupAddress, dropoffAddress);
    const quote = calculateQuote({ distanceKm: route.distanceKm, serviceType, parcelType, vehicle, speed, extraStops }, pricingConfig);
    const ref = makeRef();
    const surchargesTotal = quote.breakdown.parcelSurcharge + quote.breakdown.vehicleSurcharge + quote.breakdown.extraStopsFee + quote.breakdown.internationalHandlingFee;

    const row = {
      ref, currency: quote.currency, pickup_address: pickupAddress, dropoff_address: dropoffAddress,
      distance_km: quote.distanceKm, duration_min: route.durationMin, service_type: serviceType,
      parcel_type: parcelType, vehicle, speed, extra_stops: extraStops,
      base_fee: quote.breakdown.baseFee, distance_fee: quote.breakdown.distanceFee, surcharges: surchargesTotal,
      vat: quote.breakdown.vat, total: quote.total, breakdown: quote.breakdown,
      customer_name: body.customerName || null, customer_phone: body.customerPhone || null,
      customer_email: body.customerEmail || null, notes: body.notes || null, status: "quoted", payment_status: "unpaid"
    };

    const { error: insErr } = await sb.from("quotes").insert(row);
    if (insErr) throw insErr;

    return json({
      ok: true, ref, ...quote, durationMin: route.durationMin,
      pickupAddress, dropoffAddress, serviceType, parcelType, vehicle, speed, extraStops
    });
  } catch (err) {
    console.error("quote error", err);
    return json({ error: "Failed to generate quote", detail: String((err as Error).message || err) }, 500);
  }
});
