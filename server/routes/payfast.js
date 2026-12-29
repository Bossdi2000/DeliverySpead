import { Router } from "express";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import { query } from "../db/index.js";

export const payfastRouter = Router();

/**
 * POST /api/payfast/initiate
 * Body: { ref }
 * Returns the PayFast payment URL + signed fields for the given quote.
 * The client redirects the user to PayFast with these fields.
 */
payfastRouter.post("/payfast/initiate", async (req, res) => {
  try {
    const { ref } = req.body || {};
    if (!ref) return res.status(400).json({ error: "ref is required" });

    const { rows } = await query("SELECT * FROM quotes WHERE ref = $1", [ref]);
    const quote = rows[0];
    if (!quote) return res.status(404).json({ error: "Quote not found" });
    if (quote.payment_status === "paid") return res.status(400).json({ error: "Quote already paid" });

    const merchantId = process.env.PAYFAST_MERCHANT_ID;
    const merchantKey = process.env.PAYFAST_MERCHANT_KEY;
    const passphrase = process.env.PAYFAST_PASSPHRASE || "";
    const baseUrl = process.env.PUBLIC_BASE_URL || "http://localhost:5175";
    const mode = (process.env.PAYFAST_MODE || "sandbox").toLowerCase();

    if (!merchantId || !merchantKey) {
      return res.status(500).json({ error: "PayFast is not configured on the server" });
    }

    const payfastHost = mode === "live" ? "www.payfast.co.za" : "sandbox.payfast.co.za";

    const data = {
      merchant_id: merchantId,
      merchant_key: merchantKey,
      return_url: `${baseUrl}/?payment=success&ref=${encodeURIComponent(ref)}`,
      cancel_url: `${baseUrl}/?payment=cancelled&ref=${encodeURIComponent(ref)}`,
      notify_url: `${process.env.PUBLIC_API_URL || baseUrl}/api/payfast/itn`,
      name_first: (quote.customer_name || "Customer").split(" ")[0].slice(0, 100),
      name_last: (quote.customer_name || "Customer").split(" ").slice(1).join(" ").slice(0, 100) || "DeliverySPEED",
      email_address: quote.customer_email || "customer@example.com",
      cell_number: (quote.customer_phone || "").replace(/\D/g, "").slice(0, 15),
      m_payment_id: ref,
      amount: Number(quote.total).toFixed(2),
      item_name: `DeliverySPEED ${quote.service_type} ${ref}`.slice(0, 100),
      item_description: `${quote.parcel_type} | ${quote.pickup_address} -> ${quote.dropoff_address}`.slice(0, 255)
    };

    const signature = makeSignature(data, passphrase);

    return res.json({
      ok: true,
      payfastUrl: `https://${payfastHost}/eng/process`,
      fields: { ...data, signature }
    });
  } catch (err) {
    console.error("POST /api/payfast/initiate error:", err);
    return res.status(500).json({ error: "Failed to initiate payment" });
  }
});

/**
 * POST /api/payfast/itn
 * PayFast Instant Transaction Notification (server-to-server).
 * CRITICAL: verify source IP, verify signature, validate amount, then mark paid.
 * Never trust the browser return URL for payment confirmation.
 */
payfastRouter.post("/payfast/itn", async (req, res) => {
  try {
    // PayFast sends application/x-www-form-urlencoded
    const pfData = { ...req.body };

    // 1. Verify source is a valid PayFast host
    const validHosts = [
      "www.payfast.co.za", "sandbox.payfast.co.za", "w1w.payfast.co.za", "w2w.payfast.co.za"
    ];
    let sourceOk = false;
    try {
      const remoteIp = (req.headers["x-forwarded-for"] || req.socket.remoteAddress || "").toString().split(",")[0].trim();
      for (const host of validHosts) {
        const addrs = await dns.lookup(host, { all: true }).catch(() => []);
        if (addrs.some(a => a.address === remoteIp)) { sourceOk = true; break; }
      }
    } catch (_) { /* fall through */ }
    // In sandbox/dev we may relax; in production you should enforce sourceOk.
    if (process.env.PAYFAST_MODE === "live" && !sourceOk) {
      console.warn("PayFast ITN rejected: invalid source IP");
      return res.status(403).send("Invalid source");
    }

    // 2. Verify signature
    const receivedSignature = pfData.signature;
    const passphrase = process.env.PAYFAST_PASSPHRASE || "";
    const dataToVerify = { ...pfData };
    delete dataToVerify.signature;
    const calculated = makeSignature(dataToVerify, passphrase);
    if (!receivedSignature || receivedSignature !== calculated) {
      console.warn("PayFast ITN signature mismatch", { receivedSignature, calculated });
      return res.status(400).send("Invalid signature");
    }

    // 3. Validate with PayFast server (optional but recommended)
    const mode = (process.env.PAYFAST_MODE || "sandbox").toLowerCase();
    const payfastHost = mode === "live" ? "www.payfast.co.za" : "sandbox.payfast.co.za";
    const paramString = buildParamString(dataToVerify, passphrase);
    const confirmResp = await fetch(`https://${payfastHost}/eng/query/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: paramString
    });
    const confirmText = (await confirmResp.text()).trim();
    if (confirmText !== "VALID") {
      console.warn("PayFast ITN server validation failed:", confirmText);
      return res.status(400).send("Not valid");
    }

    // 4. Confirm merchant and amount
    const ref = pfData.m_payment_id;
    const { rows } = await query("SELECT * FROM quotes WHERE ref = $1", [ref]);
    const quote = rows[0];
    if (!quote) {
      console.warn("PayFast ITN unknown ref", ref);
      return res.status(400).send("Unknown ref");
    }

    const expected = Number(quote.total).toFixed(2);
    const received = Number(pfData.amount_gross).toFixed(2);
    if (expected !== received) {
      console.warn("PayFast ITN amount mismatch", { ref, expected, received });
      return res.status(400).send("Amount mismatch");
    }
    if (pfData.merchant_id !== process.env.PAYFAST_MERCHANT_ID) {
      return res.status(400).send("Merchant mismatch");
    }

    // 5. Record payment & mark quote paid (idempotent)
    await query(
      `INSERT INTO payments (quote_ref, provider, pf_payment_id, m_payment_id, amount_gross, amount_fee, amount_net, payment_status, itn_raw, verified)
       VALUES ($1,'payfast',$2,$3,$4,$5,$6,$7,$8,TRUE)`,
      [
        ref, pfData.pf_payment_id || null, pfData.m_payment_id || null,
        pfData.amount_gross || null, pfData.amount_fee || null, pfData.amount_net || null,
        pfData.payment_status || null, JSON.stringify(pfData)
      ]
    );

    if (pfData.payment_status === "COMPLETE") {
      await query(
        `UPDATE quotes SET payment_status='paid', status='paid', payfast_pf_payment_id=$2, paid_at=NOW() WHERE ref=$1 AND payment_status <> 'paid'`,
        [ref, pfData.pf_payment_id || null]
      );
    } else {
      await query(`UPDATE quotes SET payment_status=$2 WHERE ref=$1 AND payment_status <> 'paid'`, [ref, (pfData.payment_status || "unknown").toLowerCase()]);
    }

    // PayFast expects 200 OK
    return res.status(200).send("OK");
  } catch (err) {
    console.error("PayFast ITN error:", err);
    return res.status(500).send("Server error");
  }
});

function buildParamString(data, passphrase) {
  const keys = Object.keys(data).filter(k => data[k] !== undefined && data[k] !== null && data[k] !== "");
  // PayFast expects fields in the order they were sent; we preserve insertion order of our object
  const pairs = keys.map(k => `${encodeURIComponent(k).replace(/%20/g, "+")}=${encodeURIComponent(String(data[k]).trim()).replace(/%20/g, "+")}`);
  let str = pairs.join("&");
  if (passphrase) str += `&passphrase=${encodeURIComponent(passphrase.trim()).replace(/%20/g, "+")}`;
  return str;
}

function makeSignature(data, passphrase) {
  const paramString = buildParamString(data, passphrase);
  return crypto.createHash("md5").update(paramString).digest("hex");
}
