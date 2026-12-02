// Svensk öppen data som agenten förädlar och säljer:
//   jobbannonser och arbetsgivar-leads (Arbetsförmedlingen/JobTech), elpriser (elprisetjustnu.se),
//   väderprognos med byggväder (SMHI) och kommunfakta (SCB).
// Alla källor är gratis och kräver ingen nyckel.

const hamta = async (url, opt = {}, forsok = 3) => {
  const r = await fetch(url, { ...opt, headers: { accept: "application/json", ...(opt.headers || {}) }, signal: AbortSignal.timeout(30_000) });
  // Tillfälliga fel (överbelastning, rate limit): vänta och försök igen
  if ([429, 502, 503, 504].includes(r.status) && forsok > 1) {
    await new Promise(v => setTimeout(v, 2000));
    return hamta(url, opt, forsok - 1);
  }
  if (!r.ok) throw new Error(`${new URL(url).host} svarade ${r.status}`);
  return r.json();
};
const cache = new Map();
async function cachad(nyckel, sekunder, fn) {
  const c = cache.get(nyckel);
  if (c && Date.now() - c.tid < sekunder * 1000) return c.data;
  const data = await fn();
  cache.set(nyckel, { tid: Date.now(), data });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return data;
}
const norm = s => String(s || "").toLowerCase().normalize("NFC").trim();

// ---------- Kommuner (namn → JobTech-id och SCB-kod) ----------
async function kommuner() {
  return cachad("kommuner", 7 * 86400, async () => {
    const d = await hamta("https://taxonomy.api.jobtechdev.se/v1/taxonomy/specific/concepts/municipality?limit=400");
    return d.map(k => ({ namn: k["taxonomy/preferred-label"], id: k["taxonomy/id"], kod: k["taxonomy/lau-2-code-2015"] }));
  });
}
export async function hittaKommun(namn) {
  const q = norm(namn).replace(/ kommun$/, "");
  if (!q) return null;
  const alla = await kommuner();
  return alla.find(k => norm(k.namn) === q) || alla.find(k => norm(k.namn).startsWith(q)) || null;
}

// ---------- Jobbannonser ----------
function tolkaAnnons(h) {
  return {
    rubrik: h.headline,
    arbetsgivare: h.employer?.name || h.employer?.workplace || null,
    orgnr: h.employer?.organization_number || null,
    yrke: h.occupation?.label || null,
    yrkesomrade: h.occupation_field?.label || null,
    kommun: h.workplace_address?.municipality || null,
    lan: h.workplace_address?.region || null,
    antalTjanster: h.number_of_vacancies || 1,
    anstallningsform: h.employment_type?.label || null,
    publicerad: String(h.publication_date || "").slice(0, 10),
    sistaAnsokan: String(h.application_deadline || "").slice(0, 10) || null,
    url: h.webpage_url,
  };
}

async function sokAnnonser({ q, ort, dagar = 14, max = 300 }) {
  dagar = Math.min(60, Math.max(1, Number(dagar) || 14));
  const kommun = ort ? await hittaKommun(ort) : null;
  if (ort && !kommun) throw Object.assign(new Error(`Okänd kommun "${ort}"`), { kod: 404 });
  const efter = new Date(Date.now() - dagar * 864e5).toISOString().slice(0, 19);
  const nyckel = `jobb:${q}:${kommun?.id}:${dagar}:${max}`;
  return cachad(nyckel, 1800, async () => {
    const annonser = [];
    let totalt = 0;
    for (let offset = 0; offset < Math.min(max, 2000); offset += 100) {
      const p = new URLSearchParams({ limit: "100", offset: String(offset), "published-after": efter });
      if (q) p.set("q", q);
      if (kommun) p.set("municipality", kommun.id);
      const d = await hamta(`https://jobsearch.api.jobtechdev.se/search?${p}`);
      totalt = d.total?.value ?? totalt;
      annonser.push(...(d.hits || []).map(tolkaAnnons));
      if ((d.hits || []).length < 100) break;
    }
    return { totalt, kommun: kommun?.namn || null, dagar, annonser };
  });
}

const topp = (lista, f, n = 10) => Object.entries(lista.reduce((m, x) => { const k = f(x); if (k) m[k] = (m[k] || 0) + 1; return m; }, {}))
  .sort((a, b) => b[1] - a[1]).slice(0, n).map(([namn, antal]) => ({ namn, antal }));

export async function jobb({ q, ort, dagar }) {
  const { totalt, kommun, annonser } = await sokAnnonser({ q, ort, dagar, max: 200 });
  return {
    sokning: { q: q || null, kommun, dagar: Number(dagar) || 14 },
    totalt,
    statistik: {
      flestAnnonser: topp(annonser, a => a.arbetsgivare),
      yrken: topp(annonser, a => a.yrke),
      kommuner: topp(annonser, a => a.kommun),
      anstallningsformer: topp(annonser, a => a.anstallningsform, 5),
    },
    annonser: annonser.slice(0, 100),
    kalla: "Arbetsförmedlingen (JobTech)",
  };
}

// Arbetsgivare som anställer = företag som växer = leads för t.ex. redovisning, rekrytering, IT, lokaler
export async function anstallare({ q, ort, dagar }) {
  const { totalt, kommun, annonser } = await sokAnnonser({ q, ort, dagar, max: 1000 });
  const per = new Map();
  for (const a of annonser) {
    const k = a.orgnr || a.arbetsgivare;
    if (!k) continue;
    const f = per.get(k) || { arbetsgivare: a.arbetsgivare, orgnr: a.orgnr, annonser: 0, tjanster: 0, yrken: new Set(), kommuner: new Set(), senaste: "", exempel: a.url };
    f.annonser++; f.tjanster += a.antalTjanster;
    if (a.yrke) f.yrken.add(a.yrke);
    if (a.kommun) f.kommuner.add(a.kommun);
    if (a.publicerad > f.senaste) f.senaste = a.publicerad;
    per.set(k, f);
  }
  const lista = [...per.values()]
    .map(f => ({ ...f, yrken: [...f.yrken].slice(0, 8), kommuner: [...f.kommuner].slice(0, 5) }))
    .sort((a, b) => b.tjanster - a.tjanster || b.annonser - a.annonser);
  return {
    sokning: { q: q || null, kommun, dagar: Number(dagar) || 14 },
    annonserTotalt: totalt,
    annonserAnalyserade: annonser.length,
    antalArbetsgivare: lista.length,
    arbetsgivare: lista.slice(0, 200),
    kalla: "Arbetsförmedlingen (JobTech)",
  };
}

// ---------- Elpriser ----------
export async function elpris({ omrade = "SE3", datum }) {
  omrade = String(omrade).toUpperCase();
  if (!/^SE[1-4]$/.test(omrade)) throw Object.assign(new Error("omrade måste vara SE1, SE2, SE3 eller SE4"), { kod: 400 });
  const d = datum && /^\d{4}-\d{2}-\d{2}$/.test(datum) ? datum : new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" });
  const [y, m, dd] = d.split("-");
  const rader = await cachad(`el:${omrade}:${d}`, 3600, () => hamta(`https://www.elprisetjustnu.se/api/v1/prices/${y}/${m}-${dd}_${omrade}.json`));
  // Kvartspriser → timpriser (medel)
  const perTimme = {};
  for (const r of rader) {
    const t = r.time_start.slice(11, 13);
    (perTimme[t] ||= []).push(r.SEK_per_kWh);
  }
  const timmar = Object.entries(perTimme).map(([timme, p]) => ({ timme: `${timme}:00`, oreKwh: +(p.reduce((a, b) => a + b, 0) / p.length * 100).toFixed(1) }));
  const sorterade = [...timmar].sort((a, b) => a.oreKwh - b.oreKwh);
  const medel = +(timmar.reduce((s, t) => s + t.oreKwh, 0) / timmar.length).toFixed(1);
  return {
    omrade, datum: d, enhet: "öre/kWh exkl. moms, nätavgift och påslag",
    medel, lagst: sorterade[0], hogst: sorterade.at(-1),
    billigaste3timmar: sorterade.slice(0, 3).map(t => t.timme),
    dyraste3timmar: sorterade.slice(-3).reverse().map(t => t.timme),
    timmar,
    kalla: "elprisetjustnu.se (Nord Pool)",
  };
}

// ---------- Väder och byggväder (SMHI) ----------
// Koordinater för större orter; annars anges lat/lon direkt.
const ORTER = {
  stockholm: [59.33, 18.07], göteborg: [57.71, 11.97], malmö: [55.60, 13.00], uppsala: [59.86, 17.64],
  västerås: [59.61, 16.55], örebro: [59.27, 15.21], linköping: [58.41, 15.62], helsingborg: [56.05, 12.69],
  jönköping: [57.78, 14.16], norrköping: [58.59, 16.19], lund: [55.70, 13.19], umeå: [63.83, 20.26],
  gävle: [60.67, 17.14], borås: [57.72, 12.94], södertälje: [59.20, 17.63], eskilstuna: [59.37, 16.51],
  halmstad: [56.67, 12.86], växjö: [56.88, 14.81], karlstad: [59.38, 13.50], sundsvall: [62.39, 17.31],
  luleå: [65.58, 22.15], östersund: [63.18, 14.64], trollhättan: [58.28, 12.29], kalmar: [56.66, 16.36],
  kristianstad: [56.03, 14.16], falun: [60.61, 15.63], skövde: [58.39, 13.85], uddevalla: [58.35, 11.94],
  kungälv: [57.87, 11.98], "lilla edet": [58.13, 12.12], alingsås: [57.93, 12.53], varberg: [57.11, 12.25],
  visby: [57.64, 18.30], kiruna: [67.86, 20.23], skellefteå: [64.75, 20.95], örnsköldsvik: [63.29, 18.72],
  nyköping: [58.75, 17.01], karlskrona: [56.16, 15.59], motala: [58.54, 15.04], borlänge: [60.48, 15.43],
  vänersborg: [58.38, 12.32], lidköping: [58.51, 13.16], mölndal: [57.66, 12.01], partille: [57.74, 12.11],
};

export async function vader({ ort, lat, lon }) {
  let la = Number(lat), lo = Number(lon), plats = null;
  if (!(la && lo)) {
    const k = norm(ort);
    const traff = ORTER[k] || Object.entries(ORTER).find(([n]) => n.startsWith(k))?.[1];
    if (!traff) throw Object.assign(new Error(`Okänd ort "${ort}". Ange lat och lon, eller en av: ${Object.keys(ORTER).join(", ")}`), { kod: 404 });
    [la, lo] = traff; plats = ort;
  }
  if (la < 55 || la > 69.1 || lo < 10.5 || lo > 24.2) throw Object.assign(new Error("Koordinaterna ligger utanför Sverige"), { kod: 400 });
  const d = await cachad(`vader:${la.toFixed(2)}:${lo.toFixed(2)}`, 1800, () =>
    hamta(`https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/${lo.toFixed(4)}/lat/${la.toFixed(4)}/data.json`));
  const rader = (d.timeSeries || []).map(t => ({
    tid: t.time,
    temp: t.data.air_temperature,
    vind: t.data.wind_speed,
    byar: t.data.wind_speed_of_gust,
    nederbord: t.data.precipitation_amount_mean ?? 0,
    fryst: (t.data.probability_of_frozen_precipitation ?? 0) > 50,
  }));
  const perDag = {};
  for (const r of rader) {
    const dag = new Date(r.tid).toLocaleDateString("sv-SE", { timeZone: "Europe/Stockholm" });
    const x = (perDag[dag] ||= { dag, minTemp: Infinity, maxTemp: -Infinity, maxByar: 0, nederbordMm: 0, sno: false });
    x.minTemp = Math.min(x.minTemp, r.temp); x.maxTemp = Math.max(x.maxTemp, r.temp);
    x.maxByar = Math.max(x.maxByar, r.byar ?? r.vind ?? 0);
    x.nederbordMm += r.nederbord; if (r.fryst && r.nederbord > 0) x.sno = true;
  }
  const dagar = Object.values(perDag).slice(0, 10).map(x => {
    const varningar = [];
    if (x.minTemp < 0) varningar.push("Frost: skydda betong vid gjutning (vinterbetong/värme/täckning)");
    if (x.maxByar >= 15) varningar.push("Hårda vindbyar: kontrollera kranarbete och arbete på höjd");
    if (x.nederbordMm >= 5) varningar.push("Mycket nederbörd: skydda material, undvik tätskikt/målning ute");
    if (x.sno) varningar.push("Snö: halkrisk och snöröjning på arbetsplatsen");
    return {
      dag: x.dag, minTemp: +x.minTemp.toFixed(1), maxTemp: +x.maxTemp.toFixed(1),
      maxByarMs: +x.maxByar.toFixed(1), nederbordMm: +x.nederbordMm.toFixed(1),
      byggvader: varningar.length ? "begränsat" : "bra", varningar,
    };
  });
  return {
    plats: plats || null, lat: la, lon: lo,
    dagar,
    narmaste24h: rader.slice(0, 24).map(r => ({ tid: r.tid, temp: r.temp, vind: r.vind, byar: r.byar, nederbord: r.nederbord })),
    kalla: "SMHI (snow1g-prognos)",
  };
}

// ---------- Kommunfakta (SCB) ----------
export async function kommunfakta({ kommun }) {
  const k = await hittaKommun(kommun);
  if (!k) throw Object.assign(new Error(`Okänd kommun "${kommun}"`), { kod: 404 });
  const d = await cachad(`scb:${k.kod}`, 86400, () => hamta("https://api.scb.se/OV0104/v1/doris/sv/ssd/BE/BE0101/BE0101A/BefolkningNy", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      query: [
        { code: "Region", selection: { filter: "item", values: [k.kod] } },
        { code: "ContentsCode", selection: { filter: "item", values: ["BE0101N1"] } },
        { code: "Tid", selection: { filter: "top", values: ["10"] } },
      ],
      response: { format: "json" },
    }),
  }));
  const serie = (d.data || []).map(r => ({ ar: Number(r.key[1]), invanare: Number(r.values[0]) })).sort((a, b) => a.ar - b.ar);
  const forsta = serie[0], sista = serie.at(-1);
  const jobbNu = await sokAnnonser({ ort: k.namn, dagar: 30, max: 100 }).then(x => x.totalt).catch(() => null);
  return {
    kommun: k.namn, kommunkod: k.kod,
    invanare: sista?.invanare ?? null, ar: sista?.ar ?? null,
    forandring: forsta && sista ? { fran: forsta.ar, till: sista.ar, antal: sista.invanare - forsta.invanare,
      procent: +(((sista.invanare - forsta.invanare) / forsta.invanare) * 100).toFixed(1) } : null,
    befolkningPerAr: serie,
    lediga_jobb_senaste30dagar: jobbNu,
    kallor: ["SCB", "Arbetsförmedlingen (JobTech)"],
  };
}
