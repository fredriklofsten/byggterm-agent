// Steg 2: Köparagenten.
// En agent som själv hittar tjänster, kollar pris och innehåll gratis,
// bestämmer om köpet är värt det inom sin budget, betalar via x402 och för bok.
//
// Användning:
//   npm run kopare -- "armering, bygglov, ÄTA"     # köp förklaringar av flera termer
//   npm run kopare -- --upptack                     # lista testnät-tjänster på x402-marknaden

import "dotenv/config";
import fs from "node:fs";
import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm";
import { privateKeyToAccount } from "viem/accounts";

const NETWORK = process.env.NETWORK || "eip155:84532";
const MAX_PER_KOP_USD = Number(process.env.MAX_PER_KOP_USD || 0.01); // köper aldrig något dyrare
const BUDGET_PER_DAG_USD = Number(process.env.BUDGET_PER_DAG_USD || 0.05);
const LOGGFIL = "kop-logg.json";
const DISCOVERY = process.env.DISCOVERY_URL || "https://facilitator.payai.network/discovery/resources";

// Kända tjänster agenten litar på. Lägg till fler här.
const KANDA_TJANSTER = (process.env.TJANSTER || `http://localhost:${process.env.PORT || 4021}`)
  .split(",").map(s => s.trim()).filter(Boolean);

if (!process.env.KOPARE_PRIVATE_KEY) {
  console.error("❌ KOPARE_PRIVATE_KEY saknas. Kör:  npm run ny-planbok");
  process.exit(1);
}
const konto = privateKeyToAccount(process.env.KOPARE_PRIVATE_KEY);

// ---------- Bokföring ----------
function lasLogg() {
  try { return JSON.parse(fs.readFileSync(LOGGFIL, "utf8")); } catch { return []; }
}
function sparaLogg(logg) { fs.writeFileSync(LOGGFIL, JSON.stringify(logg, null, 2)); }
function spenderatIdag(logg) {
  const idag = new Date().toISOString().slice(0, 10);
  return logg.filter(k => k.tid.startsWith(idag) && k.lyckades).reduce((s, k) => s + k.prisUSD, 0);
}

// ---------- Säkerhetsspärr: kontrolleras INNAN varje betalning ----------
let senastGodkantPris = 0;
const betalaFetch = wrapFetchWithPaymentFromConfig(fetch, {
  schemes: [{ network: NETWORK, client: new ExactEvmScheme(konto) }],
  paymentRequirementsSelector: (_version, krav) => {
    const ok = krav.find(k => k.network === NETWORK && Number(k.amount) / 1e6 <= MAX_PER_KOP_USD);
    if (!ok) throw new Error(`Spärr: ingen betalning på ${NETWORK} under $${MAX_PER_KOP_USD}`);
    senastGodkantPris = Number(ok.amount) / 1e6; // USDC har 6 decimaler
    return ok;
  },
});

// ---------- 1. Hitta tjänster ----------
async function hamtaTjanst(bas) {
  try {
    const info = await (await fetch(`${bas}/`)).json();
    const termer = await (await fetch(`${bas}/api/termer`)).json();
    return { bas, info, termer: termer.termer.map(t => t.toLowerCase()) };
  } catch {
    return null;
  }
}

async function upptackMarknaden() {
  console.log(`🔎 Söker på x402-marknaden efter tjänster på testnätet (${NETWORK})...\n`);
  const svar = await (await fetch(`${DISCOVERY}?limit=100`)).json();
  const testnat = (svar.items || []).filter(i => i.accepts?.some(a => a.network === NETWORK));
  if (!testnat.length) return console.log("Hittade inga testnät-tjänster just nu.");
  for (const t of testnat.slice(0, 15)) {
    const pris = Math.min(...t.accepts.filter(a => a.network === NETWORK).map(a => Number(a.amount) / 1e6));
    console.log(`• $${pris}  ${t.resource}\n   ${(t.metadata?.description || "").slice(0, 110)}`);
  }
  console.log(`\n${testnat.length} tjänster totalt. Agenten köper bara från tjänster i TJANSTER (säkrare).`);
}

// ---------- 2. Bestäm och köp ----------
async function kopForklaringar(onskelista) {
  const logg = lasLogg();
  const tjanster = (await Promise.all(KANDA_TJANSTER.map(hamtaTjanst))).filter(Boolean);
  if (!tjanster.length) {
    console.error("❌ Hittade ingen tjänst. Kör säljaren först:  npm start");
    process.exit(1);
  }
  console.log(`🤖 Köparagent ${konto.address}`);
  console.log(`   Budget: max $${MAX_PER_KOP_USD}/köp, $${BUDGET_PER_DAG_USD}/dag. Spenderat idag: $${spenderatIdag(logg).toFixed(3)}\n`);

  const resultat = [];
  for (const onskan of onskelista) {
    const q = onskan.toLowerCase();

    // Beslut 1: har jag redan köpt den? Köp inte samma sak två gånger.
    const tidigare = logg.find(k => k.lyckades && k.fraga === q);
    if (tidigare && resultat.some(r => r?.term === tidigare.svar?.term)) continue;
    if (tidigare) {
      console.log(`♻️  "${onskan}": redan köpt ${tidigare.tid.slice(0, 10)} – använder sparat svar (gratis).`);
      if (!resultat.includes(tidigare.svar)) resultat.push(tidigare.svar);
      continue;
    }

    // Beslut 2: vilken tjänst har termen? (kollas gratis innan betalning)
    const harTerm = x => x === q || x.split(" (")[0] === q || (x.match(/\((.*)\)/) || [])[1] === q;
    const tjanst = tjanster.find(t => t.termer.some(harTerm));
    if (!tjanst) {
      console.log(`⏭️  "${onskan}": ingen tjänst har termen – betalar inte i onödan.`);
      continue;
    }

    // Beslut 3: ryms det i dagsbudgeten?
    const pris = Number(String(tjanst.info.pris).replace("$", ""));
    if (spenderatIdag(logg) + pris > BUDGET_PER_DAG_USD) {
      console.log(`🛑 Dagsbudgeten räcker inte för "${onskan}". Stoppar.`);
      break;
    }

    // Köp
    process.stdout.write(`💳 Köper "${onskan}" för $${pris} från ${tjanst.info.namn}... `);
    const post = { tid: new Date().toISOString(), fraga: q, tjanst: tjanst.bas, prisUSD: pris, lyckades: false };
    try {
      const svar = await betalaFetch(`${tjanst.bas}/api/forklara?term=${encodeURIComponent(onskan)}`);
      const kvittoHeader = svar.headers.get("PAYMENT-RESPONSE");
      const kvitto = kvittoHeader ? decodePaymentResponseHeader(kvittoHeader) : null;
      if (svar.ok && kvitto?.success) {
        post.lyckades = true;
        post.prisUSD = senastGodkantPris || pris;
        post.transaktion = kvitto.transaction;
        post.svar = await svar.json();
        console.log("✅");
        resultat.push(post.svar);
      } else {
        post.fel = svar.status === 404 ? "tjänsten kunde inte leverera (ingen betalning drogs)" : (kvitto?.errorReason || `HTTP ${svar.status}`);
        post.prisUSD = 0;
        console.log(`❌ ${post.fel}`);
      }
    } catch (e) {
      post.fel = e.message;
      console.log(`❌ ${e.message}`);
    }
    logg.push(post);
    sparaLogg(logg);
  }

  // Rapport
  console.log("\n📚 Det agenten lärde sig:");
  for (const r of resultat) if (r?.hittad) console.log(`\n• ${r.term}: ${r.forklaring}\n  Exempel: ${r.exempel}`);
  const lyckade = logg.filter(k => k.lyckades);
  console.log(`\n🧾 Totalt: ${lyckade.length} köp, $${lyckade.reduce((s, k) => s + k.prisUSD, 0).toFixed(3)} spenderat. Logg: ${LOGGFIL}`);
}

// ---------- Start ----------
const args = process.argv.slice(2);
if (args.includes("--upptack")) {
  await upptackMarknaden();
} else {
  const lista = (args.join(" ") || "armering, bygglov").split(",").map(s => s.trim()).filter(Boolean);
  await kopForklaringar(lista);
}
