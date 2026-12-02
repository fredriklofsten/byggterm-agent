// Trafikverkets öppna API: trafikstörningar och vägarbeten på väg, och tågavgångar med förseningar.
// Kräver en gratis API-nyckel i miljövariabeln TRAFIKVERKET_NYCKEL (läggs in på Render, aldrig i koden).

const URL_API = "https://api.trafikinfo.trafikverket.se/v2/data.json";
const NYCKEL = () => process.env.TRAFIKVERKET_NYCKEL;

// Kombinationer av namespace och schemaversion att prova i ordning.
// TrainAnnouncement kräver namespace rail.trafficinfo sedan 2026-09-02 (version 2.0).
const VERSIONER = {
  Situation: [["road.trafficinfo", "1.6"], ["Road.TrafficInfo", "1.6"], ["road.trafficinfo", "1.5"], [null, "1.6"], [null, "1.5"]],
  TrainAnnouncement: [["rail.trafficinfo", "2.0"], ["rail.trafficinfo", "1.9"], [null, "1.9"]],
  TrainStation: [["rail.infrastructure", "1.5"], ["rail.infrastructure", "1.4"], [null, "1.4"], [null, "1.5"]],
};
const valdVersion = {};

export const LANSNUMMER = {
  stockholm: 1, uppsala: 3, södermanland: 4, östergötland: 5, jönköping: 6, kronoberg: 7, kalmar: 8,
  gotland: 9, blekinge: 10, skåne: 12, halland: 13, "västra götaland": 14, värmland: 17, örebro: 18,
  västmanland: 19, dalarna: 20, gävleborg: 21, västernorrland: 22, jämtland: 23, västerbotten: 24, norrbotten: 25,
};

const xml = s => String(s).replace(/[<>&'"]/g, c => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" }[c]));

export function harNyckel() { return Boolean(NYCKEL()); }

async function fraga(objekttyp, inneh, { limit = 200 } = {}) {
  if (!NYCKEL()) throw Object.assign(new Error("Trafiktjänsten är inte aktiverad ännu"), { kod: 503 });
  const versioner = valdVersion[objekttyp] ? [valdVersion[objekttyp]] : VERSIONER[objekttyp];
  let sistaFel;
  for (const v of versioner) {
    const [ns, version] = v;
    const body = `<REQUEST><LOGIN authenticationkey="${xml(NYCKEL())}"/>` +
      `<QUERY objecttype="${objekttyp}"${ns ? ` namespace="${ns}"` : ""} schemaversion="${version}" limit="${limit}">${inneh}</QUERY></REQUEST>`;
    const r = await fetch(URL_API, { method: "POST", headers: { "Content-Type": "text/xml" }, body, signal: AbortSignal.timeout(30_000) });
    const d = await r.json().catch(() => ({}));
    const res = d?.RESPONSE?.RESULT?.[0] || {};
    if (res.ERROR) {
      sistaFel = res.ERROR.MESSAGE || "okänt fel";
      if (/schema|version|namespace|objecttype/i.test(sistaFel)) continue; // prova nästa kombination
      if (r.status === 401) throw Object.assign(new Error("Trafikverket-nyckeln är ogiltig"), { kod: 503 });
      throw Object.assign(new Error(`Trafikverket: ${sistaFel}`), { kod: 503 });
    }
    valdVersion[objekttyp] = v;
    return res[objekttyp] || [];
  }
  throw Object.assign(new Error(`Trafikverket: ${sistaFel}`), { kod: 503 });
}

// ---------- Väg: störningar, olyckor, vägarbeten ----------
const TYPER = {
  vagarbete: ["Vägarbete", "Roadwork"],
  olycka: ["Olycka", "Accident"],
  hinder: ["Hinder", "Obstacle"],
  avstangning: ["Restriktion", "RoadClosure", "Avstängd"],
};

export async function trafikstorningar({ lan, typ, vag }) {
  const filter = ['<GT name="Deviation.EndTime" value="$now"/>'];
  if (lan) {
    const nr = LANSNUMMER[String(lan).toLowerCase().replace(/s län$| län$/, "").trim()];
    if (!nr) throw Object.assign(new Error(`Okänt län "${lan}". Använd t.ex. Skåne, Stockholm, Västra Götaland`), { kod: 404 });
    filter.push(`<EQ name="Deviation.CountyNo" value="${nr}"/>`);
  }
  if (vag) filter.push(`<EQ name="Deviation.RoadNumberNumeric" value="${xml(String(vag).replace(/\D/g, ""))}"/>`);
  const sit = await fraga("Situation", `<FILTER><AND>${filter.join("")}</AND></FILTER>`, { limit: 500 });
  const t = typ ? TYPER[String(typ).toLowerCase().replace("ä", "a").replace("å", "a")] : null;
  if (typ && !t) throw Object.assign(new Error("typ måste vara vagarbete, olycka, hinder eller avstangning"), { kod: 400 });

  const storningar = [];
  for (const s of sit) {
    for (const d of s.Deviation || []) {
      if (d.Suspended) continue; // pausade händelser är inte aktiva just nu
      const slag = d.MessageType || d.MessageCode || "";
      if (t && !t.some(x => slag.toLowerCase().includes(x.toLowerCase()))) continue;
      storningar.push({
        typ: d.MessageType || null,
        beskrivning: d.Message || d.MessageCode || null,
        plats: d.LocationDescriptor || d.PositionalDescription || null,
        vag: d.RoadNumber || null,
        allvarlighet: d.SeverityText || null,
        start: d.StartTime || null,
        slut: d.EndTime || null,
        trafikpaverkan: d.TrafficRestrictionType || null,
        koordinat: d.Geometry?.WGS84 || null,
      });
    }
  }
  storningar.sort((a, b) => String(b.start).localeCompare(String(a.start)));
  const perTyp = storningar.reduce((m, s) => (m[s.typ || "Övrigt"] = (m[s.typ || "Övrigt"] || 0) + 1, m), {});
  return { antal: storningar.length, perTyp, storningar: storningar.slice(0, 200), kalla: "Trafikverket" };
}

// ---------- Tåg: avgångar och förseningar ----------
let stationer = null;
async function hittaStation(namn) {
  if (!stationer) {
    const s = await fraga("TrainStation", '<FILTER><EQ name="Advertised" value="true"/></FILTER><INCLUDE>AdvertisedLocationName</INCLUDE><INCLUDE>LocationSignature</INCLUDE>', { limit: 2000 });
    stationer = s.map(x => ({ namn: x.AdvertisedLocationName, sign: x.LocationSignature }));
  }
  const q = String(namn || "").toLowerCase().trim();
  return stationer.find(s => s.namn.toLowerCase() === q)
    || stationer.find(s => s.namn.toLowerCase().startsWith(q))
    || stationer.find(s => s.namn.toLowerCase().includes(q)) || null;
}
const stationsnamn = sign => stationer?.find(s => s.sign === sign)?.namn || sign;

export async function tag({ station, timmar = 2 }) {
  if (!station) throw Object.assign(new Error("Ange station, t.ex. Göteborg C"), { kod: 400 });
  const st = await hittaStation(station);
  if (!st) throw Object.assign(new Error(`Okänd station "${station}"`), { kod: 404 });
  const h = Math.min(12, Math.max(1, Number(timmar) || 2));
  const ann = await fraga("TrainAnnouncement",
    `<FILTER><AND><EQ name="ActivityType" value="Avgang"/><EQ name="LocationSignature" value="${xml(st.sign)}"/>` +
    `<EQ name="Advertised" value="true"/>` +
    `<GT name="AdvertisedTimeAtLocation" value="$dateadd(-00:15:00)"/><LT name="AdvertisedTimeAtLocation" value="$dateadd(${String(h).padStart(2, "0")}:00:00)"/></AND></FILTER>`,
    { limit: 300 });
  const avgangar = ann.map(a => {
    const planerad = a.AdvertisedTimeAtLocation;
    const beraknad = a.TimeAtLocation || a.EstimatedTimeAtLocation || null;
    const forsening = planerad && beraknad ? Math.round((new Date(beraknad) - new Date(planerad)) / 60000) : 0;
    return {
      tid: planerad?.slice(11, 16),
      till: (a.ToLocation || []).map(l => stationsnamn(l.LocationName)).join(", "),
      tag: a.AdvertisedTrainIdent,
      operator: a.ProductInformation?.[0]?.Description || a.Operator || null,
      spar: a.TrackAtLocation || null,
      installt: Boolean(a.Canceled),
      forseningMin: Math.max(0, forsening),
      orsak: (a.Deviation || []).map(d => d.Description).filter(Boolean).join("; ") || null,
    };
  }).sort((x, y) => String(x.tid).localeCompare(String(y.tid)));
  const forsenade = avgangar.filter(a => a.forseningMin >= 5).length;
  const installda = avgangar.filter(a => a.installt).length;
  return {
    station: st.namn, timmar: h, antal: avgangar.length, forsenade5min: forsenade, installda,
    punktlighet: avgangar.length ? +(1 - (forsenade + installda) / avgangar.length).toFixed(2) : null,
    avgangar, kalla: "Trafikverket",
  };
}

// Hälsokontroll: liten fråga mot varje objekttyp, returnerar bara status (ingen data)
export async function halsa() {
  const res = {};
  for (const [typ, inneh] of [
    ["Situation", ""],
    ["TrainStation", '<FILTER><EQ name="Advertised" value="true"/></FILTER>'],
    ["TrainAnnouncement", '<FILTER><EQ name="ActivityType" value="Avgang"/></FILTER>'],
  ]) {
    try {
      const rader = await fraga(typ, inneh, { limit: 1 });
      res[typ] = { ok: true, version: valdVersion[typ], fick: rader.length };
    } catch (e) {
      res[typ] = { ok: false, fel: e.message };
    }
  }
  // Kör även de riktiga sökningarna, men visa bara antal (ingen data ges bort gratis)
  const prova = async (namn, fn) => { try { res[namn] = { ok: true, ...(await fn()) }; } catch (e) { res[namn] = { ok: false, fel: e.message }; } };
  await prova("trafikVG", async () => { const r = await trafikstorningar({ lan: "Västra Götaland" }); return { antal: r.antal, perTyp: r.perTyp }; });
  await prova("vagarbeteE6", async () => ({ antal: (await trafikstorningar({ typ: "vagarbete", vag: "E6" })).antal }));
  await prova("tagGoteborg", async () => { const r = await tag({ station: "Göteborg C" }); return { station: r.station, antal: r.antal, forsenade: r.forsenade5min }; });
  return res;
}
