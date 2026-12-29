import { adminClient, corsHeaders, json } from "../_shared/supabase.ts";
import { initializePaystack, isValidEmail, paystackSecret } from "../_shared/paystack.ts";
import { activeCurrency, activeCurrencySymbol } from "../_shared/currency.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const ref = String(body.ref || "").trim().toUpperCase();
    if (!ref) return json({ error: "ref is required" }, 400);

    const sb = adminClient();
    const { data: quote, error } = await sb.from("quotes").select("*").eq("ref", ref).maybeSingle();
    if (error) throw error;
    if (!quote) return json({ error: "Quote not found for reference " + ref }, 404);
    if (quote.payment_status === "paid") {
      return json({ ok: true, alreadyPaid: true, payment_status: "paid", ref, authorization_url: null, message: "This delivery has already been paid." });
    }
    if (String(quote.status) === "cancelled") {
      return json({ error: "This booking is cancelled. Please request a new quote." }, 400);
    }

    const email = String(body.email || quote.customer_email || "").trim();
    if (!isValidEmail(email)) {
      return json({ error: "A valid customer email is required for Paystack payment.", code: "EMAIL_REQUIRED" }, 400);
    }

    const secret = paystackSecret();
    if (!secret) {
      return json({
        error: `Paystack is not connected yet. Add PAYSTACK_SECRET_KEY to Supabase Edge Function secrets to start accepting ${activeCurrency()} online payments.`,
        code: "PAYSTACK_NOT_CONFIGURED"
      }, 503);
    }

    const amountCents = Math.round(Number(quote.total) * 100);
    if (!Number.isFinite(amountCents) || amountCents < 100) {
      return json({ error: `Quote total must be at least ${activeCurrencySymbol()}1.00 for online payment` }, 400);
    }

    const reference = `${quote.ref}-${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
    const rawOrigin = String(body.origin || Deno.env.get("PUBLIC_BASE_URL") || "http://localhost:5175").trim().replace(/\/+$/, "");
    const origin = /^https?:\/\/[a-z0-9.-]+(:\d+)?$/i.test(rawOrigin) ? rawOrigin : "http://localhost:5175";
    const callbackUrl = `${origin}/`;

    const result = await initializePaystack({
      email,
      amountCents,
      reference,
      callbackUrl,
      quoteRef: quote.ref,
      customerName: quote.customer_name,
      customerPhone: quote.customer_phone
    });

    if (!result.httpOk || !result.body?.status || !result.body?.data?.authorization_url) {
      return json({
        error: "Paystack could not start checkout",
        detail: result.body?.message || `Paystack HTTP ${result.statusCode}`,
        code: "PAYSTACK_INIT_FAILED"
      }, 502);
    }

    const nowIso = new Date().toISOString();
    await sb.from("quotes").update({
      customer_email: quote.customer_email || email,
      currency: activeCurrency(),
      payment_provider: "paystack",
      paystack_reference: reference,
      updated_at: nowIso
    }).eq("ref", quote.ref);

    const { data: existingPay } = await sb.from("payments").select("id").eq("paystack_reference", reference).limit(1).maybeSingle();
    const payRow = {
      quote_ref: quote.ref,
      provider: "paystack",
      paystack_reference: reference,
      m_payment_id: quote.ref,
      amount_gross: Number(quote.total),
      payment_status: "pending",
      verified: false,
      updated_at: nowIso
    };
    if (existingPay?.id) {
      await sb.from("payments").update(payRow).eq("id", existingPay.id);
    } else {
      await sb.from("payments").insert({ ...payRow, created_at: nowIso });
    }

    return json({
      ok: true,
      ref: quote.ref,
      authorization_url: result.body.data.authorization_url,
      access_code: result.body.data.access_code,
      reference,
      amount: Number(quote.total),
      currency: activeCurrency(),
      email
    });
  } catch (err) {
    console.error("paystack-initiate error", err);
    return json({ error: "Failed to initialize Paystack payment", detail: String((err as Error).message || err) }, 500);
  }
});
