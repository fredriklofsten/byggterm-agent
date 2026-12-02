// Skapar två TEST-plånböcker och sparar dem i .env (som aldrig laddas upp till GitHub):
//  - SÄLJARE: dit agentens intäkter går
//  - KÖPARE:  används för att provköpa (och blir grunden till köparagenten i steg 2)
// Använd ALDRIG dessa nycklar för riktiga pengar.

import fs from "node:fs";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

if (fs.existsSync(".env")) {
  console.log("⚠️  .env finns redan – jag skriver inte över dina plånböcker.");
  console.log("   Ta bort .env själv om du verkligen vill skapa nya.");
  process.exit(0);
}

const saljarNyckel = generatePrivateKey();
const kopareNyckel = generatePrivateKey();
const saljare = privateKeyToAccount(saljarNyckel);
const kopare = privateKeyToAccount(kopareNyckel);

fs.writeFileSync(
  ".env",
  `# TESTNÄT-plånböcker (Base Sepolia). Dela aldrig nycklarna!
NETWORK=eip155:84532
PRIS=$0.001

# Säljaren (agenten) – pengarna hamnar här
PAY_TO=${saljare.address}
SALJARE_PRIVATE_KEY=${saljarNyckel}

# Köparen – för provköp
KOPARE_PRIVATE_KEY=${kopareNyckel}
`,
);

console.log("✅ Plånböcker skapade och sparade i .env\n");
console.log("Säljare (agentens kassa):", saljare.address);
console.log("Köpare (för provköp):    ", kopare.address);
console.log("\nNästa steg: hämta gratis test-USDC till KÖPAREN på https://faucet.circle.com");
console.log("(välj 'Base Sepolia' och klistra in köparens adress).");
