import { adminClient, corsHeaders, json } from "../_shared/supabase.ts";
import { md5 } from "../_shared/md5.ts";

function enc(v: string) { return encodeURIComponent(v.trim()).replace(/%20/g, "+"); }
function buildParamString(data: Record<string, string>, passphrase: string) {
  const keys = Object.keys(data).filter(k => data[k] !== undefined && data[k] !== null && data[k] !== "");
  let str = keys.map(k => `${enc(k)}=${enc(String(data[k]))}`).join("&");
  if (passphrase) str += `&passphrase=${enc(passphrase)}`;
  return str;
}
function makeSignature(data: Record<string, string>, passphrase: string) {
  return md5(buildParamString(data, passphrase));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const { ref } = await req.json().catch(() => ({}));
    if (!ref) return json({ error: "ref is required" }, 400);

    const sb = adminClient();
    const { data: quote, error } = await sb.from("quotes").select("*").eq("ref", ref).maybeSingle();
    if (error) throw error;
    if (!quote) return json({ error: "Quote not found" }, 404);
    if (quote.payment_status === "paid") return json({ error: "Quote already paid" }, 400);

    const merchantId = Deno.env.get("PAYFAST_MERCHANT_ID") || "";
    const merchantKey = Deno.env.get("PAYFAST_MERCHANT_KEY") || "";
    const passphrase = Deno.env.get("PAYFAST_PASSPHRASE") || "";
    const baseUrl = Deno.env.get("PUBLIC_BASE_URL") || "http://localhost:5175";
    const mode = (Deno.env.get("PAYFAST_MODE") || "sandbox").toLowerCase();
    if (!merchantId || !merchantKey) return json({ error: "PayFast is not configured" }, 500);

    const payfastHost = mode === "live" ? "www.payfast.co.za" : "sandbox.payfast.co.za";
    const functionsBase = `${Deno.env.get("SUPABASE_URL")}/functions/v1`;

    const data: Record<string, string> = {
      merchant_id: merchantId,
      merchant_key: merchantKey,
      return_url: `${baseUrl}/?payment=success&ref=${encodeURIComponent(ref)}`,
      cancel_url: `${baseUrl}/?payment=cancelled&ref=${encodeURIComponent(ref)}`,
      notify_url: `${functionsBase}/payfast-itn`,
      name_first: String(quote.customer_name || "Customer").split(" ")[0].slice(0, 100),
      name_last: String(quote.customer_name || "Customer").split(" ").slice(1).join(" ").slice(0, 100) || "DeliverySPEED",
      email_address: quote.customer_email || "customer@example.com",
      m_payment_id: ref,
      amount: Number(quote.total).toFixed(2),
      item_name: `DeliverySPEED ${quote.service_type} ${ref}`.slice(0, 100),
      item_description: `${quote.parcel_type} | ${quote.pickup_address} -> ${quote.dropoff_address}`.slice(0, 255)
    };
    const phone = String(quote.customer_phone || "").replace(/\D/g, "").slice(0, 15);
    if (phone) data.cell_number = phone;

    const signature = makeSignature(data, passphrase);
    return json({ ok: true, payfastUrl: `https://${payfastHost}/eng/process`, fields: { ...data, signature } });
  } catch (err) {
    console.error("payfast-initiate error", err);
    return json({ error: "Failed to initiate payment", detail: String((err as Error).message || err) }, 500);
  }
});
