import pg from "pg";
const { Pool } = pg;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === "true" ? { rejectUnauthorized: false } : undefined
});

export async function query(text, params) {
  return pool.query(text, params);
}

export async function migrate() {
  await query(`
    CREATE TABLE IF NOT EXISTS quotes (
      id              BIGSERIAL PRIMARY KEY,
      ref             VARCHAR(32) UNIQUE NOT NULL,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      status          VARCHAR(32) NOT NULL DEFAULT 'quoted',
      currency        VARCHAR(8) NOT NULL DEFAULT 'ZAR',
      pickup_address  TEXT NOT NULL,
      dropoff_address TEXT NOT NULL,
      distance_km     NUMERIC(10,2) NOT NULL DEFAULT 0,
      duration_min    NUMERIC(10,1),
      service_type    VARCHAR(64) NOT NULL,
      parcel_type     VARCHAR(64) NOT NULL,
      vehicle         VARCHAR(64),
      speed           VARCHAR(64),
      extra_stops     INT NOT NULL DEFAULT 0,
      base_fee        NUMERIC(12,2) NOT NULL DEFAULT 0,
      distance_fee    NUMERIC(12,2) NOT NULL DEFAULT 0,
      surcharges      NUMERIC(12,2) NOT NULL DEFAULT 0,
      vat             NUMERIC(12,2) NOT NULL DEFAULT 0,
      total           NUMERIC(12,2) NOT NULL,
      breakdown       JSONB NOT NULL DEFAULT '{}'::jsonb,
      customer_name   VARCHAR(160),
      customer_phone  VARCHAR(64),
      customer_email  VARCHAR(160),
      notes           TEXT,
      payment_status  VARCHAR(32) NOT NULL DEFAULT 'unpaid',
      payfast_pf_payment_id VARCHAR(64),
      paid_at         TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_quotes_ref ON quotes(ref);
    CREATE INDEX IF NOT EXISTS idx_quotes_status ON quotes(status);
    CREATE INDEX IF NOT EXISTS idx_quotes_created ON quotes(created_at DESC);

    CREATE TABLE IF NOT EXISTS payments (
      id              BIGSERIAL PRIMARY KEY,
      quote_ref       VARCHAR(32) NOT NULL REFERENCES quotes(ref) ON DELETE CASCADE,
      provider        VARCHAR(32) NOT NULL DEFAULT 'payfast',
      pf_payment_id   VARCHAR(64),
      m_payment_id    VARCHAR(64),
      amount_gross    NUMERIC(12,2),
      amount_fee      NUMERIC(12,2),
      amount_net      NUMERIC(12,2),
      payment_status  VARCHAR(32),
      itn_raw         JSONB,
      verified        BOOLEAN NOT NULL DEFAULT FALSE,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_payments_quote_ref ON payments(quote_ref);

    CREATE TABLE IF NOT EXISTS admin_settings (
      key         VARCHAR(128) PRIMARY KEY,
      value       JSONB NOT NULL,
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
}
