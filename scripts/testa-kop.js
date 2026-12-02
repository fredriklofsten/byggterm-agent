// Provköp: låtsas vara en annan AI-agent som köper en förklaring.
// Användning:  npm run testa -- armering
// Kräver att servern kör (npm start) och att köparen har test-USDC.

import "dotenv/config";
import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from "@x402/fetch";
import { ExactEvmScheme } from "@x402/evm";
import { privateKeyToAccount } from "viem/accounts";

const URL_BAS = process.env.TJANST_URL || `http://localhost:${process.env.PORT || 4021}`;
const term = process.argv.slice(2).join(" ") || "armering";
const NETWORK = process.env.NETWORK || "eip155:84532";

if (!process.env.KOPARE_PRIVATE_KEY) {
  console.error("❌ KOPARE_PRIVATE_KEY saknas. Kör:  npm run ny-planbok");
  process.exit(1);
}

const kopare = privateKeyToAccount(process.env.KOPARE_PRIVATE_KEY);
const betalaFetch = wrapFetchWithPaymentFromConfig(fetch, {
  schemes: [{ network: NETWORK, client: new ExactEvmScheme(kopare) }],
});

const url = `${URL_BAS}/api/forklara?term=${encodeURIComponent(term)}`;
console.log(`🤖 Köparen ${kopare.address} frågar: "${term}"`);

// 1) Utan betalning – visar vad tjänsten kräver
const utan = await fetch(url);
console.log(`   Utan betalning: HTTP ${utan.status} (402 = betalning krävs)`);

// 2) Med automatisk betalning
const svar = await betalaFetch(url);
if (!svar.ok) {
  console.error(`❌ Köpet misslyckades: HTTP ${svar.status}`);
  console.error(await svar.text());
  console.error("   Har köparen test-USDC? Hämta på https://faucet.circle.com (Base Sepolia).");
  process.exit(1);
}
const data = await svar.json();
console.log("\n✅ Köpt! Svar från agenten:\n", data);

const kvitto = svar.headers.get("PAYMENT-RESPONSE") || svar.headers.get("X-PAYMENT-RESPONSE");
if (kvitto) {
  const k = decodePaymentResponseHeader(kvitto);
  console.log("\n🧾 Kvitto:", k);
  if (k.transaction) console.log(`   Se transaktionen: https://sepolia.basescan.org/tx/${k.transaction}`);
}
