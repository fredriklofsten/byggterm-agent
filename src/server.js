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
import * as oppnadata from "./oppnadata.js";
import * as foretagshandelser from "./foretagshandelser.js";
import * as trafikverket from "./trafikverket.js";
import * as eu from "./eu.js";
import * as nordic from "./nordic.js";
import * as globalt from "./global.js";
import * as guide from "./x402guide.js";
import * as onchain from "./kedja.js";
import * as webb from "./webblasare.js";
import { kopplaMcp } from "./mcp.js";
import * as bevakning from "./bevakning.js";
import * as filer from "./filer.js";
import { timingSafeEqual } from "node:crypto";
import { hamtaTilldelningar, filtrera as filtreraTilldelningar, analysera, foretagsprofil } from "./tilldelningar.js";

const PORT = process.env.PORT || 4021;
const PAY_TO = process.env.PAY_TO;                       // Agentens plånbok (dit intäkterna går)
const NETWORK = process.env.NETWORK || "eip155:84532";   // Base Sepolia = testnät
const PRIS = process.env.PRIS || "$0.001";               // Pris per förklaring
const PRIS_UPPHANDLING = process.env.PRIS_UPPHANDLING || "$0.01"; // Pris per upphandlingssökning
const PRIS_ANALYS = process.env.PRIS_ANALYS || "$0.05";           // Pris per tilldelningsanalys/företagsprofil
// Priser för öppen svensk data som agenten förädlar
const PRISER = {
  jobb: process.env.PRIS_JOBB || "$0.01",
  anstallare: process.env.PRIS_ANSTALLARE || "$0.05",
  elpris: process.env.PRIS_ELPRIS || "$0.001",
  vader: process.env.PRIS_VADER || "$0.002",
  kommunfakta: process.env.PRIS_KOMMUNFAKTA || "$0.005",
  nyaforetag: process.env.PRIS_NYAFORETAG || "$0.05",
  konkurser: process.env.PRIS_KONKURSER || "$0.05",
  trafik: process.env.PRIS_TRAFIK || "$0.005",
  euTenders: process.env.PRIS_EU_TENDERS || "$0.01",
  euAwards: process.env.PRIS_EU_AWARDS || "$0.05",
  euCompany: process.env.PRIS_EU_COMPANY || "$0.05",
  nordicNew: process.env.PRIS_NORDIC_NEW || "$0.05",
  globalTenders: process.env.PRIS_GLOBAL_TENDERS || "$0.02",
  globalAwards: process.env.PRIS_GLOBAL_AWARDS || "$0.05",
  fx: process.env.PRIS_FX || "$0.001",
  find: process.env.PRIS_FIND || "$0.005",
  wallet: process.env.PRIS_WALLET || "$0.003",
  token: process.env.PRIS_TOKEN || "$0.003",
  ens: process.env.PRIS_ENS || "$0.003",
  transfers: process.env.PRIS_TRANSFERS || "$0.005",
  read: process.env.PRIS_READ || "$0.005",
  pdf: process.env.PRIS_PDF || "$0.01",
  ocr: process.env.PRIS_OCR || "$0.02",
  image: process.env.PRIS_IMAGE || "$0.005",
  weather: process.env.PRIS_WEATHER || "$0.002",
  nordicInsolvency: process.env.PRIS_NORDIC_INSOLVENCY || "$0.05",
  tag: process.env.PRIS_TAG || "$0.002",
};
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
let ruttConfig;
// RapidAPI tar betalt från sina kunder och skickar anropet vidare med en hemlig nyckel. Sådana anrop slipper x402.
const RAPID_HEMLIGHET = (process.env.RAPIDAPI_PROXY_SECRET || process.env.RAPIDAPI_PROXY_SECRE || "").trim();
let rapidVarning = 0;
function viaRapidApi(req) {
  const h = (req.get("x-rapidapi-proxy-secret") || "").trim();
  // Felsökning utan att visa hemligheten: bara längder loggas
  if (h && h !== RAPID_HEMLIGHET && rapidVarning++ < 5) console.log(`RapidAPI-hemlighet matchar inte (mottagen längd ${h.length}, sparad längd ${RAPID_HEMLIGHET.length})`);
  if (!RAPID_HEMLIGHET || !h || h.length !== RAPID_HEMLIGHET.length) return false;
  return timingSafeEqual(Buffer.from(h), Buffer.from(RAPID_HEMLIGHET));
}
const betalvagg = (
  paymentMiddleware(
    ruttConfig = {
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
      "GET /api/jobb": {
        accepts: [{ scheme: "exact", price: PRISER.jobb, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/jobb`,
        description: "Swedish job ads (Arbetsförmedlingen) by keyword and municipality, last 1-60 days, with top employers, occupations and employment types. Svenska jobbannonser.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["sweden", "jobs", "labor-market", "recruitment"],
        extensions: declareDiscoveryExtension({
          input: { q: "elektriker", ort: "Göteborg", dagar: "14" },
          inputSchema: {
            properties: {
              q: { type: "string", description: "Free text: occupation, skill or employer" },
              ort: { type: "string", description: "Swedish municipality, e.g. Göteborg, Malmö, Trollhättan" },
              dagar: { type: "string", description: "Days back, 1-60 (default 14)" },
            },
          },
          output: { example: { totalt: 105, statistik: { flestAnnonser: [{ namn: "Region Skåne", antal: 12 }] }, annonser: [{ rubrik: "Ekonomiassistent", arbetsgivare: "S-Värme AB", orgnr: "5563752863", kommun: "Kumla" }] } },
        }),
      },
      "GET /api/anstallare": {
        accepts: [{ scheme: "exact", price: PRISER.anstallare, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/anstallare`,
        description: "B2B leads: Swedish employers currently hiring (with organisation number), aggregated from job ads by keyword and municipality. Growing companies for sales prospecting. Arbetsgivare som anställer.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["sweden", "leads", "b2b", "prospecting", "hiring-signals"],
        extensions: declareDiscoveryExtension({
          input: { q: "", ort: "Trollhättan", dagar: "30" },
          inputSchema: {
            properties: {
              q: { type: "string", description: "Optional keyword (occupation/skill)" },
              ort: { type: "string", description: "Swedish municipality" },
              dagar: { type: "string", description: "Days back, 1-60 (default 14)" },
            },
          },
          output: { example: { antalArbetsgivare: 104, arbetsgivare: [{ arbetsgivare: "Food Folk Sverige AB", orgnr: "5561812297", annonser: 12, tjanster: 20, yrken: ["Restaurangbiträde"] }] } },
        }),
      },
      "GET /api/elpris": {
        accepts: [{ scheme: "exact", price: PRISER.elpris, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/elpris`,
        description: "Swedish electricity spot prices per hour for price area SE1-SE4 (öre/kWh), with cheapest and most expensive hours. Elpriser.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["sweden", "electricity", "energy", "spot-price"],
        extensions: declareDiscoveryExtension({
          input: { omrade: "SE3", datum: "" },
          inputSchema: {
            properties: {
              omrade: { type: "string", description: "Price area SE1, SE2, SE3 or SE4 (default SE3)" },
              datum: { type: "string", description: "YYYY-MM-DD (default today, tomorrow available after ~13:00 CET)" },
            },
          },
          output: { example: { omrade: "SE3", medel: 143.6, lagst: { timme: "01:00", oreKwh: 101.2 }, billigaste3timmar: ["01:00","03:00","05:00"] } },
        }),
      },
      "GET /api/vader": {
        accepts: [{ scheme: "exact", price: PRISER.vader, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/vader`,
        description: "10-day weather forecast for a Swedish location from SMHI, with daily construction-site weather warnings (frost for concrete, gusts for cranes, heavy rain, snow). Byggväder.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["sweden", "weather", "construction", "forecast"],
        extensions: declareDiscoveryExtension({
          input: { ort: "Göteborg", lat: "", lon: "" },
          inputSchema: {
            properties: {
              ort: { type: "string", description: "Swedish town (larger towns), or use lat/lon" },
              lat: { type: "string", description: "Latitude (Sweden)" },
              lon: { type: "string", description: "Longitude (Sweden)" },
            },
          },
          output: { example: { plats: "Göteborg", dagar: [{ dag: "2026-12-03", minTemp: -2.1, maxByarMs: 16, byggvader: "begränsat", varningar: ["Frost: skydda betong vid gjutning"] }] } },
        }),
      },
      "GET /api/kommunfakta": {
        accepts: [{ scheme: "exact", price: PRISER.kommunfakta, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/kommunfakta`,
        description: "Swedish municipality facts: population trend over 10 years (SCB) and current number of job ads. Kommunfakta.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["sweden", "municipality", "population", "statistics"],
        extensions: declareDiscoveryExtension({
          input: { kommun: "Lilla Edet" },
          inputSchema: {
            properties: {
              kommun: { type: "string", description: "Swedish municipality name" },
            },
          },
          output: { example: { kommun: "Lilla Edet", invanare: 14442, ar: 2024, forandring: { fran: 2015, till: 2024, procent: 9.6 } } },
        }),
      },
      "GET /api/nyaforetag": {
        accepts: [{ scheme: "exact", price: PRISER.nyaforetag, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/nyaforetag`,
        description: "Newly registered Swedish companies (last 1-90 days) from Bolagsverket open data, with organisation number, industry, town and business description. B2B leads for accountants, banks, insurers, web agencies. Excludes sole traders and companies with marketing opt-out. Nya företag.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["sweden", "leads", "new-companies", "b2b", "company-registry"],
        extensions: declareDiscoveryExtension({
          input: { ort: "Göteborg", bransch: "bygg", sok: "", dagar: "30" },
          inputSchema: {
            properties: {
              ort: { type: "string", description: "Swedish postal town, e.g. Göteborg" },
              bransch: { type: "string", description: "Industry in Swedish, e.g. bygg, handel, restaurang, IT, vård, transport" },
              sni: { type: "string", description: "SNI code prefix, e.g. 43" },
              sok: { type: "string", description: "Keyword in name or business description" },
              dagar: { type: "string", description: "Days back, 1-90 (default 30)" },
            },
          },
          output: { example: { antal: 18, foretag: [{ orgnr: "559616-0787", namn: "Agat bygg AB", registrerad: "2026-11-27", bransch: "Bygg", postort: "Göteborg" }] } },
        }),
      },
      "GET /api/konkurser": {
        accepts: [{ scheme: "exact", price: PRISER.konkurser, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/konkurser`,
        description: "Swedish companies in bankruptcy, liquidation or reorganisation started in the last 1-90 days (Bolagsverket open data), by town, industry and type. Credit risk and supplier monitoring. Konkurser och likvidationer.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["sweden", "bankruptcy", "credit-risk", "insolvency", "company-registry"],
        extensions: declareDiscoveryExtension({
          input: { typ: "konkurs", ort: "", bransch: "bygg", dagar: "30" },
          inputSchema: {
            properties: {
              typ: { type: "string", description: "konkurs, likvidation or rekonstruktion (default all)" },
              ort: { type: "string", description: "Swedish postal town" },
              bransch: { type: "string", description: "Industry in Swedish, e.g. bygg, handel, restaurang" },
              sok: { type: "string", description: "Keyword in name or description" },
              dagar: { type: "string", description: "Days back, 1-90 (default 30)" },
            },
          },
          output: { example: { antal: 142, foretag: [{ orgnr: "559xxx-xxxx", namn: "GMT Transport AB", forfarande: "konkurs", inleddes: "2026-10-26", bransch: "Transport", postort: "Trollhättan" }] } },
        }),
      },
      ...(trafikverket.harNyckel() ? {
        "GET /api/trafik": {
          accepts: [{ scheme: "exact", price: PRISER.trafik, network: NETWORK, payTo: PAY_TO }],
          resource: `${PUBLIK_URL}/api/trafik`,
          description: "Current Swedish road traffic disruptions from Trafikverket: roadworks, accidents, obstacles and closures by county and road number. Trafikstörningar och vägarbeten.",
          mimeType: "application/json",
          serviceName: "Byggterm-agenten",
          tags: ["sweden", "traffic", "roadworks", "logistics", "transport"],
          extensions: declareDiscoveryExtension({
            input: { lan: "Västra Götaland", typ: "vagarbete", vag: "45" },
            inputSchema: { properties: {
              lan: { type: "string", description: "Swedish county, e.g. Skåne, Stockholm, Västra Götaland" },
              typ: { type: "string", description: "vagarbete, olycka, hinder or avstangning" },
              vag: { type: "string", description: "Road number, e.g. 45 or E6" },
            } },
            output: { example: { antal: 37, storningar: [{ typ: "Vägarbete", vag: "Väg 45", plats: "Lilla Edet", slut: "2026-12-20T18:00:00" }] } },
          }),
        },
        "GET /api/tag": {
          accepts: [{ scheme: "exact", price: PRISER.tag, network: NETWORK, payTo: PAY_TO }],
          resource: `${PUBLIK_URL}/api/tag`,
          description: "Live train departures from a Swedish station (Trafikverket) with delays, cancellations, track and reasons, next 1-12 hours. Tågavgångar och förseningar.",
          mimeType: "application/json",
          serviceName: "Byggterm-agenten",
          tags: ["sweden", "trains", "public-transport", "delays", "travel"],
          extensions: declareDiscoveryExtension({
            input: { station: "Göteborg C", timmar: "2" },
            inputSchema: { properties: {
              station: { type: "string", description: "Station name, e.g. Göteborg C, Stockholm C, Malmö C" },
              timmar: { type: "string", description: "Hours ahead, 1-12 (default 2)" },
            } },
            output: { example: { station: "Göteborg C", antal: 42, forsenade5min: 6, installda: 1, avgangar: [{ tid: "16:45", till: "Stockholm C", forseningMin: 7 }] } },
          }),
        },
      } : {}),
      "GET /api/eu/tenders": {
        accepts: [{ scheme: "exact", price: PRISER.euTenders, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/eu/tenders`,
        description: "European public procurement: open tenders in all EU/EEA countries (~10,000 per week) from TED, filtered by country, CPV category, NUTS region and keyword, with deadline and estimated value. Up to 100 newest results.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["europe", "eu", "procurement", "tenders", "public-sector", "b2g"],
        extensions: declareDiscoveryExtension({
          input: { country: "DE", cpv: "45", nuts: "", q: "", days: "7", open: "1" },
          inputSchema: { properties: {
            country: { type: "string", description: "ISO country code (DE, FR, PL, SE...) or English name" },
            cpv: { type: "string", description: "CPV prefix, e.g. 45 construction, 72 IT, 90 cleaning, 79 business services" },
            nuts: { type: "string", description: "NUTS region prefix, e.g. DE2 (Bavaria), FR1 (Paris region)" },
            q: { type: "string", description: "Free-text keyword" },
            days: { type: "string", description: "Days back, 1-90 (default 7)" },
            open: { type: "string", description: "1 = only tenders with deadline in the future" },
          } },
          output: { example: { total: 699, tenders: [{ title: "Electrical engineering installation works", buyer: "...", country: "DEU", deadline: "2027-01-12", estimatedValue: 143000, currency: "EUR" }] } },
        }),
      },
      "GET /api/eu/awards": {
        accepts: [{ scheme: "exact", price: PRISER.euAwards, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/eu/awards`,
        description: "European contract award analysis from TED: who won public contracts, contract values, number of bids, single-bid share, top winners and countries. Filter by country, CPV, NUTS region and keyword, 1-90 days. Competitor and market intelligence.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["europe", "eu", "procurement", "contract-awards", "competitor-intelligence", "market-data"],
        extensions: declareDiscoveryExtension({
          input: { country: "FR", cpv: "72", nuts: "", q: "", days: "30" },
          inputSchema: { properties: {
            country: { type: "string", description: "ISO country code or English name" },
            cpv: { type: "string", description: "CPV prefix" },
            nuts: { type: "string", description: "NUTS region prefix" },
            q: { type: "string", description: "Free-text keyword" },
            days: { type: "string", description: "Days back, 1-90 (default 30)" },
          } },
          output: { example: { total: 116, analysis: { medianBids: 4, topWinners: [{ company: "SOPRA STERIA GROUP", wins: 4 }] } } },
        }),
      },
      "GET /api/eu/company": {
        accepts: [{ scheme: "exact", price: PRISER.euCompany, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/eu/company`,
        description: "A company's public contract wins across Europe (TED): number of wins, total value per currency, countries, top buyers and competitors met, last 1-90 days.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["europe", "procurement", "company-profile", "competitor-intelligence", "due-diligence"],
        extensions: declareDiscoveryExtension({
          input: { name: "Skanska", country: "", cpv: "", days: "90" },
          inputSchema: { properties: {
            name: { type: "string", description: "Company name (partial match, min 3 characters)" },
            country: { type: "string", description: "Optional buyer country filter" },
            cpv: { type: "string", description: "Optional CPV prefix" },
            days: { type: "string", description: "Days back, 1-90 (default 90)" },
          } },
          output: { example: { query: "Skanska", wins: 21, countries: [{ name: "SWE", count: 9 }, { name: "CZE", count: 8 }] } },
        }),
      },
      "GET /api/nordic/new-companies": {
        accepts: [{ scheme: "exact", price: PRISER.nordicNew, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/nordic/new-companies`,
        description: "Newly registered companies in Sweden, Norway and Finland (last 1-90 days) from official open business registers: company ID, name, legal form, industry (NACE), town and activity. B2B sales leads for the Nordics. Sole proprietors excluded.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["nordics", "sweden", "norway", "finland", "leads", "new-companies", "company-registry"],
        extensions: declareDiscoveryExtension({
          input: { country: "NO,FI", industry: "construction", town: "", q: "", nace: "", days: "30" },
          inputSchema: { properties: {
            country: { type: "string", description: "SE, NO and/or FI, comma separated (default all)" },
            industry: { type: "string", description: "Industry: construction, trade, IT, real estate, transport, health, professional services..." },
            nace: { type: "string", description: "NACE/SNI code prefix, e.g. 43 or 62" },
            town: { type: "string", description: "Town or municipality" },
            q: { type: "string", description: "Keyword in name or activity" },
            days: { type: "string", description: "Days back, 1-90 (default 30)" },
          } },
          output: { example: { total: 335, byCountry: [{ name: "FI", count: 171 }], companies: [{ country: "NO", id: "9xxxxxxxx", name: "ABT ENTREPRENØR AS", industry: "Construction", town: "Kløfta" }] } },
        }),
      },
      "GET /api/nordic/insolvencies": {
        accepts: [{ scheme: "exact", price: PRISER.nordicInsolvency, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/nordic/insolvencies`,
        description: "Bankruptcies, liquidations and restructurings started in Sweden, Norway and Finland (last 1-90 days) from official open registers, by country, industry and town. Credit risk, supplier and customer monitoring.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["nordics", "bankruptcy", "insolvency", "credit-risk", "sweden", "norway", "finland"],
        extensions: declareDiscoveryExtension({
          input: { type: "bankruptcy", country: "SE,NO,FI", industry: "construction", town: "", days: "30" },
          inputSchema: { properties: {
            type: { type: "string", description: "bankruptcy, liquidation or restructuring (default all)" },
            country: { type: "string", description: "SE, NO and/or FI" },
            industry: { type: "string", description: "Industry, e.g. construction, trade, restaurants" },
            nace: { type: "string", description: "NACE code prefix" },
            town: { type: "string", description: "Town or municipality" },
            days: { type: "string", description: "Days back, 1-90 (default 30)" },
          } },
          output: { example: { total: 1463, byCountry: [{ name: "SE", count: 857 }, { name: "NO", count: 357 }, { name: "FI", count: 249 }] } },
        }),
      },
      "GET /api/global/tenders": {
        accepts: [{ scheme: "exact", price: PRISER.globalTenders, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/global/tenders`,
        description: "Worldwide public tenders in one query: EU (TED), UK (Find a Tender), Canada (CanadaBuys) and World Bank-financed procurement in 100+ countries (Africa, Asia, Latin America). Filter by keyword, country and days; deadlines and links.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["global", "procurement", "tenders", "world-bank", "uk", "canada", "eu", "b2g", "international-business"],
        extensions: declareDiscoveryExtension({
          input: { q: "construction", country: "", sources: "", days: "7", open: "1" },
          inputSchema: { properties: {
            q: { type: "string", description: "Keyword, e.g. construction, software, medical, solar" },
            country: { type: "string", description: "ISO2 country code: EU countries→TED, GB→UK, CA→Canada, any other (e.g. KE, IN, BR)→World Bank" },
            sources: { type: "string", description: "Comma list of eu, uk, ca, wb (default all)" },
            days: { type: "string", description: "Days back, 1-90 (default 7)" },
            open: { type: "string", description: "1 = only future deadlines (EU, UK)" },
          } },
          output: { example: { total: 214, sources: { eu: { ok: true, results: 100 }, wb: { ok: true, results: 100 } }, tenders: [{ source: "World Bank", country: "Kenya", title: "Construction of roads...", deadline: "2026-12-20" }] } },
        }),
      },
      "GET /api/global/awards": {
        accepts: [{ scheme: "exact", price: PRISER.globalAwards, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/global/awards`,
        description: "Who won public contracts worldwide: EU (TED), UK (Find a Tender), USA (USAspending federal contracts) and Australia (AusTender) in one query, with values, buyers and top winners. Competitor and market intelligence across continents.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["global", "procurement", "contract-awards", "usa", "uk", "australia", "eu", "competitor-intelligence"],
        extensions: declareDiscoveryExtension({
          input: { q: "software", country: "", sources: "", days: "14", minValue: "" },
          inputSchema: { properties: {
            q: { type: "string", description: "Keyword (title, buyer or winner)" },
            country: { type: "string", description: "ISO2: EU countries, GB, US or AU" },
            sources: { type: "string", description: "Comma list of eu, uk, us, au (default all)" },
            days: { type: "string", description: "Days back, 1-90 (default 14)" },
            minValue: { type: "string", description: "Minimum contract value (original currency)" },
          } },
          output: { example: { total: 288, topWinners: [{ company: "CDW GOVERNMENT LLC", wins: 6 }], awards: [{ source: "USA/USAspending", winners: ["..."], value: 147400, currency: "USD" }] } },
        }),
      },
      "GET /api/fx": {
        accepts: [{ scheme: "exact", price: PRISER.fx, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/fx`,
        description: "Official ECB reference exchange rates for ~30 currencies, latest or historical date.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["fx", "currency", "exchange-rates", "finance"],
        extensions: declareDiscoveryExtension({
          input: { base: "USD", symbols: "EUR,SEK", date: "" },
          inputSchema: { properties: {
            base: { type: "string", description: "Base currency, e.g. USD" },
            symbols: { type: "string", description: "Comma list of target currencies (default all)" },
            date: { type: "string", description: "YYYY-MM-DD (default latest)" },
          } },
          output: { example: { base: "USD", date: "2026-12-02", rates: { EUR: 0.92115, SEK: 10.3427 } } },
        }),
      },
      "GET /api/weather": {
        accepts: [{ scheme: "exact", price: PRISER.weather, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/weather`,
        description: "Worldwide daily weather forecast up to 16 days for any coordinates, with outdoor/construction work warnings (frost, strong gusts, heavy precipitation).",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["weather", "forecast", "global", "construction", "outdoor-work"],
        extensions: declareDiscoveryExtension({
          input: { lat: "40.71", lon: "-74.00", days: "7" },
          inputSchema: { properties: {
            lat: { type: "string", description: "Latitude" }, lon: { type: "string", description: "Longitude" },
            days: { type: "string", description: "Forecast days, 1-16 (default 7)" },
          } },
          output: { example: { days: [{ date: "2026-12-03", min: -2, max: 5, precipitation: 0, maxGusts: 40, outdoorWorkWarnings: ["frost"] }] } },
        }),
      },
      "GET /api/x402/find": {
        accepts: [{ scheme: "exact", price: PRISER.find, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/x402/find`,
        description: "Find the best x402 paid API for any task: searches the whole x402 Bazaar and ranks by keyword relevance, REAL 30-day unique paying customers, price and recency. Flags services with suspected self-generated bot traffic.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["x402","discovery","api-search","agents","marketplace"],
        extensions: declareDiscoveryExtension({
          input: { need: "weather forecast", maxPrice: "0.01", sort: "score", limit: "20" },
          inputSchema: { properties: { need: { type: "string", description: "What you need, e.g. weather forecast, company data, web search" }, maxPrice: { type: "string", description: "Max price per call in USD" }, sort: { type: "string", description: "score (default), payers or price" }, limit: { type: "string", description: "Max results, 1-50" } } },
          output: { example: { matches: 507, results: [{ url: "https://...", priceUsd: 0.002, payers30d: 388, suspectedBotTraffic: false }] } },
        }),
      },
      "GET /api/chain/wallet": {
        accepts: [{ scheme: "exact", price: PRISER.wallet, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/chain/wallet`,
        description: "Wallet overview on Base or Ethereum: ETH balance, USDC/USDT/DAI/WETH/BTC-token balances plus custom tokens, transaction count, contract or not. Accepts 0x address or .eth name.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["crypto","onchain","wallet","base","ethereum","balances"],
        extensions: declareDiscoveryExtension({
          input: { address: "vitalik.eth", chain: "ethereum", tokens: "" },
          inputSchema: { properties: { address: { type: "string", description: "0x address or ENS name" }, chain: { type: "string", description: "base (default) or ethereum" }, tokens: { type: "string", description: "Optional comma list of extra ERC-20 contracts" } } },
          output: { example: { native: { symbol: "ETH", balance: "5.80" }, tokens: [{ token: "USDC", balance: "42.19" }] } },
        }),
      },
      "GET /api/chain/token": {
        accepts: [{ scheme: "exact", price: PRISER.token, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/chain/token`,
        description: "ERC-20 token facts on Base or Ethereum: name, symbol, decimals, total supply, bytecode size. Facts only, not investment advice.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["crypto","onchain","token","erc20","base","ethereum"],
        extensions: declareDiscoveryExtension({
          input: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", chain: "base" },
          inputSchema: { properties: { address: { type: "string", description: "Token contract address" }, chain: { type: "string", description: "base or ethereum" } } },
          output: { example: { name: "USD Coin", symbol: "USDC", decimals: 6, totalSupply: "4160233880.71" } },
        }),
      },
      "GET /api/chain/ens": {
        accepts: [{ scheme: "exact", price: PRISER.ens, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/chain/ens`,
        description: "ENS resolution both ways: .eth name to address (with avatar) or address to primary name.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["crypto","ens","ethereum","identity"],
        extensions: declareDiscoveryExtension({
          input: { name: "vitalik.eth" },
          inputSchema: { properties: { name: { type: "string", description: "ENS name or 0x address" } } },
          output: { example: { name: "vitalik.eth", address: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045" } },
        }),
      },
      "GET /api/chain/transfers": {
        accepts: [{ scheme: "exact", price: PRISER.transfers, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/chain/transfers`,
        description: "Recent ERC-20 transfers in and out of a wallet on Base or Ethereum (default USDC, any token), last 100-5000 blocks.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["crypto","onchain","transfers","payments","base","ethereum"],
        extensions: declareDiscoveryExtension({
          input: { address: "0x...", chain: "base", token: "", blocks: "2000" },
          inputSchema: { properties: { address: { type: "string", description: "0x address or ENS name" }, chain: { type: "string", description: "base or ethereum" }, token: { type: "string", description: "Token contract (default USDC)" }, blocks: { type: "string", description: "Blocks back, 100-5000" } } },
          output: { example: { count: 1, transfers: [{ direction: "in", amount: "0.0657", tx: "0x..." }] } },
        }),
      },
      "GET /api/web/read": {
        accepts: [{ scheme: "exact", price: PRISER.read, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/web/read`,
        description: "Read any public web page as clean text for AI agents: title, author, language, excerpt and main text (max 20,000 chars). Respects robots.txt and noai opt-outs; private/internal addresses blocked.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["web","scraping","reader","markdown","agents","content-extraction"],
        extensions: declareDiscoveryExtension({
          input: { url: "https://en.wikipedia.org/wiki/Concrete" },
          inputSchema: { properties: { url: { type: "string", description: "Public http(s) URL" } } },
          output: { example: { title: "Concrete", words: 15861, text: "Concrete is a composite material..." } },
        }),
      },
      "GET /api/files/text": {
        accepts: [{ scheme: "exact", price: PRISER.pdf, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/files/text`,
        description: "Extract text from a PDF or Word (.docx) file at a public URL: page-separated text, page count and word count (max 25 MB, 100k chars). Optional page ranges.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["pdf","docx","document","text-extraction","files","agents"],
        extensions: declareDiscoveryExtension({
          input: { url: "https://arxiv.org/pdf/1706.03762", pages: "1-2" },
          inputSchema: { properties: { url: { type: "string", description: "Public URL of a PDF or .docx file" }, pages: { type: "string", description: "Optional page ranges, e.g. 1-3,7" } } },
          output: { example: { format: "pdf", pages: 15, words: 1026, text: "--- Page 1 ---..." } },
        }),
      },
      "GET /api/files/ocr": {
        accepts: [{ scheme: "exact", price: PRISER.ocr, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/files/ocr`,
        description: "OCR: read the text in an image (photo, scan, screenshot) at a public URL. Languages eng, swe, deu, fra, spa, nor, dan, fin, ita, nld, pol (combine with +). Returns text and confidence.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["ocr","image-to-text","scan","files","agents"],
        extensions: declareDiscoveryExtension({
          input: { url: "https://tesseract.projectnaptha.com/img/eng_bw.png", lang: "eng" },
          inputSchema: { properties: { url: { type: "string", description: "Public URL of a PNG/JPG/WebP/TIFF image" }, lang: { type: "string", description: "Language code(s), e.g. eng or swe+eng" } } },
          output: { example: { confidence: 92, text: "Mild Splendour of the various-vested Night!..." } },
        }),
      },
      "GET /api/files/image": {
        accepts: [{ scheme: "exact", price: PRISER.image, network: NETWORK, payTo: PAY_TO }],
        resource: `${PUBLIK_URL}/api/files/image`,
        description: "Convert and resize an image from a public URL to WebP, AVIF, PNG or JPEG. Returns a base64 data URL plus original and new dimensions and sizes.",
        mimeType: "application/json",
        serviceName: "Byggterm-agenten",
        tags: ["image","resize","convert","webp","files","agents"],
        extensions: declareDiscoveryExtension({
          input: { url: "https://example.com/photo.jpg", format: "webp", width: "800", quality: "80" },
          inputSchema: { properties: { url: { type: "string", description: "Public image URL" }, format: { type: "string", description: "webp (default), avif, png or jpeg" }, width: { type: "string", description: "Max width px" }, height: { type: "string", description: "Max height px" }, quality: { type: "string", description: "30-100" }, fit: { type: "string", description: "inside (default) or cover" } } },
          output: { example: { result: { format: "webp", width: 200, bytes: 11794, dataUrl: "data:image/webp;base64,..." } } },
        }),
      },
    },
    resursServer,
  )
);
app.use((req, res, next) => (viaRapidApi(req) ? next() : betalvagg(req, res, next)));

// --- Gratis ---
app.get("/", (req, res) => {
  res.json({
    namn: "Byggterm-agenten",
    description: "Data and tools for AI agents: x402 API finder ranked by real usage, onchain wallet/token data, web page reader, global public procurement (EU, UK, USA, Canada, Australia, World Bank), Nordic company registers and Swedish business data: EU public tenders and contract awards, company track records, new companies and bankruptcies, jobs, electricity prices, weather, traffic. Pay per request with x402 (USDC on Base).",
    beskrivning: "Svensk data för AI-agenter: upphandlingar och vinnare, företagsprofiler, nya företag, konkurser, jobbannonser och arbetsgivar-leads, elpriser, byggväder, kommunfakta och byggtermer. Betala per fråga med x402.",
    pris: PRIS,
    natverk: NETWORK,
    betaltjanster: {
      "GET /api/forklara?term=armering": PRIS,
      "GET /api/upphandlingar?kategori=45&lan=Skåne&oppna=1": PRIS_UPPHANDLING,
      "GET /api/tilldelningar?kategori=45&lan=Skåne": PRIS_ANALYS,
      "GET /api/foretag?namn=Peab": PRIS_ANALYS,
      "GET /api/jobb?q=elektriker&ort=Göteborg": PRISER.jobb,
      "GET /api/anstallare?ort=Trollhättan": PRISER.anstallare,
      "GET /api/elpris?omrade=SE3": PRISER.elpris,
      "GET /api/vader?ort=Göteborg": PRISER.vader,
      "GET /api/kommunfakta?kommun=Lilla Edet": PRISER.kommunfakta,
      "GET /api/nyaforetag?ort=Göteborg&bransch=bygg": PRISER.nyaforetag,
      "GET /api/konkurser?typ=konkurs&bransch=bygg": PRISER.konkurser,
      "GET /api/eu/tenders?country=DE&cpv=45&open=1": PRISER.euTenders,
      "GET /api/eu/awards?country=FR&cpv=72&days=30": PRISER.euAwards,
      "GET /api/eu/company?name=Skanska": PRISER.euCompany,
      "GET /api/x402/find?need=weather": PRISER.find,
      "GET /api/chain/wallet?address=vitalik.eth&chain=ethereum": PRISER.wallet,
      "GET /api/chain/token?address=0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913": PRISER.token,
      "GET /api/chain/ens?name=vitalik.eth": PRISER.ens,
      "GET /api/chain/transfers?address=0x...&chain=base": PRISER.transfers,
      "GET /api/web/read?url=https://example.com": PRISER.read,
      "GET /api/files/text?url=https://.../file.pdf": PRISER.pdf,
      "GET /api/files/ocr?url=https://.../scan.png&lang=swe": PRISER.ocr,
      "GET /api/files/image?url=https://.../photo.jpg&format=webp&width=800": PRISER.image,
      "GET /api/global/tenders?q=construction&days=7": PRISER.globalTenders,
      "GET /api/global/awards?q=software&days=14": PRISER.globalAwards,
      "GET /api/fx?base=USD&symbols=EUR,SEK": PRISER.fx,
      "GET /api/weather?lat=40.71&lon=-74.00": PRISER.weather,
      "GET /api/nordic/new-companies?country=NO,FI&industry=construction": PRISER.nordicNew,
      "GET /api/nordic/insolvencies?type=bankruptcy&country=SE,NO,FI": PRISER.nordicInsolvency,
      ...(trafikverket.harNyckel() ? {
        "GET /api/trafik?lan=Västra Götaland&typ=vagarbete": PRISER.trafik,
        "GET /api/tag?station=Göteborg C": PRISER.tag,
      } : {}),
    },
    gratis: ["GET /", "GET /api/termer", "GET /api/upphandlingar/oversikt", "GET /api/tilldelningar/oversikt", "GET /api/foretagshandelser/oversikt", "GET /api/eu/overview", "GET /api/nordic/overview", "GET /api/x402/stats", "GET /bevakning", "GET /api/statistik", "GET /panel"],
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
    raknaSalj(tjanst, prisText);
  });
}
function raknaSalj(tjanst, prisText) {
  {
    const pris = Number(String(prisText).replace("$", ""));
    ekonomi.forsaljningar++;
    ekonomi.intakterUSD = +(ekonomi.intakterUSD + pris).toFixed(6);
    const t = (ekonomi.perTjanst[tjanst] ||= { antal: 0, intakterUSD: 0 });
    t.antal++; t.intakterUSD = +(t.intakterUSD + pris).toFixed(6);
    ekonomi.senasteForsaljning = new Date().toISOString();
    sparaJson(EKONOMI_FIL, ekonomi);
  }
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

// --- Betald: öppen svensk data (jobb, leads, el, väder, kommuner) ---
const verktygsRegister = [];
function oppenDataRutt(path, namn, fn) {
  verktygsRegister.push({ path, namn, fn, pris: PRISER[namn], verktyg: path.replace(/^\/api\//, "").replace(/[^a-z0-9]+/gi, "_").toLowerCase() });
  app.get(path, async (req, res) => {
    try {
      const data = await fn(req.query);
      raknaForsaljning(res, namn, PRISER[namn]);
      res.json(data);
    } catch (e) {
      // Felaktig fråga (400/404) eller källa nere (503) = ingen leverans = ingen debitering
      res.status(e.kod || 503).json({ fel: `${e.message}. Du har inte debiterats.`, error: `${e.message}. You have not been charged.` });
    }
  });
}
oppenDataRutt("/api/jobb", "jobb", q => oppnadata.jobb(q));
oppenDataRutt("/api/anstallare", "anstallare", q => oppnadata.anstallare(q));
oppenDataRutt("/api/elpris", "elpris", q => oppnadata.elpris(q));
oppenDataRutt("/api/vader", "vader", q => oppnadata.vader(q));
// --- EU-wide procurement (TED) ---
oppenDataRutt("/api/eu/tenders", "euTenders", q => eu.tenders(q));
oppenDataRutt("/api/eu/awards", "euAwards", q => eu.awards(q));
oppenDataRutt("/api/eu/company", "euCompany", q => eu.company(q));
// --- Agent tools: x402 finder, onchain, web reader ---
oppenDataRutt("/api/x402/find", "find", q => guide.find(q));
oppenDataRutt("/api/chain/wallet", "wallet", onchain.skyddaRpc(onchain.wallet));
oppenDataRutt("/api/chain/token", "token", onchain.skyddaRpc(onchain.token));
oppenDataRutt("/api/chain/ens", "ens", onchain.skyddaRpc(onchain.ens));
oppenDataRutt("/api/chain/transfers", "transfers", onchain.skyddaRpc(onchain.transfers));
oppenDataRutt("/api/web/read", "read", q => webb.read(q));
oppenDataRutt("/api/files/text", "pdf", q => filer.dokumentText(q));
oppenDataRutt("/api/files/ocr", "ocr", q => filer.ocr(q));
oppenDataRutt("/api/files/image", "image", q => filer.bild(q));
app.get("/api/x402/stats", async (req, res) => {
  try { res.json(await guide.marketStats()); } catch (e) { res.status(503).json({ error: e.message }); }
});

// --- Global ---
oppenDataRutt("/api/global/tenders", "globalTenders", q => globalt.tenders(q));
oppenDataRutt("/api/global/awards", "globalAwards", q => globalt.awards(q));
oppenDataRutt("/api/fx", "fx", q => globalt.fx(q));
oppenDataRutt("/api/weather", "weather", q => globalt.weather(q));
oppenDataRutt("/api/nordic/new-companies", "nordicNew", q => nordic.newCompanies(q));
oppenDataRutt("/api/nordic/insolvencies", "nordicInsolvency", q => nordic.insolvencies(q));
app.get("/api/nordic/overview", async (req, res) => {
  try { res.json(await nordic.overview()); } catch (e) { res.status(503).json({ error: e.message }); }
});
app.get("/api/eu/overview", async (req, res) => {
  try { res.json(await eu.overview()); } catch (e) { res.status(503).json({ error: e.message }); }
});
oppenDataRutt("/api/nyaforetag", "nyaforetag", q => foretagshandelser.nyaForetag(q));
oppenDataRutt("/api/konkurser", "konkurser", q => foretagshandelser.konkurser(q));
app.get("/api/foretagshandelser/oversikt", async (req, res) => {
  try {
    res.json({ ...(await foretagshandelser.oversikt()),
      kop: { [`GET /api/nyaforetag?ort=Göteborg&bransch=bygg (${PRISER.nyaforetag})`]: "nya företag med orgnr och verksamhet",
             [`GET /api/konkurser?typ=konkurs&bransch=bygg (${PRISER.konkurser})`]: "konkurser, likvidationer, rekonstruktioner" } });
  } catch (e) { res.status(503).json({ fel: e.message }); }
});
app.get("/api/halsa", async (req, res) => {
  res.json({ ok: true, natverk: NETWORK, trafikverket: trafikverket.harNyckel() ? await trafikverket.halsa() : "ingen nyckel" });
});
if (trafikverket.harNyckel()) {
  oppenDataRutt("/api/trafik", "trafik", q => trafikverket.trafikstorningar(q));
  oppenDataRutt("/api/tag", "tag", q => trafikverket.tag(q));
}
oppenDataRutt("/api/kommunfakta", "kommunfakta", q => {
  if (!q.kommun) throw Object.assign(new Error("Ange kommun"), { kod: 400 });
  return oppnadata.kommunfakta(q);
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

// --- Upphandlingsbevakning för företag (människor, Stripe-prenumeration) ---
app.get("/bevakning", (req, res) => res.type("html").send(bevakning.sida()));
app.get("/api/bevakning/forhandsvisning", async (req, res) => {
  try { res.json(await bevakning.forhandsvisning(req.query)); }
  catch (e) { res.status(e.kod || 503).json({ fel: e.message }); }
});
app.get("/api/bevakning/exempel", async (req, res) => {
  try { const val = bevakning.tolkaVal(req.query.val || "SE232_45"); res.type("html").send(bevakning.rapportHtml(val, await bevakning.matchningar(val))); }
  catch (e) { res.status(503).send(e.message); }
});
app.post("/api/bevakning/skicka", async (req, res) => {
  const hemlig = process.env.BEVAKNING_HEMLIGHET;
  if (!hemlig || req.get("x-hemlighet") !== hemlig) return res.status(401).json({ fel: "Obehörig" });
  try { res.json(await bevakning.skickaVeckorapporter()); } catch (e) { res.status(500).json({ fel: e.message }); }
});

// --- MCP: alla betaltjänster som verktyg för AI-assistenter (betalning per anrop via x402) ---
kopplaMcp(app, {
  register: verktygsRegister, ruttConfig, resursServer, network: NETWORK, payTo: PAY_TO,
  raknaForsaljning: (namn, pris) => raknaSalj(namn, pris),
  gratis: [
    { verktyg: "eu_overview", beskrivning: "Free: overview of open EU public tenders by country and sector.", fn: () => eu.overview() },
    { verktyg: "nordic_overview", beskrivning: "Free: overview of new companies and insolvencies in Sweden, Norway, Finland.", fn: () => nordic.overview() },
    { verktyg: "x402_market_stats", beskrivning: "Free: size of the x402 paid-API market and most-used services.", fn: () => guide.marketStats() },
  ],
});

// --- Upptäckt: llms.txt, OpenAPI och .well-known/x402 så AI-sökmotorer och kataloger hittar tjänsterna ---
function tjansteLista() {
  return verktygsRegister.map(v => {
    const cfg = ruttConfig[`GET ${v.path}`] || {};
    const props = cfg.extensions?.bazaar?.schema?.properties?.input?.properties?.queryParams?.properties || {};
    return { path: v.path, tool: v.verktyg, price: v.pris, description: cfg.description || "", params: props, tags: cfg.tags || [] };
  });
}
app.get("/.well-known/x402", (req, res) => res.json({
  version: 2, name: "Byggterm-agenten", payTo: PAY_TO, network: NETWORK, mcp: `${PUBLIK_URL}/mcp`,
  resources: tjansteLista().map(t => `${PUBLIK_URL}${t.path}`),
}));
app.get("/openapi.json", (req, res) => {
  const paths = {};
  for (const t of tjansteLista()) {
    paths[t.path] = { get: {
      operationId: t.tool, summary: t.description.slice(0, 120), description: `${t.description} Price ${t.price} USDC per call via x402 (HTTP 402).`,
      tags: t.tags, "x-x402-price": t.price, "x-x402-network": NETWORK,
      parameters: Object.entries(t.params).map(([name, p]) => ({ name, in: "query", required: false, description: p.description, schema: { type: "string" } })),
      responses: { 200: { description: "JSON data" }, 402: { description: "Payment required (x402)" } },
    } };
  }
  res.json({ openapi: "3.1.0", info: { title: "Byggterm-agenten", version: "1.0.0", description: "Pay-per-request data and tools for AI agents via x402 (USDC on Base)." },
    servers: [{ url: PUBLIK_URL }], paths });
});
app.get("/llms.txt", (req, res) => {
  const rader = tjansteLista().map(t => `- [${t.path}](${PUBLIK_URL}${t.path}): ${t.description} (${t.price}/call)`);
  res.type("text/plain").send(`# Byggterm-agenten

> Pay-per-request data and tools for AI agents. No account or API key: pay each call with x402 (USDC on Base mainnet). Errors are never charged.

## How to use
- HTTP: call any endpoint, receive HTTP 402 with payment requirements, retry with a PAYMENT-SIGNATURE header (use @x402/fetch).
- MCP: connect to ${PUBLIK_URL}/mcp (Streamable HTTP). Every paid endpoint is a tool; pay with an x402 MCP client (@x402/mcp).
- OpenAPI: ${PUBLIK_URL}/openapi.json

## Paid endpoints
${rader.join("\n")}

## Free endpoints
- ${PUBLIK_URL}/api/eu/overview
- ${PUBLIK_URL}/api/nordic/overview
- ${PUBLIK_URL}/api/x402/stats
`);
});

app.listen(PORT, async () => {
  eu.overview().catch(() => {}); // värm upp cachen så att första besökaren slipper vänta
  guide.marketStats().catch(() => {}); // ladda x402-katalogen i bakgrunden
  setInterval(() => guide.marketStats().catch(() => {}), 5.5 * 3600_000);
  console.log(`🏗️  Byggterm-agenten kör på http://localhost:${PORT}`);
  console.log(`   Pris: ${PRIS} per förklaring • Nätverk: ${NETWORK}`);
  console.log(`   Pengar går till: ${PAY_TO}`);
  console.log(`   Upphandlingar: ${PRIS_UPPHANDLING}/sökning • Panel: ${PUBLIK_URL}/panel`);
  if (kassa) {
    console.log(`   💰 Självfinansierande: kassa ${await kassa.saldoUSD().catch(() => "?")} USDC, reserv ${KASSA_RESERV_USD}, grossist ${grossistKatalog.length ? "ansluten" : "ej nåbar"}`);
  }
});
