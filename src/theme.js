const KEY = "ds_theme";
const root = document.documentElement;
const meta = document.querySelector('meta[name="theme-color"]');

function systemTheme() {
  return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function savedTheme() {
  try { return localStorage.getItem(KEY); } catch (_) { return null; }
}

function applyTheme(theme, persist = false) {
  const next = theme === "dark" ? "dark" : "light";
  root.dataset.theme = next;
  if (meta) meta.setAttribute("content", next === "dark" ? "#071b2b" : "#f4f8fc");
  document.querySelectorAll("[data-theme-toggle]").forEach(btn => {
    const toDark = next !== "dark";
    btn.setAttribute("aria-pressed", String(next === "dark"));
    btn.setAttribute("aria-label", toDark ? "Switch to dark mode" : "Switch to light mode");
    btn.title = toDark ? "Switch to dark mode" : "Switch to light mode";
  });
  if (persist) { try { localStorage.setItem(KEY, next); } catch (_) {} }
  window.dispatchEvent(new CustomEvent("ds:themechange", { detail: { theme: next } }));
}

applyTheme(savedTheme() || systemTheme());

document.querySelectorAll("[data-theme-toggle]").forEach(btn => {
  btn.addEventListener("click", () => {
    applyTheme(root.dataset.theme === "dark" ? "light" : "dark", true);
  });
});

if (window.matchMedia) {
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", e => {
    if (!savedTheme()) applyTheme(e.matches ? "dark" : "light");
  });
}
