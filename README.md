# 🏗️ Byggterm-agenten

En AI-agent som **säljer förklaringar av svenska byggtermer till andra AI-agenter** och tar betalt per fråga med [x402](https://www.x402.org), Coinbases öppna betalprotokoll för maskiner.

> ⚠️ Körs på **testnätet Base Sepolia**. Pengarna är låtsas-USDC utan värde.

## Färdplan

| Steg | Vad | Status |
|---|---|---|
| 1 | **Säljaragent**: tjänst som tar betalt per förklaring | ✅ Klar – första köpet gick igenom 2 dec 2026 |
| 2 | **Köparagent**: AI som själv hittar och köper tjänster | ⏳ |
| 3 | **Självfinansierande**: agenten betalar sina egna kostnader med intäkterna | ⏳ |
| 4 | **Bounties**: agenten letar och löser betalda uppdrag | ⏳ |

## Kom igång

```bash
npm install
npm run ny-planbok      # skapar test-plånböcker i .env (laddas aldrig upp)
npm start               # startar agenten på http://localhost:4021
```

Hämta gratis test-USDC till **köparens** adress på <https://faucet.circle.com> (välj *Base Sepolia*). Sedan:

```bash
npm run testa -- armering
```

Köparen betalar 0,001 USDC, säljaren får pengarna och du får en länk till transaktionen på Basescan.

## Adresser

| Adress | Kostar |
|---|---|
| `GET /` | Gratis: beskrivning av tjänsten |
| `GET /api/termer` | Gratis: lista över alla termer |
| `GET /api/statistik` | Gratis: hur mycket agenten tjänat |
| `GET /api/forklara?term=armering` | **$0.001** via x402 |

## Facilitator

Facilitatorn betalar gasavgiften och för över pengarna. Standard är PayAI (`https://facilitator.payai.network`), som är gratis på testnätet. Byt med `FACILITATOR_URL` i `.env`.

## Säkerhet

- `.env` innehåller privata nycklar och står i `.gitignore`. Ladda aldrig upp den.
- Använd aldrig testplånböckerna för riktiga pengar.
- Byte till riktiga pengar (`NETWORK=eip155:8453`) först när allt är testat, med små belopp. Kolla med Skatteverket hur kryptointäkter deklareras.
