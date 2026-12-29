import { activeCurrency, activeCurrencySymbol } from "./currency.ts";

export type PricingConfig = typeof pricingConfig;

export const pricingConfig = {
  get currency() { return activeCurrency(); },
  get currencySymbol() { return activeCurrencySymbol(); },
  baseFee: 50,
  perKmRate: 12,
  minimumCharge: 120,
  includedKm: 0,
  serviceRates: {
    "Local Delivery":      { perKm: 12, baseFee: 50,  minCharge: 120, flat: false },
    "Same-Day Express":    { perKm: 16, baseFee: 90,  minCharge: 180, flat: false },
    "International Shipping": { perKm: 0, baseFee: 350, minCharge: 350, flat: true },
    "Air Freight":         { perKm: 0,  baseFee: 650, minCharge: 650, flat: true },
    "Business Delivery":   { perKm: 11, baseFee: 60,  minCharge: 140, flat: false },
    "Cargo Solutions":     { perKm: 18, baseFee: 150, minCharge: 300, flat: false }
  } as Record<string, { perKm: number; baseFee: number; minCharge: number; flat: boolean }>,
  parcelSurcharges: {
    "Documents": 0, "Small parcel": 0, "Box / package": 60, "Large parcel": 150, "Commercial cargo": 350, "Other": 80
  } as Record<string, number>,
  vehicleSurcharges: { "Motorbike": 0, "Car / Bakkie": 80, "Van / Truck": 250 } as Record<string, number>,
  speedOptions: {
    "Standard": { type: "multiplier", value: 1 },
    "Same-Day Express": { type: "multiplier", value: 1.5 },
    "Economy (2-3 days)": { type: "multiplier", value: 0.9 }
  } as Record<string, { type: string; value: number }>,
  extraStopFee: 60,
  internationalHandlingFee: 250,
  vatPercent: 0
};

function round2(n: number) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

export function calculateQuote(input: {
  distanceKm?: number; serviceType?: string; parcelType?: string; vehicle?: string; speed?: string; extraStops?: number;
}, config = pricingConfig) {
  const distanceKm = Number(input.distanceKm || 0);
  const serviceType = input.serviceType || "Local Delivery";
  const parcelType = input.parcelType || "Small parcel";
  const vehicle = input.vehicle || "Motorbike";
  const speed = input.speed || "Standard";
  const extraStops = Math.max(0, Number(input.extraStops || 0));

  const svc = config.serviceRates[serviceType] || { perKm: config.perKmRate, baseFee: config.baseFee, minCharge: config.minimumCharge, flat: false };
  const baseFee = Number(svc.baseFee ?? config.baseFee);
  const perKm = Number(svc.perKm ?? config.perKmRate);
  const minCharge = Number(svc.minCharge ?? config.minimumCharge);
  const isFlat = Boolean(svc.flat);

  const billableKm = Math.max(0, distanceKm - (config.includedKm || 0));
  const distanceFee = isFlat ? 0 : round2(billableKm * perKm);
  const parcelSurcharge = Number(config.parcelSurcharges[parcelType] ?? 0);
  const vehicleSurcharge = Number(config.vehicleSurcharges[vehicle] ?? 0);
  const stopsFee = round2(extraStops * (config.extraStopFee || 0));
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
    breakdown: { baseFee: round2(baseFee), distanceFee: round2(distanceFee), parcelSurcharge: round2(parcelSurcharge), vehicleSurcharge: round2(vehicleSurcharge), extraStopsFee: round2(stopsFee), internationalHandlingFee: round2(internationalFee), speedAdjustment: speed, subtotal: round2(subtotal), vat: round2(vat), vatPercent: Number(config.vatPercent || 0) },
    total: round2(total),
    minimumCharge: round2(minCharge),
    pricingMode: "hybrid",
    isFlat
  };
}
