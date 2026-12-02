// Spanaren: letar varje dag efter sätt för agenterna att tjäna pengar.
// Källor (alla gratis och offentliga):
//   1. x402-marknaden (Coinbase + PayAI) – vad säljs, vad kostar det, var finns luckor?
//   2. GitHub-bounties – betalda kodupppdrag
//   3. EU:s upphandlingsdatabas TED – svenska byggupphandlingar (underlag för datatjänster)
// Resultat: rapporter/ÅÅÅÅ-MM-DD.md med topp 3 möjligheter och nästa test.
//
// Användning:  npm run spana

import fs from "node:fs";

const IDAG = new Date().toISOString().slice(0, 10);
const VECKA_SEDAN = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
const hamta = async (url, opt = {}) => {
  const r = await fetch(url, { ...opt, signal: AbortSignal.timeout(30_000) });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
};

// Nischer att jämföra. "fordel" = extra poäng där användaren har egen kunskap.
const NISCHER = {
  "Bygg & anläggning": { re: /\b(construct|building|bygg|concrete|betong|cement|carpent|architect|bim|cad)\b/i, fordel: 3 },
  "Svenska/nordiska data": { re: /\b(swed|sverige|svensk|nordic|scandinav|norway|denmark|finland)/i, fordel: 3 },
  "Upphandlingar": { re: /\b(procure|tender|upphandl|rfp|public contract)/i, fordel: 2 },
  "Hantverk & offert": { re: /\b(quote|estimate|invoice|craftsm|contractor|plumb|electrician)\b/i, fordel: 2 },
  "Fastighet & bostad": { re: /\b(real estate|property|propert|housing|mortgage|rent(al)?)\b/i, fordel: 1 },
  "Energi & klimat": { re: /\b(energy|u-value|insulat|heat pump|solar|carbon|emission|climate)\b/i, fordel: 1 },
  "Regelverk & lagar": { re: /\b(regulation|compliance|legal|law|gdpr|directive)\b/i, fordel: 0 },
  "Hälsa & träning": { re: /\b(health|medical|fitness|workout|nutrition|diet|sleep)\b/i, fordel: 0 },
  "Utbildning & lärande": { re: /\b(education|learn|course|tutor|quiz|exam|student)\b/i, fordel: 0 },
  "Transport & logistik": { re: /\b(logistic|shipping|freight|transport|route|delivery|fleet)\b/i, fordel: 0 },
  "Resor & turism": { re: /\b(travel|flight|hotel|tourism|booking|itinerar)\b/i, fordel: 0 },
  "Mat & restaurang": { re: /\b(food|recipe|restaurant|menu|grocery)\b/i, fordel: 0 },
  "E-handel & produkter": { re: /\b(e-?commerce|product|shop|price comparison|retail|amazon)\b/i, fordel: 0 },
  "Jobb & rekrytering": { re: /\b(job|recruit|hiring|resume|cv|salary|talent)\b/i, fordel: 0 },
  "Översättning & språk": { re: /\b(translat|language|transcri|speech|text-to-speech)\b/i, fordel: 0 },
  "Fordon & bilar": { re: /\b(vehicle|car|automotive|license plate|ev charging)\b/i, fordel: 0 },
  "Jordbruk & skog": { re: /\b(agricultur|farm|crop|forest|livestock)\b/i, fordel: 0 },
  "Sport & spel": { re: /\b(sport|football|soccer|odds|esport|game)\b/i, fordel: 0 },
  "Media & bilder": { re: /\b(image|video|photo|audio|music|podcast)\b/i, fordel: 0 },
  "Säkerhet": { re: /\b(security|vulnerab|malware|phishing|fraud)\b/i, fordel: 0 },
};

// CPV-huvudgrupper (EU:s upphandlingskoder) på svenska
const CPV = {
  "03": "Jordbruk & skog", "09": "Bränsle & energi", "15": "Livsmedel", "18": "Kläder", "22": "Trycksaker",
  "30": "Kontorsmaskiner & datorer", "31": "El-utrustning", "32": "Radio, TV & telekom", "33": "Medicinsk utrustning & läkemedel",
  "34": "Fordon & transportutrustning", "35": "Säkerhet & försvar", "37": "Sport & fritid", "38": "Laboratorie- & mätutrustning",
  "39": "Möbler & inredning", "42": "Industrimaskiner", "43": "Gruv- & byggmaskiner", "44": "Byggmaterial",
  "45": "Byggarbeten", "48": "Programvara", "50": "Reparation & underhåll", "51": "Installation", "55": "Hotell & restaurang",
  "60": "Transporttjänster", "63": "Logistik & resebyråer", "64": "Post & telekom", "65": "El, vatten & värme",
  "66": "Finans & försäkring", "70": "Fastighetstjänster", "71": "Arkitekt- & teknikkonsulter", "72": "IT-tjänster",
  "73": "Forskning & utveckling", "75": "Offentlig förvaltning", "76": "Olja & gas", "77": "Jordbruk, skog & trädgård",
  "79": "Företagstjänster (juridik, marknadsföring, rekrytering)", "80": "Utbildning", "85": "Vård & omsorg",
  "90": "Avlopp, avfall & städning", "92": "Kultur & sport", "98": "Övriga tjänster",
};

// ---------- 1. x402-marknaden ----------
async function spanaX402() {
  const tjanster = [];
  for (let offset = 0; offset < 3000; offset += 500) {
    try {
      const d = await hamta(`https://api.cdp.coinbase.com/platform/v2/x402/discovery/resources?limit=500&offset=${offset}`);
      tjanster.push(...(d.items || []));
      if ((d.items || []).length < 500) break;
    } catch { break; }
  }
  try {
    const d = await hamta("https://facilitator.payai.network/discovery/resources?limit=500");
    tjanster.push(...(d.items || []));
  } catch { /* PayAI nere – fortsätt med det vi har */ }

  const pris = t => {
    const usdc = (t.accepts || []).map(a => Number(a.amount) / 1e6).filter(x => x > 0 && x < 1000);
    return usdc.length ? Math.min(...usdc) : null;
  };
  const text = t => `${t.description || ""} ${t.metadata?.description || ""} ${t.resource || ""}`;
  const kategori = t => t.extensions?.bazaar?.category || "okategoriserad";
  const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };

  // Kategorier: antal säljare och medianpris
  const perKat = {};
  for (const t of tjanster) {
    const k = kategori(t); const p = pris(t);
    (perKat[k] ||= []).push(p ?? 0);
  }
  const kategorier = Object.entries(perKat)
    .map(([namn, priser]) => ({ namn, antal: priser.length, medianUSD: median(priser.filter(Boolean)) }))
    .sort((a, b) => b.antal - a.antal);

  // Nischer: hur många konkurrenter finns i våra områden?
  const nischer = Object.entries(NISCHER).map(([namn, { re, fordel }]) => {
    const traffar = tjanster.filter(t => re.test(text(t)));
    return {
      namn,
      fordel,
      konkurrenter: traffar.length,
      medianUSD: median(traffar.map(pris).filter(Boolean)),
      exempel: traffar.slice(0, 3).map(t => (t.description || t.metadata?.description || t.resource).slice(0, 90)),
    };
  }).sort((a, b) => a.konkurrenter - b.konkurrenter);

  return { totalt: tjanster.length, kategorier: kategorier.slice(0, 12), nischer };
}

// ---------- 2. GitHub-bounties ----------
async function spanaBounties() {
  const gh = url => hamta(url, { headers: { "User-Agent": "spanaren", Accept: "application/vnd.github+json" } });
  const sok = async etikett => {
    const q = encodeURIComponent(`is:issue state:open label:"${etikett}" created:>${VECKA_SEDAN}`);
    return gh(`https://api.github.com/search/issues?q=${q}&sort=created&per_page=100`);
  };
  const svar = await Promise.all(["bounty", "💎 Bounty"].map(e => sok(e).catch(() => ({ items: [] }))));
  const issues = [...new Map(svar.flatMap(d => d.items || []).map(i => [i.id, i])).values()];

  const perRepo = {};
  const kandidater = [];
  for (const i of issues) {
    const repo = i.repository_url.split("/repos/")[1];
    perRepo[repo] = (perRepo[repo] || 0) + 1;
    const text = `${i.title} ${(i.labels || []).map(l => l.name).join(" ")} ${(i.body || "").slice(0, 2000)}`;
    const belopp = [...text.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)/g)].map(m => Number(m[1].replace(/,/g, ""))).filter(x => x >= 5 && x <= 50000);
    if (!belopp.length) continue;
    kandidater.push({ titel: i.title.slice(0, 90), url: i.html_url, repo, beloppUSD: Math.max(...belopp), kommentarer: i.comments });
  }

  // Skräpfilter: inga "bounty-samlingsrepon", inga massproducerade uppdrag,
  // inga uppdrag där många redan konkurrerar, och repot måste vara etablerat (≥ 50 stjärnor)
  const forhandsurval = kandidater
    .filter(b => perRepo[b.repo] <= 5 && b.kommentarer <= 15 && !/bounty|bounties|reward|earn/i.test(b.repo))
    .sort((a, b) => b.beloppUSD - a.beloppUSD)
    .slice(0, 12);
  const stjarnor = {};
  for (const repo of new Set(forhandsurval.map(b => b.repo))) {
    try { stjarnor[repo] = (await gh(`https://api.github.com/repos/${repo}`)).stargazers_count; } catch { stjarnor[repo] = 0; }
  }
  const basta = forhandsurval
    .filter(b => stjarnor[b.repo] >= 50)
    .map(b => ({ ...b, stjarnor: stjarnor[b.repo] }));
  return { hittade: issues.length, medBelopp: kandidater.length, basta: basta.slice(0, 8) };
}

// ---------- 3. Svenska upphandlingar (TED), alla kategorier ----------
async function spanaUpphandlingar() {
  const fran = VECKA_SEDAN.replace(/-/g, "");
  const sprak = f => {
    const v = f?.swe ?? f?.eng ?? Object.values(f || {})[0] ?? "";
    return String(Array.isArray(v) ? v[0] : v);
  };
  const alla = [];
  let totalt = 0;
  for (let page = 1; page <= 3; page++) {
    const d = await hamta("https://api.ted.europa.eu/v3/notices/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        query: `organisation-country-buyer=SWE AND publication-date>=${fran}`,
        fields: ["publication-number", "notice-title", "buyer-name", "classification-cpv"],
        limit: 250, page,
      }),
    });
    totalt = d.totalNoticeCount ?? totalt;
    alla.push(...(d.notices || []));
    if ((d.notices || []).length < 250) break;
  }
  const perGrupp = {};
  for (const n of alla) {
    const kod = String((n["classification-cpv"] || [""])[0]).slice(0, 2);
    const grupp = CPV[kod] || `Övrigt (${kod || "?"})`;
    (perGrupp[grupp] ||= []).push({
      nr: n["publication-number"],
      titel: sprak(n["notice-title"]).replace(/^Sverige – /, "").slice(0, 80),
      kopare: sprak(n["buyer-name"]),
      url: `https://ted.europa.eu/sv/notice/${n["publication-number"]}`,
    });
  }
  const grupper = Object.entries(perGrupp)
    .map(([namn, lista]) => ({ namn, antal: lista.length, exempel: lista.slice(0, 2) }))
    .sort((a, b) => b.antal - a.antal);
  return { senaste7dagar: totalt, grupper };
}

// ---------- Poängsättning: vilka möjligheter är bäst just nu? ----------
function rangordna({ x402, bounties, upph }) {
  const ideer = [];

  for (const n of x402?.nischer || []) {
    // Få konkurrenter + vi har kunskap = bra. Inga alls kan också betyda ingen efterfrågan.
    const lucka = n.konkurrenter === 0 ? 6 : Math.max(0, 10 - Math.log2(n.konkurrenter + 1) * 2);
    const fordel = n.fordel;
    ideer.push({
      poang: +(lucka + fordel).toFixed(1),
      typ: "x402-tjänst",
      rubrik: `Sälj ${n.namn.toLowerCase()} till AI-agenter`,
      varfor: `${n.konkurrenter} konkurrerande tjänster bland ${x402.totalt} undersökta${n.medianUSD ? `, medianpris $${n.medianUSD}` : ""}.`,
      nastaTest: "Bygg en minimal x402-tjänst på testnätet (som byggterm-agenten) och lista den på marknaden.",
    });
  }

  for (const g of upph?.grupper?.slice(0, 4) || []) {
    ideer.push({
      poang: Math.min(12, 3 + Math.log2(g.antal + 1) + (/Bygg|Arkitekt/.test(g.namn) ? 2 : 0)),
      typ: "upphandlingsbevakning",
      rubrik: `Bevakning av upphandlingar: ${g.namn}`,
      varfor: `${g.antal} nya svenska upphandlingar senaste veckan (EU-nivå), t.ex. "${g.exempel[0]?.titel}" (${g.exempel[0]?.kopare}).`,
      nastaTest: "Låt agenten sammanfatta veckans upphandlingar i kategorin och testa som veckomejl till 3 företag i branschen.",
    });
  }

  for (const b of bounties?.basta?.slice(0, 3) || []) {
    ideer.push({
      poang: Math.min(9, 2 + Math.log2(b.beloppUSD)),
      typ: "kodbounty",
      rubrik: `$${b.beloppUSD}: ${b.titel}`,
      varfor: `${b.repo} (${b.stjarnor}⭐), ${b.kommentarer} kommentarer. ${b.url}`,
      nastaTest: "Läs uppdraget. Kräver mänsklig granskning och en PR från ditt GitHub-konto.",
    });
  }

  return ideer.map(i => ({ ...i, poang: Math.round(i.poang * 10) / 10 })).sort((a, b) => b.poang - a.poang);
}

// ---------- Rapport ----------
function skrivRapport(data, ideer, fel) {
  const r = [];
  r.push(`# Spanarens rapport ${IDAG}\n`);
  r.push(`## 🏆 Topp 3 möjligheter\n`);
  // Variation: högst 2 idéer av samma typ i topp 3
  const topp = [];
  for (const i of ideer) {
    if (topp.filter(t => t.typ === i.typ).length < 2) topp.push(i);
    if (topp.length === 3) break;
  }
  topp.forEach((i, n) => {
    r.push(`### ${n + 1}. ${i.rubrik}  \n*${i.typ} · poäng ${i.poang}/14*\n`);
    r.push(`- **Varför:** ${i.varfor}\n- **Nästa test:** ${i.nastaTest}\n`);
  });

  if (data.x402) {
    r.push(`## x402-marknaden (${data.x402.totalt} tjänster undersökta)\n`);
    r.push(`| Kategori | Antal | Medianpris |\n|---|---|---|`);
    for (const k of data.x402.kategorier) r.push(`| ${k.namn} | ${k.antal} | $${k.medianUSD} |`);
    r.push(`\n**Nischer** (färre konkurrenter = större lucka):\n`);
    r.push(`| Nisch | Konkurrenter | Medianpris |\n|---|---|---|`);
    for (const n of data.x402.nischer) r.push(`| ${n.namn} | ${n.konkurrenter} | ${n.medianUSD ? "$" + n.medianUSD : "–"} |`);
  }
  if (data.upph) {
    r.push(`\n## Svenska upphandlingar senaste 7 dagarna: ${data.upph.senaste7dagar}\n`);
    r.push(`| Kategori | Antal | Exempel |\n|---|---|---|`);
    for (const g of data.upph.grupper.slice(0, 12)) {
      const e = g.exempel[0];
      r.push(`| ${g.namn} | ${g.antal} | [${e?.titel || e?.nr}](${e?.url}) – ${e?.kopare} |`);
    }
  }
  if (data.bounties) {
    r.push(`\n## GitHub-bounties (${data.bounties.hittade} nya senaste veckan, ${data.bounties.medBelopp} med belopp)\n`);
    for (const b of data.bounties.basta) r.push(`- **$${b.beloppUSD}** [${b.titel}](${b.url}) – ${b.stjarnor}⭐`);
    if (!data.bounties.basta.length) r.push("Inga seriösa bounties med belopp hittades (skräp och samlingsrepon bortfiltrerade).");
  }
  if (fel.length) r.push(`\n## ⚠️ Källor som inte svarade\n\n${fel.map(f => `- ${f}`).join("\n")}`);
  r.push(`\n---\n*Spanaren föreslår bara. Allt med riktiga pengar, avtal eller nya konton godkänner en människa.*`);
  return r.join("\n");
}

// ---------- Kör ----------
const fel = [];
const kor = async (namn, fn) => { try { return await fn(); } catch (e) { fel.push(`${namn}: ${e.message}`); return null; } };
console.log("🔭 Spanaren letar...");
const [x402, bounties, upph] = await Promise.all([
  kor("x402-marknaden", spanaX402),
  kor("GitHub-bounties", spanaBounties),
  kor("TED-upphandlingar", spanaUpphandlingar),
]);
const data = { x402, bounties, upph };
const ideer = rangordna(data);
const rapport = skrivRapport(data, ideer, fel);
fs.mkdirSync("rapporter", { recursive: true });
fs.writeFileSync(`rapporter/${IDAG}.md`, rapport);
console.log(rapport);
console.log(`\n✅ Sparad i rapporter/${IDAG}.md`);
