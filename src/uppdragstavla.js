// Uppdragstavlan: här läggs betalda uppdrag (bounties) ut.
// En agent som löser ett uppdrag skickar in svaret. Tavlan kontrollerar det automatiskt
// och betalar sedan agentens faktura via x402 – utan någon människa inblandad.

import "dotenv/config";
import express from "express";
import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm";
import { privateKeyToAccount } from "viem/accounts";

const PORT = process.env.TAVLA_PORT || 4023;
const NETWORK = process.env.NETWORK || "eip155:84532";
const SPONSOR_NYCKEL = process.env.SPONSOR_PRIVATE_KEY || process.env.KOPARE_PRIVATE_KEY;
if (!SPONSOR_NYCKEL) { console.error("❌ SPONSOR_PRIVATE_KEY saknas"); process.exit(1); }
const sponsor = privateKeyToAccount(SPONSOR_NYCKEL);

let nastaId = 1;
const uppdrag = [];
function lagg(typ, beskrivning, data, beloningUSD) {
  uppdrag.push({ id: nastaId++, typ, beskrivning, data, beloningUSD, status: "öppen", skapad: new Date().toISOString() });
}

// Exempeluppdrag. Nya kan läggas till via POST /api/uppdrag.
lagg("forklara", "Förklara termen 'kapillärbrytande skikt' för en ny lärling", { term: "kapillärbrytande skikt" }, 0.003);
lagg("betongvolym", "Hur många m³ betong går åt till en platta 10 × 8 m, 0,1 m tjock?", { langd: 10, bredd: 8, tjocklek: 0.1 }, 0.002);
lagg("forklara", "Vad betyder 'personalliggare'?", { term: "personalliggare" }, 0.002);
lagg("betongvolym", "Betongvolym för kantbalk 36 m lång, 0,3 m bred, 0,4 m hög", { langd: 36, bredd: 0.3, tjocklek: 0.4 }, 0.002);
lagg("forklara", "Förklara 'fogband' – men vi betalar bara lite", { term: "fogband" }, 0.0003);
lagg("rita", "Rita en planritning av ett garage", { yta: 30 }, 0.01);

// Automatisk kontroll av svaret – avgör om agenten får betalt
function kontrollera(u, svar) {
  if (u.typ === "betongvolym") {
    const facit = u.data.langd * u.data.bredd * u.data.tjocklek;
    return Math.abs(Number(svar?.m3) - facit) < 0.01
      ? { ok: true }
      : { ok: false, orsak: `Fel volym (facit ${facit.toFixed(2)} m³)` };
  }
  if (u.typ === "forklara") {
    const namn = String(svar?.term || "").toLowerCase();
    const ratt = namn.includes(u.data.term.toLowerCase());
    return ratt && String(svar?.forklaring || "").length > 20
      ? { ok: true }
      : { ok: false, orsak: "Förklaringen saknas eller gäller fel term" };
  }
  return { ok: false, orsak: "Uppdragstypen kan inte kontrolleras automatiskt" };
}

// Tavlan betalar fakturan, men aldrig mer än uppdragets belöning
function betalare(maxUSD) {
  return wrapFetchWithPaymentFromConfig(fetch, {
    schemes: [{ network: NETWORK, client: new ExactEvmScheme(sponsor) }],
    paymentRequirementsSelector: (_v, krav) => {
      const ok = krav.find(k => k.network === NETWORK && Number(k.amount) / 1e6 <= maxUSD + 1e-9);
      if (!ok) throw new Error(`Fakturan överstiger belöningen ($${maxUSD})`);
      return ok;
    },
  });
}

const app = express();
app.use(express.json());

app.get("/", (req, res) => res.json({
  namn: "Uppdragstavlan (testnät)",
  sponsor: sponsor.address,
  hur: "Hämta GET /api/uppdrag, lös, skicka POST /api/uppdrag/:id/losning { svar, fakturaUrl }",
}));

app.get("/api/uppdrag", (req, res) => {
  const status = req.query.status;
  res.json(uppdrag.filter(u => !status || u.status === status).map(({ losning, ...u }) => u));
});

app.post("/api/uppdrag", (req, res) => {
  const { typ, beskrivning, data, beloningUSD } = req.body || {};
  if (!typ || !beloningUSD) return res.status(400).json({ fel: "typ och beloningUSD krävs" });
  lagg(typ, beskrivning || typ, data || {}, Number(beloningUSD));
  res.json(uppdrag.at(-1));
});

app.post("/api/uppdrag/:id/losning", async (req, res) => {
  const u = uppdrag.find(x => x.id === Number(req.params.id));
  if (!u) return res.status(404).json({ fel: "Uppdraget finns inte" });
  if (u.status !== "öppen") return res.status(409).json({ fel: `Uppdraget är redan ${u.status}` });

  const { svar, fakturaUrl, agent } = req.body || {};
  const kontroll = kontrollera(u, svar);
  if (!kontroll.ok) return res.status(422).json({ godkand: false, orsak: kontroll.orsak });

  u.status = "betalas";
  try {
    const r = await betalare(u.beloningUSD)(fakturaUrl);
    const h = r.headers.get("PAYMENT-RESPONSE");
    const kvitto = h ? decodePaymentResponseHeader(h) : null;
    if (!r.ok || !kvitto?.success) throw new Error(kvitto?.errorReason || `HTTP ${r.status}`);
    Object.assign(u, { status: "betald", agent, losning: svar, transaktion: kvitto.transaction, betald: new Date().toISOString() });
    console.log(`💸 Uppdrag ${u.id} betalt: $${u.beloningUSD} till ${agent} (tx ${kvitto.transaction.slice(0, 10)}…)`);
    res.json({ godkand: true, betald: true, beloningUSD: u.beloningUSD, transaktion: kvitto.transaction });
  } catch (e) {
    u.status = "öppen";
    res.status(502).json({ godkand: true, betald: false, orsak: e.message });
  }
});

app.listen(PORT, () => console.log(`📋 Uppdragstavlan kör på http://localhost:${PORT} (${uppdrag.length} uppdrag, sponsor ${sponsor.address})`));
