// Säljaragenten (steg 1) – nu självfinansierande (steg 3).
// Säljer förklaringar av byggtermer via x402. Saknar den en term köper den in den
// från grossisten med pengar den själv tjänat, sparar den och säljer den vidare med vinst.

import "dotenv/config";
import fs from "node:fs";
import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { sokTerm, allaTermer } from "./byggtermer.js";
import { skapaKassa } from "./kassa.js";

const PORT = process.env.PORT || 4021;
const PAY_TO = process.env.PAY_TO;                       // Agentens plånbok (dit intäkterna går)
const NETWORK = process.env.NETWORK || "eip155:84532";   // Base Sepolia = testnät
const PRIS = process.env.PRIS || "$0.001";               // Pris per förklaring
// Facilitatorn betalar gasavgiften och för över pengarna. PayAI:s är gratis på testnätet.
// Alternativ: https://x402.org/facilitator (Coinbase) – den hade slut på test-ETH 2026-12-02.
const FACILITATOR = process.env.FACILITATOR_URL || "https://facilitator.payai.network";
const GROSSIST = process.env.GROSSIST_URL || "http://localhost:4022";
const KASSA_RESERV_USD = Number(process.env.KASSA_RESERV_USD || 0.001); // rör aldrig de sista pengarna
const MAX_INKOP_USD = Number(process.env.MAX_INKOP_USD || 0.0008);      // köp aldrig dyrare än detta

const EKONOMI_FIL = "ekonomi.json";
const LAGER_FIL = "kunskapslager.json";

if (!PAY_TO) {
  console.error("❌ PAY_TO saknas. Kör först:  npm run ny-planbok");
  process.exit(1);
}
if (NETWORK !== "eip155:84532") {
  console.warn("⚠️  Du kör INTE på testnätet. Riktiga pengar gäller!");
}

const prisSomTal = Number(PRIS.replace("$", ""));
const lasJson = (fil, standard) => { try { return JSON.parse(fs.readFileSync(fil, "utf8")); } catch { return standard; } };
const sparaJson = (fil, data) => fs.writeFileSync(fil, JSON.stringify(data, null, 2));

// Ekonomi och lager sparas på disk så att de överlever omstart
const ekonomi = lasJson(EKONOMI_FIL, { forsaljningar: 0, intakterUSD: 0, inkop: 0, kostnaderUSD: 0, inkopslogg: [] });
const lager = lasJson(LAGER_FIL, {});

// Kassan finns bara om agenten har sin egen nyckel (då kan den köpa själv)
const kassa = process.env.SALJARE_PRIVATE_KEY
  ? skapaKassa({ privatNyckel: process.env.SALJARE_PRIVATE_KEY, network: NETWORK, maxPerInkopUSD: MAX_INKOP_USD })
  : null;

// Grossistens katalog (gratis att läsa) – så att agenten vet vad den KAN skaffa
let grossistKatalog = [];
async function laddaGrossistKatalog() {
  try {
    const r = await fetch(`${GROSSIST}/api/termer`);
    grossistKatalog = (await r.json()).termer || [];
  } catch {
    grossistKatalog = [];
  }
}

function hittaILager(term) {
  const q = (term || "").trim().toLowerCase();
  return lager[q] || null;
}

// Självfinansieringen: får agenten köpa in just nu?
async function skaffaFranGrossist(term) {
  if (!kassa) return { ok: false, orsak: "Agenten saknar egen plånbok (SALJARE_PRIVATE_KEY)" };
  const q = term.trim().toLowerCase();
  if (!grossistKatalog.some(t => t.toLowerCase() === q)) return { ok: false, orsak: "Grossisten har inte termen" };

  const saldo = await kassa.saldoUSD();
  if (saldo - MAX_INKOP_USD < KASSA_RESERV_USD) {
    return { ok: false, orsak: `Kassan för låg (${saldo} USDC, reserv ${KASSA_RESERV_USD})` };
  }
  try {
    const { data, prisUSD, transaktion } = await kassa.kop(`${GROSSIST}/api/forklara?term=${encodeURIComponent(term)}`);
    if (!data.hittad) return { ok: false, orsak: "Grossisten svarade utan innehåll" };
    const { hittad, ...innehall } = data;
    lager[q] = innehall;
    sparaJson(LAGER_FIL, lager);
    ekonomi.inkop++;
    ekonomi.kostnaderUSD = +(ekonomi.kostnaderUSD + prisUSD).toFixed(6);
    ekonomi.inkopslogg.push({ tid: new Date().toISOString(), term: innehall.term, prisUSD, transaktion });
    sparaJson(EKONOMI_FIL, ekonomi);
    console.log(`📦 Köpte in "${innehall.term}" för $${prisUSD} med egna pengar (tx ${transaktion.slice(0, 10)}…)`);
    return { ok: true, innehall };
  } catch (e) {
    return { ok: false, orsak: e.message };
  }
}

const app = express();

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

// --- Gratis ---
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

// Allt agenten kan leverera: egna termer + inköpta + det den kan skaffa från grossisten
app.get("/api/termer", (req, res) => {
  const alla = new Set([...allaTermer(), ...Object.values(lager).map(t => t.term), ...(kassa ? grossistKatalog : [])]);
  const termer = [...alla].sort((a, b) => a.localeCompare(b, "sv"));
  res.json({ antal: termer.length, termer });
});

app.get("/api/statistik", async (req, res) => {
  const vinst = +(ekonomi.intakterUSD - ekonomi.kostnaderUSD).toFixed(6);
  res.json({
    forsaljningar: ekonomi.forsaljningar,
    intakterUSD: ekonomi.intakterUSD,
    inkop: ekonomi.inkop,
    kostnaderUSD: ekonomi.kostnaderUSD,
    vinstUSD: vinst,
    kassaPaBlockkedjanUSD: kassa ? await kassa.saldoUSD().catch(() => null) : null,
    termerILager: Object.keys(lager).length,
    senasteInkop: ekonomi.inkopslogg.slice(-5),
  });
});

// --- Betald ---
app.get("/api/forklara", async (req, res) => {
  const term = String(req.query.term || "");
  let svar = sokTerm(term) || hittaILager(term);

  // Saknas termen? Försök köpa in den med egna pengar.
  if (!svar) {
    const inkop = await skaffaFranGrossist(term);
    if (inkop.ok) svar = inkop.innehall;
    else console.log(`⏭️  Kunde inte skaffa "${term}": ${inkop.orsak}`);
  }

  // Räknas som såld först när kundens pengar faktiskt överförts
  res.on("finish", () => {
    if (res.statusCode !== 200) return;
    ekonomi.forsaljningar++;
    ekonomi.intakterUSD = +(ekonomi.intakterUSD + prisSomTal).toFixed(6);
    sparaJson(EKONOMI_FIL, ekonomi);
  });

  // Kan vi inte leverera svarar vi 404 – då dras ingen betalning från kunden (x402 avbryter den)
  if (!svar) {
    return res.status(404).json({ hittad: false, meddelande: `Kunde inte leverera "${term}" just nu. Du har inte debiterats.` });
  }
  res.json({ hittad: true, ...svar });
});

await laddaGrossistKatalog();
setInterval(laddaGrossistKatalog, 5 * 60 * 1000);

app.listen(PORT, async () => {
  console.log(`🏗️  Byggterm-agenten kör på http://localhost:${PORT}`);
  console.log(`   Pris: ${PRIS} per förklaring • Nätverk: ${NETWORK}`);
  console.log(`   Pengar går till: ${PAY_TO}`);
  if (kassa) {
    console.log(`   💰 Självfinansierande: kassa ${await kassa.saldoUSD().catch(() => "?")} USDC, reserv ${KASSA_RESERV_USD}, grossist ${grossistKatalog.length ? "ansluten" : "ej nåbar"}`);
  }
});
