import { adminClient, corsHeaders } from "../_shared/supabase.ts";
import { md5 } from "../_shared/md5.ts";

function enc(v: string) { return encodeURIComponent(v.trim()).replace(/%20/g, "+"); }
function buildParamString(data: Record<string, string>, passphrase: string) {
  const keys = Object.keys(data).filter(k => data[k] !== undefined && data[k] !== null && data[k] !== "");
  let str = keys.map(k => `${enc(k)}=${enc(String(data[k]))}`).join("&");
  if (passphrase) str += `&passphrase=${enc(passphrase)}`;
  return str;
}


Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  try {
    const raw = await req.text();
    const params = new URLSearchParams(raw);
    const pfData: Record<string, string> = {};
    for (const [k, v] of params.entries()) pfData[k] = v;

    const passphrase = Deno.env.get("PAYFAST_PASSPHRASE") || "";
    const receivedSignature = pfData.signature || "";
    const dataToVerify = { ...pfData };
    delete dataToVerify.signature;
    const calculated = md5(buildParamString(dataToVerify, passphrase));
    if (!receivedSignature || receivedSignature !== calculated) {
      console.warn("ITN signature mismatch");
      return new Response("Invalid signature", { status: 400 });
    }

    // Validate with PayFast server
    const mode = (Deno.env.get("PAYFAST_MODE") || "sandbox").toLowerCase();
    const payfastHost = mode === "live" ? "www.payfast.co.za" : "sandbox.payfast.co.za";
    const confirmResp = await fetch(`https://${payfastHost}/eng/query/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: buildParamString(dataToVerify, passphrase)
    });
    const confirmText = (await confirmResp.text()).trim();
    if (confirmText !== "VALID") {
      console.warn("ITN server validation failed:", confirmText);
      return new Response("Not valid", { status: 400 });
    }

    const ref = pfData.m_payment_id;
    const sb = adminClient();
    const { data: quote, error } = await sb.from("quotes").select("*").eq("ref", ref).maybeSingle();
    if (error) throw error;
    if (!quote) return new Response("Unknown ref", { status: 400 });

    const expected = Number(quote.total).toFixed(2);
    const received = Number(pfData.amount_gross).toFixed(2);
    if (expected !== received) {
      console.warn("Amount mismatch", { ref, expected, received });
      return new Response("Amount mismatch", { status: 400 });
    }
    if (pfData.merchant_id !== Deno.env.get("PAYFAST_MERCHANT_ID")) {
      return new Response("Merchant mismatch", { status: 400 });
    }

    await sb.from("payments").insert({
      quote_ref: ref,
      provider: "payfast",
      pf_payment_id: pfData.pf_payment_id || null,
      m_payment_id: pfData.m_payment_id || null,
      amount_gross: pfData.amount_gross ? Number(pfData.amount_gross) : null,
      amount_fee: pfData.amount_fee ? Number(pfData.amount_fee) : null,
      amount_net: pfData.amount_net ? Number(pfData.amount_net) : null,
      payment_status: pfData.payment_status || null,
      itn_raw: pfData,
      verified: true
    });

    if (pfData.payment_status === "COMPLETE") {
      await sb.from("quotes").update({
        payment_status: "paid", status: "paid", payfast_pf_payment_id: pfData.pf_payment_id || null, paid_at: new Date().toISOString()
      }).eq("ref", ref).neq("payment_status", "paid");
    } else {
      await sb.from("quotes").update({ payment_status: (pfData.payment_status || "unknown").toLowerCase() }).eq("ref", ref).neq("payment_status", "paid");
    }

    return new Response("OK", { status: 200 });
  } catch (err) {
    console.error("payfast-itn error", err);
    return new Response("Server error", { status: 500 });
  }
});
