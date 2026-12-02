// Steg 4: Bounty-agenten.
// Letar själv efter betalda uppdrag, räknar ut om de lönar sig, löser dem,
// skickar in svaret och tar betalt via en x402-faktura. Pengarna går till agentens kassa.
//
// Användning:  npm run bounty            (en runda)
//              npm run bounty -- --loop  (letar nya uppdrag var 30:e sekund)

import "dotenv/config";
import fs from "node:fs";
import express from "express";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import { HTTPFacilitatorClient } from "@x402/core/server";
import { sokTerm } from "./byggtermer.js";
import { skapaKassa } from "./kassa.js";

const NETWORK = process.env.NETWORK || "eip155:84532";
const PAY_TO = process.env.PAY_TO;
const FACILITATOR = process.env.FACILITATOR_URL || "https://facilitator.payai.network";
const TAVLA = process.env.TAVLA_URL || "http://localhost:4023";
const GROSSIST = process.env.GROSSIST_URL || "http://localhost:4022";
const PORT = process.env.BOUNTY_PORT || 4024;
const MIN_VINST_USD = Number(process.env.MIN_VINST_USD || 0.0005);
const KASSA_RESERV_USD = Number(process.env.KASSA_RESERV_USD || 0.001);
const LAGER_FIL = "kunskapslager.json";
const LOGG_FIL = "bounty-logg.json";

if (!PAY_TO || !process.env.SALJARE_PRIVATE_KEY) {
  console.error("❌ PAY_TO/SALJARE_PRIVATE_KEY saknas. Kör:  npm run ny-planbok");
  process.exit(1);
}

const lasJson = (f, s) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return s; } };
const sparaJson = (f, d) => fs.writeFileSync(f, JSON.stringify(d, null, 2));
const logg = lasJson(LOGG_FIL, []);
const kassa = skapaKassa({ privatNyckel: process.env.SALJARE_PRIVATE_KEY, network: NETWORK, maxPerInkopUSD: 0.0008 });

// ---------- Fakturor: tavlan betalar dessa via x402 ----------
const fakturor = new Map(); // fakturanummer -> belopp i USD
const app = express();
const server = new x402ResourceServer(new HTTPFacilitatorClient({ url: FACILITATOR }))
  .register(NETWORK, new ExactEvmScheme());
app.use(paymentMiddleware({
  "GET /faktura": {
    accepts: [{
      scheme: "exact", network: NETWORK, payTo: PAY_TO,
      // Priset hämtas från fakturan som efterfrågas
      price: ctx => {
        const nr = new URL(ctx.adapter.getUrl(), "http://x").searchParams.get("nr");
        return `$${fakturor.get(nr) ?? 1000}`; // okänd faktura = orimligt pris, ingen betalar den
      },
    }],
    description: "Faktura för utfört uppdrag",
    mimeType: "application/json",
  },
}, server));
app.get("/faktura", (req, res) => {
  const nr = req.query.nr;
  if (!fakturor.has(nr)) return res.status(404).json({ fel: "Okänd faktura" });
  res.json({ kvitterad: true, faktura: nr });
  res.on("finish", () => fakturor.delete(nr));
});

// ---------- Kompetens: vilka uppdrag kan agenten lösa, och vad kostar det? ----------
function lasLager() { return lasJson(LAGER_FIL, {}); }

async function grossistHar(term) {
  try {
    const t = (await (await fetch(`${GROSSIST}/api/termer`)).json()).termer || [];
    return t.some(x => x.toLowerCase() === term.toLowerCase());
  } catch { return false; }
}

async function bedom(u) {
  if (u.typ === "betongvolym") return { kan: true, kostnadUSD: 0, hur: "räknar själv" };
  if (u.typ === "forklara") {
    const term = u.data.term;
    if (sokTerm(term) || lasLager()[term.toLowerCase()]) return { kan: true, kostnadUSD: 0, hur: "finns i kunskapen" };
    if (await grossistHar(term)) return { kan: true, kostnadUSD: 0.0005, hur: "köper in från grossisten" };
    return { kan: false, orsak: "kan inte skaffa termen" };
  }
  return { kan: false, orsak: `kan inte uppdragstypen "${u.typ}"` };
}

async function los(u) {
  if (u.typ === "betongvolym") {
    const { langd, bredd, tjocklek } = u.data;
    return { m3: +(langd * bredd * tjocklek).toFixed(3), berakning: `${langd} × ${bredd} × ${tjocklek} m` };
  }
  const term = u.data.term;
  const q = term.toLowerCase();
  let svar = sokTerm(term) || lasLager()[q];
  if (!svar) {
    const { data, prisUSD } = await kassa.kop(`${GROSSIST}/api/forklara?term=${encodeURIComponent(term)}`);
    const { hittad, ...innehall } = data;
    const lager = lasLager(); lager[q] = innehall; sparaJson(LAGER_FIL, lager);
    console.log(`   📦 Köpte in "${innehall.term}" för $${prisUSD}`);
    svar = innehall;
  }
  return svar;
}

// ---------- En arbetsrunda ----------
async function runda() {
  let oppna;
  try { oppna = await (await fetch(`${TAVLA}/api/uppdrag?status=öppen`)).json(); }
  catch { return console.log("⚠️  Uppdragstavlan svarar inte."); }

  const saldo = await kassa.saldoUSD();
  console.log(`\n🔎 ${oppna.length} öppna uppdrag. Kassa: ${saldo} USDC`);

  for (const u of oppna) {
    const b = await bedom(u);
    if (!b.kan) { console.log(`⏭️  #${u.id} "${u.beskrivning}" – hoppar över: ${b.orsak}`); continue; }

    const vinst = +(u.beloningUSD - b.kostnadUSD).toFixed(6);
    if (vinst < MIN_VINST_USD) {
      console.log(`⏭️  #${u.id} "${u.beskrivning}" – lönar sig inte (vinst $${vinst} < $${MIN_VINST_USD})`);
      continue;
    }
    if (b.kostnadUSD > 0 && (await kassa.saldoUSD()) - b.kostnadUSD < KASSA_RESERV_USD) {
      console.log(`⏭️  #${u.id} – kassan räcker inte för inköpet`);
      continue;
    }

    console.log(`🛠️  #${u.id} "${u.beskrivning}" – belöning $${u.beloningUSD}, ${b.hur}, väntad vinst $${vinst}`);
    try {
      const svar = await los(u);
      const nr = `U${u.id}-${Date.now()}`;
      fakturor.set(nr, u.beloningUSD);
      const r = await fetch(`${TAVLA}/api/uppdrag/${u.id}/losning`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ svar, agent: PAY_TO, fakturaUrl: `http://localhost:${PORT}/faktura?nr=${nr}` }),
      });
      const resultat = await r.json();
      const post = { tid: new Date().toISOString(), uppdrag: u.id, beskrivning: u.beskrivning, beloningUSD: u.beloningUSD, kostnadUSD: b.kostnadUSD, ...resultat };
      logg.push(post); sparaJson(LOGG_FIL, logg);
      if (resultat.betald) console.log(`   ✅ Godkänt och betalt! +$${u.beloningUSD} (tx ${resultat.transaktion.slice(0, 10)}…)`);
      else { console.log(`   ❌ ${resultat.orsak || "Inte betalt"}`); fakturor.delete(nr); }
    } catch (e) {
      console.log(`   ❌ ${e.message}`);
    }
  }

  const betalda = logg.filter(p => p.betald);
  const intakt = betalda.reduce((s, p) => s + p.beloningUSD, 0);
  const kostnad = betalda.reduce((s, p) => s + p.kostnadUSD, 0);
  console.log(`\n📊 Bounties totalt: ${betalda.length} lösta, intäkt $${intakt.toFixed(4)}, kostnad $${kostnad.toFixed(4)}, vinst $${(intakt - kostnad).toFixed(4)}`);
}

const lyssnare = app.listen(PORT, async () => {
  console.log(`🤖 Bounty-agenten startad. Fakturor på http://localhost:${PORT}, pengar till ${PAY_TO}`);
  await runda();
  if (process.argv.includes("--loop")) setInterval(runda, 30_000);
  else lyssnare.close();
});
