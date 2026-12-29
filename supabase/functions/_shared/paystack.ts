import { adminClient } from "./supabase.ts";
import { activeCurrency } from "./currency.ts";

const PAYSTACK_BASE = "https://api.paystack.co";

type SbClient = ReturnType<typeof adminClient>;

export function paystackSecret(): string {
  return (Deno.env.get("PAYSTACK_SECRET_KEY") || "").trim();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function paystackFetch(path: string, init: RequestInit = {}) {
  const secret = paystackSecret();
  const resp = await fetch(`${PAYSTACK_BASE}${path}`, {
    ...init,
    signal: AbortSignal.timeout(25000),
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
      ...(init.headers || {})
    }
  });
  const data = await resp.json().catch(() => ({}));
  return { httpOk: resp.ok, statusCode: resp.status, body: data };
}

export async function initializePaystack(opts: {
  email: string;
  amountCents: number;
  reference: string;
  callbackUrl: string;
  quoteRef: string;
  customerName?: string | null;
  customerPhone?: string | null;
}) {
  return paystackFetch("/transaction/initialize", {
    method: "POST",
    body: JSON.stringify({
      email: opts.email,
      amount: Math.round(opts.amountCents),
      currency: activeCurrency(),
      reference: opts.reference,
      callback_url: opts.callbackUrl,
      metadata: {
        quote_ref: opts.quoteRef,
        customer_name: opts.customerName || "",
        customer_phone: opts.customerPhone || "",
        custom_fields: [
          { display_name: "Tracking Ref", variable_name: "quote_ref", value: opts.quoteRef }
        ]
      }
    })
  });
}

export async function verifyPaystack(reference: string) {
  return paystackFetch(`/transaction/verify/${encodeURIComponent(reference)}`);
}

export async function applyPaystackTransaction(tx: Record<string, unknown>) {
  const sb = adminClient();
  const reference = String(tx.reference || "").trim();
  let quoteRef = String((tx.metadata as Record<string, unknown> | undefined)?.quote_ref || "").trim();

  if (!quoteRef && reference) {
    const { data: byRef } = await sb.from("quotes").select("ref").eq("paystack_reference", reference).maybeSingle();
    if (byRef?.ref) quoteRef = byRef.ref;
  }
  if (!quoteRef && reference) {
    const { data: payRow } = await sb.from("payments").select("quote_ref").eq("paystack_reference", reference).limit(1).maybeSingle();
    if (payRow?.quote_ref) quoteRef = payRow.quote_ref;
  }
  if (!quoteRef) return { ok: false, http: 404, code: "QUOTE_NOT_FOUND", error: "Could not match payment to a DeliverySPEED quote" };

  const { data: quote, error } = await sb.from("quotes").select("*").eq("ref", quoteRef).maybeSingle();
  if (error) throw error;
  if (!quote) return { ok: false, http: 404, code: "QUOTE_NOT_FOUND", error: "Quote not found" };

  const expectedCurrency = activeCurrency();
  const status = String(tx.status || "").toLowerCase();
  const currency = String(tx.currency || expectedCurrency).toUpperCase();
  const amountCents = Number(tx.amount || 0);
  const expectedCents = Math.round(Number(quote.total) * 100);
  const paidAt = String(tx.paid_at || new Date().toISOString());
  const nowIso = new Date().toISOString();

  if (status !== "success" || currency !== expectedCurrency || amountCents !== expectedCents) {
    await sb.from("payments").update({ payment_status: status || "failed", updated_at: nowIso }).eq("paystack_reference", reference);
    return {
      ok: false,
      http: 400,
      code: status !== "success" ? "PAYMENT_NOT_SUCCESSFUL" : "PAYMENT_MISMATCH",
      error: status !== "success"
        ? `Payment not successful yet (status: ${status || "unknown"})`
        : `Amount or currency mismatch (received ${currency} ${(amountCents / 100).toFixed(2)}, expected ${expectedCurrency} ${Number(quote.total).toFixed(2)})`,
      paystack_status: status,
      ref: quote.ref
    };
  }

  const already = quote.payment_status === "paid";

  const existingPay = await sb.from("payments").select("id").eq("paystack_reference", reference).limit(1).maybeSingle();
  const paymentRow = {
    quote_ref: quote.ref,
    provider: "paystack",
    paystack_reference: reference,
    m_payment_id: quote.ref,
    amount_gross: Number((amountCents / 100).toFixed(2)),
    payment_status: "success",
    channel: (tx.channel as string) || null,
    paid_at: paidAt,
    raw_response: tx,
    verified: true,
    updated_at: nowIso
  };
  if (existingPay.data?.id) {
    await sb.from("payments").update(paymentRow).eq("id", existingPay.data.id);
  } else {
    await sb.from("payments").insert({ ...paymentRow, created_at: nowIso });
  }

  const patch: Record<string, unknown> = {
    payment_status: "paid",
    currency: expectedCurrency,
    paid_at: quote.paid_at || paidAt,
    payment_provider: "paystack",
    paystack_reference: reference,
    updated_at: nowIso
  };
  if (["quoted", "paid"].includes(String(quote.status))) {
    patch.status = "confirmed";
  }
  const { data: updated, error: upErr } = await sb.from("quotes").update(patch).eq("ref", quote.ref).select("*").single();
  if (upErr) throw upErr;

  return {
    ok: true,
    already,
    quote: updated,
    ref: updated.ref,
    payment_status: updated.payment_status,
    status: updated.status,
    reference,
    channel: tx.channel || null,
    amount: amountCents / 100,
    paid_at: paidAt
  };
}
