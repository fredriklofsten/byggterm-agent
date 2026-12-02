// Hämtar svenska offentliga upphandlingar från EU:s databas TED (gratis, öppen data).

export const CPV = {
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

export const LAN = {
  SE110: "Stockholm", SE121: "Uppsala", SE122: "Södermanland", SE123: "Östergötland", SE124: "Örebro",
  SE125: "Västmanland", SE211: "Jönköping", SE212: "Kronoberg", SE213: "Kalmar", SE214: "Gotland",
  SE221: "Blekinge", SE224: "Skåne", SE231: "Halland", SE232: "Västra Götaland", SE311: "Värmland",
  SE312: "Dalarna", SE313: "Gävleborg", SE321: "Västernorrland", SE322: "Jämtland", SE331: "Västerbotten",
  SE332: "Norrbotten",
};

const sprak = f => {
  const v = f?.swe ?? f?.eng ?? Object.values(f || {})[0] ?? "";
  return String(Array.isArray(v) ? v[0] : v);
};

function tolka(n) {
  const cpv = n["classification-cpv"] || [];
  const huvud = String(cpv[0] || "").slice(0, 2);
  // Län: utförandeplatsen i första hand (per del, upphandling, kontrakt). TED:s "SEZZZ" = ospecificerat
  // i Sverige och räknas inte. Saknas plats används köparens län, som nästan alltid finns.
  const giltiga = f => [...new Set(n[f] || [])].filter(k => LAN[k]);
  let lanKoder = giltiga("place-of-performance-subdiv-lot");
  if (!lanKoder.length) lanKoder = giltiga("place-of-performance-subdiv-proc");
  if (!lanKoder.length) lanKoder = giltiga("place-of-performance-subdiv-part");
  const lanKalla = lanKoder.length ? "utförandeplats" : null;
  if (!lanKoder.length) lanKoder = giltiga("organisation-country-sub-buyer");
  const deadline = (n["deadline-receipt-tender-date-lot"] || [])[0];
  const varden = (n["estimated-value-lot"] || []).map(Number).filter(Boolean);
  return {
    id: n["publication-number"],
    titel: sprak(n["notice-title"]).replace(/^Sverige – /, ""),
    kopare: sprak(n["buyer-name"]),
    kategori: CPV[huvud] || "Övrigt",
    cpvHuvudgrupp: huvud,
    lan: lanKoder.map(k => LAN[k]),
    lanKalla: lanKalla || (lanKoder.length ? "köparens län" : null),
    publicerad: String(n["publication-date"] || "").slice(0, 10),
    sistaAnbudsdag: deadline ? String(deadline).slice(0, 10) : null,
    uppskattatVardeSEK: varden.length ? varden.reduce((a, b) => a + b, 0) : null,
    oppen: String(n["notice-type"] || "").startsWith("cn"),
    url: `https://ted.europa.eu/sv/notice/${n["publication-number"]}`,
  };
}

// Enkel cache så att samma fråga inte belastar TED varje gång
const cache = new Map();

export async function hamtaUpphandlingar({ dagar = 7, maxSidor = 3 } = {}) {
  const nyckel = `${dagar}`;
  const c = cache.get(nyckel);
  if (c && Date.now() - c.tid < 15 * 60_000) return c.data;

  const fran = new Date(Date.now() - dagar * 864e5).toISOString().slice(0, 10).replace(/-/g, "");
  const alla = [];
  let totalt = 0;
  for (let page = 1; page <= maxSidor; page++) {
    const r = await fetch("https://api.ted.europa.eu/v3/notices/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        query: `organisation-country-buyer=SWE AND publication-date>=${fran}`,
        fields: ["publication-number", "notice-title", "buyer-name", "classification-cpv",
          "deadline-receipt-tender-date-lot", "estimated-value-lot", "place-of-performance-subdiv-lot",
          "place-of-performance-subdiv-proc", "place-of-performance-subdiv-part", "organisation-country-sub-buyer",
          "notice-type", "publication-date"],
        limit: 250, page,
      }),
    });
    if (!r.ok) throw new Error(`TED svarade ${r.status}`);
    const d = await r.json();
    totalt = d.totalNoticeCount ?? totalt;
    alla.push(...(d.notices || []).map(tolka));
    if ((d.notices || []).length < 250) break;
  }
  const data = { totalt, upphandlingar: alla, hamtad: new Date().toISOString() };
  cache.set(nyckel, { tid: Date.now(), data });
  return data;
}

// Filtrera efter kategori (namn eller CPV-kod), län, sökord och om den är öppen
export function filtrera(lista, { kategori, lan, sok, baraOppna } = {}) {
  const idag = new Date().toISOString().slice(0, 10);
  return lista.filter(u => {
    if (kategori && !(u.cpvHuvudgrupp === kategori || u.kategori.toLowerCase().includes(kategori.toLowerCase()))) return false;
    if (lan && !u.lan.some(l => l.toLowerCase().includes(lan.toLowerCase()))) return false;
    if (sok && !`${u.titel} ${u.kopare}`.toLowerCase().includes(sok.toLowerCase())) return false;
    if (baraOppna && !(u.oppen && (!u.sistaAnbudsdag || u.sistaAnbudsdag >= idag))) return false;
    return true;
  });
}
