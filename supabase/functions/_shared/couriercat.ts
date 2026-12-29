import { geocodeLookup } from "./geocode.ts";

export const PROVIDER_CATALOG: Record<string, {
  name: string;
  approachOrder: number;
  approachGroup: string;
  docsUrl: string;
  portalUrl: string;
  onboardingUrl: string;
  outreach: string;
  envVars: string[];
  requirements: string[];
  commercialQuestions: string[];
}> = {
  droppa: {
    name: "Droppa",
    approachOrder: 1,
    approachGroup: "Approach first (with Bob Go)",
    docsUrl: "https://admin.droppa.co.za/droppa/developers-portal",
    portalUrl: "https://business.droppa.co.za/",
    onboardingUrl: "https://admin.droppa.co.za/droppa/developers-portal",
    outreach: "Register a business account at business.droppa.co.za, then contact info@droppa.co.za / 0128802159 / itsupport@droppa.co.za to activate API access and request test + production API key & serviceID.",
    envVars: ["DROPPA_API_KEY", "DROPPA_SERVICE_ID"],
    requirements: [
      "Business account created & activated by Droppa",
      "API key + serviceID issued for sandbox/test and production",
      "Supabase secrets DROPPA_API_KEY and DROPPA_SERVICE_ID set",
      "Commercial rates & wallet/billing terms agreed"
    ],
    commercialQuestions: [
      "Does Droppa permit 3PL / branded resale (customer books & pays DeliverySPEED, Droppa fulfils)?",
      "What wholesale/partner rates apply vs standard business rates, and can we set our own customer price?",
      "Which vehicle/service types cover our routes (Dash, Express Courier ON2, Budget Courier DBC)?",
      "How are payouts/billing handled (prepaid wallet, monthly invoice, credit limit)?",
      "Webhook URL registration & tracking status codes available for live parcel tracking?"
    ]
  },
  bobgo: {
    name: "Bob Go",
    approachOrder: 2,
    approachGroup: "Approach first (with Droppa)",
    docsUrl: "https://developer.bobgo.co.za/",
    portalUrl: "https://sandbox.bobgo.co.za/",
    onboardingUrl: "https://sandbox.bobgo.co.za/settings?tab=api-keys",
    outreach: "Create a free sandbox account at sandbox.bobgo.co.za (pre-loaded test credit) and create an API key under Settings -> API keys to test immediately. Discuss 3PL/resale & white-label terms with Bob Go sales for a live account.",
    envVars: ["BOBGO_API_TOKEN"],
    requirements: [
      "Bob Go business account (sandbox first, live after commercial agreement)",
      "API key created under Settings -> API keys",
      "Supabase secret BOBGO_API_TOKEN set (and BOBGO_MODE=live for production)",
      "Courier accounts / Bob Go wallet funded for shipment bookings"
    ],
    commercialQuestions: [
      "Is white-label / 3PL resale permitted on our plan (our customer sees DeliverySPEED, not sub-courier checkout)?",
      "Which sub-couriers & service levels can we resell and in which areas?",
      "Markup model: can DeliverySPEED charge customers its own price while Bob Go bills our account wholesale?",
      "Wallet funding, invoicing, insurance/declared value liability and claims handling",
      "Webhook events for tracking_reference so customer tracking updates automatically"
    ]
  },
  picup: {
    name: "Picup",
    approachOrder: 3,
    approachGroup: "Approach after Droppa & Bob Go",
    docsUrl: "https://integrate.picup.co.za/",
    portalUrl: "https://picup.co.za/solutions/enterprise",
    onboardingUrl: "https://picup.co.za/solutions/enterprise",
    outreach: "Contact info@picup.co.za or submit the Picup Enterprise demo form requesting Business API integration (Quote One-to-Many + Create One-to-Many). Picup provides your business API key and production integration URL.",
    envVars: ["PICUP_API_KEY"],
    requirements: [
      "Picup business account & integration approved",
      "API key issued (sent as api-key header)",
      "Production integration base URL confirmed by Picup (set PICUP_BASE_URL or provider Base URL override)",
      "Optional PICUP_BUSINESS_ID / account_ref for Business Details lookup"
    ],
    commercialQuestions: [
      "Does Picup allow resale under DeliverySPEED branding and customer support ownership?",
      "Commercial pricing model: per-delivery wholesale cost vs our customer pricing, credit terms & minimum volumes",
      "Coverage for our target zones & vehicle types (vehicle-motorcycle, vehicle-car, etc.)",
      "Tracking webhook payload schema and order statuses for customer tracking sync"
    ]
  },
  wumdrop: {
    name: "WumDrop",
    approachOrder: 4,
    approachGroup: "Business + driver network partnership",
    docsUrl: "https://za.wumdrop.com/developers",
    portalUrl: "https://za.wumdrop.com/partner-apply",
    onboardingUrl: "https://za.wumdrop.com/partner-apply",
    outreach: "Email dev@wumdrop.com to request a WumDrop Public API account, then generate an API key under Public API Keys at https://integrations-za.wumdrop.com/ . For driver/vehicle partnerships apply at za.wumdrop.com/partner-apply.",
    envVars: ["WUMDROP_API_KEY"],
    requirements: [
      "WumDrop business merchant account & API key issued (or partnership onboarding for vehicle/driver partners)",
      "Supabase secret WUMDROP_API_KEY set (sent as ApiKey header, or WUMDROP_BEARER_TOKEN for JWT)",
      "Customer code / customerIdentifier confirmed (set WUMDROP_CUSTOMER_CODE or provider account_ref)"
    ],
    commercialQuestions: [
      "Business API delivery pricing and resale permission for DeliverySPEED-branded bookings",
      "Coverage (CT, JHB, PTA, Durban, Nelspruit, etc.), SLA types and parcel size rules",
      "Partner / driver-partner onboarding for our own network: payout structure, onboarding fees, operating cities",
      "Status codes mapping from WumDrop deliveries to our tracking steps"
    ]
  }
};

const PROVINCES: Array<[string, string, string[]]> = [
  ["GAUTENG", "Gauteng", ["gauteng", "gp"]],
  ["WESTERN_CAPE", "Western Cape", ["western cape", "wc"]],
  ["KWAZULU_NATAL", "KwaZulu-Natal", ["kwazulu-natal", "kwa-zulu-natal", "kwa zulu natal", "kz_n", "kzn", "kwazulu natal"]],
  ["EASTERN_CAPE", "Eastern Cape", ["eastern cape", "ec"]],
  ["FREE_STATE", "Free State", ["free state", "fs"]],
  ["MPUMALANGA", "Mpumalanga", ["mpumalanga", "mp"]],
  ["LIMPOPO", "Limpopo", ["limpopo", "lp"]],
  ["NORTH_WEST", "North West", ["north west", "north-west", "nw"]],
  ["NORTHERN_CAPE", "Northern Cape", ["northern cape", "nc"]]
];

const CITY_POSTAL: Array<[RegExp, string]> = [
  [/sandton/i, "2196"], [/benoni/i, "1501"], [/midrand/i, "1685"], [/centurion/i, "0157"],
  [/pretoria|tshwane/i, "0002"], [/johannesburg/i, "2001"], [/cape town/i, "8001"], [/durban/i, "4001"],
  [/port elizabeth|gqeberha/i, "6001"], [/bloemfontein/i, "9300"], [/nelspruit|mbombela/i, "1200"], [/polokwane/i, "0699"]
];

export type ParsedAddress = {
  full: string;
  city: string;
  suburb: string;
  provinceName: string;
  provinceEnum: string;
  postalCode: string;
  street: string;
  lat: number | null;
  lng: number | null;
};

export async function parseAddress(address: string): Promise<ParsedAddress> {
  const full = String(address || "").trim();
  const parts = full.split(",").map(s => s.trim()).filter(Boolean);
  const lower = full.toLowerCase();
  let provinceEnum = "GAUTENG";
  let provinceName = "Gauteng";
  for (const [en, name, aliases] of PROVINCES) {
    if (aliases.some(a => new RegExp(`\\b${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(lower))) {
      provinceEnum = en;
      provinceName = name;
      break;
    }
  }
  const postalHit = full.match(/\b(\d{4})\b/);
  let postalCode = postalHit ? postalHit[1] : "";
  if (!postalCode) {
    for (const [re, code] of CITY_POSTAL) if (re.test(full)) { postalCode = code; break; }
  }
  if (!postalCode) postalCode = provinceEnum === "WESTERN_CAPE" ? "8001" : provinceEnum === "KWAZULU_NATAL" ? "4001" : "2000";

  const cityCandidates = parts.filter(p => !/^\d+$/.test(p) && !/south africa/i.test(p) && !PROVINCES.some(([, n, als]) => n.toLowerCase() === p.toLowerCase() || als.includes(p.toLowerCase())));
  const city = cityCandidates.length > 1 ? cityCandidates[Math.min(1, cityCandidates.length - 1)] : (cityCandidates[0] || full);
  const suburb = cityCandidates[0] || city;
  const street = parts[0] || full;

  let lat: number | null = null;
  let lng: number | null = null;
  try {
    const geo = await geocodeLookup(full);
    if (geo) { lat = geo.lat; lng = geo.lng; }
  } catch (_) {}

  return { full, city, suburb, provinceName, provinceEnum, postalCode, street, lat, lng };
}

function splitName(fullName: string | null | undefined, fallback = "Customer") {
  const clean = String(fullName || "").trim() || fallback;
  const idx = clean.indexOf(" ");
  return idx > 0 ? { firstName: clean.slice(0, idx), lastName: clean.slice(idx + 1) } : { firstName: clean, lastName: "-" };
}

function parcelDims(parcelType: string | null | undefined) {
  const p = String(parcelType || "").toLowerCase();
  if (p.includes("document")) return { length: 30, width: 22, height: 3, weight: 0.5, size: "parcel-small" };
  if (p.includes("large")) return { length: 60, width: 40, height: 40, weight: 15, size: "parcel-large" };
  if (p.includes("cargo") || p.includes("commercial")) return { length: 100, width: 70, height: 70, weight: 40, size: "parcel-xlarge" };
  if (p.includes("box")) return { length: 40, width: 30, height: 30, weight: 5, size: "parcel-medium" };
  return { length: 30, width: 20, height: 20, weight: 2, size: "parcel-small" };
}

function vehicleIdFromType(vehicle: string | null | undefined) {
  const v = String(vehicle || "").toLowerCase();
  if (v.includes("motor") || v.includes("bike")) return "vehicle-motorcycle";
  return "vehicle-car";
}

function safePhone(phone: string | null | undefined, fallback = "0820000000") {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.length >= 9 ? digits.slice(-10) : fallback;
}

function emailOr(phone: string | null | undefined, email: string | null | undefined) {
  const e = String(email || "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : "orders@deliveryspeed.co.za";
}

function picupBase(row: Record<string, unknown> | null): { base: string; error?: string } {
  const override = String(row?.base_url_override || "").trim() || (Deno.env.get("PICUP_BASE_URL") || "").trim();
  const mode = String(row?.mode || Deno.env.get("PICUP_MODE") || "sandbox").toLowerCase();
  if (override) return { base: override.replace(/\/+$/, "") };
  if (mode === "live") return { base: "", error: "Set Picup production integration URL (Base URL override or PICUP_BASE_URL secret) provided by Picup before live mode." };
  return { base: "https://picupstaging-webapi.azurewebsites.net", error: undefined };
}

function droppaBase(row: Record<string, unknown> | null): string {
  return (String(row?.base_url_override || "").trim() || Deno.env.get("DROPPA_BASE_URL") || "https://api.droppergroup.co.za/droppa/services/v1").replace(/\/+$/, "");
}

function bobgoBase(row: Record<string, unknown> | null): string {
  const override = String(row?.base_url_override || "").trim() || Deno.env.get("BOBGO_BASE_URL") || "";
  if (override) return override.replace(/\/+$/, "") + (override.includes("/v2") ? "" : "/v2");
  const mode = String(row?.mode || Deno.env.get("BOBGO_MODE") || "sandbox").toLowerCase();
  return mode === "live" ? "https://api.bobgo.co.za/v2" : "https://api.sandbox.bobgo.co.za/v2";
}

function wumdropBase(row: Record<string, unknown> | null): string {
  return (String(row?.base_url_override || "").trim() || Deno.env.get("WUMDROP_BASE_URL") || "https://public.wumdrop.com/api/v1").replace(/\/+$/, "");
}

export function missingSecretsFor(code: string): string[] {
  if (code === "droppa") {
    const out = [];
    if (!Deno.env.get("DROPPA_API_KEY")) out.push("DROPPA_API_KEY");
    if (!Deno.env.get("DROPPA_SERVICE_ID")) out.push("DROPPA_SERVICE_ID");
    return out;
  }
  if (code === "bobgo") return Deno.env.get("BOBGO_API_TOKEN") ? [] : ["BOBGO_API_TOKEN"];
  if (code === "picup") return Deno.env.get("PICUP_API_KEY") ? [] : ["PICUP_API_KEY"];
  if (code === "wumdrop") {
    if (!Deno.env.get("WUMDROP_API_KEY") && !Deno.env.get("WUMDROP_BEARER_TOKEN")) return ["WUMDROP_API_KEY"];
    return [];
  }
  return [];
}

export async function getProvidersOverview(sb: ReturnType<typeof import("./supabase.ts").adminClient>) {
  const { data: rows, error } = await sb.from("partner_providers").select("*");
  if (error) throw error;
  const byCode = new Map((rows || []).map(r => [r.code, r]));
  const list = Object.entries(PROVIDER_CATALOG).map(([code, cat]) => {
    const row = byCode.get(code) || { code, enabled: false, commercial_approved: false, mode: "sandbox", notes: "" };
    const missing = missingSecretsFor(code);
    const keysConfigured = missing.length === 0;
    return {
      ...row,
      catalog: cat,
      missing_secrets: missing,
      keys_configured: keysConfigured,
      can_live_api: Boolean(row.enabled && row.commercial_approved && keysConfigured)
    };
  }).sort((a, b) => Number(a.priority || a.catalog.approachOrder) - Number(b.priority || b.catalog.approachOrder));

  return {
    providers: list,
    paystack: {
      configured: Boolean((Deno.env.get("PAYSTACK_SECRET_KEY") || "").trim()),
      webhook_url: `${Deno.env.get("SUPABASE_URL")}/functions/v1/paystack-webhook`
    }
  };
}

async function callJson(url: string, init: RequestInit) {
  const resp = await fetch(url, { ...init, signal: AbortSignal.timeout(30000) });
  const text = await resp.text();
  let data: Record<string, unknown> | unknown = {};
  try { data = JSON.parse(text); } catch (_) { data = { raw: text.slice(0, 1500) }; }
  return { httpOk: resp.ok, statusCode: resp.status, data };
}

function buildDroppaQuoteBody(p: ParsedAddress, d: ParsedAddress, quote: Record<string, unknown>) {
  const dim = parcelDims(String(quote.parcel_type || ""));
  return {
    mass: dim.weight,
    pickUpProvince: p.provinceEnum,
    dropOffProvince: d.provinceEnum,
    pickUpAddress: p.full,
    dropOffAddress: d.full,
    pickUpPCode: p.postalCode,
    dropOffPCode: d.postalCode,
    parcelDimensions: [{ parcel_length: dim.length, parcel_breadth: dim.width, parcel_height: dim.height, parcel_mass: dim.weight }]
  };
}

function buildDroppaCourierQuoteBody(p: ParsedAddress, d: ParsedAddress, quote: Record<string, unknown>) {
  const dim = parcelDims(String(quote.parcel_type || ""));
  return {
    pickUp_address: { province: p.provinceEnum, suburb: p.suburb, addressLine: p.street, postalCode: p.postalCode, latitude: String(p.lat ?? ""), longitude: String(p.lng ?? "") },
    dropOff_address: { province: d.provinceEnum, suburb: d.suburb, addressLine: d.street, postalCode: d.postalCode, latitude: String(d.lat ?? ""), longitude: String(d.lng ?? "") },
    parcelDimensions: [{ parcel_number: "1", parcel_length: dim.length, parcel_breadth: dim.width, parcel_height: dim.height, parcel_mass: dim.weight }]
  };
}

function buildDroppaCreateBody(p: ParsedAddress, d: ParsedAddress, quote: Record<string, unknown>, row: Record<string, unknown> | null, opts: Record<string, unknown>) {
  const dim = parcelDims(String(quote.parcel_type || ""));
  const pick = splitName(quote.customer_name as string, "Sender");
  const drop = splitName((opts.delivery_contact_name as string) || (quote.customer_name as string) || "Recipient", "Recipient");
  const email = emailOr(null, quote.customer_email as string);
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const pickDate = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  return {
    serviceId: Deno.env.get("DROPPA_SERVICE_ID") || String(row?.account_ref || ""),
    quotes_id: opts.quotes_id || opts.quote_id || undefined,
    pickUp_address: {
      province: p.provinceEnum, suburb: p.suburb, addressLine: p.full, postalCode: p.postalCode,
      latitude: p.lat != null ? String(p.lat) : "", longitude: p.lng != null ? String(p.lng) : "",
      comment: String(quote.notes || "DeliverySPEED pickup"),
      contact: { firstName: pick.firstName, lastName: pick.lastName, phone: safePhone(quote.customer_phone as string), email }
    },
    dropOff_address: {
      province: d.provinceEnum, suburb: d.suburb, addressLine: d.full, postalCode: d.postalCode,
      latitude: d.lat != null ? String(d.lat) : "", longitude: d.lng != null ? String(d.lng) : "",
      comment: String(opts.dropoff_instructions || quote.notes || "DeliverySPEED delivery"),
      contact: { firstName: drop.firstName, lastName: drop.lastName, phone: safePhone((opts.delivery_phone as string) || (quote.customer_phone as string)), email }
    },
    type: String(opts.type || "EXPRESS_COURIER"),
    vehicleType: String(opts.vehicleType || "DROPPA_EXPRESS"),
    transportMode: "ROAD",
    pickUpDate: pickDate,
    parcelDimensions: [{ parcel_number: "1", parcel_length: dim.length, parcel_breadth: dim.width, parcel_height: dim.height, parcel_mass: dim.weight, parcel_description: String(quote.parcel_type || "Parcel") }]
  };
}

function bobgoAddress(a: ParsedAddress, type: string) {
  const out: Record<string, unknown> = {
    type, street_address: a.street, local_area: a.suburb, city: a.city, zone: a.provinceName, country: "ZA", code: a.postalCode
  };
  if (a.lat != null && a.lng != null) { out.lat = a.lat; out.lng = a.lng; }
  return out;
}

function buildBobgoRatesBody(p: ParsedAddress, d: ParsedAddress, quote: Record<string, unknown>) {
  const dim = parcelDims(String(quote.parcel_type || ""));
  return {
    collection_address: bobgoAddress(p, "unknown"),
    delivery_address: bobgoAddress(d, "unknown"),
    parcels: [{ submitted_length_cm: dim.length, submitted_width_cm: dim.width, submitted_height_cm: dim.height, submitted_weight_kg: dim.weight, description: String(quote.parcel_type || "Parcel"), custom_parcel_reference: String(quote.ref) }],
    timeout: 15000
  };
}

function buildBobgoShipmentBody(p: ParsedAddress, d: ParsedAddress, quote: Record<string, unknown>, opts: Record<string, unknown>) {
  const dim = parcelDims(String(quote.parcel_type || ""));
  const pick = splitName(quote.customer_name as string, "Sender");
  const drop = splitName((opts.delivery_contact_name as string) || (quote.customer_name as string) || "Recipient", "Recipient");
  const email = emailOr(null, quote.customer_email as string);
  return {
    provider_slug: String(opts.provider_slug || ""),
    service_level_code: String(opts.service_level_code || ""),
    custom_order_number: String(quote.ref),
    custom_tracking_reference: String(quote.ref),
    collection_address: bobgoAddress(p, "business"),
    delivery_address: bobgoAddress(d, "residential"),
    parcels: [{ submitted_length_cm: dim.length, submitted_width_cm: dim.width, submitted_height_cm: dim.height, submitted_weight_kg: dim.weight, description: String(quote.parcel_type || "Parcel"), custom_parcel_reference: String(quote.ref) }],
    collection_contact_name: pick.firstName,
    collection_contact_surname: pick.lastName === "-" ? "Sender" : pick.lastName,
    collection_contact_mobile_number: safePhone(quote.customer_phone as string),
    collection_contact_email: email,
    delivery_contact_name: drop.firstName,
    delivery_contact_surname: drop.lastName === "-" ? "Recipient" : drop.lastName,
    delivery_contact_mobile_number: safePhone((opts.delivery_phone as string) || (quote.customer_phone as string)),
    delivery_contact_email: email,
    instructions_collection: String(quote.notes || `DeliverySPEED ${quote.ref}`),
    instructions_delivery: String(opts.dropoff_instructions || quote.notes || `DeliverySPEED ${quote.ref}`),
    selected_rate_request_id: opts.selected_rate_request_id || undefined,
    timeout: 15000
  };
}

function picupEndpoint(p: ParsedAddress) {
  return {
    address: {
      unit_no: null, complex: null, street_or_farm_no: null, street_or_farm: p.street, suburb: p.suburb, city: p.city,
      postal_code: p.postalCode, country: "South Africa", latitude: p.lat ?? undefined, longitude: p.lng ?? undefined, formatted_address: p.full
    }
  };
}

function buildPicupQuoteBody(p: ParsedAddress, d: ParsedAddress, quote: Record<string, unknown>, opts: Record<string, unknown>) {
  const dim = parcelDims(String(quote.parcel_type || ""));
  return {
    customer_ref: String(quote.ref),
    vehicle_id: String(opts.vehicle_id || vehicleIdFromType(quote.vehicle as string)),
    is_for_contract_driver: false,
    scheduled_date: String(opts.scheduled_date || ""),
    courier_costing: "COL",
    sender: {
      ...picupEndpoint(p),
      contact: { name: String(quote.customer_name || "Sender"), email: emailOr(null, quote.customer_email as string), cellphone: safePhone(quote.customer_phone as string) },
      special_instructions: String(quote.notes || "")
    },
    receivers: [{
      ...picupEndpoint(d),
      contact: { name: String(quote.customer_name || "Recipient"), email: emailOr(null, quote.customer_email as string), cellphone: safePhone(quote.customer_phone as string) },
      parcels: [{ reference: String(quote.ref), size: dim.size, length: dim.length, width: dim.width, height: dim.height, weight: dim.weight }],
      special_instructions: String(quote.notes || "")
    }]
  };
}

function wumdropHeaders(): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  const apiKey = Deno.env.get("WUMDROP_API_KEY");
  const bearer = Deno.env.get("WUMDROP_BEARER_TOKEN");
  if (apiKey) h["ApiKey"] = apiKey;
  if (bearer) h["Authorization"] = `Bearer ${bearer}`;
  return h;
}

function wumdropCustomerCode(row: Record<string, unknown> | null): string {
  return String(row?.account_ref || "").trim() || (Deno.env.get("WUMDROP_CUSTOMER_CODE") || "").trim() || "za";
}

function wumdropItems(quote: Record<string, unknown>) {
  const dim = parcelDims(String(quote.parcel_type || ""));
  const sizeName = dim.size === "parcel-small" ? "Small" : dim.size === "parcel-medium" ? "Medium" : dim.size === "parcel-large" ? "Large" : "ExtraLarge";
  return [{ parcelSize: sizeName, length: dim.length, width: dim.width, height: dim.height, weight: dim.weight, description: String(quote.parcel_type || "Parcel"), isFragile: false, quantity: 1 }];
}

function buildWumdropCreateBody(p: ParsedAddress, d: ParsedAddress, quote: Record<string, unknown>, opts: Record<string, unknown>) {
  return {
    originAddress: p.full,
    originCoordinates: p.lat != null && p.lng != null ? { lat: p.lat, lon: p.lng } : undefined,
    originContactName: String(quote.customer_name || "Sender"),
    originContactCountry: "ZA",
    originPhoneNumber: safePhone(quote.customer_phone as string),
    originRemarks: String(quote.notes || `DeliverySPEED ${quote.ref}`),
    destinationAddress: d.full,
    destinationCoordinates: d.lat != null && d.lng != null ? { lat: d.lat, lon: d.lng } : undefined,
    destinationContactName: String(opts.delivery_contact_name || quote.customer_name || "Recipient"),
    destinationContactCountry: "ZA",
    destinationPhoneNumber: safePhone((opts.delivery_phone as string) || (quote.customer_phone as string)),
    destinationRemarks: String(opts.dropoff_instructions || quote.notes || ""),
    customerIdentifier: String(quote.ref),
    orderReference: String(quote.ref),
    slaType: Number(opts.slaType || opts.sla_type_id || 2),
    handlingType: Number(opts.handlingType || 1),
    isRoundTrip: false,
    isCollection: false,
    deliveryItems: wumdropItems(quote)
  };
}

function buildWumdropEstimateBody(p: ParsedAddress, d: ParsedAddress, quote: Record<string, unknown>, opts: Record<string, unknown>) {
  return {
    originAddress: p.full,
    originSuburb: p.suburb,
    originCoordinates: p.lat != null && p.lng != null ? { lat: p.lat, lon: p.lng } : undefined,
    destinationAddress: d.full,
    destinationSuburb: d.suburb,
    destinationCoordinates: d.lat != null && d.lng != null ? { lat: d.lat, lon: d.lng } : undefined,
    slaType: Number(opts.slaType || opts.sla_type_id || 2),
    handlingTypeId: Number(opts.handlingType || 1),
    deliveryItems: wumdropItems(quote)
  };
}

export function buildManualPackage(code: string, quote: Record<string, unknown>, opts: Record<string, unknown> = {}) {
  const cat = PROVIDER_CATALOG[code];
  const base = {
    deliveryspeed_ref: quote.ref,
    pickup: { address: quote.pickup_address, contact: quote.customer_name || "Sender", phone: quote.customer_phone || "", instructions: quote.notes || "" },
    dropoff: { address: quote.dropoff_address, contact: quote.customer_name || "Recipient", phone: quote.customer_phone || "" },
    parcel: { type: quote.parcel_type, service: quote.service_type, vehicle_requested: quote.vehicle, speed: quote.speed, distance_km: quote.distance_km },
    reference_note: `Quote/Order ref: ${quote.ref} (mark as third-party/3PL order — DeliverySPEED handles customer billing)`
  };
  return {
    provider: cat?.name || code,
    portal: cat?.portalUrl || "",
    instructions: `Book manually in ${cat?.name || code} business dashboard (or via WhatsApp/account manager), then paste the waybill / booking reference into "External tracking ref / waybill" to update customer tracking.`,
    fields: base,
    extra_options: opts
  };
}

export async function providerQuote(code: string, row: Record<string, unknown> | null, quote: Record<string, unknown>, opts: Record<string, unknown> = {}) {
  if (!PROVIDER_CATALOG[code]) return { ok: false, error: "Unknown provider " + code };
  const missing = missingSecretsFor(code);
  if (missing.length) return { ok: false, code: "MISSING_SECRETS", error: `Missing Supabase secrets: ${missing.join(", ")}` };

  try {
    if (code === "droppa") {
      const [p, d] = await Promise.all([parseAddress(String(quote.pickup_address)), parseAddress(String(quote.dropoff_address))]);
      const headers = { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("DROPPA_API_KEY")}:${Deno.env.get("DROPPA_SERVICE_ID")}` };
      const body = opts.quote_kind === "sameday" ? buildDroppaQuoteBody(p, d, quote) : buildDroppaCourierQuoteBody(p, d, quote);
      const endpoint = opts.quote_kind === "sameday" ? "/sameday/quotes" : "/quotes";
      const r = await callJson(`${droppaBase(row)}${endpoint}`, { method: "POST", headers, body: JSON.stringify(body) });
      if (!r.httpOk) return { ok: false, status: r.statusCode, error: `Droppa HTTP ${r.statusCode}`, detail: r.data };
      const quotes = Array.isArray((r.data as Record<string, unknown>)?.quotes) ? (r.data as Record<string, unknown>).quotes as Array<Record<string, unknown>> : [];
      const first = quotes[0] || {};
      return { ok: true, provider: "droppa", cost: first.price != null ? Number(first.price) : null, quote_id: first.id || (r.data as Record<string, unknown>).quotes_id || (r.data as Record<string, unknown>).id || null, summary: `${quotes.length} quote option(s) returned`, raw: r.data };
    }

    if (code === "bobgo") {
      const [p, d] = await Promise.all([parseAddress(String(quote.pickup_address)), parseAddress(String(quote.dropoff_address))]);
      const headers = { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("BOBGO_API_TOKEN")}` };
      const r = await callJson(`${bobgoBase(row)}/rates`, { method: "POST", headers, body: JSON.stringify(buildBobgoRatesBody(p, d, quote)) });
      if (!r.httpOk) return { ok: false, status: r.statusCode, error: `Bob Go HTTP ${r.statusCode}`, detail: r.data };
      const rates = Array.isArray((r.data as Record<string, unknown>)?.rates) ? (r.data as Record<string, unknown>).rates as Array<Record<string, unknown>> : (Array.isArray(r.data) ? r.data as Array<Record<string, unknown>> : []);
      const usable = rates.filter(x => x.status === "success" || x.rate_amount != null);
      return {
        ok: true, provider: "bobgo", rate_request_id: (r.data as Record<string, unknown>).id || null,
        cost: usable[0]?.rate_amount != null ? Number(usable[0].rate_amount) : null,
        rates: usable.map(x => ({ id: x.id, provider_slug: x.provider_slug, service_level_code: x.service_level_code, name: x.name || x.service_level_name || x.courier_name || x.provider_slug, rate_amount: x.rate_amount, service_level: x.service_level_code, eta: x.estimated_days || x.delivery_eta || null })),
        raw: r.data
      };
    }

    if (code === "picup") {
      const { base, error } = picupBase(row);
      if (!base) return { ok: false, error };
      const [p, d] = await Promise.all([parseAddress(String(quote.pickup_address)), parseAddress(String(quote.dropoff_address))]);
      const headers = { "Content-Type": "application/json", "api-key": Deno.env.get("PICUP_API_KEY") || "" };
      const r = await callJson(`${base}/v1/integration/quote/one-to-many`, { method: "POST", headers, body: JSON.stringify(buildPicupQuoteBody(p, d, quote, opts)) });
      if (!r.httpOk) return { ok: false, status: r.statusCode, error: `Picup HTTP ${r.statusCode}`, detail: r.data };
      const rd = r.data as Record<string, unknown>;
      const cost = rd.price ?? rd.total ?? rd.cost ?? rd.amount ?? (Array.isArray(rd.quotes) ? (rd.quotes[0] as Record<string, unknown>)?.price : null);
      return { ok: true, provider: "picup", cost: cost != null ? Number(cost) : null, summary: "Picup quote returned", raw: r.data };
    }

    if (code === "wumdrop") {
      const [p, d] = await Promise.all([parseAddress(String(quote.pickup_address)), parseAddress(String(quote.dropoff_address))]);
      const codeParam = wumdropCustomerCode(row);
      const body = buildWumdropEstimateBody(p, d, quote, opts);
      const r = await callJson(`${wumdropBase(row)}/Deliveries/${encodeURIComponent(codeParam)}/estimate`, { method: "POST", headers: wumdropHeaders(), body: JSON.stringify(body) });
      if (!r.httpOk) return { ok: false, status: r.statusCode, error: `WumDrop HTTP ${r.statusCode}`, detail: r.data };
      const rd = r.data as Record<string, unknown>;
      const quotes = Array.isArray(rd.quotes) ? rd.quotes as Array<Record<string, unknown>> : [];
      const inclVat = (q: Record<string, unknown>) => Number(q.priceExcl || 0) * (1 + Number(q.vatRate ?? 0.15));
      const selected = quotes.find(q => Number(q.slaTypeId) === Number(body.slaType)) || quotes[0];
      return {
        ok: true, provider: "wumdrop",
        cost: selected ? Number(inclVat(selected).toFixed(2)) : null,
        rates: quotes.map(q => ({ sla_type_id: q.slaTypeId, name: Number(q.slaTypeId) === 1 ? "Priority" : Number(q.slaTypeId) === 2 ? "Standard" : `SLA ${q.slaTypeId}`, rate_amount: Number(inclVat(q).toFixed(2)), eta: null })),
        summary: `${quotes.length} SLA estimate(s) returned`, raw: r.data
      };
    }
  } catch (err) {
    return { ok: false, error: `${PROVIDER_CATALOG[code].name} quote failed: ${String((err as Error).message || err)}` };
  }
  return { ok: false, error: "Unsupported provider" };
}

export async function providerBook(code: string, row: Record<string, unknown> | null, quote: Record<string, unknown>, opts: Record<string, unknown> = {}) {
  if (!PROVIDER_CATALOG[code]) return { ok: false, error: "Unknown provider " + code };
  const missing = missingSecretsFor(code);
  if (missing.length) return { ok: false, code: "MISSING_SECRETS", error: `Missing Supabase secrets: ${missing.join(", ")}` };

  try {
    if (code === "droppa") {
      const [p, d] = await Promise.all([parseAddress(String(quote.pickup_address)), parseAddress(String(quote.dropoff_address))]);
      const headers = { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("DROPPA_API_KEY")}:${Deno.env.get("DROPPA_SERVICE_ID")}` };
      const body = buildDroppaCreateBody(p, d, quote, row, opts);
      if (!body.quotes_id) delete (body as Record<string, unknown>).quotes_id;
      const r = await callJson(`${droppaBase(row)}/create/book`, { method: "POST", headers, body: JSON.stringify(body) });
      if (!r.httpOk) return { ok: false, status: r.statusCode, error: `Droppa booking failed (HTTP ${r.statusCode})`, detail: r.data };
      const rd = r.data as Record<string, unknown>;
      const track = String(rd.trackNo || rd.track_no || rd.trackingNumber || rd.waybill || rd.orderNo || rd.reference || rd.id || "").trim();
      return { ok: true, externalId: track || String(rd.oid || ""), cost: rd.price != null ? Number(rd.price) : null, raw: r.data };
    }

    if (code === "bobgo") {
      if (!opts.provider_slug || !opts.service_level_code) {
        return { ok: false, code: "RATE_REQUIRED", error: "Bob Go booking needs provider_slug and service_level_code from a rate quote. Click 'Get provider quote' first and select a rate." };
      }
      const [p, d] = await Promise.all([parseAddress(String(quote.pickup_address)), parseAddress(String(quote.dropoff_address))]);
      const headers = { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("BOBGO_API_TOKEN")}` };
      const r = await callJson(`${bobgoBase(row)}/shipments`, { method: "POST", headers, body: JSON.stringify(buildBobgoShipmentBody(p, d, quote, opts)) });
      if (!r.httpOk) return { ok: false, status: r.statusCode, error: `Bob Go booking failed (HTTP ${r.statusCode})`, detail: r.data };
      const rd = r.data as Record<string, unknown>;
      return {
        ok: true,
        externalId: String(rd.tracking_reference || rd.id || ""),
        shipmentId: rd.id || null,
        waybill: rd.provider_tracking_reference || null,
        cost: rd.charged_amount != null ? Number(rd.charged_amount) : null,
        raw: r.data
      };
    }

    if (code === "picup") {
      const { base, error } = picupBase(row);
      if (!base) return { ok: false, error };
      const [p, d] = await Promise.all([parseAddress(String(quote.pickup_address)), parseAddress(String(quote.dropoff_address))]);
      const headers = { "Content-Type": "application/json", "api-key": Deno.env.get("PICUP_API_KEY") || "" };
      const body = buildPicupQuoteBody(p, d, quote, opts);
      const r = await callJson(`${base}/v1/integration/create/one-to-many`, { method: "POST", headers, body: JSON.stringify(body) });
      if (!r.httpOk) return { ok: false, status: r.statusCode, error: `Picup create failed (HTTP ${r.statusCode})`, detail: r.data };
      const rd = r.data as Record<string, unknown>;
      const firstOrder = Array.isArray(rd.orders) ? (rd.orders[0] as Record<string, unknown>) : rd;
      const waybill = String((firstOrder?.waybill_number || firstOrder?.waybill || rd.waybill_number || "") || "");
      const orderId = String((firstOrder?.order_id || firstOrder?.id || rd.order_id || rd.id || "") || "");
      return { ok: true, externalId: waybill || orderId || String(quote.ref), orderId, waybill: waybill || null, raw: r.data };
    }

    if (code === "wumdrop") {
      const [p, d] = await Promise.all([parseAddress(String(quote.pickup_address)), parseAddress(String(quote.dropoff_address))]);
      const codeParam = wumdropCustomerCode(row);
      const body = buildWumdropCreateBody(p, d, quote, opts);
      const r = await callJson(`${wumdropBase(row)}/Deliveries/${encodeURIComponent(codeParam)}`, { method: "POST", headers: wumdropHeaders(), body: JSON.stringify(body) });
      if (!r.httpOk) return { ok: false, status: r.statusCode, error: `WumDrop booking failed (HTTP ${r.statusCode})`, detail: r.data };
      const rd = r.data as Record<string, unknown>;
      const id = rd.deliveryId || rd.id || null;
      const waybill = String(rd.waybill || rd.waybillNumber || "");
      const cost = rd.priceExcl != null ? Number((Number(rd.priceExcl) * (1 + Number(rd.vatRate ?? 0.15))).toFixed(2)) : null;
      return { ok: true, externalId: id != null ? String(id) : (waybill || String(quote.ref)), waybill: waybill || null, id, cost, trackingUrl: rd.trackingUrl || null, raw: r.data };
    }
  } catch (err) {
    return { ok: false, error: `${PROVIDER_CATALOG[code].name} booking failed: ${String((err as Error).message || err)}` };
  }
  return { ok: false, error: "Unsupported provider" };
}

export async function providerTestConnection(code: string, row: Record<string, unknown> | null) {
  const missing = missingSecretsFor(code);
  if (missing.length) return { ok: false, code: "MISSING_SECRETS", error: `Missing secrets: ${missing.join(", ")}` };
  try {
    if (code === "bobgo") {
      const r = await callJson(`${bobgoBase(row)}/shipments?offset=0&limit=1`, { headers: { Authorization: `Bearer ${Deno.env.get("BOBGO_API_TOKEN")}` } });
      return r.httpOk
        ? { ok: true, message: `Connected to Bob Go (${String(row?.mode || "sandbox")} mode) — token accepted.`, status: r.statusCode }
        : { ok: false, status: r.statusCode, error: `Bob Go rejected request (HTTP ${r.statusCode})`, detail: r.data };
    }
    if (code === "droppa") {
      const r = await callJson(`${droppaBase(row)}/validate/address`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("DROPPA_API_KEY")}:${Deno.env.get("DROPPA_SERVICE_ID")}` },
        body: JSON.stringify({ code: "2196" })
      });
      return r.httpOk
        ? { ok: true, message: "Droppa API accepted credentials (Validate Address OK).", status: r.statusCode }
        : { ok: false, status: r.statusCode, error: `Droppa HTTP ${r.statusCode}`, detail: r.data };
    }
    if (code === "picup") {
      const { base, error } = picupBase(row);
      if (!base) return { ok: false, error };
      const biz = String(row?.account_ref || Deno.env.get("PICUP_BUSINESS_ID") || "").trim();
      if (!biz) return { ok: false, code: "BUSINESS_ID_REQUIRED", error: "Set account_ref / PICUP_BUSINESS_ID (e.g. business-... or business UUID from Picup) to test Business Details." };
      const r = await callJson(`${base}/v1/integration/${encodeURIComponent(biz)}/details`, { headers: { "api-key": Deno.env.get("PICUP_API_KEY") || "", "Content-Type": "application/json" } });
      return r.httpOk
        ? { ok: true, message: "Picup Business Details OK — API key accepted.", status: r.statusCode, detail: r.data }
        : { ok: false, status: r.statusCode, error: `Picup HTTP ${r.statusCode}`, detail: r.data };
    }
    if (code === "wumdrop") {
      const r = await callJson(`${wumdropBase(row)}/SlaTypes`, { headers: wumdropHeaders() });
      return r.httpOk
        ? { ok: true, message: `WumDrop API reachable & authenticated (SlaTypes HTTP ${r.statusCode}).`, status: r.statusCode, detail: r.data }
        : { ok: false, status: r.statusCode, error: `WumDrop HTTP ${r.statusCode} (check ApiKey vs Bearer auth with WumDrop)`, detail: r.data };
    }
  } catch (err) {
    return { ok: false, error: String((err as Error).message || err) };
  }
  return { ok: false, error: "Unknown provider" };
}

export async function providerTrack(code: string, row: Record<string, unknown> | null, quote: Record<string, unknown>, dispatch: Record<string, unknown> | null) {
  const ext = String(dispatch?.external_shipment_id || quote.external_order_ref || "").trim();
  if (code === "bobgo") {
    const r = await callJson(`${bobgoBase(row)}/shipments?offset=0&limit=25`, { headers: { Authorization: `Bearer ${Deno.env.get("BOBGO_API_TOKEN")}` } });
    if (!r.httpOk) return { ok: false, error: `Bob Go HTTP ${r.statusCode}` };
    const list = Array.isArray(r.data) ? r.data as Array<Record<string, unknown>> : ((r.data as Record<string, unknown>)?.shipments || (r.data as Record<string, unknown>)?.data || []) as Array<Record<string, unknown>>;
    const match = list.find(s => String(s.tracking_reference) === ext || String(s.id) === String(dispatch?.external_shipment_id || "") || String((s.meta as Record<string, unknown> | undefined)?.custom_order_number || "") === String(quote.ref));
    if (!match) return { ok: false, error: "Shipment not found in latest Bob Go shipments list" };
    return {
      ok: true, status: match.status, waybill: match.provider_tracking_reference || match.tracking_reference || null,
      rawStatus: match.status, submissionStatus: match.submission_status, cost: match.charged_amount ?? null, raw: match
    };
  }
  if (code === "picup") {
    const { base, error } = picupBase(row);
    if (!base) return { ok: false, error };
    const r = await callJson(`${base}/v1/integration/order-by-business-reference/${encodeURIComponent(String(quote.ref))}`, { headers: { "api-key": Deno.env.get("PICUP_API_KEY") || "", "Content-Type": "application/json" } });
    if (!r.httpOk) return { ok: false, error: `Picup HTTP ${r.statusCode}`, detail: r.data };
    const rd = r.data as Record<string, unknown>;
    const rawStatus = rd.status || rd.order_status || rd.state || rd.delivery_status || "";
    return { ok: true, status: rawStatus, rawStatus, waybill: rd.waybill_number || rd.waybill || ext || null, driver: rd.driver_name || (rd.driver as Record<string, unknown> | undefined)?.name || null, driverPhone: (rd.driver_phone || (rd.driver as Record<string, unknown> | undefined)?.phone || null) as string | null, raw: r.data };
  }
  if (code === "droppa") {
    if (!ext) return { ok: false, error: "Need Droppa trackNo/waybill saved on dispatch first." };
    const r = await callJson(`${droppaBase(row)}/track/booking/${encodeURIComponent(ext)}`, { headers: { Authorization: `Bearer ${Deno.env.get("DROPPA_API_KEY")}:${Deno.env.get("DROPPA_SERVICE_ID")}` } });
    if (!r.httpOk) return { ok: false, error: `Droppa HTTP ${r.statusCode}`, detail: r.data };
    const rd = r.data as Record<string, unknown>;
    const rawStatus = rd.status || rd.bookingStatus || rd.currentStatus || rd.state || "";
    return { ok: true, status: rawStatus, rawStatus, waybill: ext, driver: (rd.driverName || rd.driver as string || null), raw: r.data };
  }
  if (code === "wumdrop") {
    const id = dispatch?.external_shipment_id && /^\d+$/.test(String(dispatch.external_shipment_id)) ? String(dispatch.external_shipment_id) : "";
    const codeParam = wumdropCustomerCode(row);
    const endpoint = id ? `${wumdropBase(row)}/Deliveries/${encodeURIComponent(codeParam)}/${id}` : `${wumdropBase(row)}/Deliveries/${encodeURIComponent(codeParam)}?orderReference=${encodeURIComponent(String(quote.ref))}&pageSize=5`;
    const r = await callJson(endpoint, { headers: wumdropHeaders() });
    if (!r.httpOk) return { ok: false, error: `WumDrop HTTP ${r.statusCode}`, detail: r.data };
    const rd = r.data as Record<string, unknown>;
    const item = Array.isArray(rd.items) ? (rd.items[0] as Record<string, unknown>) : (Array.isArray(rd.data) ? (rd.data[0] as Record<string, unknown>) : rd);
    if (!item || item.deliveryId == null) return { ok: false, error: "WumDrop delivery not found for reference" };
    let rawStatus: string = String(item.logisticStatus || item.status || "");
    if (!rawStatus && item.logisticStatusId != null) {
      try {
        const sr = await callJson(`${wumdropBase(row)}/LogisticStatuses`, { headers: wumdropHeaders() });
        if (sr.httpOk && Array.isArray(sr.data)) {
          const found = (sr.data as Array<Record<string, unknown>>).find(x => Number(x.Key ?? x.key ?? x.id) === Number(item.logisticStatusId));
          if (found) rawStatus = String(found.Value ?? found.value ?? found.name ?? "");
        }
      } catch (_) {}
      if (!rawStatus) rawStatus = `logisticStatusId:${item.logisticStatusId}`;
    }
    const loc = item.lastKnownLocation as { lat?: number; lon?: number; lng?: number } | undefined;
    return {
      ok: true, status: rawStatus, rawStatus,
      waybill: item.waybill || item.orderReference || ext || null,
      trackingUrl: item.trackingUrl || null,
      driver: item.driverName || null,
      driverPhone: item.driverPhoneNumber || null,
      lat: loc?.lat ?? null,
      lng: loc?.lon ?? loc?.lng ?? null,
      cost: item.priceExcl != null ? Number((Number(item.priceExcl) * (1 + Number(item.vatRate ?? 0.15))).toFixed(2)) : null,
      raw: item
    };
  }
  return { ok: false, error: "Tracking sync not supported for " + code };
}
