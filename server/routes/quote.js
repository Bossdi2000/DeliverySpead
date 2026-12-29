import { Router } from "express";
import crypto from "node:crypto";
import { pricingConfig, calculateQuote } from "../config/pricing.js";
import { query } from "../db/index.js";

export const quoteRouter = Router();

function makeRef() {
  return "DS" + Date.now().toString().slice(-7) + crypto.randomInt(10, 99);
}

/**
 * POST /api/quote
 * Body: { pickupAddress, dropoffAddress, serviceType, parcelType, vehicle, speed, extraStops,
 *         customerName, customerPhone, customerEmail, notes }
 * Server computes distance via Google Routes API, calculates price, stores quote, returns it.
 */
quoteRouter.post("/quote", async (req, res) => {
  try {
    const {
      pickupAddress,
      dropoffAddress,
      serviceType = "Local Delivery",
      parcelType = "Small parcel",
      vehicle = "Motorbike",
      speed = "Standard",
      extraStops = 0,
      customerName,
      customerPhone,
      customerEmail,
      notes
    } = req.body || {};

    if (!pickupAddress || !dropoffAddress) {
      return res.status(400).json({ error: "pickupAddress and dropoffAddress are required" });
    }

    const route = await computeDistanceKm(pickupAddress, dropoffAddress);
    const quote = calculateQuote({
      distanceKm: route.distanceKm,
      serviceType,
      parcelType,
      vehicle,
      speed,
      extraStops: Number(extraStops) || 0
    }, pricingConfig);

    const ref = makeRef();
    const surchargesTotal = quote.breakdown.parcelSurcharge + quote.breakdown.vehicleSurcharge +
      quote.breakdown.extraStopsFee + quote.breakdown.internationalHandlingFee;

    await query(
      `INSERT INTO quotes
        (ref, currency, pickup_address, dropoff_address, distance_km, duration_min,
         service_type, parcel_type, vehicle, speed, extra_stops,
         base_fee, distance_fee, surcharges, vat, total, breakdown,
         customer_name, customer_phone, customer_email, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
      [
        ref, quote.currency, pickupAddress, dropoffAddress, quote.distanceKm, route.durationMin,
        serviceType, parcelType, vehicle, speed, Number(extraStops) || 0,
        quote.breakdown.baseFee, quote.breakdown.distanceFee, surchargesTotal,
        quote.breakdown.vat, quote.total, JSON.stringify(quote.breakdown),
        customerName || null, customerPhone || null, customerEmail || null, notes || null
      ]
    );

    return res.json({
      ok: true,
      ref,
      ...quote,
      durationMin: route.durationMin,
      pickupAddress,
      dropoffAddress,
      serviceType,
      parcelType,
      vehicle,
      speed,
      extraStops: Number(extraStops) || 0
    });
  } catch (err) {
    console.error("POST /api/quote error:", err);
    return res.status(500).json({ error: "Failed to generate quote", detail: err.message });
  }
});

/**
 * GET /api/quote/:ref
 */
quoteRouter.get("/quote/:ref", async (req, res) => {
  try {
    const { rows } = await query("SELECT * FROM quotes WHERE ref = $1", [req.params.ref]);
    if (!rows[0]) return res.status(404).json({ error: "Quote not found" });
    return res.json({ ok: true, quote: rows[0] });
  } catch (err) {
    console.error("GET /api/quote/:ref error:", err);
    return res.status(500).json({ error: "Failed to fetch quote" });
  }
});

/**
 * GET /api/pricing-config (public, safe subset)
 */
quoteRouter.get("/pricing-config", (_req, res) => {
  const c = pricingConfig;
  res.json({
    currency: c.currency,
    currencySymbol: c.currencySymbol,
    baseFee: c.baseFee,
    perKmRate: c.perKmRate,
    minimumCharge: c.minimumCharge,
    serviceRates: c.serviceRates,
    parcelSurcharges: c.parcelSurcharges,
    vehicleSurcharges: c.vehicleSurcharges,
    speedOptions: c.speedOptions,
    extraStopFee: c.extraStopFee,
    internationalHandlingFee: c.internationalHandlingFee,
    vatPercent: c.vatPercent,
    pricingMode: "hybrid"
  });
});

/**
 * Compute driving distance (km) and duration (min) using Google Routes API.
 * Falls back to a clear error if the key is missing.
 */
async function computeDistanceKm(originAddress, destinationAddress) {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    const err = new Error("GOOGLE_MAPS_API_KEY is not configured on the server");
    err.code = "NO_MAPS_KEY";
    throw err;
  }

  const body = {
    origin: { address: originAddress },
    destination: { address: destinationAddress },
    travelMode: "DRIVE",
    routingPreference: "TRAFFIC_AWARE",
    units: "METRIC"
  };

  const resp = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": "routes.distanceMeters,routes.duration,routes.legs.distanceMeters"
    },
    body: JSON.stringify(body)
  });

  if (!resp.ok) {
    const text = await resp.text();
    throw new Error(`Routes API error ${resp.status}: ${text.slice(0, 300)}`);
  }
  const data = await resp.json();
  const route = data.routes && data.routes[0];
  if (!route) throw new Error("No route found between the provided addresses");

  const distanceKm = Number(route.distanceMeters || 0) / 1000;
  // duration comes as e.g. "2100s"
  const durationSec = route.duration ? parseInt(String(route.duration).replace("s", ""), 10) : null;
  const durationMin = durationSec != null ? Math.round(durationSec / 60) : null;
  return { distanceKm, durationMin };
}
