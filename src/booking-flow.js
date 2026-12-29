const form = document.getElementById("bookingForm");
if (form) {
  const steps = [...form.querySelectorAll(".flow-step")];
  const dots = [...document.querySelectorAll(".flow-dot")];
  const nextBtn = form.querySelector("[data-flow-next]");
  const backBtn = form.querySelector("[data-flow-back]");
  const flowError = document.getElementById("flowError");
  const flowTitle = document.getElementById("flowTitle");
  const flowSub = document.getElementById("flowSub");
  const reviewSummary = document.getElementById("reviewSummary");
  const headings = [
    ["Who's sending this?", "We'll use these details for your booking and your payment receipt."],
    ["Where should it go?", "Enter the pickup and delivery addresses. We work out the road distance for you."],
    ["What are you sending?", "Choose the parcel type and delivery option. Add anything our driver should know."],
    ["Check your details & price", "Review everything below, then calculate your quote."]
  ];
  const stepFields = {
    1: ["sender", "phone", "email"],
    2: ["service", "from", "to"],
    3: ["parcel"]
  };
  const errorText = {
    1: "Please add your name, phone number and email to continue.",
    2: "Please choose a service and enter both pickup and destination.",
    3: "Please choose a parcel type to continue."
  };
  const val = (id) => (document.getElementById(id)?.value || "").trim();
  let current = 1;

  const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function renderReview() {
    if (!reviewSummary) return;
    const rows = [
      ["Name", val("sender")],
      ["Phone", val("phone")],
      ["Email", val("email")],
      ["Service", val("service")],
      ["Pickup", val("from")],
      ["Destination", val("to")],
      ["Parcel", val("parcel")],
      ["Vehicle", val("vehicle")],
      ["Delivery option", val("speed")],
      ["Extra stops", val("extraStops") || "0"],
      ["Weight", val("weight")],
      ["Notes", val("notes")]
    ].filter(([, v]) => v);
    reviewSummary.innerHTML = rows.map(([k, v]) => `<div class="review-item"><span>${escapeHtml(k)}</span><strong>${escapeHtml(v)}</strong></div>`).join("");
  }

  function showError(msg, fields = []) {
    steps.forEach(s => s.querySelectorAll(".is-invalid").forEach(el => el.classList.remove("is-invalid")));
    fields.forEach(id => document.getElementById(id)?.classList.add("is-invalid"));
    if (flowError) {
      flowError.textContent = msg;
      flowError.hidden = false;
    }
    if (fields.length) document.getElementById(fields[0])?.focus();
  }

  function clearError() {
    steps.forEach(s => s.querySelectorAll(".is-invalid").forEach(el => el.classList.remove("is-invalid")));
    if (flowError) { flowError.textContent = ""; flowError.hidden = true; }
  }

  function showStep(n) {
    current = Math.max(1, Math.min(steps.length, n));
    steps.forEach(s => { s.hidden = Number(s.dataset.step) !== current; });
    dots.forEach(d => {
      const i = Number(d.dataset.stepDot);
      d.classList.toggle("current", i === current);
      d.classList.toggle("done", i < current);
      if (i === current) d.setAttribute("aria-current", "step");
      else d.removeAttribute("aria-current");
    });
    if (flowTitle && flowSub) {
      flowTitle.textContent = headings[current - 1][0];
      flowSub.textContent = headings[current - 1][1];
    }
    if (backBtn) backBtn.hidden = current === 1;
    if (nextBtn) nextBtn.hidden = current === steps.length;
    clearError();
    if (current === steps.length) renderReview();
    const panel = form.closest(".panel");
    if (panel && current > 1) panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  nextBtn?.addEventListener("click", () => {
    const fields = stepFields[current] || [];
    const missing = fields.filter(id => !val(id));
    if (missing.length) { showError(errorText[current], missing); return; }
    if (current === 1 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val("email"))) {
      showError("Please enter a valid email address for your receipt.", ["email"]);
      return;
    }
    showStep(current + 1);
  });

  backBtn?.addEventListener("click", () => showStep(current - 1));

  dots.forEach(d => d.addEventListener("click", () => {
    const target = Number(d.dataset.stepDot);
    if (target < current) showStep(target);
  }));

  form.querySelectorAll("input, select, textarea").forEach(el => {
    el.addEventListener("input", () => el.classList.remove("is-invalid"));
    el.addEventListener("change", () => el.classList.remove("is-invalid"));
  });

  const serviceParam = new URLSearchParams(window.location.search).get("service");
  if (serviceParam) {
    const serviceSel = document.getElementById("service");
    if (serviceSel && [...serviceSel.options].some(o => o.value === serviceParam)) serviceSel.value = serviceParam;
  }

  showStep(1);
}
