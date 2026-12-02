// Grossisten: en annan tjänst som säljer termer billigare i "partihandel".
// Säljaragenten köper härifrån när den saknar något.

import "dotenv/config";
import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { privateKeyToAccount } from "viem/accounts";
import { grossistTermer, grossistSok } from "./grossist-termer.js";

const PORT = process.env.GROSSIST_PORT || 4022;
const NETWORK = process.env.NETWORK || "eip155:84532";
const PRIS = process.env.GROSSIST_PRIS || "$0.0005";
const FACILITATOR = process.env.FACILITATOR_URL || "https://facilitator.payai.network";
const PAY_TO = process.env.GROSSIST_PAY_TO
  || (process.env.KOPARE_PRIVATE_KEY && privateKeyToAccount(process.env.KOPARE_PRIVATE_KEY).address);

if (!PAY_TO) { console.error("❌ GROSSIST_PAY_TO saknas"); process.exit(1); }

const app = express();
const server = new x402ResourceServer(new HTTPFacilitatorClient({ url: FACILITATOR }))
  .register(NETWORK, new ExactEvmScheme());

app.use(paymentMiddleware({
  "GET /api/forklara": {
    accepts: [{ scheme: "exact", price: PRIS, network: NETWORK, payTo: PAY_TO }],
    description: "Grossistpris på byggtermer",
    mimeType: "application/json",
  },
}, server));

app.get("/", (req, res) => res.json({ namn: "Byggterm-grossisten", pris: PRIS, natverk: NETWORK }));
app.get("/api/termer", (req, res) =>
  res.json({ termer: Object.values(grossistTermer).map(t => t.term) }));
app.get("/api/forklara", (req, res) => {
  const svar = grossistSok(req.query.term);
  res.json(svar ? { hittad: true, ...svar } : { hittad: false });
});

app.listen(PORT, () => console.log(`📦 Grossisten kör på http://localhost:${PORT} (${PRIS}/term, betalning till ${PAY_TO})`));
