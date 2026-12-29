const $ = (id) => document.getElementById(id);
const scheduleIdle = window.requestIdleCallback || (fn => setTimeout(fn, 300));
const yearEl = $("year");
if (yearEl) yearEl.textContent = new Date().getFullYear();

const nav = $("navlinks");
const menuBtn = $("menuBtn");
if (nav && menuBtn) {
  menuBtn.addEventListener("click", () => nav.classList.toggle("open"));
  nav.querySelectorAll("a").forEach(a => a.addEventListener("click", () => nav.classList.remove("open")));
}

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
let motionApi = null;
let heroVisible = true;

(() => {
  const heroPanel = document.querySelector(".hero-panel");
  if (!heroPanel) return;
  const slides = [...document.querySelectorAll("#heroSlides img")];
  const dots = [...document.querySelectorAll(".slide-dots button")];
  const slideTitle = $("heroSlideTitle");
  const slideSub = $("heroSlideSub");
  const captions = [
    ["Your delivery, in motion.", "Book, track and stay informed."],
    ["Careful handling at every stop.", "Local collection and sorting."],
    ["Local and international routes.", "Parcels and cargo, door to door."]
  ];
  let current = 0;
  let carouselTimer = null;
  const hasCarousel = slides.length > 1 && dots.length === slides.length && slideTitle && slideSub;

  function showSlide(next) {
    if (next === current) return;
    const prev = current;
    current = next;
    dots.forEach((d, i) => d.classList.toggle("active", i === current));
    slideTitle.textContent = captions[current][0];
    slideSub.textContent = captions[current][1];
    if (motionApi) {
      motionApi.animate(slides[prev], { opacity: 0, scale: 1.03 }, { duration: 0.5, ease: "easeInOut" });
      motionApi.animate(slides[current], { opacity: 1, scale: 1 }, { duration: 0.65, ease: [0.22, 1, 0.36, 1] });
    } else {
      slides[prev].classList.remove("is-active");
      slides[current].classList.add("is-active");
    }
  }
  function startCarousel() {
    if (reduceMotion || !hasCarousel || carouselTimer || !heroVisible || document.hidden) return;
    carouselTimer = setInterval(() => showSlide((current + 1) % slides.length), 5000);
  }
  function stopCarousel() {
    if (carouselTimer) clearInterval(carouselTimer);
    carouselTimer = null;
  }
  if (hasCarousel) {
    dots.forEach((dot, i) => dot.addEventListener("click", () => {
      showSlide(i);
      stopCarousel();
      startCarousel();
    }));
    scheduleIdle(() => {
      slides.slice(1).forEach(img => { if (img.dataset.src && !img.src) img.src = img.dataset.src; });
    });
  }

  const video = heroPanel.querySelector(".hero-video");
  const videoToggle = heroPanel.querySelector(".hero-video-toggle");
  const playVideo = () => { if (video && heroVisible && !document.hidden && !reduceMotion) video.play().catch(() => {}); };
  const pauseVideo = () => { if (video) video.pause(); };
  const syncToggle = () => {
    if (!videoToggle || !video) return;
    const paused = video.paused || reduceMotion;
    videoToggle.setAttribute("aria-label", paused ? "Play background video" : "Pause background video");
    videoToggle.setAttribute("title", paused ? "Play background video" : "Pause background video");
    videoToggle.classList.toggle("is-paused", paused);
  };
  if (video) {
    if (reduceMotion) { video.removeAttribute("autoplay"); pauseVideo(); }
    else playVideo();
    video.addEventListener("play", syncToggle);
    video.addEventListener("pause", syncToggle);
    syncToggle();
    if (videoToggle) videoToggle.addEventListener("click", () => {
      if (reduceMotion) return;
      if (video.paused) playVideo(); else pauseVideo();
      syncToggle();
    });
  }
  if (videoToggle && reduceMotion) videoToggle.style.display = "none";

  new IntersectionObserver(entries => {
    heroVisible = entries[0].isIntersecting;
    if (heroVisible) { startCarousel(); playVideo(); }
    else { stopCarousel(); pauseVideo(); }
  }, { threshold: 0.15 }).observe(heroPanel);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { stopCarousel(); pauseVideo(); }
    else { startCarousel(); playVideo(); }
  });
})();

const SUPABASE_URL = (window.DELIVERYSPEED_SUPABASE_URL || import.meta.env.VITE_SUPABASE_URL || "https://mnmnsrzebufydycdbvjj.supabase.co").replace(/\/$/, "");
const SUPABASE_ANON_KEY = window.DELIVERYSPEED_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1ubW5zcnplYnVmeWR5Y2RidmpqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgxOTQzMDQsImV4cCI6MjExMzc3MDMwNH0.tiWQrxi7mgMA1FBsmXATmvo_Jx7cbAfkf6NpA4-MG0U";
const API_BASE = (window.DELIVERYSPEED_API_BASE || localStorage.getItem("ds_api_base") || import.meta.env.VITE_API_BASE || "").replace(/\/$/, ""); // optional legacy Node API
function fnUrl(name) {
  if (SUPABASE_URL) return `${SUPABASE_URL}/functions/v1/${name}`;
  const legacy = { quote: "/api/quote", booking: "/api/booking" };
  return API_BASE ? `${API_BASE}${legacy[name] || "/api/" + name}` : "";
}
function apiHeaders(extra = {}) {
  const h = { "Content-Type": "application/json", ...extra };
  if (SUPABASE_ANON_KEY) { h["apikey"] = SUPABASE_ANON_KEY; h["Authorization"] = `Bearer ${SUPABASE_ANON_KEY}`; }
  return h;
}

const pricingFallback = {
  currency: "ZAR",
  currencySymbol: "R",
  baseFee: 50,
  perKmRate: 12,
  minimumCharge: 120,
  serviceRates: {
    "Local Delivery": { perKm: 12, baseFee: 50, minCharge: 120 },
    "Same-Day Express": { perKm: 16, baseFee: 90, minCharge: 180 },
    "International Shipping": { perKm: 0, baseFee: 350, minCharge: 350, flat: true },
    "Air Freight": { perKm: 0, baseFee: 650, minCharge: 650, flat: true },
    "Business Delivery": { perKm: 11, baseFee: 60, minCharge: 140 },
    "Cargo Solutions": { perKm: 18, baseFee: 150, minCharge: 300 }
  },
  parcelSurcharges: { "Documents": 0, "Small parcel": 0, "Box / package": 60, "Large parcel": 150, "Commercial cargo": 350, "Other": 80 },
  vehicleSurcharges: { "Motorbike": 0, "Car / Bakkie": 80, "Van / Truck": 250 },
  speedOptions: { "Standard": { type: "multiplier", value: 1 }, "Same-Day Express": { type: "multiplier", value: 1.5 }, "Economy (2-3 days)": { type: "multiplier", value: 0.9 } },
  extraStopFee: 60,
  internationalHandlingFee: 250,
  vatPercent: 0
};

let CUR = { code: "ZAR", sym: "R" };
let MAP_DEFAULT = { center: [-26.2041, 28.0473], zoom: 6 };
const CURRENCY_NAMES = { ZAR: "South African Rand", NGN: "Nigerian Naira", USD: "US Dollar", GBP: "British Pound", EUR: "Euro" };
function setCurrency(code, sym) {
  if (code && /^[A-Za-z]{3}$/.test(String(code))) CUR.code = String(code).toUpperCase();
  if (sym) CUR.sym = String(sym);
  else CUR.sym = CUR.code === "NGN" ? "₦" : (CUR.code === "ZAR" ? "R" : CUR.code + " ");
  pricingFallback.currency = CUR.code;
  pricingFallback.currencySymbol = CUR.sym;
  const isNg = CUR.code === "NGN";
  MAP_DEFAULT = isNg ? { center: [9.082, 8.6753], zoom: 6 } : { center: [-26.2041, 28.0473], zoom: 6 };
  const setPh = (id, v) => { const el = document.getElementById(id); if (el) el.placeholder = v; };
  setPh("from", isNg ? "e.g. Lekki Phase 1, Lagos" : "e.g. Benoni, Gauteng");
  setPh("to", isNg ? "e.g. Wuse 2, Abuja" : "e.g. Sandton, Johannesburg");
  setPh("phone", isNg ? "+234..." : "+27...");
  document.querySelectorAll("[data-cur-region]").forEach(el => {
    el.textContent = isNg ? "Nigeria · Local & international courier" : "South Africa · Local & international courier";
  });
  document.querySelectorAll("[data-cur-code]").forEach(el => { el.textContent = CUR.code; });
  document.querySelectorAll("[data-cur-sym]").forEach(el => { el.textContent = CUR.sym; });
  document.querySelectorAll("[data-cur-full]").forEach(el => { el.textContent = CURRENCY_NAMES[CUR.code] || CUR.code; });
  document.querySelectorAll("[data-cur-channels]").forEach(el => {
    el.textContent = CUR.code === "NGN"
      ? "Card (Visa / Mastercard / Verve), Bank Transfer, USSD"
      : "Card (Visa / Mastercard), Instant EFT, Apple Pay, Google Pay, Capitec Pay";
  });
  const setText = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  if (CUR.code === "NGN") {
    setText("psM1Title", "Card payment");
    setText("psM1Desc", "Visa, Mastercard & Verve");
    setText("psM2Title", "Bank Transfer");
    setText("psM2Desc", "Paystack generates account details for you");
    setText("psM3Title", "USSD & Bank");
    setText("psM3Desc", "Pay via USSD code or bank app");
  } else {
    setText("psM1Title", "Card payment");
    setText("psM1Desc", "Visa & Mastercard");
    setText("psM2Title", "Bank / EFT");
    setText("psM2Desc", "Instant EFT & bank transfer options");
    setText("psM3Title", "More options");
    setText("psM3Desc", "Apple Pay, Google Pay, Capitec Pay");
  }
}
function initCurrencyConfig() {
  fetch(fnUrl("quote") + "/pricing-config", { headers: apiHeaders() })
    .then(r => r.ok ? r.json() : null)
    .then(cfg => { if (cfg && cfg.currency) setCurrency(cfg.currency, cfg.currencySymbol); })
    .catch(() => {});
}
initCurrencyConfig();

function money(n) { return CUR.sym + Number(n || 0).toFixed(2); }
function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

function calculateQuoteLocal(input, config) {
  const svc = config.serviceRates[input.serviceType] || {};
  const baseFee = Number(svc.baseFee ?? config.baseFee);
  const perKm = Number(svc.perKm ?? config.perKmRate);
  const minCharge = Number(svc.minCharge ?? config.minimumCharge);
  const isFlat = Boolean(svc.flat);
  const distanceKm = Math.max(0, Number(input.distanceKm) || 0);
  const distanceFee = isFlat ? 0 : round2(distanceKm * perKm);
  const parcelSurcharge = Number(config.parcelSurcharges[input.parcelType] ?? 0);
  const vehicleSurcharge = Number(config.vehicleSurcharges[input.vehicle] ?? 0);
  const stopsFee = round2(Math.max(0, Number(input.extraStops) || 0) * (config.extraStopFee || 0));
  const internationalFee = isFlat ? Number(config.internationalHandlingFee || 0) : 0;
  let subtotal = round2(baseFee + distanceFee + parcelSurcharge + vehicleSurcharge + stopsFee + internationalFee);
  const speedOpt = (config.speedOptions && config.speedOptions[input.speed]) || { type: "multiplier", value: 1 };
  if (speedOpt.type === "multiplier") subtotal = round2(subtotal * Number(speedOpt.value));
  const vat = round2(subtotal * (Number(config.vatPercent || 0) / 100));
  let total = round2(subtotal + vat);
  if (total < minCharge) total = minCharge;
  return { currency: config.currency || CUR.code, distanceKm: round2(distanceKm), breakdown: { baseFee, distanceFee, parcelSurcharge, vehicleSurcharge, extraStopsFee: stopsFee, internationalHandlingFee: internationalFee, subtotal, vat, vatPercent: Number(config.vatPercent || 0) }, total, isFlat, pricingMode: "hybrid" };
}

function readQuoteForm() {
  return {
    customerName: document.getElementById("sender").value.trim(),
    customerPhone: document.getElementById("phone").value.trim(),
    customerEmail: document.getElementById("email").value.trim(),
    serviceType: document.getElementById("service").value,
    pickupAddress: document.getElementById("from").value.trim(),
    dropoffAddress: document.getElementById("to").value.trim(),
    parcelType: document.getElementById("parcel").value,
    vehicle: document.getElementById("vehicle").value,
    speed: document.getElementById("speed").value,
    extraStops: Number(document.getElementById("extraStops").value || 0),
    weight: document.getElementById("weight").value.trim(),
    distanceKm: parseFloat(document.getElementById("distanceManual").value),
    notes: document.getElementById("notes").value.trim()
  };
}

function validateQuoteForm(f) {
  const missing = [];
  if (!f.customerName) missing.push("name");
  if (!f.customerPhone) missing.push("phone");
  if (!f.customerEmail) missing.push("email");
  if (!f.serviceType) missing.push("service");
  if (!f.pickupAddress) missing.push("pickup location");
  if (!f.dropoffAddress) missing.push("destination");
  if (!f.parcelType) missing.push("parcel type");
  return missing;
}

let currentQuote = null;
function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c])); }

function renderQuote(quote, meta = {}) {
  const box = $("quoteResult");
  if (!box) return;
  box.style.display = "block";
  document.getElementById("quoteRefLabel").textContent = meta.ref ? `Quote ${meta.ref}` : "DeliverySPEED Quote (estimate)";
  document.getElementById("quoteTotal").textContent = money(quote.total);
  const rows = [
    ["Pickup location", meta.pickupAddress || "-"],
    ["Delivery destination", meta.dropoffAddress || "-"],
    ["Parcel type", meta.parcelType || "-"],
    ["Delivery option", meta.speed || "Standard"],
    ["Distance", (Number.isFinite(quote.distanceKm) ? quote.distanceKm.toFixed(1) : "-") + " km" + (quote.isFlat ? " (flat route)" : "")]
  ];
  if (meta.durationMin) rows.push(["Estimated travel time", meta.durationMin + " min"]);
  document.getElementById("quoteMeta").innerHTML = rows.map(([k,v]) => `<div class="qmeta"><span>${k}</span><strong>${escapeHtml(String(v))}</strong></div>`).join("");
  const b = quote.breakdown || {};
  const lines = [
    ["Base fee", b.baseFee], ["Distance fee", b.distanceFee], ["Parcel surcharge", b.parcelSurcharge],
    ["Vehicle surcharge", b.vehicleSurcharge], ["Extra stops", b.extraStopsFee],
    ["International handling", b.internationalHandlingFee], ["Subtotal", b.subtotal]
  ];
  if (Number(b.vat) > 0) lines.push([`VAT (${b.vatPercent}%)`, b.vat]);
  lines.push(["TOTAL TO PAY", quote.total, true]);
  document.getElementById("quoteBreakdown").innerHTML = lines
    .filter(([,v,force]) => force || Number(v) !== 0)
    .map(([k,v,force]) => `<div class="qline ${force ? "total" : ""}"><span>${k}</span><strong>${money(v)}</strong></div>`)
    .join("");
}

function setNotice(msg, kind) {
  const el = $("quoteNotice");
  if (!el) return;
  el.textContent = msg;
  el.className = "notice " + (kind || "");
}

async function getServerQuote(form) {
  const url = fnUrl("quote");
  if (!url) throw new Error("Quote service not configured. Set window.DELIVERYSPEED_SUPABASE_URL and DELIVERYSPEED_SUPABASE_ANON_KEY.");
  const resp = await fetch(url, {
    method: "POST",
    headers: apiHeaders(),
    body: JSON.stringify({
      pickupAddress: form.pickupAddress, dropoffAddress: form.dropoffAddress,
      serviceType: form.serviceType, parcelType: form.parcelType, vehicle: form.vehicle,
      speed: form.speed, extraStops: form.extraStops, customerName: form.customerName,
      customerPhone: form.customerPhone, customerEmail: form.customerEmail, notes: form.notes
    })
  });
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) throw new Error(data.detail || data.error || "Quote request failed");
  if (data.currency) setCurrency(data.currency, data.currencySymbol);
  return data;
}

function getLocalBookings() {
  try { return JSON.parse(localStorage.getItem("ds_demo_bookings") || "[]"); } catch (_) { return []; }
}
function setLocalBookings(list) {
  try { localStorage.setItem("ds_demo_bookings", JSON.stringify(list.slice(-20))); } catch (_) {}
}
function saveLocalQuote(quote, form, statusOverride) {
  const list = getLocalBookings();
  const ref = quote.ref;
  const rec = {
    ref, sender: form.customerName, phone: form.customerPhone, email: form.customerEmail,
    service: form.serviceType, from: form.pickupAddress, to: form.dropoffAddress,
    total: quote.total, currency: quote.currency || CUR.code, distanceKm: quote.distanceKm,
    status: statusOverride || (quote.localEstimate ? "Local estimate (not paid)" : "Quoted - awaiting payment"),
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
  };
  const i = list.findIndex(x => x.ref === ref);
  if (i >= 0) list[i] = { ...list[i], ...rec }; else list.push(rec);
  setLocalBookings(list);
  renderMyBookings();
}
function renderMyBookings() {
  const wrap = document.getElementById("myBookingsList");
  if (!wrap) return;
  const items = getLocalBookings().slice().reverse();
  if (!items.length) { wrap.innerHTML = '<div class="muted" style="font-size:12px">No bookings saved on this device yet.</div>'; return; }
  wrap.innerHTML = items.map(item => `
    <div class="booking-chip">
      <div><strong>${escapeHtml(item.ref || "-")}</strong><span>${escapeHtml(item.from || "-")} -> ${escapeHtml(item.to || "-")} | ${escapeHtml(item.status || "-")}</span></div>
      <div class="booking-chip-actions">
        <button class="chip-btn" type="button" data-track="${escapeHtml(item.ref || "")}">Track</button>
        <button class="chip-btn" type="button" data-copy="${escapeHtml(item.ref || "")}">Copy ID</button>
      </div>
    </div>`).join("");
  wrap.querySelectorAll("[data-track]").forEach(btn => btn.addEventListener("click", () => {
    const ref = btn.getAttribute("data-track") || "";
    const ti = $("trackingNumber");
    if (ti) ti.value = ref;
    trackByRef(ref);
  }));
  wrap.querySelectorAll("[data-copy]").forEach(btn => btn.addEventListener("click", async () => {
    const ref = btn.getAttribute("data-copy") || "";
    try { await navigator.clipboard.writeText(ref); btn.textContent = "Copied"; setTimeout(()=>btn.textContent="Copy ID",1200); } catch (_) {}
  }));
}

async function handleCalculate() {
  const form = readQuoteForm();
  const missing = validateQuoteForm(form);
  if (missing.length) { setNotice("Please complete: " + missing.join(", ") + ".", "warn"); return null; }
  const calcBtn = $("calcQuoteBtn");
  const payBtn = $("bookPayBtn");
  if (calcBtn) calcBtn.disabled = true;
  if (payBtn) payBtn.disabled = true;
  setNotice("Calculating distance and delivery price...", "");
  try {
    const data = await getServerQuote(form);
    currentQuote = data;
    renderQuote(data, { ...form, ref: data.ref, durationMin: data.durationMin });
    const confirmBtn = document.getElementById("confirmBookingBtn"); if (confirmBtn) confirmBtn.disabled = false;
    confirmBtn.textContent = "Confirm booking";
    setNotice(`Quote ${data.ref} ready. Distance ${Number(data.distanceKm).toFixed(1)} km. Total ${money(data.total)}.`, "ok");
    saveLocalQuote(data, form);
    showPaystackBox(data.ref, data.total, form.customerEmail);
    return data;
  } catch (err) {
    const needsDistance = !Number.isFinite(form.distanceKm) || form.distanceKm <= 0;
    if (needsDistance) {
      setNotice("Could not calculate road distance automatically (" + err.message + "). Enter distance (km) for an estimate, or connect the API server.", "warn");
      const cb = document.getElementById("confirmBookingBtn"); if (cb) cb.disabled = true;
      currentQuote = null;
      return null;
    }
    const local = calculateQuoteLocal(form, pricingFallback);
    const ref = "DS" + Date.now().toString().slice(-7);
    currentQuote = { ...local, ref, localEstimate: true, ...form };
    renderQuote(local, { ...form, ref: ref + " (estimate)" });
    const cb = document.getElementById("confirmBookingBtn"); if (cb) cb.disabled = true;
    setNotice("Showing a local estimate only (quote server unavailable). Reconnect to get an official payable quote.", "warn");
    saveLocalQuote(currentQuote, form);
    return currentQuote;
  } finally {
    if (calcBtn) calcBtn.disabled = false;
    if (payBtn) payBtn.disabled = false;
  }
}

async function handleConfirmBooking() {
  if (!currentQuote || !currentQuote.ref || currentQuote.localEstimate) {
    setNotice("Please calculate an official quote first (server connection required).", "warn"); return;
  }
  const btn = $("confirmBookingBtn");
  if (!btn) return;
  btn.disabled = true; btn.textContent = "Confirming booking...";
  try {
    const url = fnUrl("booking");
    if (!url) throw new Error("Booking service not configured.");
    const resp = await fetch(url, {
      method: "POST", headers: apiHeaders(), body: JSON.stringify({ ref: currentQuote.ref })
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw new Error(data.error || data.detail || "Could not confirm booking");
    const box = $("bookingSuccess");
    if (box) box.style.display = "block";
    box.innerHTML = "<strong>Booking confirmed.</strong><br>Your tracking number: <strong>" + escapeHtml(currentQuote.ref) + "</strong> <button class='copy-ref-btn' type='button' id='copyBookingRef'>Copy tracking ID</button><br>Total: <strong>" + money(currentQuote.total) + "</strong>. Status: <strong>" + escapeHtml(String(data.status || "confirmed").replace(/_/g, " ")) + "</strong>.<div style='margin-top:10px'><button class='btn btn-orange btn-sm' type='button' id='successPayBtn'>Pay " + money(currentQuote.total) + " securely with Paystack →</button></div>";
    document.getElementById("copyBookingRef")?.addEventListener("click", async (ev) => { try { await navigator.clipboard.writeText(currentQuote.ref); ev.target.textContent = "Copied"; } catch (_) {} });
    document.getElementById("successPayBtn")?.addEventListener("click", () => {
      showPaystackBox(currentQuote.ref, currentQuote.total, readQuoteForm().customerEmail);
      startPaystackCheckout(currentQuote.ref, document.getElementById("psEmail").value.trim(), document.getElementById("payNotice"), document.getElementById("payNowBtn"));
    });
    setNotice(`Booking ${currentQuote.ref} confirmed. Complete payment via Paystack below or pay later from Track Parcel.`, "ok");
    saveLocalQuote(currentQuote, readQuoteForm(), "Confirmed - payment due");
    showPaystackBox(currentQuote.ref, currentQuote.total, readQuoteForm().customerEmail);
    $("paystackBox")?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
  } catch (err) {
    setNotice("Booking could not be confirmed: " + err.message, "warn");
  } finally {
    btn.disabled = false; btn.textContent = "Confirm booking";
  }
}

$("calcQuoteBtn")?.addEventListener("click", () => handleCalculate());
$("bookingForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = await handleCalculate();
  if (q && !q.localEstimate) {
    const box = $("bookingSuccess");
    if (box) {
      box.style.display = "block";
      box.innerHTML = "<strong>Quote ready.</strong><br>Your tracking number: <strong>" + escapeHtml(q.ref) + "</strong> <button class='copy-ref-btn' type='button' id='copyQuoteRef'>Copy tracking ID</button><br>Total <strong>" + money(q.total) + "</strong>. Review the breakdown below and click <strong>Confirm booking</strong>.";
      document.getElementById("copyQuoteRef")?.addEventListener("click", async (ev) => { try { await navigator.clipboard.writeText(q.ref); ev.target.textContent = "Copied"; } catch (_) {} });
      box.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "nearest" });
    }
  }
});
$("confirmBookingBtn")?.addEventListener("click", handleConfirmBooking);

renderMyBookings();

function psFnUrl(name) {
  return `${SUPABASE_URL}/functions/v1/${name}`;
}

function markLocalBookingPaid(ref) {
  try {
    const list = getLocalBookings();
    const item = list.find(x => (x.ref || "").toUpperCase() === String(ref || "").toUpperCase());
    if (item) { item.status = "Paid"; item.updatedAt = new Date().toISOString(); setLocalBookings(list); renderMyBookings(); }
  } catch (_) {}
}

function savedEmailForRef(ref) {
  try {
    const item = getLocalBookings().find(x => (x.ref || "").toUpperCase() === String(ref || "").toUpperCase());
    return item && item.email ? String(item.email) : "";
  } catch (_) { return ""; }
}

function showPaystackBox(ref, total, email) {
  const box = $("paystackBox");
  if (!box || !ref) return;
  box.style.display = "block";
  box.dataset.ref = ref;
  const amountEl = $("psAmount");
  if (amountEl) amountEl.textContent = money(total);
  const emailInput = $("psEmail");
  const btn = $("payNowBtn");
  if (!emailInput || !btn) return;
  if (email) emailInput.value = email;
  else if (!emailInput.value) emailInput.value = savedEmailForRef(ref) || ($("email")?.value.trim() || "");
  btn.disabled = false;
  btn.textContent = "Pay " + money(total) + " with Paystack";
}

let paystackScriptPromise = null;
let activePopInstance = null;
const payPollers = new Map();

function loadPaystackInlineJs() {
  if (window.PaystackPop) return Promise.resolve(window.PaystackPop);
  if (paystackScriptPromise) return paystackScriptPromise;
  paystackScriptPromise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      paystackScriptPromise = null;
      reject(new Error("Paystack checkout script timed out loading"));
    }, 15000);
    const finish = (fn, arg) => { clearTimeout(timer); fn(arg); };
    const existing = document.querySelector('script[data-paystack-inline="v2"]');
    if (existing) {
      existing.addEventListener("load", () => finish(resolve, window.PaystackPop), { once: true });
      existing.addEventListener("error", () => finish(reject, new Error("Paystack checkout script failed to load")), { once: true });
      return;
    }
    const s = document.createElement("script");
    s.src = "https://js.paystack.co/v2/inline.js";
    s.async = true;
    s.dataset.paystackInline = "v2";
    s.onload = () => finish(resolve, window.PaystackPop);
    s.onerror = () => { paystackScriptPromise = null; finish(reject, new Error("Paystack checkout script could not be loaded (check your connection or ad blocker).")); };
    document.head.appendChild(s);
  });
  return paystackScriptPromise;
}

function stopPaystackPoller(ref) {
  const key = String(ref || "").toUpperCase();
  const timer = payPollers.get(key);
  if (timer) { clearInterval(timer); payPollers.delete(key); }
}

async function fetchPaystackVerify(reference) {
  const resp = await fetch(psFnUrl("paystack-verify"), {
    method: "POST",
    headers: apiHeaders(),
    body: JSON.stringify({ reference })
  });
  const data = await resp.json().catch(() => ({}));
  return { ok: resp.ok, data };
}

function applyInlinePaymentPaid(ref, verifyData, setPayMsg) {
  stopPaystackPoller(ref);
  markLocalBookingPaid(ref);
  const amountText = verifyData && verifyData.amount != null ? money(verifyData.amount) : "";
  const channelText = verifyData && verifyData.channel ? " Method: " + String(verifyData.channel) + "." : "";
  setPayMsg("Payment confirmed!" + (amountText ? " Amount paid: " + amountText + "." : "") + channelText + " Booking " + ref + " is paid.", "ok");
  const payBox = document.getElementById("paystackBox");
  if (payBox && payBox.dataset.ref === ref) {
    const b = document.getElementById("payNowBtn");
    if (b) { b.disabled = true; b.textContent = "Paid ✓"; }
  }
  const successPayBtn = document.getElementById("successPayBtn");
  if (successPayBtn && payBox && payBox.dataset.ref === ref) { successPayBtn.disabled = true; successPayBtn.textContent = "Paid ✓"; }
  const trackLink = $("trackResult")
    ? ""
    : ' <a class="chip-btn" href="/tracking.html?ref=' + encodeURIComponent(ref) + '">View live tracking →</a>';
  try {
    setCallbackBanner(
      "<strong>Payment confirmed via Paystack!</strong> " + (amountText ? "Amount: <strong>" + amountText + "</strong>. " : "") +
      "Tracking ID: <strong>" + escapeHtml(ref) + "</strong>." + trackLink,
      "paid"
    );
  } catch (_) {}
  trackByRef(ref);
}

async function checkPaymentNow(ref, payReference, setPayMsg) {
  setPayMsg("Checking payment status with Paystack...", "");
  try {
    const { data } = await fetchPaystackVerify(payReference);
    if (data && data.ok && data.paid) {
      applyInlinePaymentPaid(ref, data, setPayMsg);
      return true;
    }
    setPayMsg("Payment for " + ref + " is not confirmed yet. If you just made a bank transfer, Paystack may still be confirming it — click 'Check payment status' again shortly.", "warn");
  } catch (err) {
    setPayMsg("Could not reach payment verification: " + err.message + ". Please try again shortly.", "warn");
  }
  return false;
}

function startPaystackPolling(ref, payReference, setPayMsg, attempts = 18) {
  stopPaystackPoller(ref);
  let count = 0;
  let checking = false;
  const tick = async () => {
    if (checking) return;
    checking = true;
    count += 1;
    try {
      const { data } = await fetchPaystackVerify(payReference);
      if (data && data.ok && data.paid) {
        applyInlinePaymentPaid(ref, data, setPayMsg);
        return;
      }
    } catch (_) {} finally {
      checking = false;
    }
    if (count >= attempts) stopPaystackPoller(ref);
  };
  const timer = setInterval(tick, 10000);
  payPollers.set(String(ref).toUpperCase(), timer);
  tick();
}

function renderInlinePayStatus(targetNotice, msg, kind, payReference, ref, extraButtonsHtml) {
  if (!targetNotice) return;
  targetNotice.className = "notice small " + (kind || "");
  targetNotice.innerHTML = escapeHtml(msg) +
    '<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:8px">' +
    '<button class="chip-btn" type="button" data-ps-check="' + escapeHtml(payReference) + '">Check payment status</button>' +
    (extraButtonsHtml || "") +
    '</div>';
  targetNotice.querySelector("[data-ps-check]")?.addEventListener("click", () => {
    checkPaymentNow(ref, payReference, (m, k) => renderInlinePayStatus(targetNotice, m, k, payReference, ref, extraButtonsHtml));
  });
}

function disposeActivePaystackPop() {
  if (!activePopInstance) return;
  try { activePopInstance.checkoutIframe?.remove(); } catch (_) {}
  try { activePopInstance.backgroundIframe?.remove(); } catch (_) {}
  activePopInstance = null;
}

async function startPaystackCheckout(refInput, email, noticeEl, btnEl) {
  const ref = String(refInput || "").trim().toUpperCase();
  const targetNotice = noticeEl || document.getElementById("payNotice");
  const btn = btnEl || document.getElementById("payNowBtn");
  const setPayMsg = (msg, kind) => {
    if (!targetNotice) return;
    targetNotice.textContent = msg;
    targetNotice.className = "notice small " + (kind || "");
  };
  if (!ref) { setPayMsg("A booking reference is required before paying.", "warn"); return; }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setPayMsg("Please enter a valid email address for your Paystack payment receipt.", "warn");
    return;
  }
  const originalLabel = btn ? btn.textContent : "Pay with Paystack";
  let keepDisabled = false;
  if (btn) { btn.disabled = true; btn.textContent = "Preparing Paystack checkout..."; }
  setPayMsg("Preparing secure Paystack checkout on this page...", "");
  try {
    const resp = await fetch(psFnUrl("paystack-initiate"), {
      method: "POST",
      headers: apiHeaders(),
      body: JSON.stringify({ ref, email, origin: window.location.origin })
    });
    const data = await resp.json().catch(() => ({}));
    if (resp.ok && (data.access_code || data.authorization_url)) {
      try { sessionStorage.setItem("ds_last_pay_ref", ref); } catch (_) {}
      const payReference = String(data.reference || ref);
      const setStatus = (m, k, extra) => renderInlinePayStatus(targetNotice, m, k, payReference, ref, extra);

      if (data.access_code) {
        try {
          await loadPaystackInlineJs();
          disposeActivePaystackPop();
          const pop = new window.PaystackPop();
          activePopInstance = pop;
          const restoreBtn = () => {
            if (!btn) return;
            btn.disabled = false;
            btn.textContent = originalLabel || ("Pay " + money(data.amount) + " with Paystack");
          };
          const onPaidFlow = async (callbackPayload) => {
            stopPaystackPoller(ref);
            const cbRef = callbackPayload && typeof callbackPayload === "object"
              ? (callbackPayload.reference || callbackPayload.trxref || payReference)
              : payReference;
            setPayMsg("Confirming your payment with our server...", "");
            try {
              const { data: vd } = await fetchPaystackVerify(cbRef || payReference);
              if (vd && vd.ok && vd.paid) {
                applyInlinePaymentPaid(ref, vd, setPayMsg);
                restoreBtn();
                if (btn) { btn.textContent = "Paid ✓"; btn.disabled = true; }
                return;
              }
            } catch (_) {}
            setStatus("Paystack received your payment action — waiting for final confirmation on our server. Bank transfers can take a moment to reflect.", "warn");
            startPaystackPolling(ref, payReference, setPayMsg, 24);
            restoreBtn();
          };

          await Promise.resolve(pop.newTransaction({
            accessCode: data.access_code,
            onLoad: () => { restoreBtn(); },
            onSuccess: (payload) => { onPaidFlow(payload); },
            onCancel: () => {
              restoreBtn();
              setStatus("Payment window closed — reopen checkout anytime with the button, or check payment status below.", "", "");
              startPaystackPolling(ref, payReference, setStatus, 6);
            },
            onError: (err) => {
              restoreBtn();
              const detail = (err && (err.message || err.error)) || "Paystack could not open checkout";
              setStatus("Checkout message: " + detail + ". Please try again or check payment status.", "warn");
            },
            onBankTransferConfirmationPending: () => {
              restoreBtn();
              setStatus("Bank transfer initiated — transfer the exact amount to the Paystack account details provided. This page updates automatically once Paystack confirms it (or click 'Check payment status').", "warn");
              startPaystackPolling(ref, payReference, setStatus, 36);
            }
          }));
          setStatus("Paystack secure checkout is open on this page — choose Card, Bank Transfer or USSD to pay. Stay on this page while completing payment.", "ok");
          restoreBtn();
          return;
        } catch (inlineErr) {
          disposeActivePaystackPop();
          const fallbackLink = data.authorization_url
            ? '<a class="chip-btn" href="' + escapeHtml(data.authorization_url) + '" target="_blank" rel="noopener">Open Paystack checkout in new tab</a>'
            : "";
          setStatus("Inline checkout could not open (" + (inlineErr.message || inlineErr) + "). You can use the fallback below — you stay on this page and we check payment here.", "warn", fallbackLink);
          if (btn) { btn.disabled = false; btn.textContent = originalLabel || "Pay with Paystack"; }
          startPaystackPolling(ref, payReference, setStatus, 36);
          return;
        }
      }

      const fallbackLink = data.authorization_url
        ? '<a class="chip-btn" href="' + escapeHtml(data.authorization_url) + '" target="_blank" rel="noopener">Open Paystack checkout in new tab</a>'
        : "";
      setStatus("Paystack checkout ready. Open secure checkout in a new tab if needed, then click 'Check payment status' — this page stays open.", "ok", fallbackLink);
      startPaystackPolling(ref, payReference, setStatus, 36);
      keepDisabled = false;
      if (btn) { btn.disabled = false; btn.textContent = originalLabel || "Pay with Paystack"; }
      return;
    }
    if (resp.ok && data.alreadyPaid) {
      keepDisabled = true;
      markLocalBookingPaid(ref);
      setPayMsg("This booking is already paid. Loading live tracking below...", "ok");
      await trackByRef(ref);
      if (btn) { btn.textContent = "Already paid ✓"; btn.disabled = true; }
      return;
    }
    if (data.code === "PAYSTACK_NOT_CONFIGURED") {
      setPayMsg("Online checkout is not switched on yet — Paystack's secret key has not been added to our payment server. Your booking and tracking ID " + ref + " are saved; please contact DeliverySPEED to arrange payment.", "warn");
    } else if (data.code === "EMAIL_REQUIRED") {
      setPayMsg("A valid customer email is required for Paystack. Enter your email above and try again.", "warn");
    } else {
      setPayMsg("Could not start payment: " + (data.detail || data.error || "Please try again or contact support.") + " (Ref: " + ref + ")", "warn");
    }
  } catch (err) {
    setPayMsg("Network error reaching payment service: " + err.message + ". Please try again.", "warn");
  } finally {
    if (btn && !keepDisabled) {
      btn.disabled = false;
      btn.textContent = originalLabel || "Pay with Paystack";
    }
  }
}

function setCallbackBanner(html, kind) {
  const b = document.getElementById("payCallbackBanner");
  if (!b) return;
  b.style.display = "block";
  b.className = "pay-callback-banner " + (kind || "");
  b.innerHTML = html;
}

async function verifyPaystackReturn(referenceInput) {
  const reference = String(referenceInput || "").trim();
  if (!reference) return;
  setCallbackBanner("<strong>Verifying your Paystack payment...</strong><br><small>Reference: " + escapeHtml(reference) + "</small>", "pending");
  $("tracking")?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
  try {
    const resp = await fetch(psFnUrl("paystack-verify"), {
      method: "POST",
      headers: apiHeaders(),
      body: JSON.stringify({ reference })
    });
    const data = await resp.json().catch(() => ({}));
    const quoteRef = data.ref || (data.quote && data.quote.ref) || reference.split("-")[0];
    history.replaceState(null, "", window.location.pathname + (window.location.hash || ""));
    if (resp.ok && data.ok && data.paid) {
      markLocalBookingPaid(quoteRef);
      const amountText = data.amount != null ? money(data.amount) : "";
      setCallbackBanner(
        "<strong>Payment confirmed via Paystack!</strong> " + (amountText ? "Amount: <strong>" + amountText + "</strong>. " : "") +
        (data.channel ? "Method: " + escapeHtml(String(data.channel)) + ". " : "") +
        "Tracking ID: <strong>" + escapeHtml(quoteRef) + "</strong>. " +
        "<button class='chip-btn' type='button' id='bannerTrackBtn'>View live tracking</button>",
        "paid"
      );
      document.getElementById("bannerTrackBtn")?.addEventListener("click", () => trackByRef(quoteRef));
      await trackByRef(quoteRef);
      return;
    }
    if (quoteRef) trackByRef(quoteRef);
    const msg = data.code === "PAYSTACK_NOT_CONFIGURED"
      ? "Paystack secret key is not configured on the server yet, so online verification is unavailable. Your payment reference is saved; contact DeliverySPEED to confirm."
      : (data.error || "Payment has not been confirmed yet. If you just paid, give it a few seconds — Paystack's webhook will also confirm it automatically.");
    setCallbackBanner(
      "<strong>Payment status:</strong> " + escapeHtml(msg) + "<br><small>Reference: " + escapeHtml(reference) + "</small><div style='margin-top:8px'><button class='chip-btn' type='button' id='retryPsVerify'>Check payment again</button></div>",
      "warn"
    );
    document.getElementById("retryPsVerify")?.addEventListener("click", () => verifyPaystackReturn(reference));
  } catch (err) {
    try { history.replaceState(null, "", window.location.pathname); } catch (_) {}
    setCallbackBanner("<strong>Could not verify payment online:</strong> " + escapeHtml(err.message) + "<br><small>Check your tracking ID for the latest paid status, or try again shortly.</small>", "warn");
  }
}

$("payNowBtn")?.addEventListener("click", () => {
  const ref = $("paystackBox")?.dataset.ref || (currentQuote && currentQuote.ref) || "";
  startPaystackCheckout(ref, $("psEmail")?.value.trim(), $("payNotice"), $("payNowBtn"));
});

(() => {
  const p = new URLSearchParams(window.location.search);
  const reference = p.get("reference") || p.get("trxref");
  if (reference) { verifyPaystackReturn(reference); return; }
  const payment = p.get("payment");
  const ref = p.get("ref");
  if (!payment || !ref) {
    if (!$("trackResult")) return;
    const autoRef = p.get("ref");
    if (autoRef) trackByRef(autoRef);
    return;
  }
  setCallbackBanner(payment === "cancelled"
    ? "<strong>Payment cancelled.</strong> Reference <strong>" + escapeHtml(ref) + "</strong> was not charged. You can track it below or pay anytime."
    : "<strong>Payment return received.</strong> Check tracking status below to confirm payment on our server.", "pending");
  if (payment !== "cancelled") verifyPaystackReturn(ref);
  $("tracking")?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth" });
})();
const STATUS_STEPS = ["quoted", "confirmed", "collected", "in_transit", "delivered"];
let trackMap = null;
let trackPin = null;

function statusBlock(status) {
  const cur = String(status || "quoted").toLowerCase();
  const idx = STATUS_STEPS.indexOf(cur);
  const steps = STATUS_STEPS.map((s, i) => {
    const cls = cur === "cancelled" ? "" : (i === idx ? "current" : (idx >= 0 && i < idx ? "done" : ""));
    return `<div class="status-step ${cls}">${s.replace(/_/g, " ")}</div>`;
  }).join("");
  return `<div class="track-badge">${cur === "cancelled" ? "Cancelled" : (cur || "quoted").replace(/_/g, " ")}</div><div class="status-steps">${steps}</div>`;
}

function showTrackingMap(q) {
  const wrap = $("trackMapWrap");
  const link = $("trackMapLink");
  const meta = $("trackMapMeta");
  if (!wrap || !link || !meta) return;
  const lat = Number(q.current_lat);
  const lng = Number(q.current_lng);
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
  const place = q.current_location || "";
  if (!hasCoords && !place) {
    wrap.style.display = "none";
    return;
  }
  wrap.style.display = "block";
  if (typeof L !== "undefined") {
    if (!trackMap) {
      trackMap = L.map("trackMapCanvas", { scrollWheelZoom: false }).setView(MAP_DEFAULT.center, MAP_DEFAULT.zoom);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { attribution: "&copy; OpenStreetMap contributors", maxZoom: 19 }).addTo(trackMap);
    }
    if (trackPin) { trackMap.removeLayer(trackPin); trackPin = null; }
    if (hasCoords) {
      const icon = L.divIcon({
        className: "ds-pin",
        html: '<div style="width:24px;height:24px;border-radius:50% 50% 50% 0;background:#ff642d;transform:rotate(-45deg);border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.35)"></div>',
        iconSize: [24, 24], iconAnchor: [12, 24]
      });
      trackPin = L.marker([lat, lng], { icon }).addTo(trackMap);
      if (place) trackPin.bindTooltip(place, { direction: "top", offset: [0, -20] }).openTooltip();
      trackMap.setView([lat, lng], 12);
    } else {
      trackMap.setView(MAP_DEFAULT.center, MAP_DEFAULT.zoom);
    }
    setTimeout(() => trackMap.invalidateSize(), 50);
  }
  if (hasCoords) {
    link.href = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
    meta.textContent = `Live parcel pin: ${place || `${lat.toFixed(5)}, ${lng.toFixed(5)}`}${q.location_updated_at ? " | Updated " + new Date(q.location_updated_at).toLocaleString() : ""}`;
  } else {
    link.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`;
    meta.textContent = `Live parcel location: ${place}`;
  }
}

function wireCopyRef(ref) {
  const btn = document.getElementById("copyTrackedRef");
  btn?.addEventListener("click", async (ev) => {
    try { await navigator.clipboard.writeText(ref); ev.target.textContent = "Copied"; } catch (_) {}
  });
}

async function trackByRef(refInput) {
  const ref = String(refInput || "").trim().toUpperCase();
  const result = $("trackResult");
  if (!result || !ref) return;
  result.style.display = "block";
  const trackInput = $("trackingNumber");
  if (trackInput) trackInput.value = ref;
  result.innerHTML = "<small>Looking up " + escapeHtml(ref) + "...</small>";
  try {
    const url = fnUrl("quote") + "?ref=" + encodeURIComponent(ref);
    const resp = await fetch(url, { headers: apiHeaders() });
    const data = await resp.json().catch(() => ({}));
    if (resp.ok && data.quote) {
      if (data.currency) setCurrency(data.currency, data.currency_symbol);
      const q = data.quote;
      const loc = q.current_location ? `<br>Live parcel location: <strong>${escapeHtml(q.current_location)}</strong>` : "<br>Live parcel location: <span class='muted'>Awaiting dispatch update</span>";
      const note = q.tracking_note ? `<br>Update: ${escapeHtml(q.tracking_note)}` : "";
      const driver = q.driver_name ? `<br>Driver: ${escapeHtml(q.driver_name)}${q.driver_phone ? ` (${escapeHtml(q.driver_phone)})` : ""}` : "";
      const courier = q.dispatch_provider && q.dispatch_provider !== "internal" ? `<br>Fulfilment partner: <strong>${escapeHtml(q.dispatch_provider)}</strong>${q.external_order_ref ? ` | Waybill: <strong>${escapeHtml(q.external_order_ref)}</strong>` : ""}` : "";
      let payHtml = "";
      if (q.payment_status === "paid") {
        payHtml = `<div class="track-pay-status paid">Payment: <strong>PAID</strong> (${escapeHtml(q.payment_provider || "paystack")})</div>`;
      } else if (q.status !== "cancelled") {
        payHtml = `<div class="track-pay-box"><div>Payment: <strong>Unpaid</strong> · Total to pay: <strong>${money(q.total)}</strong></div><div class="track-pay-row"><input type="email" id="trackPayEmail" placeholder="Email for payment receipt" value="${escapeHtml(savedEmailForRef(q.ref))}"><button class="btn btn-orange btn-sm" type="button" id="trackPayBtn">Pay with Paystack</button></div><div class="notice small" id="trackPayNotice"></div></div>`;
      }
      result.innerHTML = statusBlock(q.status)
        + "<strong>" + escapeHtml(q.ref) + "</strong> <button class='copy-ref-btn' type='button' id='copyTrackedRef'>Copy ID</button><br>"
        + escapeHtml(q.service_type || "-") + " | " + escapeHtml(q.parcel_type || "-") + "<br>"
        + escapeHtml(q.pickup_address || "-") + " -> " + escapeHtml(q.dropoff_address || "-") + "<br>"
        + "Distance: " + Number(q.distance_km || 0).toFixed(1) + " km | Total: " + money(q.total)
        + payHtml
        + loc + driver + courier + note
        + "<br><small>Live record from DeliverySPEED.</small>";
      wireCopyRef(q.ref);
      document.getElementById("trackPayBtn")?.addEventListener("click", () => {
        startPaystackCheckout(q.ref, document.getElementById("trackPayEmail").value.trim(), document.getElementById("trackPayNotice"), document.getElementById("trackPayBtn"));
      });
      showTrackingMap(q);
      const prevLocal = getLocalBookings().find(x => (x.ref || "").toUpperCase() === q.ref);
      const statusLabels = { quoted: "Quoted", confirmed: "Confirmed", collected: "Collected", in_transit: "In transit", delivered: "Delivered", cancelled: "Cancelled", paid: "Paid" };
      const localLabel = q.payment_status === "paid" && q.status === "quoted" ? "Paid" : (statusLabels[String(q.status || "").toLowerCase()] || String(q.status || "Quoted"));
      saveLocalQuote({ ...q, localEstimate: false }, { customerName: q.customer_name || (prevLocal && prevLocal.sender) || "", customerPhone: (prevLocal && prevLocal.phone) || "", customerEmail: savedEmailForRef(q.ref), serviceType: q.service_type, pickupAddress: q.pickup_address, dropoffAddress: q.dropoff_address, parcelType: q.parcel_type, distanceKm: q.distance_km }, localLabel);
      return;
    }
  } catch (_) { /* fall back to local */ }

  const items = getLocalBookings();
  const item = items.find(x => (x.ref || "").toUpperCase() === ref);
  const localStep = item ? (/delivered/i.test(item.status) ? "delivered" : /transit/i.test(item.status) ? "in_transit" : /collect/i.test(item.status) ? "collected" : /confirm|paid/i.test(item.status) ? "confirmed" : "quoted") : "quoted";
  result.innerHTML = item
    ? statusBlock(localStep)
      + "<strong>" + escapeHtml(item.ref) + "</strong> <button class='copy-ref-btn' type='button' id='copyTrackedRef'>Copy ID</button><br>"
      + escapeHtml(item.service || "-") + "<br>" + escapeHtml(item.from || "-") + " -> " + escapeHtml(item.to || "-") + "<br>"
      + "Total: " + money(item.total) + " · Status: <strong>" + escapeHtml(item.status || "Quoted") + "</strong><br><small>Saved on this device. Live status and map appear when admin updates tracking.</small>"
    : "<strong>No shipment found for " + escapeHtml(ref) + ".</strong><br><small>Check the reference.</small>";
  wireCopyRef(ref);
  document.getElementById("trackMapWrap").style.display = "none";
}

$("trackForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  trackByRef($("trackingNumber")?.value);
});
const bottomNav = document.querySelector(".bottom-nav");
if (bottomNav) {
  const tabs = [...bottomNav.querySelectorAll("a")];
  const setActiveTab = (index) => {
    tabs.forEach((tab, n) => {
      const on = n === index;
      tab.classList.toggle("active", on);
      if (on) tab.setAttribute("aria-current", "page");
      else tab.removeAttribute("aria-current");
    });
  };
  const activePage = bottomNav.dataset.page;
  if (activePage) {
    const idx = tabs.findIndex(t => t.dataset.tab === activePage);
    if (idx >= 0) setActiveTab(idx);
  } else {
    tabs.forEach((tab, n) => tab.addEventListener("click", () => setActiveTab(n)));
    const tabSections = tabs.map(a => {
      const href = a.getAttribute("href") || "";
      return href.startsWith("#") ? document.querySelector(href) : null;
    });
    if (tabSections.every(Boolean)) {
      const tabObserver = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          if (!entry.isIntersecting) return;
          setActiveTab(tabSections.indexOf(entry.target));
        });
      }, { rootMargin: "-35% 0px -55% 0px" });
      tabSections.forEach(sec => tabObserver.observe(sec));
    }
  }
}

if (!reduceMotion) {
  scheduleIdle(async () => {
    try {
      const { animate, inView } = await import("framer-motion/dom");
      motionApi = { animate, inView };
      document.querySelectorAll("[data-reveal]").forEach((el, i) => {
        el.style.opacity = "0";
        inView(el, () => {
          animate(el, { opacity: 1, y: 0 }, {
            duration: 0.5,
            delay: (i % 4) * 0.05,
            ease: [0.22, 1, 0.36, 1],
            onComplete: () => { el.style.willChange = "auto"; }
          });
        }, { amount: 0.1, margin: "0px 0px -30px 0px" });
      });
    } catch (err) {}
  });
}

(() => {
  const track = $("serviceTrack");
  if (!track) return;
  const cards = [...track.querySelectorAll(".service-card")];
  if (!cards.length) return;
  const prev = document.querySelector("[data-carousel-prev]");
  const next = document.querySelector("[data-carousel-next]");
  const dotsWrap = document.querySelector(".carousel-dots");
  let active = 0;

  const dots = cards.map((_, i) => {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = "carousel-dot" + (i === 0 ? " active" : "");
    dot.setAttribute("role", "tab");
    dot.setAttribute("aria-label", "Show service " + (i + 1));
    dot.setAttribute("aria-selected", i === 0 ? "true" : "false");
    dotsWrap?.appendChild(dot);
    return dot;
  });

  const stepSize = () => cards[1] ? cards[1].offsetLeft - cards[0].offsetLeft : cards[0].offsetWidth;

  const update = () => {
    active = Math.max(0, Math.min(cards.length - 1, Math.round(track.scrollLeft / stepSize())));
    dots.forEach((dot, i) => {
      const on = i === active;
      dot.classList.toggle("active", on);
      dot.setAttribute("aria-selected", on ? "true" : "false");
    });
    if (prev) prev.disabled = track.scrollLeft <= 2;
    if (next) next.disabled = track.scrollLeft + track.clientWidth >= track.scrollWidth - 2;
  };

  const go = (index) => {
    const card = cards[Math.max(0, Math.min(cards.length - 1, index))];
    track.scrollTo({ left: card.offsetLeft - cards[0].offsetLeft, behavior: "auto" });
  };

  prev?.addEventListener("click", () => go(active - 1));
  next?.addEventListener("click", () => go(active + 1));
  dots.forEach((dot, i) => dot.addEventListener("click", () => go(i)));
  track.addEventListener("scroll", () => window.requestAnimationFrame(update), { passive: true });
  track.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") { e.preventDefault(); go(active + 1); }
    if (e.key === "ArrowLeft") { e.preventDefault(); go(active - 1); }
  });
  window.addEventListener("resize", update);
  update();
})();
