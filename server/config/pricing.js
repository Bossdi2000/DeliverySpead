/**
 * DeliverySPEED hybrid pricing config (ZAR).
 * Hybrid = base booking fee + (distance_km * per_km_rate) + option surcharges,
 * with per-service/parcel overrides and a minimum charge.
 * All money values are in South African Rand (ZAR).
 */
export const pricingConfig = {
  currency: "ZAR",
  currencySymbol: "R",
  // Base fee applied to every booking (local standard)
  baseFee: 50,
  // Default per-km rate when no specific override matches
  perKmRate: 12,
  // Minimum total charge (after calculation)
  minimumCharge: 120,
  // Free km included in base fee (hybrid sweetener) - set 0 to disable
  includedKm: 0,

  // Per-km overrides by service type (falls back to perKmRate)
  serviceRates: {
    "Local Delivery":      { perKm: 12, baseFee: 50, minCharge: 120 },
    "Same-Day Express":    { perKm: 16, baseFee: 90, minCharge: 180 },
    "International Shipping": { perKm: 0, baseFee: 350, minCharge: 350, flat: true },
    "Air Freight":         { perKm: 0, baseFee: 650, minCharge: 650, flat: true },
    "Business Delivery":   { perKm: 11, baseFee: 60, minCharge: 140 },
    "Cargo Solutions":     { perKm: 18, baseFee: 150, minCharge: 300 }
  },

  // Parcel type surcharges (flat, added to total)
  parcelSurcharges: {
    "Documents": 0,
    "Small parcel": 0,
    "Box / package": 60,
    "Large parcel": 150,
    "Commercial cargo": 350,
    "Other": 80
  },

  // Vehicle / mode surcharges (flat)
  vehicleSurcharges: {
    "Motorbike": 0,
    "Car / Bakkie": 80,
    "Van / Truck": 250
  },

  // Delivery speed multiplier/adder
  speedOptions: {
    "Standard": { type: "multiplier", value: 1 },
    "Same-Day Express": { type: "multiplier", value: 1.5 },
    "Economy (2-3 days)": { type: "multiplier", value: 0.9 }
  },

  // Extra stops
  extraStopFee: 60,

  // International handling (applied when service is international/air)
  internationalHandlingFee: 250,

  // VAT percent (0 = not applied / prices VAT-inclusive). Set e.g. 15 to show VAT.
  vatPercent: 0
};

export function calculateQuote(input, config = pricingConfig) {
  const {
    distanceKm = 0,
    serviceType = "Local Delivery",
    parcelType = "Small parcel",
    vehicle = "Motorbike",
    speed = "Standard",
    extraStops = 0
  } = input;

  const svc = config.serviceRates[serviceType] || {};
  const baseFee = Number(svc.baseFee ?? config.baseFee);
  const perKm = Number(svc.perKm ?? config.perKmRate);
  const minCharge = Number(svc.minCharge ?? config.minimumCharge);
  const isFlat = Boolean(svc.flat);

  const billableKm = Math.max(0, distanceKm - (config.includedKm || 0));
  const distanceFee = isFlat ? 0 : round2(billableKm * perKm);
  const parcelSurcharge = Number(config.parcelSurcharges[parcelType] ?? 0);
  const vehicleSurcharge = Number(config.vehicleSurcharges[vehicle] ?? 0);
  const stopsFee = round2(Math.max(0, Number(extraStops) || 0) * (config.extraStopFee || 0));
  const internationalFee = isFlat ? Number(config.internationalHandlingFee || 0) : 0;

  let subtotal = round2(baseFee + distanceFee + parcelSurcharge + vehicleSurcharge + stopsFee + internationalFee);

  const speedOpt = config.speedOptions[speed] || { type: "multiplier", value: 1 };
  if (speedOpt.type === "multiplier") subtotal = round2(subtotal * Number(speedOpt.value));
  else if (speedOpt.type === "flat") subtotal = round2(subtotal + Number(speedOpt.value));

  const vat = round2(subtotal * (Number(config.vatPercent || 0) / 100));
  let total = round2(subtotal + vat);
  if (total < minCharge) total = minCharge;

  return {
    currency: config.currency,
    currencySymbol: config.currencySymbol,
    distanceKm: round2(distanceKm),
    billableKm: round2(billableKm),
    breakdown: {
      baseFee: round2(baseFee),
      distanceFee: round2(distanceFee),
      parcelSurcharge: round2(parcelSurcharge),
      vehicleSurcharge: round2(vehicleSurcharge),
      extraStopsFee: round2(stopsFee),
      internationalHandlingFee: round2(internationalFee),
      speedAdjustment: speed,
      subtotal: round2(subtotal),
      vat: round2(vat),
      vatPercent: Number(config.vatPercent || 0)
    },
    total: round2(total),
    minimumCharge: round2(minCharge),
    pricingMode: "hybrid",
    isFlat
  };
}

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function formatZAR(amount, config = pricingConfig) {
  const n = Number(amount || 0);
  return `${config.currencySymbol}${n.toFixed(2)}`;
}
