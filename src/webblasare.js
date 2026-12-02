// Web page → clean readable text for AI agents.
// Safety: only public http(s) hosts (blocks private/loopback/metadata IPs, re-checked on every redirect),
// size and time limits, honours robots.txt and "noai"/"noindex" signals from the site.

import { lookup } from "node:dns/promises";
import net from "node:net";
import { parseHTML } from "linkedom";
import { Readability } from "@mozilla/readability";

const UA = "ByggtermAgentReader/1.0 (+https://byggterm-agent.onrender.com)";
const MAX_BYTES = 3_000_000;
const MAX_TEXT = 20_000;
const fel = (m, kod = 400) => Object.assign(new Error(m), { kod });

function privatIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const s = ip.toLowerCase();
  return s === "::1" || s === "::" || s.startsWith("fc") || s.startsWith("fd") || s.startsWith("fe80") ||
    s.startsWith("::ffff:") && privatIp(s.slice(7));
}

async function kontrolleraUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw fel("Invalid url"); }
  if (!["http:", "https:"].includes(u.protocol)) throw fel("Only http and https URLs are allowed");
  if (u.username || u.password) throw fel("URLs with credentials are not allowed");
  if (u.port && !["80", "443", ""].includes(u.port)) throw fel("Only standard ports are allowed");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (/^(localhost|.*\.local|.*\.internal|metadata\.google\.internal)$/i.test(host)) throw fel("Host not allowed");
  const adresser = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (!adresser.length) throw fel("Host does not resolve", 404);
  if (adresser.some(a => privatIp(a.address))) throw fel("Private or internal addresses are not allowed");
  return u;
}

const robotsCache = new Map();
async function robotsTillater(u) {
  const nyckel = u.origin;
  let regler = robotsCache.get(nyckel);
  if (!regler || Date.now() - regler.tid > 6 * 3600_000) {
    let text = "";
    try {
      const r = await fetch(`${u.origin}/robots.txt`, { headers: { "user-agent": UA }, redirect: "follow", signal: AbortSignal.timeout(8000) });
      if (r.ok) text = (await r.text()).slice(0, 200_000);
    } catch { /* ingen robots.txt = tillåtet */ }
    regler = { tid: Date.now(), grupper: tolkaRobots(text) };
    robotsCache.set(nyckel, regler);
  }
  const g = regler.grupper.find(x => x.agents.some(a => /byggtermagentreader/i.test(a))) || regler.grupper.find(x => x.agents.includes("*"));
  if (!g) return true;
  const vag = u.pathname + u.search;
  let basta = { len: -1, allow: true };
  for (const r of g.regler) {
    if (!r.path) continue;
    const re = new RegExp("^" + r.path.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\\\$$/, "$"));
    if (re.test(vag) && r.path.length > basta.len) basta = { len: r.path.length, allow: r.allow };
  }
  return basta.allow;
}
function tolkaRobots(text) {
  const grupper = []; let g = null, senasteVarAgent = false;
  for (const rad of text.split(/\r?\n/)) {
    const [k, ...v] = rad.replace(/#.*/, "").split(":"); const nyckel = k.trim().toLowerCase(); const varde = v.join(":").trim();
    if (!nyckel) continue;
    if (nyckel === "user-agent") { if (!g || !senasteVarAgent) { g = { agents: [], regler: [] }; grupper.push(g); } g.agents.push(varde.toLowerCase()); senasteVarAgent = true; }
    else if (g && (nyckel === "disallow" || nyckel === "allow")) { g.regler.push({ allow: nyckel === "allow", path: varde }); senasteVarAgent = false; }
    else senasteVarAgent = false;
  }
  return grupper;
}

export async function read(q) {
  let u = await kontrolleraUrl(q.url);
  if (!(await robotsTillater(u))) throw fel("The site's robots.txt does not allow automated reading of this page", 403);
  let svar;
  for (let hopp = 0; hopp < 4; hopp++) {
    svar = await fetch(u, { headers: { "user-agent": UA, accept: "text/html,application/xhtml+xml,text/plain" }, redirect: "manual", signal: AbortSignal.timeout(15_000) });
    if (svar.status >= 300 && svar.status < 400 && svar.headers.get("location")) {
      u = await kontrolleraUrl(new URL(svar.headers.get("location"), u).toString());
      if (!(await robotsTillater(u))) throw fel("Redirect target disallowed by robots.txt", 403);
      continue;
    }
    break;
  }
  if (!svar.ok) throw fel(`Page returned HTTP ${svar.status}`, svar.status === 404 ? 404 : 502);
  const xr = (svar.headers.get("x-robots-tag") || "").toLowerCase();
  if (/noai|noimageai|none\b/.test(xr)) throw fel("The site opts out of AI use (X-Robots-Tag)", 403);
  const typ = svar.headers.get("content-type") || "";
  if (!/text\/html|application\/xhtml|text\/plain/.test(typ)) throw fel(`Unsupported content type: ${typ.split(";")[0] || "unknown"}`, 415);

  const reader = svar.body.getReader(); const delar = []; let storlek = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    storlek += value.length;
    if (storlek > MAX_BYTES) { await reader.cancel(); throw fel("Page too large (max 3 MB)", 413); }
    delar.push(value);
  }
  const html = Buffer.concat(delar).toString("utf8");
  if (/text\/plain/.test(typ)) return { url: u.toString(), title: null, text: html.slice(0, MAX_TEXT), truncated: html.length > MAX_TEXT };

  const { document } = parseHTML(html);
  const meta = n => document.querySelector(`meta[name="${n}"]`)?.getAttribute("content")?.toLowerCase() || "";
  if (/noai/.test(meta("robots")) || /noai/.test(meta("googlebot"))) throw fel("The site opts out of AI use (meta robots noai)", 403);
  const artikel = new Readability(document).parse();
  const text = (artikel?.textContent || document.body?.textContent || "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  return {
    url: u.toString(), title: artikel?.title || document.title || null, byline: artikel?.byline || null,
    siteName: artikel?.siteName || null, language: document.documentElement?.getAttribute("lang") || null,
    excerpt: artikel?.excerpt || null, words: text.split(/\s+/).filter(Boolean).length,
    text: text.slice(0, MAX_TEXT), truncated: text.length > MAX_TEXT,
    note: "Content belongs to the original site. Respects robots.txt and noai signals.",
  };
}

// Säker nedladdning av en fil (PDF, bild, Word) för filtjänsterna: samma skydd som read()
export async function hamtaFil(url, maxBytes = 15_000_000) {
  let u = await kontrolleraUrl(url);
  if (!(await robotsTillater(u))) throw fel("The site's robots.txt does not allow automated access to this file", 403);
  let svar;
  for (let hopp = 0; hopp < 4; hopp++) {
    svar = await fetch(u, { headers: { "user-agent": UA }, redirect: "manual", signal: AbortSignal.timeout(30_000) });
    if (svar.status >= 300 && svar.status < 400 && svar.headers.get("location")) {
      u = await kontrolleraUrl(new URL(svar.headers.get("location"), u).toString());
      continue;
    }
    break;
  }
  if (!svar.ok) throw fel(`File URL returned HTTP ${svar.status}`, svar.status === 404 ? 404 : 502);
  const langd = Number(svar.headers.get("content-length") || 0);
  if (langd > maxBytes) throw fel(`File too large (max ${Math.round(maxBytes / 1e6)} MB)`, 413);
  const reader = svar.body.getReader(); const delar = []; let storlek = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    storlek += value.length;
    if (storlek > maxBytes) { await reader.cancel(); throw fel(`File too large (max ${Math.round(maxBytes / 1e6)} MB)`, 413); }
    delar.push(value);
  }
  return { buffer: Buffer.concat(delar), typ: (svar.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(), url: u.toString() };
}
