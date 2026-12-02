// Steg 1: Säljaragenten.
// En liten webbtjänst som förklarar byggtermer och tar betalt per fråga via x402.
// Andra AI-agenter (eller människor med plånbok) betalar med USDC – här på TESTNÄT.

import "dotenv/config";
import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { sokTerm, allaTermer } from "./byggtermer.js";

const PORT = process.env.PORT || 4021;
const PAY_TO = process.env.PAY_TO;                       // Din plånboksadress (dit pengarna går)
const NETWORK = process.env.NETWORK || "eip155:84532";   // Base Sepolia = testnät
const PRIS = process.env.PRIS || "$0.001";               // Pris per förklaring
// Facilitatorn betalar gasavgiften och för över pengarna. PayAI:s är gratis på testnätet.
// Alternativ: https://x402.org/facilitator (Coinbase) – den hade slut på test-ETH 2026-12-02.
const FACILITATOR = process.env.FACILITATOR_URL || "https://facilitator.payai.network";

if (!PAY_TO) {
  console.error("❌ PAY_TO saknas. Kör först:  npm run ny-planbok");
  process.exit(1);
}
if (NETWORK !== "eip155:84532") {
  console.warn("⚠️  Du kör INTE på testnätet. Riktiga pengar gäller!");
}

// Statistik i minnet – grunden för steg 3 (självfinansierande agent)
const statistik = { startad: new Date().toISOString(), saldaForklaringar: 0, intjanatUSD: 0 };
const prisSomTal = Number(PRIS.replace("$", ""));

const app = express();

// "Facilitatorn" kontrollerar betalningen och för över pengarna på blockkedjan
const facilitator = new HTTPFacilitatorClient({ url: FACILITATOR });
const resursServer = new x402ResourceServer(facilitator).register(NETWORK, new ExactEvmScheme());

// Betalväggen: bara /api/forklara kostar pengar
app.use(
  paymentMiddleware(
    {
      "GET /api/forklara": {
        accepts: [{ scheme: "exact", price: PRIS, network: NETWORK, payTo: PAY_TO }],
        description: "Förklaring av en svensk byggterm med exempel från bygget",
        mimeType: "application/json",
      },
    },
    resursServer,
  ),
);

// --- Gratis: information om tjänsten (så att andra agenter kan hitta den) ---
app.get("/", (req, res) => {
  res.json({
    namn: "Byggterm-agenten",
    beskrivning: "Förklarar svenska bygg- och anläggningstermer. Betala per fråga med x402.",
    pris: PRIS,
    natverk: NETWORK,
    betaltjanst: "GET /api/forklara?term=armering",
    gratis: ["GET /", "GET /api/termer", "GET /api/statistik"],
  });
});

app.get("/api/termer", (req, res) => res.json({ antal: allaTermer().length, termer: allaTermer() }));

app.get("/api/statistik", (req, res) => res.json(statistik));

// --- Betald: själva förklaringen ---
app.get("/api/forklara", (req, res) => {
  const svar = sokTerm(req.query.term);
  // Räknas som såld först när pengarna faktiskt överförts (svaret skickas med status 200)
  res.on("finish", () => {
    if (res.statusCode !== 200) return;
    statistik.saldaForklaringar++;
    statistik.intjanatUSD = +(statistik.saldaForklaringar * prisSomTal).toFixed(6);
    statistik.senasteForsaljning = new Date().toISOString();
  });
  if (!svar) {
    return res.json({ hittad: false, meddelande: `Hittade ingen förklaring för "${req.query.term}". Se /api/termer.` });
  }
  res.json({ hittad: true, ...svar });
});

app.listen(PORT, () => {
  console.log(`🏗️  Byggterm-agenten kör på http://localhost:${PORT}`);
  console.log(`   Pris: ${PRIS} per förklaring • Nätverk: ${NETWORK}`);
  console.log(`   Pengar går till: ${PAY_TO}`);
});
