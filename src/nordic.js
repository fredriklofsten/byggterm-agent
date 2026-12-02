// Nordic company events (Sweden, Norway, Finland): new companies and insolvencies.
// Reads two weekly-built data files from the "data" branch:
//   foretagshandelser.json.gz (SE, Bolagsverket + SCB) and nordiska.json.gz (NO + FI).
// Sole proprietors excluded; Swedish companies with marketing opt-out (reklamspärr) excluded.

import { gunzipSync } from "node:zlib";
import { branschFor } from "./foretagshandelser.js";

const BAS = process.env.DATA_BAS_URL || "https://raw.githubusercontent.com/fredriklofsten/byggterm-agent/data";
const fel = (m, kod = 400) => Object.assign(new Error(m), { kod });

const SV_TILL_EN = {
  "Jordbruk, skog & fiske": "Agriculture, forestry & fishing", "Utvinning av mineral": "Mining", "Tillverkning": "Manufacturing",
  "Energi": "Energy", "Vatten, avlopp & avfall": "Water & waste", "Bygg": "Construction", "Handel": "Trade",
  "Transport": "Transport", "Hotell & restaurang": "Hotels & restaurants", "IT, media & kommunikation": "IT, media & telecom",
  "Finans & försäkring": "Finance & insurance", "Fastigheter": "Real estate", "Juridik, ekonomi, konsult & teknik": "Professional services",
  "Uthyrning & stödtjänster": "Admin & support services", "Offentlig förvaltning": "Public administration", "Utbildning": "Education",
  "Vård & omsorg": "Health & social care", "Kultur, nöje & fritid": "Arts & recreation", "Andra tjänster": "Other services",
};
const HANDELSE_SV = { konkurs: "bankruptcy", likvidation: "liquidation", "företagsrekonstruktion": "restructuring" };

async function hamtaGz(namn) {
  const r = await fetch(`${BAS}/${namn}`, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw fel(`Data file ${namn} unavailable (${r.status})`, 503);
  return JSON.parse(gunzipSync(Buffer.from(await r.arrayBuffer())).toString("utf8"));
}

let cache = null;
async function data() {
  if (cache && Date.now() - cache.tid < 6 * 3600_000) return cache.d;
  const [se, nf] = await Promise.all([hamtaGz("foretagshandelser.json.gz"), hamtaGz("nordiska.json.gz").catch(() => null)]);
  const sv = se.poster.filter(p => !p.reklamsparr).map(p => ({
    country: "SE", id: p.orgnr, name: p.namn, form: p.form, registered: p.registrerad,
    // SNI saknas ofta för nya svenska bolag: då används gissningen från verksamhetsbeskrivningen
    industryCode: p.sni || null, industry: SV_TILL_EN[branschFor(p).bransch] || null, industryText: null,
    town: p.postort || null, municipality: null, activity: p.verksamhet || null,
    new: p.ny && !p.lagerbolag, event: HANDELSE_SV[p.forfarande] || null, eventDate: p.forfarandeDatum || null,
  }));
  const poster = [...sv, ...(nf?.records || []).filter(p => !/KONKURSBO|DØDSBO/i.test(p.name || ""))];
  const d = { updated: { SE: se.skapad, NO: nf?.created || null, FI: nf?.created || null }, poster };
  cache = { tid: Date.now(), d };
  return d;
}

const norm = s => String(s || "").toLowerCase().trim();
const ALIAS = { bygg: "construction", building: "construction", restaurant: "hotels", restaurang: "hotels", it: "it, media", tech: "it, media",
  handel: "trade", retail: "trade", transport: "transport", vård: "health", health: "health", fastighet: "real estate",
  konsult: "professional", consulting: "professional", finance: "finance", finans: "finance", education: "education" };

function landLista(country) {
  if (!country) return ["SE", "NO", "FI"];
  const l = String(country).toUpperCase().split(/[,\s]+/).filter(Boolean).map(x => ({ SWEDEN: "SE", NORWAY: "NO", FINLAND: "FI", SVERIGE: "SE", NORGE: "NO", FINLAND_: "FI" }[x] || x));
  const ok = l.filter(x => ["SE", "NO", "FI"].includes(x));
  if (!ok.length) throw fel('country must be SE, NO and/or FI (e.g. "NO,FI")');
  return ok;
}

function filtrera(poster, q, datumfalt) {
  const dagar = Math.min(90, Math.max(1, Number(q.days ?? q.dagar) || 30));
  const grans = new Date(Date.now() - dagar * 864e5).toISOString().slice(0, 10);
  const lander = landLista(q.country ?? q.land);
  const ind = q.industry ?? q.bransch ? norm(ALIAS[norm(q.industry ?? q.bransch)] || q.industry || q.bransch) : null;
  const town = norm(q.town ?? q.ort);
  const sok = norm(q.q ?? q.sok);
  const kod = q.nace ? String(q.nace).replace(/\D/g, "") : null;
  return { dagar, lander, urval: poster.filter(p => {
    if (!lander.includes(p.country)) return false;
    if ((p[datumfalt] || "") < grans) return false;
    if (ind && !norm(p.industry).includes(ind) && !norm(p.industryText).includes(ind)) return false;
    if (kod && !String(p.industryCode || "").replace(/\D/g, "").startsWith(kod)) return false;
    if (town && !norm(p.town).startsWith(town) && !norm(p.municipality).startsWith(town)) return false;
    if (sok && !norm(`${p.name} ${p.activity} ${p.industryText}`).includes(sok)) return false;
    return true;
  }) };
}

const per = (lista, f, n = 12) => Object.entries(lista.reduce((m, x) => { const k = f(x) || "Unknown"; m[k] = (m[k] || 0) + 1; return m; }, {}))
  .sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
const ut = p => ({ country: p.country, id: p.id, name: p.name, form: p.form, registered: p.registered, industry: p.industry,
  industryText: p.industryText, industryCode: p.industryCode, town: p.town, municipality: p.municipality, activity: p.activity,
  ...(p.event ? { event: p.event, eventDate: p.eventDate } : {}) });

export async function newCompanies(q) {
  const d = await data();
  const { dagar, lander, urval } = filtrera(d.poster.filter(p => p.new), q, "registered");
  urval.sort((a, b) => b.registered.localeCompare(a.registered));
  return { days: dagar, countries: lander, total: urval.length, byCountry: per(urval, p => p.country), byIndustry: per(urval, p => p.industry),
    byTown: per(urval, p => p.town), companies: urval.slice(0, 300).map(ut), updated: d.updated,
    note: "Limited companies, partnerships and associations. Sole proprietors and Swedish companies with marketing opt-out excluded." };
}

export async function insolvencies(q) {
  const typ = q.type ? norm(q.type) : null;
  if (typ && !["bankruptcy", "liquidation", "restructuring"].includes(typ)) throw fel("type must be bankruptcy, liquidation or restructuring");
  const d = await data();
  const { dagar, lander, urval } = filtrera(d.poster.filter(p => p.event && (!typ || p.event === typ)), q, "eventDate");
  urval.sort((a, b) => b.eventDate.localeCompare(a.eventDate));
  return { days: dagar, countries: lander, total: urval.length, byCountry: per(urval, p => p.country), byType: per(urval, p => p.event),
    byIndustry: per(urval, p => p.industry), companies: urval.slice(0, 300).map(ut), updated: d.updated };
}

export async function overview() {
  const d = await data();
  const grans = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const res = {};
  for (const l of ["SE", "NO", "FI"]) {
    const p = d.poster.filter(x => x.country === l);
    res[l] = {
      newCompanies: p.filter(x => x.new && x.registered >= grans).length,
      bankruptcies: p.filter(x => x.event === "bankruptcy" && x.eventDate >= grans).length,
      liquidations: p.filter(x => x.event === "liquidation" && x.eventDate >= grans).length,
      restructurings: p.filter(x => x.event === "restructuring" && x.eventDate >= grans).length,
    };
  }
  return { days: 30, byCountry: res, updated: d.updated,
    buy: { "GET /api/nordic/new-companies?country=NO,FI&industry=construction&days=30": "new companies with ID, industry, town",
           "GET /api/nordic/insolvencies?type=bankruptcy&country=SE,NO,FI&days=30": "bankruptcies, liquidations, restructurings" } };
}
