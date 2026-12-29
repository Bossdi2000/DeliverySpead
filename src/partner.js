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

const SESSION_KEY = "ds_partner_session";
let session = null;
let me = null;
let jobs = [];
let stats = {};
let lastCreds = null;
let busy = false;

try { session = JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch (_) { session = null; }

let CUR = { code: "ZAR", sym: "R" };
function money(n) { return CUR.sym + Number(n || 0).toFixed(2); }
function applyPartnerLocale() {
  const isNg = CUR.code === "NGN";
  const setPh = (id, v) => { const el = $(id); if (el) el.placeholder = v; };
  setPh("apPhone", isNg ? "e.g. 08031234567 or +234..." : "e.g. 0821234567 or +27...");
  setPh("apAreas", isNg ? "e.g. Lekki, Ikeja, Victoria Island" : "e.g. Sandton, Midrand, Fourways");
  setPh("apVehicleReg", isNg ? "e.g. LSD 123 AA" : "e.g. ABC 123 GP");
  setPh("apBankName", isNg ? "e.g. GTBank, Access Bank, Zenith Bank, UBA, First Bank" : "e.g. FNB, Capitec, Standard Bank, Absa, Nedbank");
  setPh("apBankBranch", isNg ? "Optional sort code" : "Branch code");
  if ($("apIdLabel")) $("apIdLabel").textContent = isNg ? "National ID (NIN) / Passport / RC number" : "SA ID / Passport / Company reg no.";
  if ($("apBankBranchLabel")) $("apBankBranchLabel").textContent = isNg ? "Sort code (optional)" : "Branch code";
}
function initPartnerCurrency() {
  fetch(`${SUPABASE_URL}/functions/v1/quote/pricing-config`, {
    headers: { apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` }
  })
    .then(r => r.ok ? r.json() : null)
    .then(cfg => {
      if (cfg && cfg.currency) {
        CUR.code = String(cfg.currency).toUpperCase();
        if (cfg.currencySymbol) CUR.sym = String(cfg.currencySymbol);
        applyPartnerLocale();
      }
    })
    .catch(() => {});
}
initPartnerCurrency();
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function fmtDate(s) {
  if (!s) return "";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? String(s) : d.toLocaleString();
}
function pill(text, cls) { return `<span class="pill ${esc(cls || String(text || "").toLowerCase())}">${esc(String(text || "").replace(/_/g, " "))}</span>`; }

let toastTimer = null;
function toast(msg, isErr = false) {
  const t = $("pToast");
  t.textContent = msg;
  t.style.background = isErr ? "#9c2c20" : "#071b2b";
  t.style.display = "block";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.style.display = "none"; }, 4500);
}

async function partnerApi(payload, isAuth = true) {
  const body = { ...payload };
  if (isAuth && session) {
    body.partnerCode = session.partnerCode;
    body.pin = session.pin;
  }
  let resp;
  try {
    resp = await fetch(`${SUPABASE_URL}/functions/v1/partners`, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` },
      body: JSON.stringify(body)
    });
  } catch (e) {
    throw new Error("Network error: " + e.message);
  }
  const data = await resp.json().catch(() => ({}));
  if (resp.status === 401 && isAuth) {
    signOut(true);
    throw new Error("Your login session is no longer valid. Please log in again.");
  }
  if (!resp.ok || data.ok === false) {
    const err = new Error(data.error || `Request failed (HTTP ${resp.status})`);
    err.code = data.code;
    throw err;
  }
  if (data.currency || data.currency_symbol) {
    if (data.currency) CUR.code = String(data.currency).toUpperCase();
    if (data.currency_symbol) CUR.sym = String(data.currency_symbol);
    applyPartnerLocale();
  }
  return data;
}

function showAuthTab(which) {
  const login = which === "login";
  $("pLoginForm").style.display = login ? "block" : "none";
  $("pApplyForm").style.display = login ? "none" : "block";
  $("pTabLogin").classList.toggle("active", login);
  $("pTabApply").classList.toggle("active", !login);
}

function renderLoggedOut() {
  $("pAuthWrap").style.display = "block";
  $("pDash").style.display = "none";
  $("pSignOutBtn").style.display = "none";
  const creds = $("pCredsBox");
  if (creds) creds.style.display = "none";
  lastCreds = null;
  $("pTopStatus").textContent = "Courier & fleet network";
}

function typeLabel(t) {
  if (t === "vehicle_owner") return "Vehicle Owner";
  if (t === "courier_company") return "Courier Company";
  return "Driver";
}

function statusBannerHtml(p) {
  if (p.status === "approved") {
    return `<div class="pp-banner ok">Your partner account <strong>${esc(p.partner_code)}</strong> is <strong>approved</strong>. Accept job offers or claim open jobs below, then update live status &amp; location so customers can track their parcel.</div>`;
  }
  if (p.status === "pending") {
    return `<div class="pp-banner warn"><strong>Application pending review.</strong> Welcome ${esc(p.contact_name || "")}! Your Partner Code <strong>${esc(p.partner_code)}</strong> is registered. The DeliverySPEED team is reviewing your details — you can log in to check status, and once approved you will see open jobs and can accept offers.</div>`;
  }
  if (p.status === "suspended") {
    return `<div class="pp-banner bad"><strong>Account suspended.</strong> Your partner account is temporarily suspended. Please contact DeliverySPEED support to resolve this before accepting or updating jobs.</div>`;
  }
  return `<div class="pp-banner bad"><strong>Application not active (${esc(p.status || "inactive")}).</strong> Please contact the DeliverySPEED team for assistance or re-apply with updated details.</div>`;
}

async function doLogin(code, pin) {
  const msg = $("pLoginMsg");
  msg.innerHTML = '<div class="muted">Checking login...</div>';
  const btn = $("lgSubmitBtn");
  btn.disabled = true;
  try {
    const data = await partnerApi({ action: "login", partnerCode: code, pin }, false);
    session = { partnerCode: data.partner.partner_code, pin: String(pin).trim() };
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(session)); } catch (_) {}
    me = data.partner;
    jobs = data.jobs || [];
    stats = data.stats || {};
    msg.innerHTML = "";
    renderDash();
    toast("Logged in to Partner Portal.");
    loadJobs({ silent: true });
  } catch (e) {
    msg.innerHTML = `<div class="err">${esc(e.message)}</div>`;
  } finally {
    btn.disabled = false;
  }
}

function signOut(silent = false) {
  session = null;
  me = null;
  jobs = [];
  stats = {};
  try { localStorage.removeItem(SESSION_KEY); } catch (_) {}
  renderLoggedOut();
  if (!silent) toast("Signed out of Partner Portal.");
}

async function loadJobs({ silent = false } = {}) {
  if (!session || busy) return;
  const activeEl = document.activeElement;
  const editingInJobs = activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA") && activeEl.closest("#pOpenWrap, #pJobsList");
  if (silent && editingInJobs) return;
  busy = true;
  try {
    const data = await partnerApi({ action: "jobs" }, true);
    if (!data.partner) return;
    const statusChanged = me && me.status !== data.partner.status;
    me = data.partner;
    jobs = data.jobs || [];
    stats = data.stats || {};
    renderDash({ preserveForms: silent && !statusChanged });
  } catch (e) {
    if (!silent) toast("Could not load jobs: " + e.message, true);
  } finally {
    busy = false;
  }
}

function jobState(j) { return String(j.dispatch_status || j.status || "").toLowerCase(); }

function renderActions(j, approved) {
  const st = jobState(j);
  const id = j.dispatch_id;
  if (st === "cancelled") return `<div class="job-meta">${pill("cancelled")} Dispatch cancelled</div>`;
  if (st === "declined") return `<div class="job-meta">${pill("declined")} You declined this offer.</div>`;
  if (st === "delivered") {
    return `<div class="job-meta">${pill("delivered")} Completed ${esc(fmtDate(j.completed_at))} · ${j.paid_out_at ? pill("Payout paid", "paid") + " " + esc(fmtDate(j.paid_out_at)) : "<strong>Payout pending</strong>"}</div>`;
  }
  const dis = approved ? "" : "disabled";
  let btns = "";
  if (st === "open" || j.kind === "open") {
    btns = `<button class="pp-btn sm orange" type="button" data-act="accept" data-id="${id}" ${dis}>Claim this job</button>`;
  } else if (st === "offered") {
    btns = `<button class="pp-btn sm orange" type="button" data-act="accept" data-id="${id}" ${dis}>Accept job</button> <button class="pp-btn sm outline" type="button" data-act="decline" data-id="${id}" ${dis}>Decline</button>`;
  } else if (st === "accepted") {
    btns = `<button class="pp-btn sm" type="button" data-act="collected" data-id="${id}" ${dis}>Parcel collected</button>`;
  } else if (st === "collected") {
    btns = `<button class="pp-btn sm" type="button" data-act="in_transit" data-id="${id}" ${dis}>Mark in transit</button>`;
  } else if (st === "in_transit") {
    btns = `<button class="pp-btn sm green" type="button" data-act="delivered" data-id="${id}" ${dis}>Mark delivered</button>`;
  }
  const showLoc = ["accepted", "collected", "in_transit"].includes(st);
  return `<div class="job-actions">${btns || '<span class="muted">Status update follows sequence</span>'}</div>
    ${showLoc ? `<details class="pp-loc"><summary style="font-size:12px;font-weight:800;cursor:pointer;color:#144b96">Update live location / note for customer tracking</summary>
      <div class="pp-grid" style="margin-top:10px">
        <div class="pp-field"><label>Current location</label><input data-loc-input="${id}" placeholder="${CUR.code === "NGN" ? "e.g. Admiralty Way, Lekki (traffic)" : "e.g. Rivonia Road, Sandton (traffic)"}"></div>
        <div class="pp-field"><label>Note (optional)</label><input data-note-input="${id}" placeholder="e.g. Out for delivery"></div>
      </div>
      <div class="job-actions">
        <button class="pp-btn sm" type="button" data-loc-send="${id}" ${dis}>Send location</button>
        <button class="pp-btn sm outline" type="button" data-gps-send="${id}" ${dis}>Use my phone GPS</button>
      </div>
    </details>` : ""}`;
}

function jobCardHtml(j, approved) {
  const st = jobState(j);
  const canSeeContact = ["accepted", "collected", "in_transit", "delivered"].includes(st);
  return `<div class="job-card">
    <div class="job-head">
      <div>
        <div class="job-ref">${esc(j.quote_ref)} ${pill(st, st)} ${j.kind === "open" ? pill("open job", "open") : ""}</div>
        <div class="job-meta">Posted ${esc(fmtDate(j.created_at))} ${j.external_order_ref ? ` · Waybill: <span class="mono">${esc(j.external_order_ref)}</span>` : ""}</div>
      </div>
      <div style="text-align:right"><div class="muted" style="font-size:10px;text-transform:uppercase;font-weight:800">Your payout</div><div class="job-payout">${money(j.partner_payout)}</div></div>
    </div>
    <div class="job-route">
      <div><strong>Pickup:</strong> ${esc(j.pickup_address || "-")}</div>
      <div><strong>Drop-off:</strong> ${esc(j.dropoff_address || "-")}</div>
    </div>
    <div class="job-meta">${esc(j.service_type || "Delivery")} · ${esc(j.parcel_type || "Parcel")} · Vehicle: ${esc(j.vehicle || "-")} · Option: ${esc(j.speed || "-")}${j.distance_km != null ? ` · ${Number(j.distance_km).toFixed(1)} km` : ""}</div>
    ${j.instructions ? `<div class="job-meta" style="color:#34465a"><strong>Instructions:</strong> ${esc(j.instructions)}</div>` : ""}
    ${j.note ? `<div class="job-meta"><strong>Dispatch note:</strong> ${esc(j.note)}</div>` : ""}
    ${canSeeContact && (j.customer_name || j.customer_phone) ? `<div class="job-meta"><strong>Delivery contact:</strong> ${esc(j.customer_name || "Customer")}${j.customer_phone ? ` · <a href="tel:${esc(j.customer_phone)}">${esc(j.customer_phone)}</a>` : ""}</div>` : ""}
    ${renderActions(j, approved)}
  </div>`;
}

function renderDash({ preserveForms = false } = {}) {
  if (!me) { renderLoggedOut(); return; }
  renderLoggedOutKeepSession();
  const approved = me.status === "approved";
  $("pBanner").innerHTML = statusBannerHtml(me);
  $("pDashTitle").textContent = me.company_name || me.contact_name || me.partner_code;
  $("pDashSub").innerHTML = `${pill(me.status || "pending")} ${pill(typeLabel(me.partner_type), "")} &nbsp; Code: <strong class="mono">${esc(me.partner_code)}</strong>${me.vehicle_type ? " · " + esc(me.vehicle_type) : ""}${me.service_areas ? " · Areas: " + esc(me.service_areas) : ""}`;

  $("pmOwed").textContent = money(stats.owed_completed);
  $("pmActivePay").textContent = money(stats.committed_active);
  $("pmPaidOut").textContent = money(stats.paid_out_total);
  $("pmDelivered").textContent = String(stats.delivered_count ?? 0);
  $("pmActiveJobs").textContent = String(stats.active_count ?? 0);
  $("pLastSync").textContent = "Updated " + new Date().toLocaleTimeString();

  const openJobs = approved ? jobs.filter(j => j.kind === "open" || jobState(j) === "open") : [];
  const myJobsAll = jobs.filter(j => !(j.kind === "open" || (jobState(j) === "open" && j.kind !== "assigned")));
  const filter = $("pJobFilter").value;
  const myJobs = myJobsAll.filter(j => {
    const st = jobState(j);
    if (filter === "all") return true;
    if (filter === "delivered") return st === "delivered";
    return !["delivered", "declined", "cancelled"].includes(st);
  });

  $("pOpenCount").textContent = `${openJobs.length} open`;
  $("pOpenList").innerHTML = !approved
    ? `<div class="muted">Open jobs unlock once your account is approved.</div>`
    : (openJobs.length ? openJobs.map(j => jobCardHtml(j, approved)).join("") : '<div class="muted">No open jobs available right now.</div>');
  $("pJobsList").innerHTML = myJobs.length
    ? myJobs.map(j => jobCardHtml(j, approved)).join("")
    : `<div class="muted">${filter === "delivered" ? "No delivered jobs yet." : "No active or offered jobs for you right now."}</div>`;

  wireJobButtons();
}

function renderLoggedOutKeepSession() {
  $("pAuthWrap").style.display = "none";
  $("pDash").style.display = "block";
  $("pSignOutBtn").style.display = "inline-flex";
  $("pTopStatus").textContent = me && me.partner_code ? me.partner_code : "Partner";
}

async function runJobAction(dispatchId, act, extra = {}, btn = null) {
  if (btn) btn.disabled = true;
  try {
    const payload = { action: "update", dispatchId, ...extra };
    if (act === "accept") payload.jobAction = "accept";
    else if (act === "decline") payload.jobAction = "decline";
    else if (act === "location") payload.jobAction = "location";
    else { payload.jobAction = "status"; payload.status = act; }
    const data = await partnerApi(payload, true);
    toast(data.message || "Updated.");
    await loadJobs();
  } catch (e) {
    toast(e.message, true);
    if (btn) btn.disabled = false;
  }
}

function wireJobButtons() {
  document.querySelectorAll("[data-act]").forEach(btn => {
    btn.addEventListener("click", () => runJobAction(Number(btn.dataset.id), btn.dataset.act, {}, btn));
  });
  document.querySelectorAll("[data-loc-send]").forEach(btn => {
    btn.addEventListener("click", () => {
      const id = Number(btn.dataset.locSend);
      const loc = (document.querySelector(`[data-loc-input="${id}"]`)?.value || "").trim();
      const note = (document.querySelector(`[data-note-input="${id}"]`)?.value || "").trim();
      if (!loc) { toast("Type your current location or use phone GPS.", true); return; }
      runJobAction(id, "location", { location: loc, note: note || undefined }, btn);
    });
  });
  document.querySelectorAll("[data-gps-send]").forEach(btn => {
    btn.addEventListener("click", () => {
      if (!navigator.geolocation) { toast("Geolocation is not supported on this browser.", true); return; }
      const id = Number(btn.dataset.gpsSend);
      const loc = (document.querySelector(`[data-loc-input="${id}"]`)?.value || "").trim();
      const note = (document.querySelector(`[data-note-input="${id}"]`)?.value || "").trim();
      btn.disabled = true;
      btn.textContent = "Getting GPS...";
      navigator.geolocation.getCurrentPosition(
        pos => {
          btn.disabled = false;
          btn.textContent = "Use my phone GPS";
          const lat = Number(pos.coords.latitude.toFixed(6));
          const lng = Number(pos.coords.longitude.toFixed(6));
          runJobAction(id, "location", {
            lat, lng,
            location: loc || `GPS ${lat.toFixed(5)}, ${lng.toFixed(5)}`,
            note: note || "Live driver GPS location shared"
          }, btn);
        },
        err => {
          btn.disabled = false;
          btn.textContent = "Use my phone GPS";
          toast("Could not get GPS location: " + err.message, true);
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 }
      );
    });
  });
}

$("pTabLogin").addEventListener("click", () => showAuthTab("login"));
$("pTabApply").addEventListener("click", () => showAuthTab("apply"));
$("pSignOutBtn").addEventListener("click", () => signOut());
$("pRefreshBtn").addEventListener("click", () => loadJobs());
$("pJobFilter").addEventListener("change", () => renderDash());

$("pLoginForm").addEventListener("submit", e => {
  e.preventDefault();
  doLogin($("lgCode").value.trim().toUpperCase(), $("lgPin").value.trim());
});

$("apType").addEventListener("change", () => {
  const t = $("apType").value;
  $("apCompanyLabel").textContent = t === "driver" ? "Company / trading name (optional)" : (t === "vehicle_owner" ? "Fleet / business name" : "Courier company name");
});

$("pApplyForm").addEventListener("submit", async e => {
  e.preventDefault();
  const msg = $("pApplyMsg");
  msg.innerHTML = '<div class="muted">Submitting your application...</div>';
  const btn = $("apSubmitBtn");
  btn.disabled = true;
  try {
    const body = {
      action: "apply",
      partnerType: $("apType").value,
      contactName: $("apContactName").value.trim(),
      phone: $("apPhone").value.trim(),
      email: $("apEmail").value.trim() || undefined,
      companyName: $("apCompany").value.trim() || undefined,
      idNumber: $("apIdNumber").value.trim() || undefined,
      vehicleType: $("apVehicleType").value,
      vehicleReg: $("apVehicleReg").value.trim() || undefined,
      ownsVehicle: $("apOwnsVehicle").checked,
      serviceAreas: $("apAreas").value.trim() || undefined,
      accountHolder: $("apAccountHolder").value.trim() || undefined,
      bankName: $("apBankName").value.trim() || undefined,
      bankAccount: $("apBankAccount").value.trim() || undefined,
      bankBranch: $("apBankBranch").value.trim() || undefined,
      notes: $("apNotes").value.trim() || undefined
    };
    const data = await partnerApi(body, false);
    lastCreds = { code: data.partner_code, pin: data.access_pin };
    $("pNewCode").textContent = data.partner_code;
    $("pNewPin").textContent = data.access_pin;
    $("pCredsBox").style.display = "block";
    msg.innerHTML = `<div class="ok">${esc(data.message || "Application received.")}</div>`;
    $("pCredsBox").scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (e2) {
    msg.innerHTML = `<div class="err">${esc(e2.message)}</div>`;
  } finally {
    btn.disabled = false;
  }
});

$("copyPCBoth").addEventListener("click", async ev => {
  if (!lastCreds) return;
  const txt = `DeliverySPEED Partner Login\nPortal: ${window.location.origin}/partner.html\nPartner Code: ${lastCreds.code}\nAccess PIN: ${lastCreds.pin}`;
  try { await navigator.clipboard.writeText(txt); ev.target.textContent = "Copied!"; setTimeout(() => { $("copyPCBoth").textContent = "Copy code & PIN"; }, 1500); } catch (_) { prompt("Save your login details:", txt); }
});

$("useNewCredsBtn").addEventListener("click", () => {
  if (!lastCreds) return;
  $("lgCode").value = lastCreds.code;
  $("lgPin").value = lastCreds.pin;
  showAuthTab("login");
  doLogin(lastCreds.code, lastCreds.pin);
});

setInterval(() => { if (session && !document.hidden) loadJobs({ silent: true }); }, 15000);
document.addEventListener("visibilitychange", () => { if (session && !document.hidden) loadJobs({ silent: true }); });

if (session && session.partnerCode && session.pin) {
  loadJobs();
} else {
  renderLoggedOut();
}
