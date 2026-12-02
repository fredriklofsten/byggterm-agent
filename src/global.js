// Global public procurement: one query across EU (TED), UK (Find a Tender), Canada (CanadaBuys),
// World Bank (100+ countries), USA (USAspending) and Australia (AusTender). All open data, no keys.
// Plus FX rates (ECB via Frankfurter) and worldwide weather (Open-Meteo).

import * as eu from "./eu.js";

const fel = (m, kod = 400) => Object.assign(new Error(m), { kod });
const regionNamn = new Intl.DisplayNames(["en"], { type: "region" });
const cache = new Map();
async function cachad(nyckel, sek, fn) {
  const c = cache.get(nyckel);
  if (c && Date.now() - c.tid < sek * 1000) return c.data;
  const data = await fn();
  cache.set(nyckel, { tid: Date.now(), data });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return data;
}
async function hamta(url, opt = {}) {
  const r = await fetch(url, { ...opt, headers: { accept: "application/json", "user-agent": "byggterm-agent (open data reseller)", ...(opt.headers || {}) }, signal: AbortSignal.timeout(40_000) });
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  return opt.text ? r.text() : r.json();
}
const norm = s => String(s || "").toLowerCase();
const iso = d => new Date(Date.now() - d * 864e5).toISOString();
const traff = (q, ...falt) => !q || falt.some(f => norm(f).includes(norm(q)));
const kort = (s, n = 300) => (s ? String(s).replace(/\s+/g, " ").trim().slice(0, n) : null);

const EU_ISO2 = new Set(Object.keys(eu.LANDER));

// Integritet: vissa register listar privatpersoner som leverantörer, ibland med kontonummer.
// Långa sifferserier (konton, ID) tas bort, och namn som ser ut som en person döljs.
const FORETAGSORD = /\b(pty|ltd|limited|inc|llc|llp|plc|corp|corporation|company|co|group|holdings?|services?|solutions?|consult(ing|ants?)?|systems?|technolog(y|ies)|partners?|associates|trust|university|council|college|institute|foundation|association|society|agency|department|authority|nhs|gmbh|ab|as|oy|sa|srl|bv|nv|international|global|australia|enterprises?|industries|engineering|construction|labs?|health|care|media|design|studio|network|management|logistics|capital|energy|software|digital)\b|&|\.(com|net|org)/i;
function skyddaNamn(namn, strikt) {
  let n = String(namn || "").replace(/\s*\b\d{5,}\b.*$/, "").replace(/\s+/g, " ").trim();
  if (!n) return null;
  if (strikt && !FORETAGSORD.test(n) && /^[A-Za-zÀ-ÿ'’.-]+( [A-Za-zÀ-ÿ'’.-]+){1,3}$/.test(n)) return "Individual supplier (name withheld)";
  return n;
}
function vilkaKallor(country, sources, giltiga) {
  if (sources) {
    const s = String(sources).toLowerCase().split(/[,\s]+/).filter(Boolean);
    const ok = s.filter(x => giltiga.includes(x));
    if (!ok.length) throw fel(`sources must be any of: ${giltiga.join(", ")}`);
    return ok;
  }
  if (!country) return giltiga;
  const c = String(country).toUpperCase();
  if (c === "GB" || c === "UK") return giltiga.filter(x => x === "uk");
  if (c === "CA") return giltiga.filter(x => x === "ca");
  if (c === "US") return giltiga.filter(x => x === "us");
  if (c === "AU") return giltiga.filter(x => x === "au");
  if (EU_ISO2.has(c) || eu.LANDER[c] || Object.values(eu.LANDER).includes(c)) return giltiga.filter(x => x === "eu");
  return giltiga.filter(x => x === "wb"); // other countries: World Bank-financed procurement
}

// ---------------- TENDERS ----------------
async function euTenders({ q, country, days, open }) {
  const r = await eu.tenders({ q, country: EU_ISO2.has(String(country || "").toUpperCase()) ? country : undefined, days, open });
  return r.tenders.map(t => ({ source: "EU/TED", country: t.country, title: t.title, buyer: t.buyer, deadline: t.deadline,
    value: t.estimatedValue, currency: t.currency, published: t.published, url: t.url }));
}

async function ftsReleases(dagar, tagg) {
  return cachad(`fts:${dagar}:${tagg}`, 1800, async () => {
    let url = `https://www.find-tender.service.gov.uk/api/1.0/ocdsReleasePackages?updatedFrom=${iso(dagar).slice(0, 19)}&stages=${tagg}&limit=100`;
    const ut = [];
    for (let i = 0; i < 8 && url; i++) {
      const d = await hamta(url);
      ut.push(...(d.releases || []));
      url = d.links?.next;
    }
    return ut;
  });
}
async function ukTenders({ q, days, open }) {
  const idag = new Date().toISOString().slice(0, 10);
  const rel = await ftsReleases(Math.min(days, 30), "tender");
  return rel.filter(r => (r.tag || []).includes("tender")).map(r => {
    const t = r.tender || {};
    return { source: "UK/Find a Tender", country: "GB", title: t.title, buyer: r.buyer?.name, description: kort(t.description),
      deadline: t.tenderPeriod?.endDate?.slice(0, 10) || null, value: t.value?.amount ?? null, currency: t.value?.currency || null,
      published: (r.date || "").slice(0, 10), url: `https://www.find-tender.service.gov.uk/Notice/${r.id?.split("-").slice(0, 2).join("-")}` };
  }).filter(t => traff(q, t.title, t.description, t.buyer) && (open !== "1" || !t.deadline || t.deadline >= idag));
}

async function caTenders({ q, days }) {
  const csvText = await cachad("ca:open", 6 * 3600, () => hamta("https://canadabuys.canada.ca/opendata/pub/openTenderNotice-ouvertAvisAppelOffres.csv", { text: true }));
  const rader = parseCsv(csvText.replace(/^﻿/, ""));
  const grans = iso(days).slice(0, 10);
  return rader.filter(r => (r["publicationDate-datePublication"] || "") >= grans).map(r => ({
    source: "Canada/CanadaBuys", country: "CA", title: r["title-titre-eng"], buyer: r["contractingEntityName-nomEntitContractante-eng"],
    description: kort(r["tenderDescription-descriptionAppelOffres-eng"] || r["unspscDescription-eng"]),
    deadline: (r["tenderClosingDate-appelOffresDateCloture"] || "").slice(0, 10) || null, value: null, currency: "CAD",
    published: r["publicationDate-datePublication"], reference: r["referenceNumber-numeroReference"] || null,
    url: r["noticeURL-URLavis-eng"] || "https://canadabuys.canada.ca/en/tender-opportunities",
  })).filter(t => traff(q, t.title, t.description, t.buyer));
}

function parseCsv(text) {
  const rader = []; let rad = [], falt = "", iCitat = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (iCitat) {
      if (c === '"') { if (text[i + 1] === '"') { falt += '"'; i++; } else iCitat = false; } else falt += c;
    } else if (c === '"') iCitat = true;
    else if (c === ",") { rad.push(falt); falt = ""; }
    else if (c === "\n") { rad.push(falt.replace(/\r$/, "")); rader.push(rad); rad = []; falt = ""; }
    else falt += c;
  }
  if (falt || rad.length) { rad.push(falt); rader.push(rad); }
  const [h, ...resten] = rader;
  return resten.filter(r => r.length > 1).map(r => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ""])));
}

async function wbTenders({ q, country, days }) {
  const p = new URLSearchParams({ format: "json", rows: "100", srt: "noticedate", order: "desc" });
  if (q) p.set("qterm", q);
  if (country && String(country).length === 2) {
    let namn; try { namn = regionNamn.of(String(country).toUpperCase()); } catch { namn = null; }
    if (!namn) throw fel(`Unknown country code "${country}"`);
    p.set("project_ctry_name_exact", namn);
  } else if (country) p.set("project_ctry_name_exact", country);
  const d = await cachad(`wb:${p}`, 1800, () => hamta(`https://search.worldbank.org/api/v2/procnotices?${p}`));
  const grans = iso(days).slice(0, 10);
  return (d.procnotices || []).map(n => {
    const pub = n.noticedate ? new Date(n.noticedate + " UTC").toISOString().slice(0, 10) : null;
    return { source: "World Bank", country: n.project_ctry_name, title: n.bid_description, buyer: n.contact_organization,
      description: kort(`${n.notice_type}. ${n.project_name}. ${n.procurement_method_name || ""}`),
      deadline: n.submission_deadline_date?.slice(0, 10) || null, value: null, currency: null, published: pub,
      url: `https://projects.worldbank.org/en/projects-operations/procurement-detail/${n.id}` };
  }).filter(t => !t.published || t.published >= grans);
}

export async function tenders(q) {
  const days = Math.min(90, Math.max(1, Number(q.days ?? q.dagar) || 7));
  const kallor = vilkaKallor(q.country, q.sources, ["eu", "uk", "ca", "wb"]);
  const sok = q.q ?? q.search;
  const fn = { eu: euTenders, uk: ukTenders, ca: caTenders, wb: wbTenders };
  const res = await Promise.allSettled(kallor.map(k => fn[k]({ q: sok, country: q.country, days, open: q.open })));
  const status = {}, alla = [];
  res.forEach((r, i) => {
    if (r.status === "fulfilled") { status[kallor[i]] = { ok: true, results: r.value.length }; alla.push(...r.value); }
    else status[kallor[i]] = { ok: false, error: r.reason?.message?.slice(0, 120) };
  });
  if (!alla.length && Object.values(status).every(s => !s.ok)) throw fel("All sources failed, try again later", 503);
  alla.sort((a, b) => String(b.published).localeCompare(String(a.published)));
  return { days, query: sok || null, sources: status, total: alla.length, tenders: alla.slice(0, 200),
    note: "EU, UK and Canada: national/regional public tenders. World Bank: projects financed by the World Bank in 100+ countries." };
}

// ---------------- AWARDS ----------------
async function euAwards({ q, country, days }) {
  const r = await eu.awards({ q, country: EU_ISO2.has(String(country || "").toUpperCase()) ? country : undefined, days });
  return r.awards.map(a => ({ source: "EU/TED", country: a.country, title: a.title, buyer: a.buyer, winners: a.winners,
    value: a.contractValue, currency: a.currency, date: a.decided || a.published, bids: a.numberOfBids, url: a.url }));
}
async function ukAwards({ q, days }) {
  const rel = await ftsReleases(Math.min(days, 30), "award");
  return rel.filter(r => (r.tag || []).includes("award")).flatMap(r => (r.awards || []).map(a => ({
    source: "UK/Find a Tender", country: "GB", title: a.title || r.tender?.title || null, buyer: r.buyer?.name,
    winners: (a.suppliers || []).map(s => skyddaNamn(s.name, true)).filter(Boolean), value: a.value?.amount ?? r.contracts?.[0]?.value?.amount ?? null,
    currency: a.value?.currency || r.contracts?.[0]?.value?.currency || "GBP", date: (a.date || r.date || "").slice(0, 10), bids: null,
    url: `https://www.find-tender.service.gov.uk/Notice/${r.id?.split("-").slice(0, 2).join("-")}`,
  }))).filter(a => a.winners.length && traff(q, a.title, a.buyer, a.winners.join(" ")));
}
async function usAwards({ q, days }) {
  const slut = new Date().toISOString().slice(0, 10);
  const body = {
    filters: { award_type_codes: ["A", "B", "C", "D"], time_period: [{ start_date: iso(days).slice(0, 10), end_date: slut, date_type: "date_signed" }],
      ...(q ? { keywords: [q] } : {}) },
    fields: ["Award ID", "Recipient Name", "Award Amount", "Awarding Agency", "Description", "Start Date", "Place of Performance State Code", "NAICS", "generated_internal_id"],
    sort: "Award Amount", order: "desc", limit: 100,
  };
  const d = await cachad(`us:${JSON.stringify(body)}`, 3600, () => hamta("https://api.usaspending.gov/api/v2/search/spending_by_award/", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
  return (d.results || []).map(r => ({
    source: "USA/USAspending", country: "US", title: kort(r.Description, 160) || r.NAICS?.description || r["Award ID"],
    buyer: r["Awarding Agency"], winners: [skyddaNamn(r["Recipient Name"], false)].filter(Boolean), value: r["Award Amount"], currency: "USD",
    date: r["Start Date"], bids: null, state: r["Place of Performance State Code"], industry: r.NAICS?.description || null,
    url: `https://www.usaspending.gov/award/${r.generated_internal_id}`,
  }));
}
async function auAwards({ q, days }) {
  const d0 = iso(Math.min(days, 14)).slice(0, 19) + "Z";
  const d1 = new Date().toISOString().slice(0, 19) + "Z";
  const rel = await cachad(`au:${d0.slice(0, 13)}`, 3600, async () => {
    let url = `https://api.tenders.gov.au/ocds/findByDates/contractPublished/${d0}/${d1}`;
    const ut = [];
    for (let i = 0; i < 6 && url; i++) { const d = await hamta(url); ut.push(...(d.releases || [])); url = d.links?.next; }
    return ut;
  });
  return rel.map(r => {
    const c = (r.contracts || [])[0] || {}, a = (r.awards || [])[0] || {};
    const kopare = (r.parties || []).find(p => (p.roles || []).includes("procuringEntity"))?.name;
    return { source: "Australia/AusTender", country: "AU", title: kort(c.description || r.tender?.description || c.title, 200), buyer: kopare || null,
      winners: (a.suppliers || []).map(s => skyddaNamn(s.name, true)).filter(Boolean), value: Number(c.value?.amount) || null, currency: c.value?.currency || "AUD",
      date: (c.dateSigned || r.date || "").slice(0, 10), bids: null, url: `https://www.tenders.gov.au/Cn/Show/${r.ocid?.split("-").pop() || ""}` };
  }).filter(a => traff(q, a.title, a.buyer, a.winners.join(" ")));
}

export async function awards(q) {
  const days = Math.min(90, Math.max(1, Number(q.days ?? q.dagar) || 14));
  const kallor = vilkaKallor(q.country, q.sources, ["eu", "uk", "us", "au"]);
  const sok = q.q ?? q.search;
  const min = Number(q.minValue) || 0;
  const fn = { eu: euAwards, uk: ukAwards, us: usAwards, au: auAwards };
  const res = await Promise.allSettled(kallor.map(k => fn[k]({ q: sok, country: q.country, days })));
  const status = {}, alla = [];
  res.forEach((r, i) => {
    if (r.status === "fulfilled") { const v = r.value.filter(a => !min || (a.value || 0) >= min); status[kallor[i]] = { ok: true, results: v.length }; alla.push(...v); }
    else status[kallor[i]] = { ok: false, error: r.reason?.message?.slice(0, 120) };
  });
  if (!alla.length && Object.values(status).every(s => !s.ok)) throw fel("All sources failed, try again later", 503);
  const vinnare = {};
  for (const a of alla) for (const w of a.winners) if (!w.startsWith("Individual supplier")) (vinnare[w] ||= { company: w, wins: 0 }).wins++;
  alla.sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return { days, query: sok || null, sources: status, total: alla.length,
    topWinners: Object.values(vinnare).sort((a, b) => b.wins - a.wins).slice(0, 15), awards: alla.slice(0, 200),
    note: "Values in original currency as published. US: largest contracts signed in period (USAspending). AU: contracts published (max 14 days)." };
}

// ---------------- FX & WEATHER ----------------
export async function fx({ base = "EUR", symbols, date }) {
  const b = String(base).toUpperCase();
  if (!/^[A-Z]{3}$/.test(b)) throw fel("base must be a 3-letter currency code, e.g. USD");
  const dag = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "latest";
  const p = new URLSearchParams({ base: b });
  if (symbols) p.set("symbols", String(symbols).toUpperCase());
  const d = await cachad(`fx:${dag}:${p}`, 3600, () => hamta(`https://api.frankfurter.dev/v1/${dag}?${p}`));
  return { base: d.base, date: d.date, rates: d.rates, source: "European Central Bank (via Frankfurter)" };
}

export async function weather({ lat, lon, days = 7 }) {
  const la = Number(lat), lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) throw fel("Provide lat and lon (decimal degrees)");
  const n = Math.min(16, Math.max(1, Number(days) || 7));
  const p = new URLSearchParams({ latitude: la.toFixed(3), longitude: lo.toFixed(3), forecast_days: String(n), timezone: "auto",
    daily: "temperature_2m_max,temperature_2m_min,precipitation_sum,wind_gusts_10m_max,weather_code" });
  const d = await cachad(`om:${p}`, 1800, () => hamta(`https://api.open-meteo.com/v1/forecast?${p}`));
  const dl = d.daily || {};
  return { lat: la, lon: lo, timezone: d.timezone, units: { temp: "°C", precipitation: "mm", gusts: "km/h" },
    days: (dl.time || []).map((t, i) => {
      const varn = [];
      if (dl.temperature_2m_min[i] < 0) varn.push("frost");
      if (dl.wind_gusts_10m_max[i] >= 54) varn.push("strong gusts (≥15 m/s)");
      if (dl.precipitation_sum[i] >= 5) varn.push("heavy precipitation");
      return { date: t, min: dl.temperature_2m_min[i], max: dl.temperature_2m_max[i], precipitation: dl.precipitation_sum[i],
        maxGusts: dl.wind_gusts_10m_max[i], weatherCode: dl.weather_code[i], outdoorWorkWarnings: varn };
    }), source: "Open-Meteo" };
}
