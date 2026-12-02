// Filtjänster för agenter: PDF/Word → text, OCR (bild → text) och bildkonvertering. Filen hämtas från en publik URL.
import { extractText, getDocumentProxy } from "unpdf";
import mammoth from "mammoth";
import sharp from "sharp";
import { createWorker } from "tesseract.js";
import { hamtaFil } from "./webblasare.js";

const fel = (m, kod = 400) => Object.assign(new Error(m), { kod });
const MAX_TEXT = 100_000;
const arPdf = (b, t) => t.includes("pdf") || b.subarray(0, 5).toString() === "%PDF-";
const arDocx = (b, t) => t.includes("officedocument.wordprocessingml") || (b[0] === 0x50 && b[1] === 0x4b && t !== "application/zip");

export async function dokumentText(q) {
  if (!q.url) throw fel("Provide url to a PDF or Word (.docx) file");
  const { buffer, typ, url } = await hamtaFil(q.url, 25_000_000);
  let text, sidor = null, format;
  if (arPdf(buffer, typ)) {
    const pdf = await getDocumentProxy(new Uint8Array(buffer));
    const r = await extractText(pdf, { mergePages: false });
    sidor = r.totalPages;
    const valda = q.pages ? tolkaSidor(q.pages, sidor) : null;
    text = r.text.map((t, i) => (valda && !valda.has(i + 1) ? null : `--- Page ${i + 1} ---\n${t.trim()}`)).filter(Boolean).join("\n\n");
    format = "pdf";
    if (text.replace(/--- Page \d+ ---/g, "").trim().length < 3) throw fel("PDF has no text layer (scanned). Use /api/files/ocr on page images instead", 422);
  } else if (arDocx(buffer, typ)) {
    text = (await mammoth.extractRawText({ buffer })).value; format = "docx";
  } else if (typ.startsWith("text/")) {
    text = buffer.toString("utf8"); format = "text";
  } else throw fel(`Unsupported file type: ${typ || "unknown"} (PDF, DOCX or text)`, 415);
  text = text.replace(/\n{3,}/g, "\n\n").trim();
  return { url, format, pages: sidor, characters: text.length, words: text.split(/\s+/).filter(Boolean).length,
    truncated: text.length > MAX_TEXT, text: text.slice(0, MAX_TEXT) };
}

function tolkaSidor(s, max) {
  const set = new Set();
  for (const del of String(s).split(",")) {
    const [a, b] = del.split("-").map(Number);
    if (!a) continue;
    for (let i = a; i <= Math.min(b || a, max, a + 500); i++) set.add(i);
  }
  return set;
}

// OCR: en arbetare per språkkombination, återanvänds. Kö så att servern (512 MB) bara kör en åt gången.
const arbetare = new Map(); let ko = Promise.resolve();
const SPRAK = { eng: 1, swe: 1, deu: 1, fra: 1, spa: 1, nor: 1, dan: 1, fin: 1, ita: 1, nld: 1, pol: 1 };
export async function ocr(q) {
  if (!q.url) throw fel("Provide url to an image (PNG, JPG, WebP, TIFF)");
  const lang = String(q.lang || "eng").split(/[+,]/).filter(l => SPRAK[l]).slice(0, 3).join("+") || "eng";
  const { buffer, url } = await hamtaFil(q.url, 10_000_000);
  let bild;
  try { bild = await sharp(buffer, { limitInputPixels: 40e6 }).rotate().resize({ width: 2500, height: 2500, fit: "inside", withoutEnlargement: true }).grayscale().png().toBuffer(); }
  catch { throw fel("Not a supported image", 415); }
  const jobb = ko.then(async () => {
    if (!arbetare.has(lang)) {
      for (const [k, w] of arbetare) { await w.terminate(); arbetare.delete(k); } // spara minne
      arbetare.set(lang, await createWorker(lang));
    }
    return arbetare.get(lang).recognize(bild);
  });
  ko = jobb.catch(() => {});
  const { data } = await jobb;
  const text = (data.text || "").trim();
  return { url, language: lang, confidence: Math.round(data.confidence || 0), characters: text.length, text: text.slice(0, MAX_TEXT) };
}

const FORMAT = { png: "image/png", jpeg: "image/jpeg", jpg: "image/jpeg", webp: "image/webp", avif: "image/avif" };
export async function bild(q) {
  if (!q.url) throw fel("Provide url to an image");
  const format = String(q.format || "webp").toLowerCase();
  if (!FORMAT[format]) throw fel("format must be png, jpeg, webp or avif");
  const w = q.width ? Math.min(4000, Math.max(16, Number(q.width) || 0)) : null;
  const h = q.height ? Math.min(4000, Math.max(16, Number(q.height) || 0)) : null;
  const kvalitet = Math.min(100, Math.max(30, Number(q.quality) || 80));
  const { buffer, url } = await hamtaFil(q.url, 15_000_000);
  let ut, meta;
  try {
    let p = sharp(buffer, { limitInputPixels: 60e6 }).rotate();
    meta = await sharp(buffer).metadata();
    if (w || h) p = p.resize({ width: w || undefined, height: h || undefined, fit: q.fit === "cover" ? "cover" : "inside", withoutEnlargement: true });
    ut = await p.toFormat(format === "jpg" ? "jpeg" : format, { quality: kvalitet }).toBuffer({ resolveWithObject: true });
  } catch { throw fel("Not a supported image", 415); }
  if (ut.data.length > 6_000_000) throw fel("Result too large, request a smaller width", 413);
  return { source: url, original: { format: meta.format, width: meta.width, height: meta.height, bytes: buffer.length },
    result: { format, width: ut.info.width, height: ut.info.height, bytes: ut.data.length, mimeType: FORMAT[format],
      dataUrl: `data:${FORMAT[format]};base64,${ut.data.toString("base64")}` } };
}
