const SYMBOLS: Record<string, string> = {
  ZAR: "R",
  NGN: "₦",
  USD: "$",
  GBP: "£",
  EUR: "€",
  KES: "KSh"
};

export function activeCurrency(): string {
  const raw = (Deno.env.get("PAYSTACK_CURRENCY") || "ZAR").trim().toUpperCase();
  return /^[A-Z]{3}$/.test(raw) ? raw : "ZAR";
}

export function activeCurrencySymbol(): string {
  const code = activeCurrency();
  return SYMBOLS[code] || (code + " ");
}

export function activeCountryCode(): string {
  const explicit = (Deno.env.get("DELIVERY_COUNTRY") || "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(explicit)) return explicit;
  return activeCurrency() === "ZAR" ? "ZA" : "NG";
}

export function activeCountryName(): string {
  const code = activeCountryCode();
  return code === "NG" ? "Nigeria" : code === "ZA" ? "South Africa" : code;
}
