import { corsHeaders, json } from "../_shared/supabase.ts";
import { applyPaystackTransaction, paystackSecret, verifyPaystack } from "../_shared/paystack.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  try {
    const url = new URL(req.url);
    const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const reference = String(body.reference || url.searchParams.get("reference") || url.searchParams.get("trxref") || "").trim();
    if (!reference) return json({ error: "reference is required" }, 400);

    if (!paystackSecret()) {
      return json({
        error: "Paystack is not connected yet (PAYSTACK_SECRET_KEY not set on Supabase).",
        code: "PAYSTACK_NOT_CONFIGURED"
      }, 503);
    }

    const result = await verifyPaystack(reference);
    if (!result.httpOk || !result.body?.status || !result.body?.data) {
      return json({
        error: "Could not verify payment with Paystack",
        detail: result.body?.message || `Paystack HTTP ${result.statusCode}`,
        code: "PAYSTACK_VERIFY_FAILED"
      }, 502);
    }

    const applied = await applyPaystackTransaction(result.body.data);
    if (!applied.ok) {
      return json({ ok: false, paid: false, ...applied }, applied.http || 400);
    }
    return json({ ...applied, paid: true });
  } catch (err) {
    console.error("paystack-verify error", err);
    return json({ error: "Failed to verify Paystack payment", detail: String((err as Error).message || err) }, 500);
  }
});
