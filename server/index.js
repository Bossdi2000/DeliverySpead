import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { migrate } from "./db/index.js";
import { quoteRouter } from "./routes/quote.js";
import { payfastRouter } from "./routes/payfast.js";
import { adminRouter } from "./routes/admin.js";

const app = express();
const PORT = Number(process.env.PORT || 8080);

// PayFast ITN needs urlencoded; JSON for our own API
app.use("/api/payfast/itn", express.urlencoded({ extended: false }));
app.use(express.json({ limit: "200kb" }));
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({
  origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(",").map(s => s.trim()) : true,
  credentials: false
}));

app.get("/api/health", (_req, res) => res.json({ ok: true, service: "deliveryspeed-api" }));

app.use("/api", quoteRouter);
app.use("/api", payfastRouter);
app.use("/api", adminRouter);

app.use((err, _req, res, _next) => {
  console.error("Unhandled error:", err);
  res.status(500).json({ error: "Internal server error" });
});

async function start() {
  if (process.env.DATABASE_URL) {
    await migrate();
    console.log("DB migrated");
  } else {
    console.warn("DATABASE_URL not set - running without database (quotes will fail to persist)");
  }
  app.listen(PORT, () => console.log(`DeliverySPEED API listening on :${PORT}`));
}

start().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
