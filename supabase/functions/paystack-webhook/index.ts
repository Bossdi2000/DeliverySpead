import { corsHeaders, json } from "../_shared/supabase.ts";
import { applyPaystackTransaction, paystackSecret } from "../_shared/paystack.ts";

async function hmacSha512Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sig)).map(b => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let out = 0;
  for (let i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders });

  const secret = paystackSecret();
  if (!secret) return new Response("Paystack secret key not configured", { status: 503, headers: corsHeaders });

  try {
    const rawBody = await req.text();
    const signature = (req.headers.get("x-paystack-signature") || "").trim().toLowerCase();
    if (!/^[0-9a-f]{128}$/.test(signature)) {
      return new Response("Invalid signature format", { status: 401, headers: corsHeaders });
    }
    const expected = await hmacSha512Hex(secret, rawBody);
    if (!timingSafeEqual(expected, signature)) {
      console.warn("Paystack webhook signature mismatch");
      return new Response("Invalid signature", { status: 401, headers: corsHeaders });
    }

    const event = JSON.parse(rawBody);
    if (event?.event === "charge.success" && event?.data) {
      const res = await applyPaystackTransaction(event.data);
      if (!res.ok) console.warn("Paystack webhook charge.success not applied:", res.code, res.error);
    }

    return json({ received: true }, 200);
  } catch (err) {
    console.error("paystack-webhook error", err);
    return new Response("Server error", { status: 500, headers: corsHeaders });
  }
});
