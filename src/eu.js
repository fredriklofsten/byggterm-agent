// EU-wide public procurement (TED): open tenders, contract awards and company track records
// for all EU/EEA countries. Same open data as the Swedish services, queried server-side by
// country, CPV, NUTS region and keyword. English output for international buyers and agents.

const TED = "https://api.ted.europa.eu/v3/notices/search";

export const LANDER = {
  AT: "AUT", BE: "BEL", BG: "BGR", HR: "HRV", CY: "CYP", CZ: "CZE", DK: "DNK", EE: "EST", FI: "FIN", FR: "FRA",
  DE: "DEU", GR: "GRC", HU: "HUN", IE: "IRL", IT: "ITA", LV: "LVA", LT: "LTU", LU: "LUX", MT: "MLT", NL: "NLD",
  PL: "POL", PT: "PRT", RO: "ROU", SK: "SVK", SI: "SVN", ES: "ESP", SE: "SWE", NO: "NOR", IS: "ISL", LI: "LIE",
  CH: "CHE", MK: "MKD", RS: "SRB", ME: "MNE", AL: "ALB", MD: "MDA", UA: "UKR",
};
const NAMN = {
  austria: "AT", belgium: "BE", bulgaria: "BG", croatia: "HR", cyprus: "CY", czechia: "CZ", "czech republic": "CZ",
  denmark: "DK", estonia: "EE", finland: "FI", france: "FR", germany: "DE", greece: "GR", hungary: "HU", ireland: "IE",
  italy: "IT", latvia: "LV", lithuania: "LT", luxembourg: "LU", malta: "MT", netherlands: "NL", poland: "PL",
  portugal: "PT", romania: "RO", slovakia: "SK", slovenia: "SI", spain: "ES", sweden: "SE", norway: "NO",
  iceland: "IS", switzerland: "CH", tyskland: "DE", frankrike: "FR", spanien: "ES", italien: "IT", danmark: "DK",
  norge: "NO", sverige: "SE", polen: "PL", nederländerna: "NL", belgien: "BE", österrike: "AT", grekland: "GR",
};

const fel = (meddelande, kod = 400) => Object.assign(new Error(meddelande), { kod });

export function landkod(land) {
  if (!land) return null;
  const s = String(land).trim();
  const up = s.toUpperCase();
  if (LANDER[up]) return LANDER[up];
  if (Object.values(LANDER).includes(up)) return up;
  const viaNamn = NAMN[s.toLowerCase()];
  if (viaNamn) return LANDER[viaNamn];
  throw fel(`Unknown country "${land}". Use ISO code (DE, FR, SE...) or English name.`);
}

const text = f => {
  if (!f) return "";
  const v = f.eng ?? f.ENG ?? Object.values(f)[0] ?? "";
  return String(Array.isArray(v) ? v[0] : v).replace(/&amp;/g, "&");
};
const lista = f => {
  if (!f) return [];
  const v = f.eng ?? Object.values(f)[0] ?? [];
  return [...new Set((Array.isArray(v) ? v : [v]).map(x => String(x).replace(/&amp;/g, "&").trim()).filter(Boolean))];
};
const datum = d => (d ? String(Array.isArray(d) ? d[0] : d).slice(0, 10) : null);
const tal = x => (x == null || x === "" ? null : Number(Array.isArray(x) ? x[0] : x));
const summa = a => (a || []).map(Number).filter(n => Number.isFinite(n) && n > 0).reduce((s, n) => s + n, 0) || null;
const esc = s => String(s).replace(/["\\]/g, " ").trim();

// Engelska och svenska parameternamn accepteras: country/land, days/dagar, q/search/sok
function byggFraga(p) {
  const land = p.country ?? p.land;
  const dagar = p.days ?? p.dagar;
  const sok = p.q ?? p.search ?? p.sok;
  const { cpv, nuts, typer, vinnare } = p;
  const d = Math.min(90, Math.max(1, Number(dagar) || 7));
  const fran = new Date(Date.now() - d * 864e5).toISOString().slice(0, 10).replace(/-/g, "");
  const delar = [`publication-date>=${fran}`, `notice-type IN (${typer})`];
  const lk = landkod(land);
  if (lk) delar.push(`organisation-country-buyer=${lk}`);
  if (cpv) {
    const c = String(cpv).replace(/\D/g, "");
    if (c.length < 2) throw fel("cpv must be at least 2 digits, e.g. 45 (construction) or 72 (IT)");
    delar.push(`classification-cpv=${c.padEnd(8, "0").slice(0, 8)}`);
  }
  if (nuts) {
    const n = String(nuts).toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (n.length < 2) throw fel("nuts must be a NUTS code, e.g. DE2 (Bavaria) or FR1 (Île-de-France)");
    delar.push(`place-of-performance=${n}*`);
  }
  if (sok) delar.push(`FT~"${esc(sok)}"`);
  if (vinnare) delar.push(`winner-name~"${esc(vinnare)}"`);
  return { fraga: `${delar.join(" AND ")} SORT BY publication-date DESC`, dagar: d };
}

const cache = new Map();
async function ted(body) {
  const nyckel = JSON.stringify(body);
  const c = cache.get(nyckel);
  if (c && Date.now() - c.tid < 30 * 60_000) return c.data;
  const r = await fetch(TED, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify(body), signal: AbortSignal.timeout(45_000),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw fel(`TED: ${d.message || r.status}`.slice(0, 200), r.status === 400 ? 400 : 503);
  cache.set(nyckel, { tid: Date.now(), data: d });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return d;
}

const FALT_ANNONS = ["publication-number", "notice-title", "buyer-name", "organisation-country-buyer", "classification-cpv",
  "place-of-performance", "deadline-receipt-tender-date-lot", "estimated-value-lot", "estimated-value-cur-lot",
  "notice-type", "publication-date"];
const FALT_TILLDELNING = ["publication-number", "notice-title", "buyer-name", "organisation-country-buyer", "classification-cpv",
  "place-of-performance", "winner-name", "winner-country", "organisation-name-tenderer", "total-value", "total-value-cur",
  "tender-value", "tender-value-cur", "estimated-value-lot", "BT-759-LotResult", "winner-decision-date", "publication-date"];

// ---------- Open tenders ----------
export async function tenders(q) {
  const { fraga, dagar } = byggFraga({ ...q, typer: "cn-standard cn-social cn-desg pin-cfc-standard pin-cfc-social" });
  const d = await ted({ query: fraga, fields: FALT_ANNONS, limit: 100 });
  const idag = new Date().toISOString().slice(0, 10);
  const lista_ = (d.notices || []).map(n => ({
    id: n["publication-number"],
    title: text(n["notice-title"]).replace(/^[^–]+–\s*/, ""),
    buyer: text(n["buyer-name"]),
    country: (n["organisation-country-buyer"] || [])[0] || null,
    cpv: (n["classification-cpv"] || [])[0] || null,
    nuts: [...new Set(n["place-of-performance"] || [])].slice(0, 5),
    deadline: datum(n["deadline-receipt-tender-date-lot"]),
    estimatedValue: summa(n["estimated-value-lot"]),
    currency: (n["estimated-value-cur-lot"] || [])[0] || null,
    published: datum(n["publication-date"]),
    url: `https://ted.europa.eu/en/notice/${n["publication-number"]}`,
  })).filter(t => q.open !== "1" || !t.deadline || t.deadline >= idag);
  return { days: dagar, total: d.totalNoticeCount ?? lista_.length, returned: lista_.length, tenders: lista_, source: "TED (EU Publications Office)" };
}

// ---------- Contract awards ----------
function tolkaTilldelning(n) {
  const antal = (n["BT-759-LotResult"] || []).map(Number).filter(Number.isFinite);
  return {
    id: n["publication-number"],
    title: text(n["notice-title"]).replace(/^[^–]+–\s*/, ""),
    buyer: text(n["buyer-name"]),
    country: (n["organisation-country-buyer"] || [])[0] || null,
    cpv: (n["classification-cpv"] || [])[0] || null,
    winners: lista(n["winner-name"]),
    winnerCountries: [...new Set(n["winner-country"] || [])],
    bidders: lista(n["organisation-name-tenderer"]),
    numberOfBids: antal.length ? Math.max(...antal) : null,
    contractValue: tal(n["total-value"]) ?? summa(n["tender-value"]),
    currency: (n["total-value-cur"] || n["tender-value-cur"] || [])[0] || null,
    estimatedValue: summa(n["estimated-value-lot"]),
    decided: datum(n["winner-decision-date"]),
    published: datum(n["publication-date"]),
    url: `https://ted.europa.eu/en/notice/${n["publication-number"]}`,
  };
}
const median = a => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };

export async function awards(q) {
  const { fraga, dagar } = byggFraga({ ...q, days: q.days || q.dagar || 30, typer: "can-standard can-social can-desg can-tran" });
  const d = await ted({ query: fraga, fields: FALT_TILLDELNING, limit: 250 });
  const a = (d.notices || []).map(tolkaTilldelning).filter(t => t.winners.length);
  const vinster = {};
  for (const t of a) for (const w of t.winners) {
    const v = (vinster[w] ||= { company: w, wins: 0, value: {} });
    v.wins++;
    if (t.contractValue && t.currency) v.value[t.currency] = (v.value[t.currency] || 0) + Math.round(t.contractValue / t.winners.length);
  }
  const bids = a.map(t => t.numberOfBids).filter(Number.isFinite);
  return {
    days: dagar, total: d.totalNoticeCount ?? a.length, analysed: a.length,
    analysis: {
      medianBids: median(bids),
      shareSingleBid: bids.length ? +(bids.filter(b => b === 1).length / bids.length).toFixed(2) : null,
      topWinners: Object.values(vinster).sort((x, y) => y.wins - x.wins).slice(0, 15),
      byCountry: Object.entries(a.reduce((m, t) => (m[t.country] = (m[t.country] || 0) + 1, m), {})).sort((x, y) => y[1] - x[1]).slice(0, 15).map(([country, count]) => ({ country, count })),
    },
    awards: a.slice(0, 150),
    note: "Values as published in TED, in the notice currency; framework agreements often show maximum value.",
    source: "TED (EU Publications Office)",
  };
}

// ---------- Company track record across Europe ----------
export async function company(q) {
  const namn = String(q.name || q.namn || "").trim();
  if (namn.length < 3) throw fel("Provide name (at least 3 characters)");
  const { fraga, dagar } = byggFraga({ country: q.country || q.land, cpv: q.cpv, vinnare: namn, days: q.days || q.dagar || 90, typer: "can-standard can-social can-desg can-tran" });
  const d = await ted({ query: fraga, fields: FALT_TILLDELNING, limit: 250 });
  const a = (d.notices || []).map(tolkaTilldelning);
  if (!a.length) throw fel(`No contract awards found for "${namn}" in the last ${dagar} days`, 404);
  const k = namn.toLowerCase();
  const konk = {}, kopare = {}, lander = {}, varde = {};
  for (const t of a) {
    for (const b of t.bidders) if (!b.toLowerCase().includes(k)) konk[b] = (konk[b] || 0) + 1;
    kopare[t.buyer] = (kopare[t.buyer] || 0) + 1;
    lander[t.country] = (lander[t.country] || 0) + 1;
    if (t.contractValue && t.currency) varde[t.currency] = (varde[t.currency] || 0) + Math.round(t.contractValue / Math.max(1, t.winners.length));
  }
  const topp = o => Object.entries(o).sort((x, y) => y[1] - x[1]).slice(0, 10).map(([name, count]) => ({ name, count }));
  return {
    query: namn, days: dagar, wins: a.length, wonValue: varde,
    countries: topp(lander), topBuyers: topp(kopare), competitorsMet: topp(konk),
    awards: a.slice(0, 100), source: "TED (EU Publications Office)",
  };
}

// ---------- Free overview ----------
let oversiktCache = null;
export async function overview() {
  if (oversiktCache && Date.now() - oversiktCache.tid < 12 * 3600_000) return oversiktCache.data;
  const fran = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10).replace(/-/g, "");
  const rakna = async (extra) => (await ted({ query: `publication-date>=${fran} AND ${extra}`, fields: ["publication-number"], limit: 1 })).totalNoticeCount;
  const huvud = ["DE", "FR", "PL", "ES", "IT", "NL", "SE", "CZ", "RO", "AT", "BE", "DK", "FI", "NO"];
  const perLand = {};
  for (const l of huvud) perLand[l] = await rakna(`notice-type IN (cn-standard cn-social) AND organisation-country-buyer=${LANDER[l]}`).catch(() => null);
  const data = {
    days: 7,
    openTendersPublished: await rakna("notice-type IN (cn-standard cn-social)"),
    awardsPublished: await rakna("notice-type IN (can-standard can-social)"),
    openTendersByCountry: perLand,
    buy: {
      "GET /api/eu/tenders?country=DE&cpv=45&open=1": "open tenders by country, CPV, NUTS region, keyword",
      "GET /api/eu/awards?country=FR&cpv=72&days=30": "who won, contract values, number of bids, top winners",
      "GET /api/eu/company?name=Skanska&days=90": "a company's wins, buyers and competitors across Europe",
    },
  };
  oversiktCache = { tid: Date.now(), data };
  return data;
}
