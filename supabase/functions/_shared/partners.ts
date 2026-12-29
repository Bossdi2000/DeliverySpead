import { activeCurrencySymbol } from "./currency.ts";

export const PARTNER_TYPES = ["driver", "vehicle_owner", "courier_company"] as const;
export const PARTNER_STATUSES = ["pending", "approved", "suspended", "rejected"] as const;
export const QUOTE_STATUS_RANK: Record<string, number> = {
  quoted: 0, paid: 1, confirmed: 1, accepted: 1, collected: 2, in_transit: 3, delivered: 4, cancelled: 5
};

export function round2(n: number) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

export function estimatePartnerPayout(
  partner: { base_rate?: number | string | null; per_km_rate?: number | string | null; min_payout?: number | string | null },
  distanceKm: number | string | null,
  override?: number | string | null
): number {
  if (override !== undefined && override !== null && override !== "" && Number.isFinite(Number(override))) {
    return round2(Math.max(0, Number(override)));
  }
  const base = Number(partner.base_rate ?? 40);
  const perKm = Number(partner.per_km_rate ?? 7);
  const minPay = Number(partner.min_payout ?? 80);
  const km = Math.max(0, Number(distanceKm || 0));
  return round2(Math.max(minPay, base + perKm * km));
}

export function generatePartnerCode(): string {
  return "DSP" + String(Math.floor(100000 + Math.random() * 900000));
}

export function generatePin(): string {
  return String(Math.floor(1000 + Math.random() * 9000));
}

export function partnerPublicProfile(p: Record<string, unknown>) {
  return {
    partner_code: p.partner_code,
    contact_name: p.contact_name,
    company_name: p.company_name || null,
    phone: p.phone,
    email: p.email || null,
    partner_type: p.partner_type,
    vehicle_type: p.vehicle_type || null,
    vehicle_reg: p.vehicle_reg || null,
    service_areas: p.service_areas || null,
    status: p.status,
    created_at: p.created_at
  };
}

export function makeWhatsAppLink(phone: string, text: string): string {
  const digits = String(phone || "").replace(/\D/g, "").replace(/^0/, "27");
  const wa = digits.startsWith("27") ? digits : digits;
  return `https://wa.me/${wa}?text=${encodeURIComponent(text)}`;
}

export function buildPartnerOfferText(opts: {
  ref: string;
  partnerName: string;
  pickup: string;
  dropoff: string;
  payout: number;
  portalUrl: string;
  partnerCode: string;
  note?: string;
}) {
  return [
    `DeliverySPEED Courier Job Offer (${opts.ref})`,
    `Hi ${opts.partnerName},`,
    `Pickup: ${opts.pickup}`,
    `Drop-off: ${opts.dropoff}`,
    `Your payout: ${activeCurrencySymbol()}${Number(opts.payout || 0).toFixed(2)}`,
    opts.note ? `Notes: ${opts.note}` : "",
    `Partner Code: ${opts.partnerCode}`,
    `Open Partner Portal to accept & update tracking: ${opts.portalUrl}`
  ].filter(Boolean).join("\n");
}

export async function pushTrackingToQuote(
  sb: ReturnType<typeof import("./supabase.ts").adminClient>,
  quoteRef: string,
  patch: {
    status?: string | null;
    location?: string | null;
    lat?: number | string | null;
    lng?: number | string | null;
    note?: string | null;
    driverName?: string | null;
    driverPhone?: string | null;
    externalRef?: string | null;
    dispatchProvider?: string | null;
    partnerId?: number | null;
    partnerPayout?: number | null;
    forwardOnly?: boolean;
  }
) {
  const { data: quote } = await sb.from("quotes").select("ref,status").eq("ref", quoteRef).maybeSingle();
  if (!quote) return null;
  const now = new Date().toISOString();
  const update: Record<string, unknown> = { updated_at: now };

  if (patch.status) {
    const next = patch.status === "accepted" ? "confirmed" : patch.status;
    const curRank = QUOTE_STATUS_RANK[String(quote.status)] ?? 0;
    const nextRank = QUOTE_STATUS_RANK[next] ?? curRank;
    if (!patch.forwardOnly || nextRank >= curRank) update.status = next;
  }
  if (patch.location !== undefined && patch.location !== null && String(patch.location).trim()) update.current_location = String(patch.location);
  const lat = patch.lat === "" || patch.lat === null || patch.lat === undefined ? undefined : Number(patch.lat);
  const lng = patch.lng === "" || patch.lng === null || patch.lng === undefined ? undefined : Number(patch.lng);
  if (lat !== undefined && Number.isFinite(lat) && lng !== undefined && Number.isFinite(lng)) {
    update.current_lat = lat;
    update.current_lng = lng;
    update.location_updated_at = now;
  }
  if (patch.note !== undefined && patch.note !== null) update.tracking_note = String(patch.note);
  if (patch.driverName !== undefined && patch.driverName !== null) update.driver_name = patch.driverName || null;
  if (patch.driverPhone !== undefined && patch.driverPhone !== null) update.driver_phone = patch.driverPhone || null;
  if (patch.externalRef !== undefined && patch.externalRef !== null) update.external_order_ref = patch.externalRef || null;
  if (patch.dispatchProvider) update.dispatch_provider = patch.dispatchProvider;
  if (patch.partnerId !== undefined) update.assigned_partner_id = patch.partnerId;
  if (patch.partnerPayout !== undefined && patch.partnerPayout !== null) update.partner_payout = patch.partnerPayout;

  const { data } = await sb.from("quotes").update(update).eq("ref", quoteRef).select("ref,status,current_location,current_lat,current_lng").maybeSingle();
  return data;
}

export function mapExternalStatus(raw: unknown): string | null {
  const s = String(raw || "").toLowerCase().trim();
  if (!s) return null;
  if (/cancel/.test(s)) return "cancelled";
  if (/(\bdelivered\b|delivery complete|delivered to|completed|pod captured|finalised|finalized|signed for)/.test(s)) return "delivered";
  if (/(in[-_\s]?transit|on[-_\s]?the[-_\s]?way|out[-_\s]?for[-_\s]?delivery|en[-_\s]?route|dispatched|onboard|in_progress|in-progress|on route|pending[-_\s]?dropoff|pending drop[-_\s]?off)/.test(s)) return "in_transit";
  if (/(collected|picked[-_\s]?up|pickup complete|parcel collected|handed over)/.test(s)) return "collected";
  if (/(confirmed|assigned|accepted|allocated|booked|ready for collection|pending[-_\s]?collection|pending[-_\s]?pickup|awaiting collection|awaiting-collection|scheduled|new)/.test(s)) return "confirmed";
  return null;
}
