// Säljaragenten (steg 1) – nu självfinansierande (steg 3).
// Säljer förklaringar av byggtermer via x402. Saknar den en term köper den in den
// från grossisten med pengar den själv tjänat, sparar den och säljer den vidare med vinst.

import "dotenv/config";
import fs from "node:fs";
import express from "express";
import { paymentMiddleware } from "@x402/express";
import { declareDiscoveryExtension } from "@x402/extensions/bazaar";
import { sokTerm, allaTermer } from "./byggtermer.js";
import { skapaKassa } from "./kassa.js";
import { skapaResursServer } from "./betalning.js";
import { hamtaUpphandlingar, filtrera, CPV, LAN } from "./ted.js";
import { panelHtml } from "./panel.js";
import { hamtaTilldelningar, filtrera as filtreraTilldelningar, analysera, foretagsprofil } from "./tilldelningar.js";

const PORT = process.env.PORT || 4021;
const PAY_TO = process.env.PAY_TO;                       // Agentens plånbok (dit intäkterna går)
const NETWORK = process.env.NETWORK || "eip155:84532";   // Base Sepolia = testnät
const PRIS = process.env.PRIS || "$0.001";               // Pris per förklaring
const PRIS_UPPHANDLING = process.env.PRIS_UPPHANDLING || "$0.01"; // Pris per upphandlingssökning
const PRIS_ANALYS = process.env.PRIS_ANALYS || "$0.05";           // Pris per tilldelningsanalys/företagsprofil
const PUBLIK_URL = (process.env.PUBLIK_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${PORT}`).replace(/\/$/, "");
const TESTNAT = NETWORK === "eip155:84532";
const GROSSIST = process.env.GROSSIST_URL || "http://localhost:4022";
const KASSA_RESERV_USD = Number(process.env.KASSA_RESERV_USD || 0.001); // rör aldrig de sista pengarna
const MAX_INKOP_USD = Number(process.env.MAX_INKOP_USD || 0.0008);      // köp aldrig dyrare än detta

const EKONOMI_FIL = "ekonomi.json";
const LAGER_FIL = "kunskapslager.json";

if (!PAY_TO) {
  console.error("❌ PAY_TO saknas. Kör först:  npm run ny-planbok");
  process.exit(1);
}
if (!TESTNAT) {
  console.warn("⚠️  RIKTIGA NÄTET: kunder betalar med riktig USDC.");
}

const prisSomTal = Number(PRIS.replace("$", ""));
const lasJson = (fil, standard) => { try { return JSON.parse(fs.readFileSync(fil, "utf8")); } catch { return standard; } };
const sparaJson = (fil, data) => fs.writeFileSync(fil, JSON.stringify(data, null, 2));

// Ekonomi och lager sparas på disk så att de överlever omstart
const ekonomi = lasJson(EKONOMI_FIL, { forsaljningar: 0, intakterUSD: 0, inkop: 0, kostnaderUSD: 0, inkopslogg: [] });
ekonomi.perTjanst ||= {};
const lager = lasJson(LAGER_FIL, {});

// Kassan finns bara om agenten har sin egen nyckel (då kan den köpa själv).
// På riktiga nätet räcker en mottagaradress – inköp kräver uttryckligt TILLAT_INKOP=1.
const kassa = process.env.SALJARE_PRIVATE_KEY && (TESTNAT || process.env.TILLAT_INKOP === "1")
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

import { createPublicClient, http, erc20Abi } from "viem";
import { base, baseSepolia } from "viem/chains";
const kedja = TESTNAT
  ? { chain: baseSepolia, usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e" }
  : { chain: base, usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913" };
const lasKlient = createPublicClient({ chain: kedja.chain, transport: http() });
async function saldoForAdress(adress) {
  const b = await lasKlient.readContract({ address: kedja.usdc, abi: erc20Abi, functionName: "balanceOf", args: [adress] });
  return Number(b) / 1e6;
}

const app = express();

const resursServer = skapaResursServer(NETWORK);

// CORS: låter appar på andra adresser (t.ex. Agentkollen) läsa agentens data i webbläsaren.
// Betalhuvudena exponeras så att även webbläsarbaserade AI-agenter kan betala.
app.use((req, res, next) => {
  res.set({
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, PAYMENT-SIGNATURE, X-PAYMENT",
    "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE",
  });
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// Betalväggen. serviceName, tags och bazaar-tillägget gör tjänsterna sökbara på x402-marknaden.
app.use(
  paymentMiddleware(
    {
      "GET /api/forklara": {
        accepts: [{ scheme: "exact", price: PRIS, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/forklara`,
        description: "Swedish construction term explained (Swedish), with a practical site example. Förklaring av svensk byggterm.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["sweden", "construction", "glossary", "swedish"],
        extensions: declareDiscoveryExtension({
          input: { term: "armering" },
          inputSchema: { properties: { term: { type: "string", description: "Swedish construction term" } }, required: ["term"] },
          output: { example: { hittad: true, term: "Armering", forklaring: "Stålstänger som gjuts in i betong...", exempel: "..." } },
        }),
      },
      "GET /api/upphandlingar": {
        accepts: [{ scheme: "exact", price: PRIS_UPPHANDLING, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/upphandlingar`,
        description: "Swedish public procurement tenders (last 1-30 days) filtered by category (CPV), county (län) and keyword. Open tenders with deadline and estimated value in SEK. Svenska offentliga upphandlingar.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["sweden", "procurement", "tenders", "public-sector", "construction"],
        extensions: declareDiscoveryExtension({
          input: { kategori: "45", lan: "Västra Götaland", sok: "", dagar: "7", oppna: "1" },
          inputSchema: {
            properties: {
              kategori: { type: "string", description: "CPV division (e.g. 45 = construction, 90 = cleaning, 72 = IT) or Swedish category name" },
              lan: { type: "string", description: "Swedish county, e.g. Stockholm, Skåne, Västra Götaland" },
              sok: { type: "string", description: "Keyword in title or buyer" },
              dagar: { type: "string", description: "Days back, 1-30 (default 7)" },
              oppna: { type: "string", description: "1 = only open tenders with future deadline" },
            },
          },
          output: { example: { antal: 1, upphandlingar: [{ titel: "Snickeriarbeten – Specialsnickerier", kopare: "Kulturförvaltningen", lan: ["Stockholm"], sistaAnbudsdag: "2027-01-14", uppskattatVardeSEK: 8000000, url: "https://ted.europa.eu/sv/notice/817562-2026" }] } },
        }),
      },
      "GET /api/tilldelningar": {
        accepts: [{ scheme: "exact", price: PRIS_ANALYS, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/tilldelningar`,
        description: "Swedish public procurement award analysis: who won, contract values (SEK), number of bids, top winners and buyers, filtered by category (CPV), county and keyword, last 1-90 days. Vem vann svenska upphandlingar.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["sweden", "procurement", "awards", "competitor-intelligence", "market-data"],
        extensions: declareDiscoveryExtension({
          input: { kategori: "45", lan: "Skåne", sok: "", dagar: "30" },
          inputSchema: {
            properties: {
              kategori: { type: "string", description: "CPV division (45 construction, 90 cleaning, 72 IT, 71 engineering) or Swedish category name" },
              lan: { type: "string", description: "Swedish county, e.g. Stockholm, Skåne, Västra Götaland" },
              sok: { type: "string", description: "Keyword in title, buyer or winner" },
              dagar: { type: "string", description: "Days back, 1-90 (default 30)" },
            },
          },
          output: { example: { analys: { antalTilldelningar: 80, medianAntalAnbud: 4, flestVinster: [{ foretag: "Peab Sverige AB", vinster: 3, anbud: 10, vinstandel: 0.3 }] }, tilldelningar: [] } },
        }),
      },
      "GET /api/foretag": {
        accepts: [{ scheme: "exact", price: PRIS_ANALYS, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/foretag`,
        description: "Public procurement track record for a Swedish company: tenders bid, won and lost, win rate, contract value, main competitors and buyers (last 1-90 days, EU TED data). Företagsprofil i offentlig upphandling.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["sweden", "procurement", "company-profile", "competitor-intelligence"],
        extensions: declareDiscoveryExtension({
          input: { namn: "Peab", orgnr: "", dagar: "90" },
          inputSchema: {
            properties: {
              namn: { type: "string", description: "Company name (partial match)" },
              orgnr: { type: "string", description: "Swedish organisation number, e.g. 556540-0677" },
              dagar: { type: "string", description: "Days back, 1-90 (default 90)" },
            },
          },
          output: { example: { sokning: "Peab", deltog: 10, vann: 3, vinstandel: 0.3, vanligasteKonkurrenter: [{ foretag: "NCC Sverige AB", mot: 4 }] } },
        }),
      },
    },
    resursServer,
  ),
);

// --- Gratis ---
app.get("/", (req, res) => {
  res.json({
    namn: "Byggterm-agenten",
    beskrivning: "Svensk upphandlingsdata och byggkunskap för AI-agenter: öppna upphandlingar, vem som vann och till vilket pris, företagsprofiler och byggtermer. Betala per fråga med x402.",
    pris: PRIS,
    natverk: NETWORK,
    betaltjanster: {
      "GET /api/forklara?term=armering": PRIS,
      "GET /api/upphandlingar?kategori=45&lan=Skåne&oppna=1": PRIS_UPPHANDLING,
      "GET /api/tilldelningar?kategori=45&lan=Skåne": PRIS_ANALYS,
      "GET /api/foretag?namn=Peab": PRIS_ANALYS,
    },
    gratis: ["GET /", "GET /api/termer", "GET /api/upphandlingar/oversikt", "GET /api/tilldelningar/oversikt", "GET /api/statistik", "GET /panel"],
  });
});

// Allt agenten kan leverera: egna termer + inköpta + det den kan skaffa från grossisten
app.get("/panel", (req, res) => res.type("html").send(panelHtml()));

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
    kassaPaBlockkedjanUSD: await saldoForAdress(PAY_TO).catch(() => null),
    perTjanst: ekonomi.perTjanst,
    natverk: TESTNAT ? "testnät (låtsaspengar)" : "riktiga nätet (USDC)",
    mottagare: PAY_TO,
    termerILager: Object.keys(lager).length,
    senasteInkop: ekonomi.inkopslogg.slice(-5),
  });
});

function raknaForsaljning(res, tjanst, prisText) {
  res.on("finish", () => {
    if (res.statusCode !== 200) return; // ingen leverans = ingen betalning
    const pris = Number(String(prisText).replace("$", ""));
    ekonomi.forsaljningar++;
    ekonomi.intakterUSD = +(ekonomi.intakterUSD + pris).toFixed(6);
    const t = (ekonomi.perTjanst[tjanst] ||= { antal: 0, intakterUSD: 0 });
    t.antal++; t.intakterUSD = +(t.intakterUSD + pris).toFixed(6);
    ekonomi.senasteForsaljning = new Date().toISOString();
    sparaJson(EKONOMI_FIL, ekonomi);
  });
}

// Gratis smakprov: hur många upphandlingar finns per kategori och län? (lockar köpare)
app.get("/api/upphandlingar/oversikt", async (req, res) => {
  try {
    const dagar = Math.min(30, Math.max(1, Number(req.query.dagar) || 7));
    const { totalt, upphandlingar } = await hamtaUpphandlingar({ dagar });
    const raknaPer = f => upphandlingar.reduce((m, u) => { for (const k of [].concat(f(u))) m[k] = (m[k] || 0) + 1; return m; }, {});
    res.json({
      dagar, totalt,
      oppnaNu: filtrera(upphandlingar, { baraOppna: true }).length,
      perKategori: raknaPer(u => u.kategori),
      perLan: raknaPer(u => u.lan.length ? u.lan : ["Okänt"]),
      kategorikoder: CPV, lan: Object.values(LAN),
      kop: `GET /api/upphandlingar?kategori=45&lan=Skåne&oppna=1 (${PRIS_UPPHANDLING})`,
    });
  } catch (e) {
    res.status(503).json({ fel: e.message });
  }
});

// --- Betald: upphandlingar ---
app.get("/api/upphandlingar", async (req, res) => {
  try {
    const dagar = Math.min(30, Math.max(1, Number(req.query.dagar) || 7));
    const { upphandlingar } = await hamtaUpphandlingar({ dagar });
    const traffar = filtrera(upphandlingar, {
      kategori: req.query.kategori, lan: req.query.lan, sok: req.query.sok, baraOppna: req.query.oppna === "1",
    }).sort((a, b) => (a.sistaAnbudsdag || "9999").localeCompare(b.sistaAnbudsdag || "9999"));
    raknaForsaljning(res, "upphandlingar", PRIS_UPPHANDLING);
    res.json({ dagar, antal: traffar.length, kalla: "TED (EU)", upphandlingar: traffar.slice(0, 100) });
  } catch (e) {
    // TED nere = vi kan inte leverera = kunden debiteras inte
    res.status(503).json({ fel: `Kunde inte hämta upphandlingar just nu: ${e.message}. Du har inte debiterats.` });
  }
});

// Gratis smakprov: tilldelningar senaste 30 dagarna (lockar köpare till analysen)
app.get("/api/tilldelningar/oversikt", async (req, res) => {
  try {
    const { totalt, tilldelningar } = await hamtaTilldelningar({ dagar: 30 });
    const a = analysera(tilldelningar);
    res.json({
      dagar: 30, totalt,
      medianAntalAnbud: a.medianAntalAnbud,
      andelMedEttAnbud: a.andelMedEttAnbud,
      perKategori: tilldelningar.reduce((m, u) => (m[u.kategori] = (m[u.kategori] || 0) + 1, m), {}),
      flestVinsterTopp3: a.flestVinster.slice(0, 3).map(f => ({ foretag: f.foretag, vinster: f.vinster })),
      kop: {
        [`GET /api/tilldelningar?kategori=45&lan=Skåne (${PRIS_ANALYS})`]: "full marknadsanalys och alla tilldelningar",
        [`GET /api/foretag?namn=Peab (${PRIS_ANALYS})`]: "företagets vinster, förluster och konkurrenter",
      },
      notering: "Kontraktsvärden enligt TED; för ramavtal är det ofta beräknat maxvärde.",
    });
  } catch (e) {
    res.status(503).json({ fel: e.message });
  }
});

// --- Betald: tilldelningsanalys ---
app.get("/api/tilldelningar", async (req, res) => {
  try {
    const { dagar, tilldelningar } = await hamtaTilldelningar({ dagar: req.query.dagar || 30 });
    const urval = filtreraTilldelningar(tilldelningar, { kategori: req.query.kategori, lan: req.query.lan, sok: req.query.sok })
      .sort((a, b) => (b.kontraktsvarde || 0) - (a.kontraktsvarde || 0));
    raknaForsaljning(res, "tilldelningar", PRIS_ANALYS);
    res.json({ dagar, kalla: "TED (EU)", analys: analysera(urval), tilldelningar: urval.slice(0, 150),
      notering: "Kontraktsvärden enligt TED; för ramavtal är det ofta beräknat maxvärde." });
  } catch (e) {
    res.status(503).json({ fel: `Kunde inte hämta tilldelningar just nu: ${e.message}. Du har inte debiterats.` });
  }
});

// --- Betald: företagsprofil ---
app.get("/api/foretag", async (req, res) => {
  const namn = String(req.query.namn || "").trim();
  const orgnr = String(req.query.orgnr || "").trim();
  if (namn.length < 2 && !orgnr) {
    return res.status(400).json({ fel: "Ange namn (minst 2 tecken) eller orgnr. Du har inte debiterats." });
  }
  try {
    const { dagar, tilldelningar } = await hamtaTilldelningar({ dagar: req.query.dagar || 90 });
    const profil = foretagsprofil(tilldelningar, { namn, orgnr });
    if (!profil.deltog) {
      return res.status(404).json({ fel: `Hittade inga upphandlingar för "${namn || orgnr}" senaste ${dagar} dagarna. Du har inte debiterats.` });
    }
    raknaForsaljning(res, "foretagsprofiler", PRIS_ANALYS);
    res.json({ dagar, kalla: "TED (EU)", ...profil });
  } catch (e) {
    res.status(503).json({ fel: `Kunde inte hämta data just nu: ${e.message}. Du har inte debiterats.` });
  }
});

// --- Betald: byggtermer ---
app.get("/api/forklara", async (req, res) => {
  const term = String(req.query.term || "");
  let svar = sokTerm(term) || hittaILager(term);

  // Saknas termen? Försök köpa in den med egna pengar.
  if (!svar) {
    const inkop = await skaffaFranGrossist(term);
    if (inkop.ok) svar = inkop.innehall;
    else console.log(`⏭️  Kunde inte skaffa "${term}": ${inkop.orsak}`);
  }

  raknaForsaljning(res, "byggtermer", PRIS);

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
  console.log(`   Upphandlingar: ${PRIS_UPPHANDLING}/sökning • Panel: ${PUBLIK_URL}/panel`);
  if (kassa) {
    console.log(`   💰 Självfinansierande: kassa ${await kassa.saldoUSD().catch(() => "?")} USDC, reserv ${KASSA_RESERV_USD}, grossist ${grossistKatalog.length ? "ansluten" : "ej nåbar"}`);
  }
});
