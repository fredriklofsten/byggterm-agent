// Tilldelningsanalys: vem vann svenska offentliga upphandlingar, till vilket pris och mot hur många?
// Källa: EU:s TED-databas (öppen data), tilldelningsbeslut (notice-type can-*).

import { CPV, LAN } from "./ted.js";

const sprak = f => {
  const v = f?.swe ?? f?.eng ?? Object.values(f || {})[0] ?? "";
  return String(Array.isArray(v) ? v[0] : v);
};
const lista = f => {
  const v = f?.swe ?? f?.eng ?? Object.values(f || {})[0] ?? [];
  return [...new Set((Array.isArray(v) ? v : [v]).map(x => String(x).replace(/&amp;/g, "&").trim()).filter(Boolean))];
};
const tal = x => (x == null || x === "" ? null : Number(x));
const summa = a => (a || []).map(Number).filter(n => Number.isFinite(n) && n > 0).reduce((s, n) => s + n, 0) || null;
const median = a => {
  const s = a.filter(n => Number.isFinite(n)).sort((x, y) => x - y);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const normalisera = s => String(s || "").toLowerCase().replace(/\b(aktiebolag|ab|publ)\b/g, "").replace(/[^a-zåäö0-9]/g, "");

function tolka(n) {
  const cpv = n["classification-cpv"] || [];
  const huvud = String(cpv[0] || "").slice(0, 2);
  const vinnare = lista(n["winner-name"]);
  const anbudsgivare = lista(n["organisation-name-tenderer"]);
  const antal = (n["BT-759-LotResult"] || []).map(Number).filter(Number.isFinite);
  const kontrakt = tal(n["total-value"]) ?? tal(n["BT-161-NoticeResult"]) ?? summa(n["tender-value"]);
  const uppskattat = summa(n["estimated-value-lot"]);
  const valuta = (n["total-value-cur"] || n["tender-value-cur"] || ["SEK"])[0];
  return {
    id: n["publication-number"],
    titel: sprak(n["notice-title"]).replace(/^Sverige – /, ""),
    kopare: sprak(n["buyer-name"]),
    kategori: CPV[huvud] || "Övrigt",
    cpvHuvudgrupp: huvud,
    lan: [...new Set((n["place-of-performance-subdiv-lot"] || []).map(k => LAN[k] || k))],
    vinnare,
    vinnareOrgnr: [...new Set(n["winner-identifier"] || [])],
    anbudsgivare,
    // Antal anbud: högsta per delområde (ett anbud per delområde räknas inte dubbelt)
    antalAnbud: antal.length ? Math.max(...antal) : (anbudsgivare.length || null),
    kontraktsvarde: valuta === "SEK" ? kontrakt : null,
    uppskattatVarde: valuta === "SEK" ? uppskattat : null,
    prisMotUppskattning: valuta === "SEK" && kontrakt && uppskattat ? +(kontrakt / uppskattat).toFixed(2) : null,
    beslutsdatum: String((n["winner-decision-date"] || [])[0] || "").slice(0, 10) || null,
    publicerad: String(n["publication-date"] || "").slice(0, 10),
    url: `https://ted.europa.eu/sv/notice/${n["publication-number"]}`,
  };
}

const cache = new Map();

export async function hamtaTilldelningar({ dagar = 30 } = {}) {
  dagar = Math.min(90, Math.max(1, Number(dagar) || 30));
  const c = cache.get(dagar);
  if (c && Date.now() - c.tid < 60 * 60_000) return c.data;

  const fran = new Date(Date.now() - dagar * 864e5).toISOString().slice(0, 10).replace(/-/g, "");
  const alla = [];
  let totalt = 0;
  for (let page = 1; page <= 12; page++) {
    const r = await fetch("https://api.ted.europa.eu/v3/notices/search", {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        query: `organisation-country-buyer=SWE AND notice-type IN (can-standard can-social can-desg can-tran) AND publication-date>=${fran}`,
        fields: ["publication-number", "notice-title", "buyer-name", "winner-name", "winner-identifier",
          "organisation-name-tenderer", "total-value", "total-value-cur", "BT-161-NoticeResult", "tender-value",
          "tender-value-cur", "estimated-value-lot", "BT-759-LotResult", "classification-cpv",
          "place-of-performance-subdiv-lot", "winner-decision-date", "publication-date"],
        limit: 250, page,
      }),
    });
    if (!r.ok) throw new Error(`TED svarade ${r.status}`);
    const d = await r.json();
    totalt = d.totalNoticeCount ?? totalt;
    alla.push(...(d.notices || []).map(tolka));
    if ((d.notices || []).length < 250) break;
  }
  const data = { dagar, totalt, tilldelningar: alla.filter(t => t.vinnare.length) };
  cache.set(dagar, { tid: Date.now(), data });
  return data;
}

export function filtrera(t, { kategori, lan, sok } = {}) {
  return t.filter(u => {
    if (kategori && !(u.cpvHuvudgrupp === kategori || u.kategori.toLowerCase().includes(kategori.toLowerCase()))) return false;
    if (lan && !u.lan.some(l => l.toLowerCase().includes(lan.toLowerCase()))) return false;
    if (sok && !`${u.titel} ${u.kopare} ${u.vinnare.join(" ")}`.toLowerCase().includes(sok.toLowerCase())) return false;
    return true;
  });
}

// Marknadsbild: vilka vinner mest, hur hård är konkurrensen, hur ligger priserna mot budget?
export function analysera(t) {
  const perForetag = new Map();
  for (const u of t) {
    for (const namn of u.anbudsgivare.length ? u.anbudsgivare : u.vinnare) {
      const k = normalisera(namn);
      const f = perForetag.get(k) || { foretag: namn, vinster: 0, anbud: 0, vunnetVardeSEK: 0 };
      f.anbud++;
      if (u.vinnare.some(v => normalisera(v) === k)) {
        f.vinster++;
        // Delas värdet mellan flera vinnare (ramavtal) räknas det jämnt
        if (u.kontraktsvarde) f.vunnetVardeSEK += Math.round(u.kontraktsvarde / u.vinnare.length);
      }
      perForetag.set(k, f);
    }
  }
  const foretag = [...perForetag.values()];
  return {
    antalTilldelningar: t.length,
    totaltKontraktsvardeSEK: t.reduce((s, u) => s + (u.kontraktsvarde || 0), 0),
    medianAntalAnbud: median(t.map(u => u.antalAnbud)),
    andelMedEttAnbud: t.filter(u => u.antalAnbud != null).length
      ? +(t.filter(u => u.antalAnbud === 1).length / t.filter(u => u.antalAnbud != null).length).toFixed(2) : null,
    medianPrisMotUppskattning: median(t.map(u => u.prisMotUppskattning)),
    flestVinster: foretag.sort((a, b) => b.vinster - a.vinster || b.vunnetVardeSEK - a.vunnetVardeSEK).slice(0, 15)
      .map(f => ({ ...f, vinstandel: f.anbud ? +(f.vinster / f.anbud).toFixed(2) : null })),
    storstVarde: [...foretag].sort((a, b) => b.vunnetVardeSEK - a.vunnetVardeSEK).slice(0, 10),
    flestKopare: Object.entries(t.reduce((m, u) => (m[u.kopare] = (m[u.kopare] || 0) + 1, m), {}))
      .sort((a, b) => b[1] - a[1]).slice(0, 10).map(([kopare, antal]) => ({ kopare, antal })),
  };
}

// Företagsprofil: vad har ett företag vunnit och förlorat, mot vem och hos vilka köpare?
export function foretagsprofil(t, { namn, orgnr }) {
  const k = normalisera(namn);
  const traff = u => (orgnr && u.vinnareOrgnr.includes(orgnr)) ||
    (k && [...u.anbudsgivare, ...u.vinnare].some(x => normalisera(x).includes(k)));
  const deltog = t.filter(traff);
  const vann = deltog.filter(u => (orgnr && u.vinnareOrgnr.includes(orgnr)) || (k && u.vinnare.some(v => normalisera(v).includes(k))));
  const forlorade = deltog.filter(u => !vann.includes(u));
  const konkurrenter = {};
  for (const u of deltog) for (const a of u.anbudsgivare) if (!normalisera(a).includes(k)) konkurrenter[a] = (konkurrenter[a] || 0) + 1;
  const vinnareMotOss = {};
  for (const u of forlorade) for (const v of u.vinnare) vinnareMotOss[v] = (vinnareMotOss[v] || 0) + 1;
  return {
    sokning: namn || orgnr,
    deltog: deltog.length,
    vann: vann.length,
    vinstandel: deltog.length ? +(vann.length / deltog.length).toFixed(2) : null,
    vunnetVardeSEK: vann.reduce((s, u) => s + (u.kontraktsvarde ? Math.round(u.kontraktsvarde / u.vinnare.length) : 0), 0),
    vanligasteKonkurrenter: Object.entries(konkurrenter).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([foretag, mot]) => ({ foretag, mot })),
    forloradeMot: Object.entries(vinnareMotOss).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([foretag, ganger]) => ({ foretag, ganger })),
    kopare: [...new Set(vann.map(u => u.kopare))].slice(0, 15),
    vunna: vann.slice(0, 50),
    forlorade: forlorade.slice(0, 50),
  };
}
