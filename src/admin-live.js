const $ = (id) => document.getElementById(id);

const SUPABASE_URL = (
  window.DELIVERYSPEED_SUPABASE_URL ||
  import.meta.env.VITE_SUPABASE_URL ||
  "https://mnmnsrzebufydycdbvjj.supabase.co"
).replace(/\/$/, "");
const ANON_KEY =
  window.DELIVERYSPEED_SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1ubW5zcnplYnVmeWR5Y2RidmpqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgxOTQzMDQsImV4cCI6MjExMzc3MDMwNH0.tiWQrxi7mgMA1FBsmXATmvo_Jx7cbAfkf6NpA4-MG0U";
const ADMIN_TOKEN =
  window.DELIVERYSPEED_ADMIN_TOKEN ||
  import.meta.env.VITE_ADMIN_TOKEN ||
  "ds_admin_khs1q2bro0j56eungwclpm9ta43vfi7d";

let quotes = [];
let selectedRef = null;
let currentQuote = null;
let dispatchesCache = [];
const dispatchNotices = new Map();
let map = null;
let pin = null;
let pinSeq = 0;
let activeTab = "orders";
let partnersCache = [];
let providersCache = [];
let paystackInfo = {};
let payoutsData = null;
let allDispatchesCache = null;
let lastRatesResult = null;
let detailLoadSeq = 0;

function authHeaders() {
  return { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}`, "x-admin-token": ADMIN_TOKEN };
}
let CUR = { code: "ZAR", sym: "R" };
function money(n) { return CUR.sym + Number(n || 0).toFixed(2); }
function defaultMapView() { return CUR.code === "NGN" ? { center: [9.082, 8.6753], zoom: 6 } : { center: [-26.2041, 28.0473], zoom: 6 }; }
function syncCurrencyFrom(data) {
  if (!data || typeof data !== "object") return;
  const code = data.currency || (data.pricing && data.pricing.currency) || "";
  const sym = data.currency_symbol || (data.pricing && data.pricing.currencySymbol) || "";
  if (!code && !sym) return;
  const prevCode = CUR.code;
  if (code && /^[A-Za-z]{3}$/.test(String(code))) CUR.code = String(code).toUpperCase();
  if (sym) CUR.sym = String(sym);
  const isNg = CUR.code === "NGN";
  const setPh = (id, v) => { const el = $(id); if (el) el.placeholder = v; };
  setPh("dGeoSearch", isNg ? "Type an address or place (e.g. Lekki Phase 1, Lagos)" : "Type an address or place (e.g. Sandton, Johannesburg)");
  setPh("dLocation", isNg ? "e.g. In transit - Lagos depot" : "e.g. In transit - Johannesburg depot");
  setPh("dLat", isNg ? "e.g. 6.4281" : "e.g. -26.2041");
  setPh("dLng", isNg ? "e.g. 3.4219" : "e.g. 28.0473");
  setPh("dDriverPhone", isNg ? "+234..." : "+27...");
  if (map && !pin && prevCode !== CUR.code) { const dv = defaultMapView(); map.setView(dv.center, dv.zoom); }
  document.querySelectorAll("[data-cur-code]").forEach(el => { el.textContent = CUR.code; });
  document.querySelectorAll("[data-cur-sym]").forEach(el => { el.textContent = CUR.sym; });
  document.querySelectorAll("[data-cur-channels]").forEach(el => {
    el.textContent = CUR.code === "NGN"
      ? "Card (Visa / Mastercard / Verve), Bank Transfer, USSD"
      : "Card (Visa / Mastercard), Instant EFT, Apple Pay, Google Pay, Capitec Pay";
  });
}
function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;" }[c])); }
function fmtDate(s) { if (!s) return "-"; const d = new Date(s); return Number.isNaN(d.getTime()) ? String(s) : d.toLocaleString(); }
function setMsg(el, msg, kind) { if (!el) return; el.textContent = msg; el.className = "status-msg " + (kind || "muted"); }
function setConn(ok, text) {
  const b = $("connBadge");
  if (!b) return;
  b.textContent = text;
  b.className = "pill " + (ok ? "paid" : "unpaid");
}
function rerenderKeepScroll(fn) {
  const y = window.scrollY;
  fn();
  window.scrollTo({ top: y, behavior: "instant" in window ? "instant" : "auto" });
}

async function copyText(text, btn) {
  try {
    await navigator.clipboard.writeText(text);
    if (btn) {
      const old = btn.textContent;
      btn.textContent = "Copied";
      setTimeout(() => { btn.textContent = old; }, 1500);
    }
  } catch (_) {
    prompt("Copy:", text);
  }
}

async function api(path, opts = {}) {
  const sep = path.includes("?") ? "&" : "?";
  let resp;
  try {
    resp = await fetch(SUPABASE_URL + "/functions/v1/admin" + path + sep + "_t=" + Date.now(), {
      ...opts,
      cache: "no-store",
      headers: { "Content-Type": "application/json", ...authHeaders(), ...(opts.headers || {}) }
    });
  } catch (e) {
    const err = new Error("Network: " + e.message);
    err.status = 0;
    throw err;
  }
  const raw = await resp.text();
  let data = {};
  try { data = JSON.parse(raw); } catch (_) {}
  if (!resp.ok || data.ok === false) {
    const msg = data.detail
      ? (data.error || "Request failed") + " — " + (typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail).slice(0, 300))
      : (data.error || `HTTP ${resp.status}: ${raw.slice(0, 180) || "Request failed"}`);
    const err = new Error(msg);
    err.status = resp.status;
    err.data = data;
    throw err;
  }
  syncCurrencyFrom(data);
  return data;
}

async function geoLookup(params) {
  const resp = await fetch(SUPABASE_URL + "/functions/v1/geocode?" + params.toString(), { headers: authHeaders() });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data.ok === false) throw new Error(data.error || "Location lookup failed");
  return data;
}

async function reverseAddress(lat, lng) {
  try {
    const resp = await fetch(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=en`);
    if (resp.ok) {
      const d = await resp.json();
      const address = [d.city || d.locality, d.principalSubdivision, d.countryName].filter(Boolean).join(", ");
      if (address) return address;
    }
  } catch (_) {}
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

function initMap() {
  if (map || typeof L === "undefined") return;
  const dv0 = defaultMapView();
  map = L.map("adminMap", { zoomControl: true }).setView(dv0.center, dv0.zoom);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors", maxZoom: 19
  }).addTo(map);

  map.on("click", async (e) => {
    const lat = e.latlng.lat;
    const lng = e.latlng.lng;
    setPin(lat, lng, "Locating address...");
    $("dLat").value = lat.toFixed(6);
    $("dLng").value = lng.toFixed(6);
    setMsg($("dGeoMsg"), "Finding address for pin...", "muted");
    const seq = ++pinSeq;
    try {
      const address = await reverseAddress(lat, lng);
      if (seq !== pinSeq) return;
      $("dLocation").value = address;
      setPin(lat, lng, address, false);
      setMsg($("dGeoMsg"), "Pin placed. Click Save to update the customer's tracking.", "ok");
    } catch (err) {
      setMsg($("dGeoMsg"), "Pin set. " + err.message, "err");
    }
  });
  setTimeout(() => { try { map.invalidateSize(); } catch (_) {} }, 150);
}

function clearPin() {
  if (pin && map) { map.removeLayer(pin); pin = null; }
}

function setPin(lat, lng, label, fit = true) {
  if (!map || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
  clearPin();
  const icon = L.divIcon({
    className: "ds-pin",
    html: '<div style="width:22px;height:22px;border-radius:50% 50% 50% 0;background:#ff642d;transform:rotate(-45deg);border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35)"></div>',
    iconSize: [22, 22], iconAnchor: [11, 22]
  });
  pin = L.marker([lat, lng], { icon }).addTo(map);
  if (label) pin.bindTooltip(label, { direction: "top", offset: [0, -18] }).openTooltip();
  if (fit) map.setView([lat, lng], Math.max(map.getZoom(), 12));
}

async function findAddressOnMap() {
  const q = $("dGeoSearch").value.trim();
  if (!q) { setMsg($("dGeoMsg"), "Type an address or place first.", "err"); return; }
  setMsg($("dGeoMsg"), "Finding location...", "muted");
  try {
    const data = await geoLookup(new URLSearchParams({ q }));
    const lat = Number(data.lat);
    const lng = Number(data.lng);
    $("dLocation").value = data.address || q;
    $("dLat").value = lat.toFixed(6);
    $("dLng").value = lng.toFixed(6);
    setPin(lat, lng, data.address || q);
    setMsg($("dGeoMsg"), "Location found. Click Save to update customer tracking.", "ok");
  } catch (err) {
    setMsg($("dGeoMsg"), err.message, "err");
  }
}

function statusPill(status) {
  const s = String(status || "quoted");
  return `<span class="pill ${esc(s)}">${esc(s.replace(/_/g, " "))}</span>`;
}
function payPill(status) {
  const s = String(status || "unpaid");
  const cls = s === "paid" || s === "success" ? "paid" : (s === "pending" ? "pending" : "unpaid");
  return `<span class="pill ${cls}">${esc(s)}</span>`;
}
const PARTNER_TYPE_LABEL = { driver: "Driver", vehicle_owner: "Vehicle Owner", courier_company: "Courier Company" };
const EXTERNAL_NAMES = { droppa: "Droppa", bobgo: "Bob Go", picup: "Picup", wumdrop: "WumDrop" };

async function loadStats() {
  const data = await api("/stats");
  const s = data.stats || {};
  $("mTotal").textContent = s.total_quotes ?? 0;
  $("mPaid").textContent = s.paid_count ?? 0;
  $("mUnpaid").textContent = s.unpaid_count ?? 0;
  $("mRevenue").textContent = money(s.revenue_paid || 0);
  $("mActive").textContent = s.active_count ?? 0;
  $("opsBar").innerHTML = `<span><strong>Approved partners:</strong> ${Number(s.partners_approved || 0)}</span>` +
    `<span><strong>Pending partner applications:</strong> ${Number(s.partners_pending || 0)}</span>` +
    `<span><strong>Active partner deliveries:</strong> ${Number(s.active_dispatches_count || 0)}</span>` +
    `<span><strong>Paid orders needing assignment:</strong> ${Number(s.unassigned_paid_count || 0)}</span>`;
  const badge = $("tabPendingBadge");
  if (badge) {
    badge.style.display = Number(s.partners_pending || 0) > 0 ? "inline-block" : "none";
    badge.textContent = String(s.partners_pending || 0);
  }
}

function renderQuotes() {
  const q = $("searchBox").value.trim().toLowerCase();
  const filtered = !q ? quotes : quotes.filter(r => {
    const hay = [r.ref, r.customer_name, r.customer_phone, r.customer_email, r.pickup_address, r.dropoff_address, r.current_location, r.status, r.dispatch_provider, r.external_order_ref].join(" ").toLowerCase();
    return hay.includes(q);
  });
  $("ordersCount").textContent = `${filtered.length} order${filtered.length === 1 ? "" : "s"}`;
  if (!filtered.length) {
    $("quotesBody").innerHTML = '<tr><td colspan="9" class="muted" style="padding:24px 10px;text-align:center">No orders found.</td></tr>';
    return;
  }
  $("quotesBody").innerHTML = filtered.map(r => `
    <tr data-row="${esc(r.ref)}" style="${selectedRef===r.ref?'background:#f7fbff':''}">
      <td><strong>${esc(r.ref)}</strong><div class="muted">${Number(r.distance_km||0).toFixed(1)} km</div>${r.external_order_ref ? `<div class="muted">Waybill: ${esc(r.external_order_ref)}</div>` : ""}</td>
      <td>${esc(fmtDate(r.created_at))}</td>
      <td>${esc(r.customer_name || "-")}<div class="muted">${esc(r.customer_phone || "")}</div></td>
      <td>${esc(r.pickup_address || "-")}<div class="muted">to ${esc(r.dropoff_address || "-")}</div></td>
      <td>${esc(r.service_type || "-")}<div class="muted">${esc(r.parcel_type || "")}${r.dispatch_provider ? " · via " + esc(EXTERNAL_NAMES[r.dispatch_provider] || r.dispatch_provider) : ""}</div></td>
      <td><strong>${money(r.total)}</strong>${r.partner_payout != null ? `<div class="muted">cost ${money(r.partner_payout)}</div>` : ""}</td>
      <td>${payPill(r.payment_status)}</td>
      <td>${statusPill(r.status)}</td>
      <td><button class="btn btn-outline btn-sm" data-ref="${esc(r.ref)}" style="padding:7px 10px">View</button></td>
    </tr>`).join("");
  $("quotesBody").querySelectorAll("[data-ref]").forEach(btn => btn.addEventListener("click", () => loadDetail(btn.dataset.ref)));
}

async function loadQuotes() {
  const status = $("statusFilter").value;
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  const data = await api("/quotes" + (params.toString() ? `?${params}` : ""));
  quotes = data.quotes || [];
  renderQuotes();
}

async function ensureReferenceCaches() {
  const tasks = [];
  if (!partnersCache.length) tasks.push(api("/partners").then(d => { partnersCache = d.partners || []; }).catch(() => {}));
  if (!providersCache.length) tasks.push(loadProviders(false).catch(() => {}));
  await Promise.all(tasks);
}

function estPayoutFor(partner, km, override) {
  if (override !== "" && override !== null && override !== undefined && Number.isFinite(Number(override))) {
    return Math.max(0, Math.round(Number(override) * 100) / 100);
  }
  const p = partner || { base_rate: 40, per_km_rate: 7, min_payout: 80 };
  const raw = Math.max(Number(p.min_payout || 0), Number(p.base_rate || 0) + Number(p.per_km_rate || 0) * Number(km || 0));
  return Math.round(raw * 100) / 100;
}

function renderPartnerSelect(selectedVal) {
  const sel = $("asgPartnerSel");
  const prev = selectedVal !== undefined ? selectedVal : sel.value;
  const approved = partnersCache.filter(p => p.status === "approved");
  sel.innerHTML = `<option value="">Open network — broadcast to all approved partners</option>` + approved.map(p =>
    `<option value="${Number(p.id)}">${esc(p.contact_name)} (${esc(p.partner_code)}${p.vehicle_type ? " · " + esc(p.vehicle_type) : ""})</option>`
  ).join("");
  if (Array.from(sel.options).some(o => o.value === String(prev || ""))) sel.value = String(prev || "");
  updateInternalEstimate();
}

function updateInternalEstimate(forceFill) {
  if (!currentQuote) return;
  const partnerId = $("asgPartnerSel").value;
  const partner = partnersCache.find(p => String(p.id) === String(partnerId));
  const est = estPayoutFor(partner, currentQuote.distance_km, "");
  $("asgEstInfo").textContent = partner
    ? `Partner rates: ${CUR.sym}${Number(partner.base_rate || 0).toFixed(2)} base + ${CUR.sym}${Number(partner.per_km_rate || 0).toFixed(2)}/km (min ${CUR.sym}${Number(partner.min_payout || 0).toFixed(2)}). Estimated payout for ${Number(currentQuote.distance_km || 0).toFixed(1)} km: ${money(est)}.`
    : `Open network jobs are visible to all approved partners in their portal. Standard estimate (base ${CUR.sym}40 + ${CUR.sym}7/km, min ${CUR.sym}80): ${money(est)}.`;
  const payoutInput = $("asgIntPayout");
  if (forceFill || !payoutInput.value) payoutInput.value = est.toFixed(2);
}

function providerRow(code) {
  return providersCache.find(p => p.code === code) || { code, enabled: false, commercial_approved: false, keys_configured: false, can_live_api: false, missing_secrets: [] };
}

function updateExtModeUi() {
  const code = $("asgExtProvider").value;
  const mode = $("asgExtMode").value;
  const p = providerRow(code);
  const pill = $("asgExtApiPill");
  const name = EXTERNAL_NAMES[code] || code;
  const canBookApi = Boolean(p.enabled && p.commercial_approved && p.keys_configured);
  if (mode === "manual") {
    pill.className = "pill proposed";
    pill.textContent = "Manual / coordinated";
    $("asgExtHint").textContent = `Book in ${name}'s business dashboard (or via WhatsApp/account manager), paste the waybill below (or leave blank and add it later under Dispatch history). Clicking Assign saves the job, updates the customer's order, and prepares a booking pack.`;
    $("assignExtBtn").textContent = "Create manual courier dispatch";
  } else if (canBookApi) {
    pill.className = "pill paid";
    pill.textContent = `Live API ready (${p.mode || "sandbox"} mode)`;
    $("asgExtHint").textContent = `${name} API booking is unlocked: enabled + commercial_approved + API secrets are all set (provider environment: ${p.mode || "sandbox"}). If booking fails, our server returns a ready-to-use manual booking pack — no silent charges or lost orders.`;
    $("assignExtBtn").textContent = `Book via ${name} Live API`;
  } else {
    pill.className = "pill pending";
    const reasons = [];
    if (!p.enabled) reasons.push("Provider not enabled");
    if (!p.commercial_approved) reasons.push("Commercial/3PL resale not approved");
    if (!p.keys_configured) reasons.push(`Missing secrets: ${(p.missing_secrets || []).join(", ") || "API key"}`);
    pill.textContent = "API locked — " + reasons.join(" · ");
    $("asgExtHint").textContent = `Live API booking is gated. Unlock in the "Providers & Paystack" tab only after keys and written 3PL resale approval are confirmed. You can still use Manual dispatch below, or try Live API to receive the automatic manual fallback pack.`;
    $("assignExtBtn").textContent = `Attempt ${name} Live API booking`;
  }

  const optBox = $("poOptFields");
  const defVehicle = /motor|bike/i.test(currentQuote?.vehicle || "") ? "vehicle-motorcycle" : "vehicle-car";
  if (code === "droppa") {
    optBox.innerHTML = `<div class="row" style="margin-bottom:8px">
      <div class="field"><label for="poQuotesId">quotes_id (auto-filled from Get provider quote)</label><input id="poQuotesId" placeholder="Optional quote ID from Droppa"></div>
      <div class="field"><label for="poQuoteKind">Quote type</label><select id="poQuoteKind"><option value="courier">Express Courier (/quotes)</option><option value="sameday">Same-day (/sameday/quotes)</option></select></div>
      <div class="field"><label for="poType">Booking type</label><input id="poType" value="EXPRESS_COURIER"></div>
    </div>`;
  } else if (code === "bobgo") {
    optBox.innerHTML = `<div class="row" style="margin-bottom:8px">
      <div class="field"><label for="poSlug">provider_slug * (select a rate below)</label><input id="poSlug" placeholder="e.g. the-courier-guy"></div>
      <div class="field"><label for="poServiceCode">service_level_code *</label><input id="poServiceCode" placeholder="e.g. express"></div>
      <div class="field"><label for="poRateReqId">selected_rate_request_id</label><input id="poRateReqId" placeholder="Auto-filled"></div>
    </div><div class="muted" style="margin-bottom:8px">Bob Go requires a rate selection for API booking. Click "Get provider quote / rates" and click "Use rate" on an option.</div>`;
  } else if (code === "picup") {
    optBox.innerHTML = `<div class="row" style="margin-bottom:8px">
      <div class="field"><label for="poVehicleId">vehicle_id</label><input id="poVehicleId" value="${esc(defVehicle)}" placeholder="vehicle-car"></div>
    </div><div class="muted" style="margin-bottom:8px">Picup vehicle_id examples: vehicle-motorcycle, vehicle-car, vehicle-bakkie. Live mode also requires the Picup production URL in Base URL override.</div>`;
  } else {
    optBox.innerHTML = `<div class="row" style="margin-bottom:8px">
      <div class="field"><label for="poSlaType">slaType (SLA)</label><select id="poSlaType"><option value="">Default (Standard = 2)</option><option value="1">1 — Priority</option><option value="2">2 — Standard</option></select></div>
      <div class="field"><label for="poHandlingType">handlingType</label><input id="poHandlingType" type="number" min="1" placeholder="1 (default)"></div>
    </div>`;
  }
}

function collectExtOptions() {
  const val = (id) => { const el = $(id); return el ? String(el.value).trim() : ""; };
  const opts = {};
  const slug = val("poSlug"); if (slug) opts.provider_slug = slug;
  const svc = val("poServiceCode"); if (svc) opts.service_level_code = svc;
  const rrid = val("poRateReqId"); if (rrid) opts.selected_rate_request_id = rrid;
  const qid = val("poQuotesId"); if (qid) { opts.quotes_id = qid; opts.quote_id = qid; }
  const vType = val("poType"); if (vType) opts.type = vType;
  const qKind = val("poQuoteKind"); if (qKind) opts.quote_kind = qKind;
  const vId = val("poVehicleId"); if (vId) opts.vehicle_id = vId;
  const sla = val("poSlaType"); if (sla) opts.slaType = Number(sla);
  const hType = val("poHandlingType"); if (hType) opts.handlingType = Number(hType);
  const contact = $("asgExtContact").value.trim(); if (contact) opts.delivery_contact_name = contact;
  const phone = $("asgExtPhone").value.trim(); if (phone) opts.delivery_phone = phone;
  const instr = $("asgExtDropInstr").value.trim(); if (instr) opts.dropoff_instructions = instr;
  return opts;
}

function renderManualPackageBox(mp, title) {
  if (!mp) return "";
  const f = mp.fields || {};
  const pk = f.pickup || {}, dr = f.dropoff || {}, pc = f.parcel || {};
  const text = [
    `${mp.provider || "Courier"} — Manual booking pack`,
    `DeliverySPEED Ref: ${f.deliveryspeed_ref || ""}`,
    `Instructions: ${mp.instructions || ""}`,
    `Pickup: ${pk.address || ""}`,
    `  Contact: ${pk.contact || ""} (${pk.phone || ""})`,
    pk.instructions ? `  Pickup note: ${pk.instructions}` : "",
    `Drop-off: ${dr.address || ""}`,
    `  Contact: ${dr.contact || ""} (${dr.phone || ""})`,
    `Parcel: ${pc.type || "Parcel"} | Service: ${pc.service || "-"} | Vehicle: ${pc.vehicle_requested || "-"} | Speed: ${pc.speed || "-"} | Distance: ${pc.distance_km != null ? Number(pc.distance_km).toFixed(1) + " km" : "-"}`,
    `Reference note: ${f.reference_note || ""}`,
    mp.portal ? `Portal: ${mp.portal}` : ""
  ].filter(Boolean).join("\n");
  const id = "mp_" + Math.random().toString(36).slice(2, 9);
  setTimeout(() => {
    const copyBtn = $(id + "_copy");
    if (copyBtn) copyBtn.addEventListener("click", () => copyText(text, copyBtn));
  }, 0);
  return `<div class="subbox" style="margin-top:10px;background:#fff">
    <h5>${esc(title || `${mp.provider || "Provider"} manual booking details`)}</h5>
    <pre class="wrap">${esc(text)}</pre>
    <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
      <button class="btn btn-outline btn-sm" id="${id}_copy" type="button">Copy booking pack</button>
      ${mp.portal ? `<a class="btn btn-outline btn-sm" href="${esc(mp.portal)}" target="_blank" rel="noopener">Open ${esc(mp.provider || "provider")} portal ↗</a>` : ""}
    </div>
  </div>`;
}

async function renderAssignSection(quote, dispatches, preserveForm = false) {
  currentQuote = quote;
  dispatchesCache = Array.isArray(dispatches) ? dispatches : [];
  await ensureReferenceCaches();

  $("dFulfilSummary").innerHTML = (() => {
    const bits = [];
    bits.push(`<span>Margin preview: customer pays <strong>${money(quote.total)}</strong></span>`);
    if (quote.partner_payout != null) bits.push(`Current recorded courier/partner cost <strong>${money(quote.partner_payout)}</strong> → est. gross margin <strong>${money(Number(quote.total || 0) - Number(quote.partner_payout || 0))}</strong>`);
    if (quote.dispatch_provider) bits.push(`Fulfilment via <strong>${esc(EXTERNAL_NAMES[quote.dispatch_provider] || (quote.dispatch_provider === "internal" ? "Partner network" : quote.dispatch_provider))}</strong>`);
    if (quote.external_order_ref) bits.push(`Waybill <strong class="mono">${esc(quote.external_order_ref)}</strong>`);
    return bits.map(b => `<div>${b}</div>`).join("");
  })();

  renderPartnerSelect();
  updateExtModeUi();
  if (!$("asgExtContact").value) $("asgExtContact").value = quote.customer_name || "";
  if (!$("asgExtPhone").value) $("asgExtPhone").value = quote.customer_phone || "";
  if (!preserveForm) $("asgExtWaybill").value = quote.external_order_ref || "";

  renderDispatches();
}

const DISPATCH_STATUSES = ["open", "offered", "accepted", "collected", "in_transit", "delivered", "declined", "cancelled"];

function renderDispatches() {
  const box = $("dDispatches");
  if (!dispatchesCache.length) {
    box.innerHTML = '<div class="muted">No dispatches yet for this order.</div>';
    return;
  }
  box.innerHTML = dispatchesCache.map(d => {
    const isInternal = d.provider === "internal";
    const title = isInternal ? (d.partner_id ? "Partner dispatch" : "Open network offer") : `${EXTERNAL_NAMES[d.provider] || d.provider} (${d.mode === "api" ? "API" : "manual"})`;
    const partnerLine = d.partner ? `<div class="muted">Partner: <strong>${esc(d.partner.contact_name)}</strong> (${esc(d.partner.partner_code)}) · ${esc(d.partner.phone)}</div>` : "";
    const statusOpts = DISPATCH_STATUSES.map(s => `<option value="${s}" ${d.status === s ? "selected" : ""}>${s.replace(/_/g, " ")}</option>`).join("");
    return `<div class="subbox" data-did="${Number(d.id)}" style="margin-bottom:10px">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin-bottom:8px;flex-wrap:wrap">
        <strong style="font-size:12px">${esc(title)}</strong>
        <span style="display:flex;gap:6px;align-items:center">${statusPill(d.status)} ${d.paid_out_at ? '<span class="pill paid_out">payout paid</span>' : ""}</span>
      </div>
      ${partnerLine}
      <div class="row" style="margin-top:8px;margin-bottom:6px">
        <div class="field" style="min-width:120px"><label>Dispatch status</label><select data-df="status">${statusOpts}</select></div>
        <div class="field" style="min-width:140px"><label>Waybill / shipment ID</label><input data-df="external_shipment_id" value="${esc(d.external_shipment_id || "")}" placeholder="Waybill"></div>
        <div class="field" style="min-width:100px"><label>Payout / cost (${CUR.sym})</label><input data-df="partner_payout" type="number" step="0.01" value="${d.partner_payout != null ? esc(d.partner_payout) : ""}"></div>
      </div>
      <div class="field" style="margin-bottom:8px"><label>Note</label><input data-df="note" value="${esc(d.note || "")}" placeholder="Internal note"></div>
      ${d.customer_note ? `<div class="muted" style="margin-bottom:6px">Customer note: ${esc(d.customer_note)}</div>` : ""}
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
        <button class="btn btn-orange btn-sm" data-daction="save" type="button">Save dispatch</button>
        <button class="btn btn-outline btn-sm" data-daction="paid" type="button">${d.paid_out_at ? "Unmark payout paid" : "Mark payout paid"}</button>
        ${!isInternal ? '<button class="btn btn-outline btn-sm" data-daction="sync" type="button">Sync from provider API</button>' : ""}
      </div>
      <div class="status-msg" data-dmsg></div>
    </div>`;
  }).join("");

  box.querySelectorAll("[data-did]").forEach(card => {
    const id = Number(card.dataset.did);
    const msgEl = card.querySelector("[data-dmsg]");
    const notice = dispatchNotices.get(id);
    if (notice) { dispatchNotices.delete(id); setMsg(msgEl, notice.text, notice.kind); }
    card.querySelectorAll("[data-daction]").forEach(btn => {
      btn.addEventListener("click", async () => {
        const act = btn.dataset.daction;
        const ref = selectedRef;
        btn.disabled = true;
        try {
          if (act === "save") {
            const val = (f) => card.querySelector(`[data-df="${f}"]`).value.trim();
            const body = {
              status: val("status"),
              external_shipment_id: val("external_shipment_id"),
              note: val("note")
            };
            if (val("partner_payout") !== "") body.partner_payout = Number(val("partner_payout"));
            setMsg(msgEl, "Saving...", "muted");
            await api("/dispatches/" + id, { method: "POST", body: JSON.stringify(body) });
            setMsg(msgEl, "Dispatch saved. Updating order...", "ok");
            dispatchNotices.set(id, { text: "Dispatch saved and customer order updated (forward-only).", kind: "ok" });
            await loadDetail(ref, true);
          } else if (act === "paid") {
            const d = dispatchesCache.find(x => Number(x.id) === id);
            const toUnpay = Boolean(d && d.paid_out_at);
            setMsg(msgEl, "Updating payout status...", "muted");
            await api("/dispatches/" + id, { method: "POST", body: JSON.stringify(toUnpay ? { paid_out: false, propagate: false } : { mark_paid_out: true, propagate: false }) });
            dispatchNotices.set(id, { text: toUnpay ? "Payout unmarked (set back to unpaid)." : "Payout marked as paid (recorded on dispatch).", kind: "ok" });
            await loadDetail(ref, true);
          } else if (act === "sync") {
            const d = dispatchesCache.find(x => Number(x.id) === id);
            setMsg(msgEl, `Syncing with ${EXTERNAL_NAMES[d?.provider] || "provider"} API...`, "muted");
            const res = await api("/providers/" + encodeURIComponent(d?.provider || "droppa"), {
              method: "POST",
              body: JSON.stringify({ action: "sync", ref, dispatch_id: id })
            });
            dispatchNotices.set(id, { text: `Synced: status ${res.mapped_status || res.sync?.status || "checked"} (customer order updated forward-only).`, kind: "ok" });
            await loadDetail(ref, true);
          }
        } catch (e) {
          setMsg(msgEl, "Error: " + e.message, "err");
        } finally {
          btn.disabled = false;
        }
      });
    });
  });
}

async function assignInternal() {
  if (!selectedRef) return;
  const btn = $("assignInternalBtn");
  btn.disabled = true;
  const partnerId = $("asgPartnerSel").value;
  const partner = partnersCache.find(p => String(p.id) === String(partnerId));
  const body = {
    provider: "internal",
    partner_id: partnerId ? Number(partnerId) : null,
    note: $("asgIntNote").value.trim(),
    origin: window.location.origin
  };
  if ($("asgIntPayout").value !== "") body.partner_payout = Number($("asgIntPayout").value);
  if ($("asgIntCustNote").value.trim()) body.customer_note = $("asgIntCustNote").value.trim();

  $("asgIntResult").innerHTML = '<div class="muted">Creating offer...</div>';
  try {
    const data = await api(`/quotes/${encodeURIComponent(selectedRef)}/assign`, { method: "POST", body: JSON.stringify(body) });
    const payout = data.dispatch && data.dispatch.partner_payout != null ? money(data.dispatch.partner_payout) : money($("asgIntPayout").value);
    const waUrl = data.whatsapp_url || data.whatsapp_broadcast_url;
    const offerText = data.offer_text || `DeliverySPEED ${partner ? "Offer for " + partner.contact_name : "Open Network Job"} (${selectedRef})\nPayout: ${payout}\nPortal: ${window.location.origin}/partner.html`;
    const oid = "wa_" + Math.random().toString(36).slice(2, 8);
    $("asgIntResult").innerHTML = `<div class="subbox" style="margin-top:10px;background:#f2fbf6;border-color:#cdeed8">
      <div class="ok" style="margin-bottom:6px"><strong>Dispatch created:</strong> ${partner ? "Offered to " + esc(partner.contact_name) : "Posted to Open Network"} · Payout <strong>${payout}</strong> · status <strong>${esc(data.dispatch?.status || "open")}</strong>.</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        ${waUrl ? `<a class="btn btn-orange btn-sm" href="${esc(waUrl)}" target="_blank" rel="noopener">${partner ? "Send WhatsApp offer" : "Broadcast on WhatsApp"} ↗</a>` : ""}
        <button class="btn btn-outline btn-sm" id="${oid}" type="button">Copy offer text</button>
      </div>
    </div>`;
    $(oid)?.addEventListener("click", (ev) => copyText(offerText, ev.currentTarget));
    await loadDetail(selectedRef, true);
    await Promise.allSettled([loadQuotes(), loadStats()]);
  } catch (e) {
    $("asgIntResult").innerHTML = `<div class="err">${esc(e.message)}</div>`;
  } finally {
    btn.disabled = false;
  }
}

async function assignExternal() {
  if (!selectedRef) return;
  const btn = $("assignExtBtn");
  const provider = $("asgExtProvider").value;
  const mode = $("asgExtMode").value;
  const useApi = mode === "api";
  const opts = collectExtOptions();

  if (useApi && provider === "bobgo" && (!opts.provider_slug || !opts.service_level_code)) {
    $("extAssignResult").innerHTML = '<div class="err">Bob Go API booking needs a rate selection (provider_slug and service_level_code). Click "Get provider quote / rates" then "Use rate", or switch to Manual dispatch.</div>';
    return;
  }

  btn.disabled = true;
  const out = $("extAssignResult");
  out.innerHTML = `<div class="muted">${useApi ? "Calling " + esc(EXTERNAL_NAMES[provider] || provider) + " booking API..." : "Creating manual dispatch..."}</div>`;
  try {
    const body = {
      provider,
      useApi,
      ...opts,
      origin: window.location.origin
    };
    const waybill = $("asgExtWaybill").value.trim();
    if (waybill) body.waybill = waybill;
    if ($("asgExtCost").value !== "") body.partner_payout = Number($("asgExtCost").value);
    const note = $("asgExtNote").value.trim();
    if (note) body.note = note;
    if ($("asgExtCustNote").value.trim()) body.customer_note = $("asgExtCustNote").value.trim();
    if ($("asgExtNotifyPhone").value.trim()) body.notify_phone = $("asgExtNotifyPhone").value.trim();

    const data = await api(`/quotes/${encodeURIComponent(selectedRef)}/assign`, { method: "POST", body: JSON.stringify(body) });
    if (data.mode === "api") {
      out.innerHTML = `<div class="subbox" style="background:#f2fbf6;border-color:#cdeed8">
        <div class="ok"><strong>Booked via ${esc(EXTERNAL_NAMES[provider] || provider)} API.</strong> Waybill: <strong class="mono">${esc(data.waybill || data.external_id || "-")}</strong> · Cost: <strong>${money(data.cost || $("asgExtCost").value)}</strong>.</div>
        ${data.tracking_url ? `<div style="margin-top:6px"><a class="link-btn" href="${esc(data.tracking_url)}" target="_blank" rel="noopener">Open provider tracking ↗</a></div>` : ""}
      </div>`;
    } else {
      out.innerHTML = `<div class="ok" style="margin-bottom:6px"><strong>Manual dispatch recorded.</strong> ${data.whatsapp_url ? '<a class="link-btn" target="_blank" rel="noopener" href="' + esc(data.whatsapp_url) + '">Send WhatsApp booking request ↗</a>' : ""}</div>` + renderManualPackageBox(data.manual_package, `${EXTERNAL_NAMES[provider] || provider} booking pack`);
    }
    if ($("asgExtWaybill").value.trim()) $("asgExtWaybill").value = "";
    await loadDetail(selectedRef, true);
    await Promise.allSettled([loadQuotes(), loadStats()]);
  } catch (e) {
    const mp = e.data && e.data.manual_package;
    out.innerHTML = `<div class="err" style="margin-bottom:6px"><strong>${e.data?.code === "API_LOCKED" ? "API locked (expected until approved)" : "Live API booking not completed"}:</strong> ${esc(e.message)}</div>` +
      (mp ? `<div class="muted" style="margin-bottom:6px">No live booking was created and you were not charged. Use the ready booking pack below to book manually:</div>` + renderManualPackageBox(mp, `${EXTERNAL_NAMES[provider] || provider} fallback booking pack`) : "");
  } finally {
    btn.disabled = false;
  }
}

async function getProviderRateQuote() {
  if (!selectedRef) return;
  const provider = $("asgExtProvider").value;
  const btn = $("getRateBtn");
  const out = $("rateQuoteResult");
  btn.disabled = true;
  out.innerHTML = '<div class="muted">Requesting provider quote...</div>';
  try {
    const data = await api("/providers/" + encodeURIComponent(provider), {
      method: "POST",
      body: JSON.stringify({ action: "quote", ref: selectedRef, options: collectExtOptions() })
    });
    lastRatesResult = data;
    if (data.cost != null && $("asgExtCost").value === "") $("asgExtCost").value = Number(data.cost).toFixed(2);

    let html = `<div class="subbox" style="background:#f2fbf6;border-color:#cdeed8"><div class="ok"><strong>Quote received.</strong> ${esc(data.summary || "")} ${data.cost != null ? "· Best cost: <strong>" + money(data.cost) + "</strong>" : ""}</div>`;

    if (provider === "droppa" && data.quote_id) {
      html += `<div class="muted" style="margin-top:4px">quotes_id: <strong class="mono">${esc(data.quote_id)}</strong> (auto-filled for booking)</div>`;
      setTimeout(() => { const q = $("poQuotesId"); if (q) q.value = data.quote_id; }, 0);
    }
    if (provider === "bobgo" && data.rate_request_id) {
      setTimeout(() => { const r = $("poRateReqId"); if (r) r.value = data.rate_request_id; }, 0);
    }
    if (Array.isArray(data.rates) && data.rates.length) {
      html += '<div style="margin-top:8px">' + data.rates.slice(0, 15).map((r, idx) => {
        const label = r.name || r.service_level || r.provider_slug || `Rate ${idx + 1}`;
        return `<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;padding:6px 0;border-top:1px solid #d8f0e1;font-size:12px">
          <span><strong>${esc(label)}</strong> · ${money(r.rate_amount)}${r.eta ? ` · ETA ${esc(r.eta)}` : ""}</span>
          <button class="btn btn-outline btn-sm" type="button" data-userate="${idx}" style="padding:5px 9px">Use rate</button>
        </div>`;
      }).join("") + "</div>";
    }
    html += "</div>";
    out.innerHTML = html;

    out.querySelectorAll("[data-userate]").forEach(rb => rb.addEventListener("click", () => {
      const r = (lastRatesResult?.rates || [])[Number(rb.dataset.userate)];
      if (!r) return;
      if (provider === "bobgo") {
        if ($("poSlug")) $("poSlug").value = r.provider_slug || "";
        if ($("poServiceCode")) $("poServiceCode").value = r.service_level_code || r.service_level || "";
        if ($("poRateReqId") && lastRatesResult.rate_request_id) $("poRateReqId").value = lastRatesResult.rate_request_id;
      } else if (provider === "wumdrop") {
        if ($("poSlaType") && r.sla_type_id != null) $("poSlaType").value = String(r.sla_type_id);
      }
      if (r.rate_amount != null) $("asgExtCost").value = Number(r.rate_amount).toFixed(2);
      rb.textContent = "Selected ✓";
    }));
  } catch (e) {
    out.innerHTML = `<div class="err"><strong>Provider quote failed:</strong> ${esc(e.message)} ${e.data?.code === "MISSING_SECRETS" ? "(Add the API secrets in Supabase Edge Function secrets, then try again — manual dispatch needs no keys.)" : ""}</div>`;
  } finally {
    btn.disabled = false;
  }
}

function fillDetail(quote, payments, dispatches, preserveForm = false) {
  selectedRef = quote.ref;
  $("detailEmpty").style.display = "none";
  $("detailContent").style.display = "block";
  if (map) {
    try { map.invalidateSize(); } catch (_) {}
    setTimeout(() => { try { map && map.invalidateSize(); } catch (_) {} }, 90);
  }
  $("dTitle").textContent = quote.customer_name ? `Order for ${quote.customer_name}` : "Order detail";
  $("dRef").textContent = `Tracking ID: ${quote.ref}`;
  $("dTotal").textContent = money(quote.total);
  $("dCustomer").textContent = quote.customer_name || "-";
  $("dContact").textContent = [quote.customer_phone, quote.customer_email].filter(Boolean).join(" | ") || "-";
  $("dPickup").textContent = quote.pickup_address || "-";
  $("dDropoff").textContent = quote.dropoff_address || "-";
  $("dService").textContent = [quote.service_type, quote.parcel_type, quote.vehicle].filter(Boolean).join(" / ") || "-";
  $("dDistance").textContent = `${Number(quote.distance_km || 0).toFixed(1)} km` + (quote.duration_min ? ` (${quote.duration_min} min)` : "");
  const provLabel = quote.payment_provider ? String(quote.payment_provider) : "paystack";
  const psRef = quote.paystack_reference ? ` <span class="muted mono" style="font-size:11px">${esc(quote.paystack_reference)}</span>` : "";
  $("dPayment").innerHTML = `${payPill(quote.payment_status)} <span class="muted">${esc(provLabel)}</span>${psRef}`;
  $("dCreated").textContent = fmtDate(quote.created_at);

  if (!(preserveForm && $("dStatus").dataset.loadedRef === quote.ref)) {
    $("dStatus").value = quote.status || "quoted";
    $("dPaymentStatus").value = quote.payment_status || "unpaid";
    $("dDriver").value = quote.driver_name || "";
    $("dDriverPhone").value = quote.driver_phone || "";
    $("dLocation").value = quote.current_location || "";
    $("dGeoSearch").value = "";
    $("dLat").value = quote.current_lat == null ? "" : quote.current_lat;
    $("dLng").value = quote.current_lng == null ? "" : quote.current_lng;
    $("dNote").value = quote.tracking_note || "";
    setMsg($("dGeoMsg"), "", "");
    $("dStatus").dataset.loadedRef = quote.ref;

    const lat = Number(quote.current_lat);
    const lng = Number(quote.current_lng);
    if (Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0)) {
      setPin(lat, lng, quote.current_location || "");
    } else {
      clearPin();
      if (map) { const dv = defaultMapView(); map.setView(dv.center, dv.zoom); }
    }
  }

  const pays = Array.isArray(payments) ? payments : [];
  $("dPayments").innerHTML = pays.length ? pays.map(p => `
    <div class="pay-row">
      <div>
        <strong>${esc(p.payment_status || "unknown")}</strong> <span class="muted">${esc(p.provider || "paystack")}</span>
        ${p.verified ? '<span class="pill paid" style="font-size:10px;padding:2px 6px">Verified</span>' : ""}
        <div class="muted">${esc(fmtDate(p.paid_at || p.created_at))}${p.paystack_reference ? ` | <span class="mono">${esc(p.paystack_reference)}</span>` : ""}${p.channel ? ` · ${esc(p.channel)}` : ""}</div>
      </div>
      <div style="text-align:right"><strong>${money(p.amount_gross || 0)}</strong></div>
    </div>`).join("") : '<div class="muted">No payment attempts recorded for this order yet.</div>';

  renderAssignSection(quote, dispatches || [], preserveForm).catch(() => {});
  renderQuotes();
}

async function loadDetail(ref, keepMsgs = false) {
  if (!ref) return;
  if (keepMsgs && selectedRef && selectedRef !== ref) return;
  const mySeq = ++detailLoadSeq;
  const prevRef = selectedRef;
  selectedRef = ref;
  try {
    const data = await api("/quotes/" + encodeURIComponent(ref));
    if (mySeq !== detailLoadSeq || selectedRef !== ref) return;
    if (!data.quote) throw new Error("Order not found");
    fillDetail(data.quote, data.payments || [], data.dispatches || [], keepMsgs && prevRef === ref);
    if (!keepMsgs || prevRef !== ref) setMsg($("saveMsg"), "", "");
  } catch (e) {
    if (mySeq !== detailLoadSeq || selectedRef !== ref) return;
    setMsg($("saveMsg"), "Error: " + e.message, "err");
  }
}

async function saveTracking() {
  if (!selectedRef) { setMsg($("saveMsg"), "Select an order first.", "err"); return; }
  const btn = $("saveTrackingBtn");
  btn.disabled = true;
  setMsg($("saveMsg"), "Saving...", "muted");
  try {
    const body = {
      status: $("dStatus").value,
      payment_status: $("dPaymentStatus").value,
      driver_name: $("dDriver").value.trim(),
      driver_phone: $("dDriverPhone").value.trim(),
      current_location: $("dLocation").value.trim(),
      current_lat: $("dLat").value.trim(),
      current_lng: $("dLng").value.trim(),
      tracking_note: $("dNote").value.trim()
    };
    await api(`/quotes/${encodeURIComponent(selectedRef)}/tracking`, { method: "POST", body: JSON.stringify(body) });
    await loadDetail(selectedRef, true);
    setMsg($("saveMsg"), "Saved. Customer tracking and map are updated.", "ok");
    await Promise.all([loadStats(), loadQuotes()]);
  } catch (e) {
    setMsg($("saveMsg"), "Error: " + e.message, "err");
  } finally {
    btn.disabled = false;
  }
}

async function loadPricing() {
  const data = await api("/pricing");
  $("pricingJson").value = JSON.stringify(data.pricing, null, 2);
  setMsg($("pricingMsg"), "Loaded current pricing config.", "ok");
}
async function savePricing() {
  let value;
  try { value = JSON.parse($("pricingJson").value); } catch (e) { setMsg($("pricingMsg"), "Invalid JSON: " + e.message, "err"); return; }
  const data = await api("/pricing", { method: "POST", body: JSON.stringify(value) });
  setMsg($("pricingMsg"), data.note || "Saved.", "ok");
}

/* ===================== PARTNERS TAB ===================== */

async function loadPartners(render = true) {
  const data = await api("/partners");
  partnersCache = data.partners || [];
  if (render) renderPartners();
}

function partnerStatusPill(s) {
  return `<span class="pill ${esc(s || "pending")}">${esc(s || "pending")}</span>`;
}

function renderPartners() {
  const status = $("pStatusFilter").value;
  const q = $("pSearchInput").value.trim().toLowerCase();
  const counts = { pending: 0, approved: 0, suspended: 0, rejected: 0 };
  partnersCache.forEach(p => { counts[p.status] = (counts[p.status] || 0) + 1; });
  $("partnerCountPills").innerHTML = `<span class="pill pending">Pending: ${counts.pending || 0}</span><span class="pill approved">Approved: ${counts.approved || 0}</span><span class="pill suspended">Suspended: ${counts.suspended || 0}</span><span class="pill rejected">Rejected: ${counts.rejected || 0}</span>`;

  const list = partnersCache.filter(p => {
    if (status && p.status !== status) return false;
    if (q) {
      const hay = [p.partner_code, p.contact_name, p.company_name, p.phone, p.email, p.vehicle_type, p.vehicle_reg, p.service_areas].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  if (!list.length) {
    $("partnersList").innerHTML = '<div class="muted">No partners match this filter.</div>';
    return;
  }

  const field = (p, key, label, type = "text") => `<div class="field"><label>${esc(label)}</label><input type="${type}" data-pf="${key}" value="${esc(p[key] ?? "")}"></div>`;

  $("partnersList").innerHTML = list.map(p => {
    const typeOpts = ["driver", "vehicle_owner", "courier_company"].map(t => `<option value="${t}" ${p.partner_type === t ? "selected" : ""}>${PARTNER_TYPE_LABEL[t]}</option>`).join("");
    return `<div class="partner-card" data-pid="${Number(p.id)}">
      <div style="display:flex;justify-content:space-between;gap:10px;align-items:flex-start;flex-wrap:wrap;margin-bottom:10px">
        <div>
          <strong style="font-size:16px">${esc(p.contact_name)}</strong> <span class="muted">(${PARTNER_TYPE_LABEL[p.partner_type] || esc(p.partner_type)})</span>
          <div style="margin-top:5px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            ${partnerStatusPill(p.status)}
            <span class="pill">Code: <span class="mono">${esc(p.partner_code)}</span></span>
            <span class="pill">PIN: <span class="mono">${esc(p.access_pin)}</span></span>
          </div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <button class="btn btn-outline btn-sm" data-paction="copy" type="button">Copy login info</button>
          ${p.status !== "approved" ? '<button class="btn btn-orange btn-sm" data-pstatus="approved" type="button">Approve</button>' : ""}
          ${p.status !== "pending" ? '<button class="btn btn-outline btn-sm" data-pstatus="pending" type="button">Set Pending</button>' : ""}
          ${p.status !== "suspended" ? '<button class="btn btn-outline btn-sm" data-pstatus="suspended" type="button">Suspend</button>' : ""}
          ${p.status !== "rejected" ? '<button class="btn btn-outline btn-sm" data-pstatus="rejected" type="button">Reject</button>' : ""}
        </div>
      </div>
      <div class="pgrid">
        <div class="field"><label>Partner type</label><select data-pf="partner_type">${typeOpts}</select></div>
        ${field(p, "contact_name", "Contact name *")}
        ${field(p, "phone", "Phone *")}
        ${field(p, "email", "Email")}
        ${field(p, "company_name", "Company / fleet name")}
        ${field(p, "vehicle_type", "Vehicle type")}
        ${field(p, "vehicle_reg", "Vehicle reg")}
        ${field(p, "service_areas", "Service areas")}
        ${field(p, "access_pin", "Access PIN")}
        ${field(p, "base_rate", `Base rate (${CUR.sym})`, "number")}
        ${field(p, "per_km_rate", `Per km rate (${CUR.sym})`, "number")}
        ${field(p, "min_payout", `Min payout (${CUR.sym})`, "number")}
        ${field(p, "account_holder", "Account holder")}
        ${field(p, "bank_name", "Bank name")}
        ${field(p, "bank_account", "Account number")}
        ${field(p, "bank_branch", "Branch code")}
      </div>
      <div class="row" style="margin-top:8px">
        <div class="field"><label>Notes</label><input data-pf="notes" value="${esc(p.notes || "")}"></div>
      </div>
      <div style="display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap">
        <button class="btn btn-orange btn-sm" data-paction="save" type="button">Save changes</button>
        <a class="link-btn" href="https://wa.me/?text=${encodeURIComponent(`DeliverySPEED Partner Login\nPartner Portal: ${window.location.origin}/partner.html\nPartner Code: ${p.partner_code}\nPIN: ${p.access_pin}`)}" target="_blank" rel="noopener">WhatsApp login to partner ↗</a>
      </div>
      <div class="status-msg" data-pmsg></div>
    </div>`;
  }).join("");

  $("partnersList").querySelectorAll("[data-pid]").forEach(card => {
    const id = Number(card.dataset.pid);
    const p = partnersCache.find(x => Number(x.id) === id);
    const msgEl = card.querySelector("[data-pmsg]");

    card.querySelectorAll("[data-paction]").forEach(btn => btn.addEventListener("click", async () => {
      if (btn.dataset.paction === "copy") {
        await copyText(`Partner Portal: ${window.location.origin}/partner.html\nPartner Code: ${p.partner_code}\nPIN: ${p.access_pin}`, btn);
        return;
      }
      btn.disabled = true;
      const body = { id };
      card.querySelectorAll("[data-pf]").forEach(inp => {
        const k = inp.dataset.pf;
        if (["base_rate", "per_km_rate", "min_payout"].includes(k)) body[k] = inp.value === "" ? 0 : Number(inp.value);
        else body[k] = inp.value.trim();
      });
      setMsg(msgEl, "Saving...", "muted");
      try {
        const res = await api("/partners", { method: "POST", body: JSON.stringify(body) });
        const idx = partnersCache.findIndex(x => Number(x.id) === id);
        if (idx >= 0) partnersCache[idx] = res.partner;
        rerenderKeepScroll(() => renderPartners());
        loadStats().catch(() => {});
      } catch (e) {
        setMsg(msgEl, "Error: " + e.message, "err");
        btn.disabled = false;
      }
    }));

    card.querySelectorAll("[data-pstatus]").forEach(btn => btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        const st = btn.dataset.pstatus;
        const res = await api("/partners", { method: "POST", body: JSON.stringify({ id, status: st }) });
        const idx = partnersCache.findIndex(x => Number(x.id) === id);
        if (idx >= 0) partnersCache[idx] = res.partner;
        rerenderKeepScroll(() => renderPartners());
        loadStats().catch(() => {});
      } catch (e) {
        setMsg(msgEl, "Error: " + e.message, "err");
        btn.disabled = false;
      }
    }));
  });
}

async function createPartnerManual(ev) {
  ev.preventDefault();
  const btn = $("addPartnerForm").querySelector('button[type="submit"]');
  btn.disabled = true;
  setMsg($("npResult"), "Creating partner...", "muted");
  try {
    const body = {
      partner_type: $("npType").value,
      status: $("npStatus").value,
      contact_name: $("npContact").value.trim(),
      phone: $("npPhone").value.trim(),
      email: $("npEmail").value.trim(),
      company_name: $("npCompany").value.trim(),
      vehicle_type: $("npVehicle").value.trim(),
      service_areas: $("npAreas").value.trim(),
      base_rate: Number($("npBase").value || 40),
      per_km_rate: Number($("npPerKm").value || 7),
      min_payout: Number($("npMin").value || 80),
      bank_name: $("npBankName").value.trim(),
      bank_account: $("npBankAcc").value.trim(),
      bank_branch: $("npBankBranch").value.trim()
    };
    if ($("npPin").value.trim()) body.access_pin = $("npPin").value.trim();
    const data = await api("/partners", { method: "POST", body: JSON.stringify(body) });
    const p = data.partner;
    $("npResult").innerHTML = `<div class="ok">Partner created: <strong>${esc(p.partner_code)}</strong> · PIN <strong class="mono">${esc(p.access_pin)}</strong> (${esc(p.status)}). <button class="btn btn-outline btn-sm" type="button" id="npCopyBtn">Copy login info</button></div>`;
    $("npCopyBtn")?.addEventListener("click", (ev2) => copyText(`Partner Portal: ${window.location.origin}/partner.html\nPartner Code: ${p.partner_code}\nPIN: ${p.access_pin}`, ev2.currentTarget));
    $("npContact").value = ""; $("npPhone").value = ""; $("npPin").value = "";
    await loadPartners(true);
    loadStats().catch(() => {});
  } catch (e) {
    setMsg($("npResult"), "Error: " + e.message, "err");
  } finally {
    btn.disabled = false;
  }
}

/* ===================== PROVIDERS & PAYSTACK TAB ===================== */

async function loadProviders(render = true) {
  const data = await api("/providers");
  providersCache = data.providers || [];
  paystackInfo = data.paystack || {};
  renderPaystackCard();
  if (render) renderProviders();
  if (activeTab === "orders" && currentQuote) updateExtModeUi();
}

function renderPaystackCard() {
  const ps = paystackInfo || {};
  const pill = $("psConfiguredPill");
  if (ps.configured) {
    pill.className = "pill paid";
    pill.textContent = "PAYSTACK_SECRET_KEY configured";
  } else {
    pill.className = "pill pending";
    pill.textContent = "Not configured — set PAYSTACK_SECRET_KEY in Supabase";
  }
  $("psWebhookUrl").value = ps.webhook_url || `${SUPABASE_URL}/functions/v1/paystack-webhook`;
}

const ACCOUNT_REF_LABEL = {
  picup: "Business ID (account_ref) — e.g. business-... / UUID from Picup (required for Test connection)",
  wumdrop: "WumDrop customer code (account_ref) — used in /Deliveries/{code} URLs",
  droppa: "Droppa serviceId fallback (used if DROPPA_SERVICE_ID secret is not set)",
  bobgo: "Account reference (optional note)"
};
const BASE_URL_PLACEHOLDER = {
  droppa: "https://api.droppergroup.co.za/droppa/services/v1",
  bobgo: "Blank = auto by mode (sandbox/live). Override without /v2 also OK.",
  picup: "Sandbox: https://picupstaging-webapi.azurewebsites.net · LIVE: paste URL from Picup",
  wumdrop: "https://public.wumdrop.com/api/v1"
};

function renderProviders() {
  $("providersList").innerHTML = providersCache.map(p => {
    const c = p.catalog || {};
    const canApi = Boolean(p.can_live_api);
    return `<div class="prov-card" data-pcode="${esc(p.code)}">
      <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap;margin-bottom:10px">
        <div>
          <h4 style="margin:0;font-size:18px;color:#071b2b">${esc(c.name || p.code)}</h4>
          <div class="muted">${esc(c.approachGroup || "")} · ${esc(c.outreach || "")}</div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
          ${canApi ? '<span class="pill paid">API UNLOCKED</span>' : '<span class="pill pending">API locked</span>'}
          ${p.keys_configured ? '<span class="pill paid">Keys set</span>' : `<span class="pill open">Missing: ${esc((p.missing_secrets || []).join(", "))}</span>`}
        </div>
      </div>
      <div class="pgrid" style="margin-bottom:8px">
        <label class="check-label"><input type="checkbox" data-vf="enabled" ${p.enabled ? "checked" : ""}> Enabled (provider active)</label>
        <label class="check-label"><input type="checkbox" data-vf="commercial_approved" ${p.commercial_approved ? "checked" : ""}> Commercial / 3PL resale approved</label>
        <div class="field"><label>Environment mode</label><select data-vf="mode"><option value="sandbox" ${p.mode !== "live" ? "selected" : ""}>Sandbox / Test</option><option value="live" ${p.mode === "live" ? "selected" : ""}>Live / Production</option></select></div>
        ${p.code !== "picup" ? "" : ""}
      </div>
      <div class="row" style="margin-bottom:8px">
        <div class="field" style="flex:0 0 110px;min-width:90px"><label>Priority order</label><input type="number" data-vf="priority" value="${Number(p.priority || p.catalog?.approachOrder || 1)}"></div>
        <div class="field"><label>Base URL override</label><input data-vf="base_url_override" value="${esc(p.base_url_override || "")}" placeholder="${esc(BASE_URL_PLACEHOLDER[p.code] || "")}"></div>
        <div class="field"><label>${esc(ACCOUNT_REF_LABEL[p.code] || "Account ref")}</label><input data-vf="account_ref" value="${esc(p.account_ref || "")}" placeholder="Account reference"></div>
      </div>
      <div class="row" style="margin-bottom:8px">
        <div class="field"><label>Provider contact email (account manager)</label><input data-vf="contact_email" value="${esc(p.contact_email || "")}"></div>
        <div class="field"><label>Commercial terms summary</label><input data-vf="terms_summary" value="${esc(p.terms_summary || "")}" placeholder="Rates agreed, billing terms, resale terms..."></div>
      </div>
      <div class="field" style="margin-bottom:8px"><label>Notes</label><input data-vf="notes" value="${esc(p.notes || "")}"></div>

      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        <button class="btn btn-orange btn-sm" data-vaction="save" type="button">Save settings</button>
        <button class="btn btn-outline btn-sm" data-vaction="test" type="button">Save &amp; Test connection</button>
        <a class="link-btn" href="${esc(c.portalUrl || "#")}" target="_blank" rel="noopener">Business portal ↗</a>
        <a class="link-btn" href="${esc(c.docsUrl || "#")}" target="_blank" rel="noopener">API docs ↗</a>
        ${c.onboardingUrl && c.onboardingUrl !== c.docsUrl ? `<a class="link-btn" href="${esc(c.onboardingUrl)}" target="_blank" rel="noopener">Onboarding / API keys ↗</a>` : ""}
      </div>

      <details style="font-size:12px;color:#435365">
        <summary style="cursor:pointer;font-weight:800;color:#071b2b">Outreach checklist &amp; commercial questions to confirm</summary>
        <div style="padding:8px 0 2px">
          <div><strong>Secrets required (set via Supabase CLI, never here):</strong> <span class="mono">${esc((c.envVars || []).join(", "))}${p.code === "wumdrop" ? " or WUMDROP_BEARER_TOKEN" : ""}</span></div>
          <div style="margin-top:6px"><strong>Requirements:</strong><ul style="margin:4px 0 0;padding-left:18px">${(c.requirements || []).map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>
          <div style="margin-top:6px"><strong>Commercial questions for ${esc(c.name || p.code)}:</strong><ul style="margin:4px 0 0;padding-left:18px">${(c.commercialQuestions || []).map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>
        </div>
      </details>
      <div class="status-msg" data-vmsg></div>
    </div>`;
  }).join("");

  $("providersList").querySelectorAll("[data-pcode]").forEach(card => {
    const code = card.dataset.pcode;
    const msgEl = card.querySelector("[data-vmsg]");
    const readSettings = () => {
      const b = {};
      card.querySelectorAll("[data-vf]").forEach(el => {
        const k = el.dataset.vf;
        if (el.type === "checkbox") b[k] = el.checked;
        else if (k === "priority") b[k] = Number(el.value || 1);
        else b[k] = el.value.trim();
      });
      return b;
    };

    card.querySelectorAll("[data-vaction]").forEach(btn => btn.addEventListener("click", async () => {
      const act = btn.dataset.vaction;
      btn.disabled = true;
      try {
        setMsg(msgEl, "Saving settings...", "muted");
        await api("/providers/" + encodeURIComponent(code), { method: "POST", body: JSON.stringify(readSettings()) });
        if (act === "save") {
          await loadProviders(true);
          rerenderKeepScroll(() => {});
          const newCard = document.querySelector(`.prov-card[data-pcode="${code}"] [data-vmsg]`);
          setMsg(newCard, "Settings saved.", "ok");
        } else {
          setMsg(msgEl, "Settings saved. Testing connection with provider...", "muted");
          const res = await api("/providers/" + encodeURIComponent(code), { method: "POST", body: JSON.stringify({ test: true }) });
          if (res.ok) {
            setMsg(msgEl, "Connection OK: " + (res.message || "Provider API reachable and authenticated.") + " (mode: " + (readSettings().mode) + ")", "ok");
          } else {
            const detail = res.detail ? " | " + JSON.stringify(res.detail).slice(0, 300) : "";
            setMsg(msgEl, (res.code === "BUSINESS_ID_REQUIRED" ? "Business ID needed: " : "Connection failed: ") + (res.error || "Test failed") + detail, "err");
          }
          loadProviders(false).catch(() => {});
        }
      } catch (e) {
        setMsg(msgEl, act === "test" ? "Connection test failed: " + e.message : "Error: " + e.message, "err");
      } finally {
        btn.disabled = false;
      }
    }));
  });
}

/* ===================== PAYOUTS TAB ===================== */

async function loadPayouts() {
  const data = await api("/payouts");
  payoutsData = data;
  allDispatchesCache = null;
  renderPayouts();
}

function renderPayouts() {
  const s = (payoutsData && payoutsData.summary) || {};
  const card = (title, value, sub) => `<div class="subbox" style="margin-bottom:0"><div class="muted" style="font-size:11px;font-weight:800;text-transform:uppercase">${esc(title)}</div><strong style="display:block;font-size:24px;color:#071b2b;margin:4px 0">${value}</strong><small class="muted">${esc(sub || "")}</small></div>`;
  $("poSummaryGrid").innerHTML =
    card("Revenue (paid orders)", money(s.revenue_paid || 0), `${CUR.code} received from customers`) +
    card("Value (all non-cancelled orders)", money(s.revenue_all_active || 0), "Gross order value") +
    card("Committed payouts", money(s.payouts_committed || 0), `Offered-only: ${money(s.payouts_offered || 0)}`) +
    card("Est. margin (all active)", money(s.margin_est || 0), "Active revenue - committed payouts") +
    card("Margin (paid orders)", money(s.margin_paid || 0), "Paid revenue - committed payouts") +
    card("Owed for delivered jobs", money(s.partner_payouts_owed_delivered || 0), `Outstanding: ${money(s.payout_outstanding || 0)}`) +
    card("Paid orders unassigned", String(s.unassigned_paid_count || 0), "Need a courier/partner assigned") +
    card("Partners", `${s.partners_approved || 0} / ${s.partners_count || 0}`, `${s.partners_pending || 0} pending approval`);

  const rows = payoutsData?.partners || [];
  if (!rows.length) {
    $("poPartnersBody").innerHTML = '<tr><td colspan="9" class="muted">No partners yet. Approve partners in the Partners tab.</td></tr>';
    return;
  }

  $("poPartnersBody").innerHTML = rows.map(p => `
    <tr data-prow="${Number(p.id)}">
      <td><strong>${esc(p.contact_name)}</strong><div class="muted mono">${esc(p.partner_code)} · ${esc(PARTNER_TYPE_LABEL[p.partner_type] || p.partner_type)}</div><div class="muted">${esc(p.phone || "")}</div><div style="margin-top:4px">${partnerStatusPill(p.status)} <button class="btn btn-outline btn-sm" data-pexpend="${Number(p.id)}" style="padding:3px 8px;font-size:11px">Dispatches</button></div></td>
      <td class="muted">${CUR.sym}${Number(p.base_rate).toFixed(0)} / ${CUR.sym}${Number(p.per_km_rate).toFixed(0)}km<br>min ${CUR.sym}${Number(p.min_payout).toFixed(0)}</td>
      <td>${p.offered_count}</td>
      <td>${p.active_count}</td>
      <td>${p.delivered_count}</td>
      <td><strong>${money(p.owed_completed)}</strong></td>
      <td>${money(p.committed_active)}</td>
      <td>${money(p.paid_out_total)}<div class="muted">${p.paid_out_count} jobs</div></td>
      <td class="muted">${esc(p.bank_name || "-")}<br>${esc(p.account_holder || "")} ${esc(p.bank_account || "")}<br>Branch: ${esc(p.bank_branch || "-")}</td>
    </tr>
    <tr id="pdetail_${Number(p.id)}" style="display:none"><td colspan="9" style="background:#f8fafc"><div class="muted">Loading dispatches...</div></td></tr>
  `).join("");

  $("poPartnersBody").querySelectorAll("[data-pexpend]").forEach(btn => btn.addEventListener("click", async () => {
    const pid = Number(btn.dataset.pexpend);
    const row = $(`pdetail_${pid}`);
    if (row.style.display !== "none") { row.style.display = "none"; return; }
    row.style.display = "";
    const cell = row.querySelector("td");
    try {
      if (!allDispatchesCache) {
        const d = await api("/dispatches");
        allDispatchesCache = d.dispatches || [];
      }
      const mine = allDispatchesCache.filter(d => Number(d.partner_id) === pid);
      if (!mine.length) { cell.innerHTML = '<div class="muted">No dispatches for this partner yet.</div>'; return; }
      cell.innerHTML = mine.map(d => `
        <div style="display:flex;justify-content:space-between;gap:10px;align-items:center;padding:7px 0;border-bottom:1px solid #edf1f4;font-size:12px;flex-wrap:wrap" data-pdispatch="${Number(d.id)}">
          <div><strong>${esc(d.quote_ref)}</strong> · ${statusPill(d.status)} · Payout <strong>${money(d.partner_payout)}</strong> ${d.paid_out_at ? `<span class="muted">(paid ${esc(fmtDate(d.paid_out_at))})</span>` : '<span class="pill pending">Unpaid</span>'}</div>
          <div style="display:flex;gap:6px">
            <button class="btn btn-outline btn-sm" data-ppay="${Number(d.id)}" data-next="${d.paid_out_at ? "unpay" : "pay"}" type="button">${d.paid_out_at ? "Unmark paid" : "Mark payout paid"}</button>
            <button class="btn btn-outline btn-sm" data-pview="${esc(d.quote_ref)}" type="button">Open order</button>
          </div>
        </div>`).join("");
      cell.querySelectorAll("[data-ppay]").forEach(b => b.addEventListener("click", async () => {
        b.disabled = true;
        try {
          await api("/dispatches/" + Number(b.dataset.ppay), { method: "POST", body: JSON.stringify(b.dataset.next === "pay" ? { mark_paid_out: true, propagate: false } : { paid_out: false, propagate: false }) });
          allDispatchesCache = null;
          await loadPayouts();
          await loadStats();
        } catch (e) {
          b.textContent = e.message.slice(0, 40);
          b.disabled = false;
        }
      }));
      cell.querySelectorAll("[data-pview]").forEach(b => b.addEventListener("click", () => {
        switchTab("orders");
        loadDetail(b.dataset.pview);
      }));
    } catch (e) {
      cell.innerHTML = `<div class="err">${esc(e.message)}</div>`;
    }
  }));
}

function exportPayoutsCsv() {
  const rows = payoutsData?.partners || [];
  if (!rows.length) return;
  const headers = ["partner_code", "partner_type", "contact_name", "company_name", "phone", "status", "offered_count", "active_count", "delivered_count", "owed_completed", "committed_active", "paid_out_total", "base_rate", "per_km_rate", "min_payout", "bank_name", "account_holder", "bank_account", "bank_branch"];
  const escCsv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [headers.join(","), ...rows.map(p => headers.map(h => escCsv(p[h])).join(","))];
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `deliveryspeed-payouts-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ===================== TABS, AUTO-CONNECT, HEARTBEAT ===================== */

function switchTab(name) {
  activeTab = name;
  document.querySelectorAll("#adminTabs .tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
  ["orders", "partners", "providers", "payouts"].forEach(t => {
    const panel = $(`tab-${t}`);
    if (panel) panel.classList.toggle("active", t === name);
  });
  if (name === "orders") {
    setTimeout(() => { try { map && map.invalidateSize(); } catch (_) {} }, 80);
  } else if (name === "partners") {
    loadPartners(true).catch(e => { $("partnersList").innerHTML = `<div class="err">${esc(e.message)}</div>`; });
  } else if (name === "providers") {
    loadProviders(true).catch(e => { $("providersList").innerHTML = `<div class="err">${esc(e.message)}</div>`; });
  } else if (name === "payouts") {
    loadPayouts().catch(e => { $("poPartnersBody").innerHTML = `<tr><td colspan="9" class="err">${esc(e.message)}</td></tr>`; });
  }
}

let retryTimer = null;
let heartbeatTimer = null;

function scheduleReconnect() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    loadAll();
  }, 3000);
}

async function loadAll() {
  const results = await Promise.allSettled([loadStats(), loadQuotes(), loadPricing()]);
  const failed = results.find(r => r.status === "rejected");
  const fatal = results[0].status === "rejected" || results[1].status === "rejected";
  if (!fatal) {
    setConn(true, "Connected");
    if (failed) {
      $("authMsg").textContent = "Connected. Some optional data failed to load; retrying automatically.";
      $("authMsg").className = "login-note muted";
      scheduleReconnect();
    } else {
      $("authMsg").textContent = "Connected automatically. Orders are live from Supabase.";
      $("authMsg").className = "login-note ok";
    }
  } else {
    setConn(false, "Reconnecting...");
    $("authMsg").textContent = "Reconnecting automatically... (" + (failed.reason?.message || "network error") + ")";
    $("authMsg").className = "login-note muted";
    scheduleReconnect();
  }
}

$("adminTabs").querySelectorAll(".tab-btn").forEach(b => b.addEventListener("click", () => switchTab(b.dataset.tab)));
$("refreshBtn").addEventListener("click", () => {
  if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
  loadAll();
  if (selectedRef) loadDetail(selectedRef, true);
  if (activeTab === "partners") loadPartners(true).catch(() => {});
  if (activeTab === "providers") loadProviders(true).catch(() => {});
  if (activeTab === "payouts") loadPayouts().catch(() => {});
});
$("copyStatusBtn").addEventListener("click", async (ev) => {
  const text = `URL: ${SUPABASE_URL}\nBadge: ${$("connBadge").textContent}\nStatus: ${$("authMsg").textContent}\nPage: ${window.location.href}`;
  try { await navigator.clipboard.writeText(text); ev.target.textContent = "Copied"; setTimeout(() => ev.target.textContent = "Copy status", 1500); } catch (_) { prompt("Copy status:", text); }
});
$("statusFilter").addEventListener("change", () => loadQuotes().catch(e => { $("authMsg").textContent = "Error: " + e.message; $("authMsg").className = "login-note err"; }));
$("searchBox").addEventListener("input", renderQuotes);
$("saveTrackingBtn").addEventListener("click", saveTracking);
$("dGeoFind").addEventListener("click", findAddressOnMap);
$("dGeoSearch").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); findAddressOnMap(); } });
["dLat", "dLng"].forEach(id => $(id).addEventListener("change", () => {
  const lat = Number($("dLat").value);
  const lng = Number($("dLng").value);
  if (Number.isFinite(lat) && Number.isFinite(lng) && $("dLat").value.trim() && $("dLng").value.trim()) {
    setPin(lat, lng, $("dLocation").value || "");
  }
}));
$("loadPricingBtn").addEventListener("click", () => loadPricing().catch(e => setMsg($("pricingMsg"), e.message, "err")));
$("savePricingBtn").addEventListener("click", () => savePricing().catch(e => setMsg($("pricingMsg"), e.message, "err")));

$("asgPartnerSel").addEventListener("change", () => updateInternalEstimate(true));
$("asgIntPayout").addEventListener("input", () => { /* manual override preserved */ });
$("assignInternalBtn").addEventListener("click", assignInternal);
$("asgExtProvider").addEventListener("change", updateExtModeUi);
$("asgExtMode").addEventListener("change", updateExtModeUi);
$("getRateBtn").addEventListener("click", getProviderRateQuote);
$("assignExtBtn").addEventListener("click", assignExternal);

$("refreshPartnersBtn").addEventListener("click", () => loadPartners(true).catch(() => {}));
$("toggleAddPartnerBtn").addEventListener("click", () => {
  const box = $("addPartnerBox");
  box.style.display = box.style.display === "none" ? "block" : "none";
});
$("addPartnerForm").addEventListener("submit", createPartnerManual);
$("pStatusFilter").addEventListener("change", renderPartners);
$("pSearchInput").addEventListener("input", renderPartners);

$("refreshProvidersBtn").addEventListener("click", () => loadProviders(true).catch(() => {}));
$("copyPsWebhook").addEventListener("click", (ev) => copyText($("psWebhookUrl").value, ev.currentTarget));

$("refreshPayoutsBtn").addEventListener("click", () => loadPayouts().catch(() => {}));
$("exportPayoutsBtn").addEventListener("click", exportPayoutsCsv);

initMap();
loadAll();
heartbeatTimer = setInterval(() => {
  loadStats().then(() => {
    setConn(true, "Connected");
    if (activeTab === "orders" && !selectedRef) {
      // Only refresh the non-edited orders list if admin is not typing in search/status.
      const active = document.activeElement;
      if (active !== $("searchBox") && active !== $("statusFilter")) loadQuotes().catch(() => {});
    }
  }).catch(scheduleReconnect);
}, 30000);
