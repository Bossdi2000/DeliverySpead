import { adminClient, corsHeaders, json } from "../_shared/supabase.ts";

// Confirm a booking from an existing quote (no payment step yet).
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const body = await req.json().catch(() => ({}));
    const ref = String(body.ref || "").trim();
    if (!ref) return json({ error: "ref is required" }, 400);

    const sb = adminClient();
    const { data: quote, error } = await sb.from("quotes").select("ref,status,payment_status").eq("ref", ref).maybeSingle();
    if (error) throw error;
    if (!quote) return json({ error: "Quote not found" }, 404);

    // Idempotent confirm: never regress further-along tracking statuses
    if (["confirmed", "paid", "collected", "in_transit", "delivered"].includes(String(quote.status))) {
      return json({ ok: true, ref, status: quote.status, already: true });
    }
    if (quote.status === "cancelled") {
      return json({ error: "Booking is cancelled and cannot be re-confirmed.", code: "BOOKING_CANCELLED" }, 400);
    }

    const { data, error: upErr } = await sb.from("quotes").update({
      status: "confirmed",
      // keep payment_status as-is (unpaid) until payment is wired
      notes: body.notes ? String(body.notes) : undefined
    }).eq("ref", ref).select("ref,status,payment_status,customer_name,pickup_address,dropoff_address,total,currency").maybeSingle();
    if (upErr) throw upErr;

    return json({ ok: true, ref, status: data?.status || "confirmed", booking: data });
  } catch (err) {
    console.error("booking error", err);
    return json({ error: "Failed to confirm booking", detail: String((err as Error).message || err) }, 500);
  }
});
