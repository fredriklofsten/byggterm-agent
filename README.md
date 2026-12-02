# 🏗️ Byggterm-agenten

> **Två betaltjänster för AI-agenter:** förklaringar av svenska byggtermer ($0.001) och **svenska offentliga upphandlingar** per kategori, län och sökord ($0.01). Betalning sker med x402 och USDC. Tjänsterna är sökbara på x402-marknaden (Bazaar).

En AI-agent som **säljer förklaringar av svenska byggtermer till andra AI-agenter** och tar betalt per fråga med [x402](https://www.x402.org), Coinbases öppna betalprotokoll för maskiner.

> ⚠️ Körs på **testnätet Base Sepolia**. Pengarna är låtsas-USDC utan värde.

## Färdplan

| Steg | Vad | Status |
|---|---|---|
| 1 | **Säljaragent**: tjänst som tar betalt per förklaring | ✅ Klar – första köpet gick igenom 2 dec 2026 |
| 2 | **Köparagent**: AI som själv hittar och köper tjänster | ✅ Klar |
| 3 | **Självfinansierande**: agenten betalar sina egna kostnader med intäkterna | ✅ Klar |
| 4 | **Bounties**: agenten letar och löser betalda uppdrag | ✅ Klar |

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

## Köparagenten (steg 2)

```bash
npm run kopare -- "armering, bygglov, takstol"   # köper förklaringar
npm run kopare -- --upptack                       # listar testnät-tjänster på x402-marknaden
```

Agenten fattar egna beslut före varje köp:
1. **Redan köpt?** Då återanvänds svaret gratis.
2. **Har tjänsten termen?** Det kollas gratis, så agenten betalar aldrig i onödan.
3. **Ryms det i budgeten?** Max `MAX_PER_KOP_USD` per köp (standard $0.01) och `BUDGET_PER_DAG_USD` per dag (standard $0.05).

En spärr i betalsteget vägrar dessutom alla betalningar på fel nätverk eller över maxpriset. Alla köp loggas i `kop-logg.json`.

## Självfinansierande agent (steg 3)

```bash
npm run grossist    # terminal 1: grossisten (säljer termer för $0.0005)
npm start           # terminal 2: säljaragenten
npm run kopare -- "tätskikt, ID06"
```

Saknar säljaragenten en term köper den in den från grossisten **med sina egna intäkter**. Sedan sparar den termen i lagret och säljer den vidare för $0.001, alltså med 50 % marginal.

Regler för agentens pengar:
- **Kassareserv** (`KASSA_RESERV_USD`, standard 0.001): agenten rör aldrig de sista pengarna.
- **Maxpris för inköp** (`MAX_INKOP_USD`, standard 0.0008): en spärr stoppar dyrare inköp.
- **Ingen leverans, ingen betalning:** kan agenten inte skaffa termen svarar den 404, och då dras inga pengar från kunden.

`GET /api/statistik` visar intäkter, kostnader, vinst och kassan direkt från blockkedjan.

## Bounty-agent (steg 4)

```bash
npm run grossist   # terminal 1
npm run tavla      # terminal 2: uppdragstavla med exempeluppdrag
npm run bounty     # terminal 3: en runda (lägg till -- --loop för att jobba hela tiden)
```

Agenten hämtar öppna uppdrag och bedömer vart och ett:
- **Kan jag lösa det?** Den kan förklara byggtermer och räkna betongvolym. Andra uppdragstyper hoppar den över.
- **Lönar det sig?** Belöningen minus kostnaden (till exempel inköp från grossisten) måste vara minst `MIN_VINST_USD`.
- **Räcker kassan?** Reserven skyddas.

Sedan löser den uppdraget, skickar in svaret och en x402-faktura. Tavlan kontrollerar svaret automatiskt och betalar fakturan, utan att någon människa är inblandad.

## 🔭 Spanaren

```bash
npm run spana
```

Letar varje dag efter nya sätt att tjäna pengar:
- **x402-marknaden:** tusentals tjänster. Vilka kategorier finns, vad kostar de, och var är konkurrensen låg i våra nischer (bygg, Sverige, upphandlingar)?
- **GitHub-bounties:** betalda koduppdrag. Skräp och samlingsrepon filtreras bort, och repot måste ha minst 50 stjärnor.
- **TED:** svenska byggupphandlingar senaste veckan.

Rapporten sparas i `rapporter/ÅÅÅÅ-MM-DD.md` med topp 3 möjligheter och förslag på nästa test. Spanaren föreslår bara. Allt med riktiga pengar, avtal eller nya konton godkänner en människa.

## 🌐 Live

- Tjänsten: https://byggterm-agent.onrender.com (riktiga nätet, Base och USDC)
- Panel: https://byggterm-agent.onrender.com/panel
- Gratis översikt: https://byggterm-agent.onrender.com/api/upphandlingar/oversikt

## 📋 Upphandlingstjänsten

Data från EU:s TED-databas: cirka 500 nya svenska upphandlingar per vecka i cirka 40 kategorier, med län, sista anbudsdag och uppskattat värde.

```
GET /api/upphandlingar/oversikt                          # gratis: antal per kategori och län
GET /api/upphandlingar?kategori=45&lan=Skåne&oppna=1     # $0.01: byggupphandlingar i Skåne som är öppna nu
GET /api/upphandlingar?kategori=90&sok=städ              # städupphandlingar
```

`kategori` = CPV-huvudgrupp (45 bygg, 71 konsult, 72 IT, 90 städ/avfall, 85 vård…) eller kategorinamn. Kan tjänsten inte hämta data svarar den 503, och då debiteras kunden inte.

## 🏆 Tilldelningsanalys och företagsprofiler

Vem vann svenska offentliga upphandlingar, till vilket pris och mot hur många? Ungefär 850 tilldelningsbeslut per månad från TED.

```
GET /api/tilldelningar/oversikt                       # gratis: antal, konkurrens, topp 3 vinnare
GET /api/tilldelningar?kategori=45&lan=Skåne&dagar=30 # $0.05: marknadsanalys + alla tilldelningar
GET /api/foretag?namn=NCC                             # $0.05: vinster, förluster, vinstandel, konkurrenter
GET /api/foretag?orgnr=556540-0677
```

Analysen visar bland annat median antal anbud, andelen upphandlingar med bara ett anbud, vilka företag som vinner mest och vilka köpare som köper mest. Kontraktsvärden är TED:s uppgifter; för ramavtal är det ofta beräknat maxvärde.

## 🇸🇪 Öppen svensk data

| Tjänst | Pris | Exempel |
|---|---|---|
| Jobbannonser med statistik | $0.01 | `GET /api/jobb?q=elektriker&ort=Göteborg&dagar=14` |
| Arbetsgivare som anställer (leads med orgnr) | $0.05 | `GET /api/anstallare?ort=Trollhättan&dagar=30` |
| Elpris per timme, billigaste timmarna | $0.001 | `GET /api/elpris?omrade=SE3` |
| Väder 10 dagar med byggvarningar | $0.002 | `GET /api/vader?ort=Göteborg` eller `?lat=..&lon=..` |
| Kommunfakta (befolkning 10 år, lediga jobb) | $0.005 | `GET /api/kommunfakta?kommun=Lilla Edet` |

| Nya företag (orgnr, bransch, ort, verksamhet) | $0.05 | `GET /api/nyaforetag?ort=Göteborg&bransch=bygg&dagar=30` |
| Konkurser, likvidationer, rekonstruktioner | $0.05 | `GET /api/konkurser?typ=konkurs&bransch=bygg&dagar=30` |

| Trafikstörningar och vägarbeten* | $0.005 | `GET /api/trafik?lan=Västra Götaland&typ=vagarbete&vag=45` |
| Tågavgångar med förseningar* | $0.002 | `GET /api/tag?station=Göteborg C&timmar=2` |

\* Aktiveras när miljövariabeln `TRAFIKVERKET_NYCKEL` finns på Render (gratis nyckel från data.trafikverket.se).

Gratis översikt: `GET /api/foretagshandelser/oversikt`. Företagsdatan byggs varje måndag av GitHub Actions (`scripts/bygg_foretagsdata.py`) ur Bolagsverkets och SCB:s öppna bulkfiler och läggs i grenen `data`. Enskilda firmor (personnummer), lagerbolag och företag med reklamspärr ingår inte.

Källor: Arbetsförmedlingen (JobTech), elprisetjustnu.se, SMHI, SCB, Bolagsverket. Felaktig fråga eller källa nere ger 400/404/503, och då debiteras kunden inte.

## 🇪🇺 EU-wide procurement (English)

| Service | Price | Example |
|---|---|---|
| Open tenders, all EU/EEA countries | $0.01 | `GET /api/eu/tenders?country=DE&cpv=45&open=1` |
| Contract awards & market analysis | $0.05 | `GET /api/eu/awards?country=FR&cpv=72&days=30` |
| Company track record across Europe | $0.05 | `GET /api/eu/company?name=Skanska&days=90` |

Free: `GET /api/eu/overview` (~10,000 open tenders and ~9,000 awards per week). Filters: `country` (ISO or name), `cpv` prefix, `nuts` region prefix, `q` keyword, `days` 1–90.

## 🇳🇴🇫🇮🇸🇪 Nordic company events (English)

| Service | Price | Example |
|---|---|---|
| New companies SE/NO/FI | $0.05 | `GET /api/nordic/new-companies?country=NO,FI&industry=construction&days=30` |
| Bankruptcies, liquidations, restructurings | $0.05 | `GET /api/nordic/insolvencies?type=bankruptcy&country=SE,NO,FI` |

Free: `GET /api/nordic/overview`. Built weekly by GitHub Actions from Bolagsverket/SCB (SE), Brønnøysundregistrene (NO) and PRH/YTJ (FI) open bulk files (`scripts/bygg_nordisk.py`). Sole proprietors and bankruptcy estates excluded; no contact details stored.

## 🌍 Global (English)

| Service | Price | Example |
|---|---|---|
| Tenders worldwide (EU, UK, Canada, World Bank 100+ countries) | $0.02 | `GET /api/global/tenders?q=construction&country=KE&days=30` |
| Contract awards worldwide (EU, UK, USA, Australia) | $0.05 | `GET /api/global/awards?q=software&days=14` |
| ECB exchange rates | $0.001 | `GET /api/fx?base=USD&symbols=EUR,SEK` |
| Weather worldwide, 16 days, outdoor-work warnings | $0.002 | `GET /api/weather?lat=40.71&lon=-74.00` |

Each response lists per-source status, so one slow source never blocks the others. Private individuals listed as suppliers (e.g. in AusTender) are shown as "Individual supplier (name withheld)" and account-number-like strings are removed.

## 🚀 Gå live

1. **Plånbok:** skapa en egen plånbok, till exempel Coinbase Wallet. Agenten behöver **bara adressen** för att ta emot pengar. Ge aldrig ut nyckeln eller återställningsfrasen.
2. **Server:** skapa ett konto på [render.com](https://render.com), välj *New → Blueprint* och peka på det här repot. `render.yaml` sköter resten. Fyll i `PAY_TO` med din adress.
3. **Testa online på testnätet** (standard), med `npm run testa` mot den nya adressen (`TJANST_URL=https://...`).
4. **Riktiga pengar:** ändra `NETWORK` till `eip155:8453` på Render. Gör ett eget testköp för några ören. Efter första betalningen listas tjänsten automatiskt på x402-marknaden.
5. Panelen finns på `https://<din-adress>/panel`.

Betaltjänsterna (facilitatorerna) byts automatiskt om en slutar fungera (`src/betalning.js`).

## Adresser

| Adress | Kostar |
|---|---|
| `GET /` | Gratis: beskrivning av tjänsten |
| `GET /api/termer` | Gratis: lista över alla termer |
| `GET /api/statistik` | Gratis: hur mycket agenten tjänat |
| `GET /panel` | Gratis: instrumentpanel i mobilen |
| `GET /api/upphandlingar/oversikt` | Gratis: upphandlingar per kategori och län |
| `GET /api/upphandlingar?...` | **$0.01** via x402 |
| `GET /api/forklara?term=armering` | **$0.001** via x402 |

## Facilitator

Facilitatorn betalar gasavgiften och för över pengarna. Standard är PayAI (`https://facilitator.payai.network`), som är gratis på testnätet. Byt med `FACILITATOR_URL` i `.env`.

## Säkerhet

- `.env` innehåller privata nycklar och står i `.gitignore`. Ladda aldrig upp den.
- Använd aldrig testplånböckerna för riktiga pengar.
- Byte till riktiga pengar (`NETWORK=eip155:8453`) först när allt är testat, med små belopp. Kolla med Skatteverket hur kryptointäkter deklareras.


## Verktyg för AI-agenter

| Tjänst | Pris | Vad |
|---|---|---|
| `GET /api/x402/find?need=` | $0.005 | Hitta bästa x402-API för en uppgift, rankat efter verkliga betalande kunder |
| `GET /api/chain/wallet?address=&chain=` | $0.003 | Plånboksöversikt Base/Ethereum (ETH, USDC, USDT, DAI, WETH m.m.) |
| `GET /api/chain/token?address=` | $0.003 | Fakta om ERC-20-token |
| `GET /api/chain/ens?name=` | $0.003 | ENS-namn ⇄ adress |
| `GET /api/chain/transfers?address=` | $0.005 | Senaste tokenöverföringar |
| `GET /api/web/read?url=` | $0.005 | Webbsida → ren text (respekterar robots.txt och noai) |
| `GET /api/x402/stats` | gratis | Marknadsöversikt för x402 |


## MCP – för AI-assistenter

Anslut till `https://byggterm-agent.onrender.com/mcp` (Streamable HTTP). Alla betaltjänster blir verktyg och betalas per anrop med x402 via `@x402/mcp`. Upptäckt: `/llms.txt`, `/openapi.json`, `/.well-known/x402`.


## Filtjänster

| Tjänst | Pris | Vad |
|---|---|---|
| `GET /api/files/text?url=` | $0.01 | PDF/Word → text (sidindelad) |
| `GET /api/files/ocr?url=&lang=` | $0.02 | Bild → text (OCR, 11 språk) |
| `GET /api/files/image?url=&format=&width=` | $0.005 | Konvertera/förminska bild (WebP, AVIF, PNG, JPEG) |

## RapidAPI

Sätt `RAPIDAPI_PROXY_SECRET` i Render till hemligheten från RapidAPI. Anrop med rätt `X-RapidAPI-Proxy-Secret` passerar utan x402 (RapidAPI tar betalt av kunden). Importera `/openapi.json` i RapidAPI Studio.
