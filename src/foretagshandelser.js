// Nya företag, konkurser, likvidationer och rekonstruktioner.
// Datafilen byggs varje vecka av GitHub Actions (scripts/bygg_foretagsdata.py) ur
// Bolagsverkets och SCB:s öppna bulkfiler och läggs i grenen "data".
// Enskilda firmor finns inte med (personnummer). Företag med reklamspärr filtreras bort.

import { gunzipSync } from "node:zlib";

const DATA_URL = process.env.FORETAGSDATA_URL
  || "https://raw.githubusercontent.com/fredriklofsten/byggterm-agent/data/foretagshandelser.json.gz";

let cache = null;
export async function lasData() {
  if (cache && Date.now() - cache.tid < 6 * 3600_000) return cache.data;
  const r = await fetch(DATA_URL, { signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`Företagsdata kunde inte hämtas (${r.status})`);
  const data = JSON.parse(gunzipSync(Buffer.from(await r.arrayBuffer())).toString("utf8"));
  cache = { tid: Date.now(), data };
  return data;
}

const norm = s => String(s || "").toLowerCase().trim();

// Nya företag saknar ofta SNI-kod hos SCB de första veckorna. Då gissas branschen
// utifrån verksamhetsbeskrivningen (första träffen vinner) och markeras som gissad.
const GISSNING = [
  ["Bygg", /\b(bygg|snickeri|måleri|mål(a|ning)|vvs|rörmok|el-?install|elinstall|takläggn|plattsätt|mark ?arbete|anläggning|entreprenad|renovering|rivning|golvlägg|fasad|betong|murning)/],
  ["Hotell & restaurang", /\b(restaurang|café|cafe|kafé|catering|pizzeria|(bar|barverksamhet|pub)(?![a-zåäö])|hotell|vandrarhem|krog|food ?truck)/],
  ["Transport", /\b(transport|åkeri|taxi|budfirma|bud(verksamhet|tjänst)|frakt|logistik|flytt(firma|tjänst)|godstransport|bilbärgning)/],
  ["IT, media & kommunikation", /\b(it-|it |mjukvara|programvar|systemutveckl|app(utveckl|ar)|webb|digital|data(konsult|tjänst)|spel|media|reklam|marknadsföring|film|foto|musikproduktion|podd)/],
  ["Handel", /\b(handel|försäljning|butik|e-?handel|webbutik|import|export|grossist|återförsälj|detaljhandel|partihandel)/],
  ["Fastigheter", /\b(fastighet|förvaltning av (fast|bostäder)|uthyrning av (bostäder|lokaler)|äga och förvalta)/],
  ["Juridik, ekonomi, konsult & teknik", /\b(konsult|redovisning|bokföring|revision|juridisk|advokat|rådgivning|ingenjör|arkitekt|management|byrå)/],
  ["Vård & omsorg", /\b(vård|omsorg|hemtjänst|assistans|tandvård|läkar|sjukgymnast|fysioterapi|psykolog|terapi|klinik)/],
  ["Andra tjänster", /\b(frisör|skönhet|massage|städ|tvätt|hudvård|naglar|tatuer|hund|djur(vård|pensionat))/],
  ["Utbildning", /\b(utbildning|undervisning|kurs(er|verksamhet)|förskola|skola|trafikskola|coachning|coaching)/],
  ["Kultur, nöje & fritid", /\b(gym|träning|idrott|evenemang|event|konsert|artist|kultur|nöje|fritid)/],
  ["Jordbruk, skog & fiske", /\b(jordbruk|lantbruk|skogsbruk|skogs|fiske|odling|djurhållning|häst)/],
  ["Finans & försäkring", /\b(förvalta (kapital|värdepapper)|värdepapper|investering|holding|kapitalförvaltning|försäkring)/],
];
export const branschFor = p => {
  if (p.bransch) return { bransch: p.bransch, gissad: false };
  const t = norm(`${p.namn} ${p.verksamhet}`);
  const traff = GISSNING.find(([, re]) => re.test(t));
  return traff ? { bransch: traff[0], gissad: true } : { bransch: null, gissad: false };
};

function filtrera(poster, { ort, bransch, sni, sok, dagar, datumfalt }) {
  const grans = new Date(Date.now() - (Math.min(90, Math.max(1, Number(dagar) || 30))) * 864e5).toISOString().slice(0, 10);
  return poster.filter(p => {
    if (p.reklamsparr) return false;
    if ((p[datumfalt] || "") < grans) return false;
    if (ort && !norm(p.postort).startsWith(norm(ort))) return false;
    if (bransch && !norm(branschFor(p).bransch).includes(norm(bransch))) return false;
    if (sni && !String(p.sni || "").startsWith(String(sni))) return false;
    if (sok && !`${p.namn} ${p.verksamhet}`.toLowerCase().includes(norm(sok))) return false;
    return true;
  });
}

const raknaPer = (lista, f) => Object.entries(lista.reduce((m, x) => { const k = f(x) || "Okänd"; m[k] = (m[k] || 0) + 1; return m; }, {}))
  .sort((a, b) => b[1] - a[1]).slice(0, 15).map(([namn, antal]) => ({ namn, antal }));

const utdata = p => ({
  orgnr: p.orgnr, namn: p.namn, form: p.form, registrerad: p.registrerad,
  ...(() => { const b = branschFor(p); return { bransch: b.bransch, ...(b.gissad ? { branschGissad: true } : {}) }; })(),
  sni: p.sni || null, postort: p.postort, verksamhet: p.verksamhet,
  ...(p.forfarande ? { forfarande: p.forfarande, inleddes: p.forfarandeDatum } : {}),
});

export async function nyaForetag(q) {
  const d = await lasData();
  const urval = filtrera(d.poster.filter(p => p.ny && !p.lagerbolag), { ...q, datumfalt: "registrerad" })
    .sort((a, b) => b.registrerad.localeCompare(a.registrerad));
  return {
    dataUppdaterad: d.skapad, antal: urval.length,
    perBransch: raknaPer(urval, p => branschFor(p).bransch), perOrt: raknaPer(urval, p => p.postort),
    foretag: urval.slice(0, 300).map(utdata),
    notering: "Bransch är SCB:s SNI-kod när den finns, annars en gissning utifrån verksamhetsbeskrivningen (branschGissad). Aktiebolag, handelsbolag och föreningar. Enskilda firmor, lagerbolag och företag med reklamspärr ingår inte.",
    kallor: d.kallor,
  };
}

export async function konkurser(q) {
  const d = await lasData();
  const typ = q.typ ? norm(q.typ) : null;
  if (typ && !["konkurs", "likvidation", "företagsrekonstruktion", "rekonstruktion"].includes(typ)) {
    throw Object.assign(new Error("typ måste vara konkurs, likvidation eller rekonstruktion"), { kod: 400 });
  }
  const urval = filtrera(d.poster.filter(p => p.forfarande && (!typ || p.forfarande.includes(typ.replace("företags", "")))),
    { ...q, datumfalt: "forfarandeDatum" })
    .sort((a, b) => b.forfarandeDatum.localeCompare(a.forfarandeDatum));
  return {
    dataUppdaterad: d.skapad, antal: urval.length,
    perTyp: raknaPer(urval, p => p.forfarande), perBransch: raknaPer(urval, p => branschFor(p).bransch), perOrt: raknaPer(urval, p => p.postort),
    foretag: urval.slice(0, 300).map(utdata),
    notering: "Pågående förfaranden som inleddes inom perioden. Enskilda firmor och företag med reklamspärr ingår inte.",
    kallor: d.kallor,
  };
}

export async function oversikt() {
  const d = await lasData();
  const synliga = d.poster.filter(p => !p.reklamsparr);
  const senaste30 = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const nya = synliga.filter(p => p.ny && !p.lagerbolag && p.registrerad >= senaste30);
  const fo = synliga.filter(p => p.forfarande && p.forfarandeDatum >= senaste30);
  return {
    dataUppdaterad: d.skapad, dagar: 30,
    nyaForetag: nya.length,
    konkurser: fo.filter(p => p.forfarande === "konkurs").length,
    likvidationer: fo.filter(p => p.forfarande === "likvidation").length,
    rekonstruktioner: fo.filter(p => p.forfarande === "företagsrekonstruktion").length,
    nyaPerBransch: raknaPer(nya, p => branschFor(p).bransch).slice(0, 8),
    konkurserPerBransch: raknaPer(fo.filter(p => p.forfarande === "konkurs"), p => branschFor(p).bransch).slice(0, 8),
  };
}
