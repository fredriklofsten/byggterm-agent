// x402 service finder: "which paid API should my agent use for X?"
// Ranks services from the x402 Bazaar by keyword relevance AND real 30-day usage (unique payers),
// price and recency, and flags patterns that look like self-generated bot traffic.

const KATALOG = "https://api.cdp.coinbase.com/platform/v2/x402/discovery/resources";
const fel = (m, kod = 400) => Object.assign(new Error(m), { kod });

let cache = null;
async function katalog() {
  if (cache && Date.now() - cache.tid < 6 * 3600_000) return cache.data;
  const alla = [];
  for (let off = 0; off < 20000; off += 500) {
    const r = await fetch(`${KATALOG}?limit=500&offset=${off}`, { signal: AbortSignal.timeout(60_000) });
    if (!r.ok) break;
    const d = await r.json();
    alla.push(...(d.items || []).map(forenkla));
    if ((d.items || []).length < 500) break;
  }
  if (!alla.length) throw fel("Marketplace catalog unavailable", 503);
  cache = { tid: Date.now(), data: alla };
  return alla;
}

function pris(t) {
  const p = [];
  for (const a of t.accepts || []) {
    const v = a.amount ?? a.maxAmountRequired;
    if (v == null) continue;
    const s = String(v);
    const x = s.includes(".") ? Number(s) : Number(s) / 1e6; // atomära enheter (6 decimaler) eller dollar
    if (x > 0 && x < 10000) p.push({ usd: x, network: a.network });
  }
  return p.sort((a, b) => a.usd - b.usd)[0] || null;
}

function forenkla(t) {
  const q = t.quality || {};
  const p = pris(t);
  const beskr = t.description || t.extensions?.bazaar?.info?.description || "";
  const calls = q.l30DaysTotalCalls || 0, payers = q.l30DaysUniquePayers || 0;
  return {
    url: t.resource, description: beskr.slice(0, 300), priceUsd: p?.usd ?? null, network: p?.network ?? null,
    calls30d: calls, payers30d: payers, lastCalled: q.lastCalledAt || null,
    method: t.extensions?.bazaar?.info?.input?.method || null,
    // Många anrop från få betalare = troligen egen bottrafik, inte riktiga kunder
    suspectedBotTraffic: payers > 0 && payers < 100 && calls / payers > 1000,
    _text: `${beskr} ${t.resource}`.toLowerCase(),
  };
}

export async function find(q) {
  const behov = String(q.need ?? q.q ?? "").trim().toLowerCase();
  if (behov.length < 2) throw fel("Provide need, e.g. need=weather or need=company data sweden");
  const maxPris = q.maxPrice != null && q.maxPrice !== "" ? Number(q.maxPrice) : null;
  const ord = behov.split(/\s+/).filter(w => w.length > 1);
  const alla = await katalog();
  const nu = Date.now();
  const traffar = alla.map(t => {
    const trafford = ord.filter(w => t._text.includes(w)).length;
    if (!trafford) return null;
    if (maxPris != null && (t.priceUsd == null || t.priceUsd > maxPris)) return null;
    const relevans = trafford / ord.length;
    const anvandning = Math.log10(1 + (t.suspectedBotTraffic ? Math.min(t.payers30d, 5) : t.payers30d));
    const farsk = t.lastCalled ? Math.max(0, 1 - (nu - Date.parse(t.lastCalled)) / (14 * 864e5)) : 0;
    return { ...t, score: +(relevans * 3 + anvandning + farsk * 0.5).toFixed(3) };
  }).filter(Boolean);
  const sort = String(q.sort || "score");
  const nyckel = { score: (a, b) => b.score - a.score, payers: (a, b) => b.payers30d - a.payers30d,
    price: (a, b) => (a.priceUsd ?? 1e9) - (b.priceUsd ?? 1e9) }[sort] || ((a, b) => b.score - a.score);
  traffar.sort(nyckel);
  return {
    need: behov, matches: traffar.length, catalogSize: alla.length,
    results: traffar.slice(0, Math.min(50, Number(q.limit) || 20)).map(({ _text, ...t }) => t),
    note: "Ranked by keyword relevance + real 30-day unique payers + recency (Coinbase x402 Bazaar). suspectedBotTraffic = many calls from few payers.",
  };
}

export async function marketStats() {
  const alla = await katalog();
  const aktiva = alla.filter(t => t.payers30d > 0 && !t.suspectedBotTraffic);
  return {
    services: alla.length,
    activeWithRealPayers: aktiva.length,
    estimatedRevenue30dUsd: Math.round(aktiva.reduce((s, t) => s + (t.priceUsd || 0) * t.calls30d, 0)),
    topByPayers: aktiva.sort((a, b) => b.payers30d - a.payers30d).slice(0, 10).map(({ _text, ...t }) => ({ description: t.description.slice(0, 100), payers30d: t.payers30d, priceUsd: t.priceUsd })),
  };
}
