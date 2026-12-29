import { Router } from "express";
import { query } from "../db/index.js";
import { pricingConfig } from "../config/pricing.js";

export const adminRouter = Router();

/**
 * Minimal admin auth: static bearer token from ADMIN_TOKEN env.
 * Replace with proper session/JWT auth before production.
 */
function requireAdmin(req, res, next) {
  const token = process.env.ADMIN_TOKEN;
  if (!token) return res.status(500).json({ error: "ADMIN_TOKEN not configured" });
  const header = req.headers.authorization || "";
  const provided = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (provided !== token) return res.status(401).json({ error: "Unauthorized" });
  next();
}

/** GET /api/admin/quotes?status=&limit= */
adminRouter.get("/admin/quotes", requireAdmin, async (req, res) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 100, 500);
    const status = req.query.status;
    const params = [];
    let where = "";
    if (status) { params.push(status); where = `WHERE status = $${params.length}`; }
    params.push(limit);
    const { rows } = await query(
      `SELECT id, ref, created_at, status, payment_status, service_type, parcel_type,
              pickup_address, dropoff_address, distance_km, total, currency,
              customer_name, customer_phone, customer_email
       FROM quotes ${where} ORDER BY created_at DESC LIMIT $${params.length}`,
      params
    );
    res.json({ ok: true, quotes: rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch quotes" });
  }
});

/** GET /api/admin/quotes/:ref */
adminRouter.get("/admin/quotes/:ref", requireAdmin, async (req, res) => {
  try {
    const { rows } = await query("SELECT * FROM quotes WHERE ref = $1", [req.params.ref]);
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    const payments = await query("SELECT * FROM payments WHERE quote_ref = $1 ORDER BY created_at DESC", [req.params.ref]);
    res.json({ ok: true, quote: rows[0], payments: payments.rows });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch quote" });
  }
});

/** GET /api/admin/stats */
adminRouter.get("/admin/stats", requireAdmin, async (_req, res) => {
  try {
    const stats = await query(`
      SELECT
        COUNT(*)::int AS total_quotes,
        COUNT(*) FILTER (WHERE payment_status = 'paid')::int AS paid_count,
        COUNT(*) FILTER (WHERE payment_status <> 'paid')::int AS unpaid_count,
        COALESCE(SUM(total) FILTER (WHERE payment_status = 'paid'), 0)::numeric(12,2) AS revenue_paid,
        COALESCE(SUM(total), 0)::numeric(12,2) AS revenue_quoted
      FROM quotes
    `);
    res.json({ ok: true, stats: stats.rows[0] });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to fetch stats" });
  }
});

/** GET /api/admin/pricing - returns current effective pricing config */
adminRouter.get("/admin/pricing", requireAdmin, async (_req, res) => {
  res.json({ ok: true, pricing: pricingConfig, source: "server/config/pricing.js (edit & redeploy to change)" });
});

/**
 * POST /api/admin/pricing
 * Persists an override in admin_settings (key='pricing_override').
 * NOTE: the running server uses the file config by default; to hot-apply,
 * load this on boot or merge in getPricingConfig(). Kept simple & explicit here.
 */
adminRouter.post("/admin/pricing", requireAdmin, async (req, res) => {
  try {
    const value = req.body;
    if (!value || typeof value !== "object") return res.status(400).json({ error: "Invalid pricing payload" });
    await query(
      `INSERT INTO admin_settings (key, value, updated_at) VALUES ('pricing_override', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
      [JSON.stringify(value)]
    );
    res.json({ ok: true, saved: true, note: "Saved to DB. Restart/redeploy server to apply file-based config, or wire loader to read this override." });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to save pricing" });
  }
});

/** POST /api/admin/quotes/:ref/status  { status } */
adminRouter.post("/admin/quotes/:ref/status", requireAdmin, async (req, res) => {
  try {
    const { status } = req.body || {};
    const allowed = ["quoted", "confirmed", "collected", "in_transit", "delivered", "cancelled", "paid"];
    if (!allowed.includes(status)) return res.status(400).json({ error: "Invalid status", allowed });
    const { rowCount } = await query("UPDATE quotes SET status=$2 WHERE ref=$1", [req.params.ref, status]);
    if (!rowCount) return res.status(404).json({ error: "Not found" });
    res.json({ ok: true, ref: req.params.ref, status });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to update status" });
  }
});
