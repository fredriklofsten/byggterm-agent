// Upphandlingsbevakning för människor (svenska företag): välj län + branscher, få veckorapport på mejl.
// Betalning: Stripe Payment Link (STRIPE_BETALLANK). Utskick: Stripe API (STRIPE_NYCKEL) + Resend (RESEND_NYCKEL).
// Inga kunduppgifter lagras här – Stripe är källan till vilka som prenumererar.

import { CPV, LAN, hamtaUpphandlingar, filtrera } from "./ted.js";

const PRIS_KR = process.env.BEVAKNING_PRIS || "149";
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Val kodas som "SE232_45-71" (län_cpv-cpv) – fungerar som Stripe client_reference_id
export function tolkaVal(kod) {
  const [lan, kat] = String(kod || "").split("_");
  const lanKod = LAN[lan] ? lan : null;
  const kategorier = String(kat || "").split("-").filter(k => CPV[k]).slice(0, 8);
  return { lanKod, lanNamn: lanKod ? LAN[lanKod] : null, kategorier };
}

export async function matchningar(val, dagar = 7) {
  const { upphandlingar } = await hamtaUpphandlingar({ dagar });
  const kat = val.kategorier.length ? val.kategorier : [null];
  const sett = new Set();
  const ut = [];
  for (const k of kat) {
    for (const u of filtrera(upphandlingar, { kategori: k || undefined, lan: val.lanNamn || undefined, baraOppna: true })) {
      if (!sett.has(u.id ?? u.titel)) { sett.add(u.id ?? u.titel); ut.push(u); }
    }
  }
  return ut.sort((a, b) => (a.sistaAnbudsdag || "9999").localeCompare(b.sistaAnbudsdag || "9999"));
}

export async function forhandsvisning(q) {
  const val = tolkaVal(q.val);
  if (!val.kategorier.length) throw Object.assign(new Error("Välj minst en bransch"), { kod: 400 });
  const m = await matchningar(val, 7);
  return {
    antal: m.length,
    exempel: m.slice(0, 3).map(u => ({ titel: u.titel, kopare: u.kopare, sistaAnbudsdag: u.sistaAnbudsdag, lan: u.lan })),
  };
}

export function rapportHtml(val, lista) {
  const rader = lista.slice(0, 40).map(u => `
    <tr><td style="padding:10px 0;border-bottom:1px solid #e5e7eb">
      <div style="font-weight:600">${esc(u.titel)}</div>
      <div style="color:#4b5563;font-size:14px">${esc(u.kopare)} · ${esc((u.lan || []).join(", "))}</div>
      <div style="font-size:14px">Sista anbudsdag: <b>${esc(u.sistaAnbudsdag || "se annons")}</b>${u.url ? ` · <a href="${esc(u.url)}">Öppna annonsen</a>` : ""}</div>
    </td></tr>`).join("");
  const branscher = val.kategorier.map(k => CPV[k]).join(", ");
  return `<div style="font-family:system-ui,sans-serif;max-width:640px;margin:auto;color:#111">
    <h2 style="margin-bottom:4px">Veckans upphandlingar</h2>
    <p style="color:#4b5563;margin-top:0">${esc(val.lanNamn || "Hela Sverige")} · ${esc(branscher)} · ${lista.length} öppna</p>
    <table style="width:100%;border-collapse:collapse">${rader || "<tr><td>Inga nya öppna upphandlingar den här veckan.</td></tr>"}</table>
    <p style="color:#6b7280;font-size:12px;margin-top:24px">Källa: TED (EU:s officiella upphandlingsdatabas). Säg upp när du vill via länken i ditt kvitto från Stripe.</p>
  </div>`;
}

// Veckoutskick: hämtar aktiva prenumeranter från Stripe och mejlar via Resend
export async function skickaVeckorapporter() {
  const stripe = process.env.STRIPE_NYCKEL, resend = process.env.RESEND_NYCKEL;
  const fran = process.env.BEVAKNING_AVSANDARE || "Upphandlingsbevakning <onboarding@resend.dev>";
  if (!stripe || !resend) return { skickade: 0, orsak: "STRIPE_NYCKEL och RESEND_NYCKEL saknas" };
  const sAuth = { authorization: `Bearer ${stripe}` };
  const kunder = new Map();
  let efter = "";
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`https://api.stripe.com/v1/checkout/sessions?status=complete&limit=100&expand[]=data.subscription${efter}`, { headers: sAuth });
    if (!r.ok) throw new Error(`Stripe ${r.status}`);
    const d = await r.json();
    for (const s of d.data) {
      const epost = s.customer_details?.email;
      if (!epost || s.subscription?.status !== "active") continue;
      kunder.set(epost, s.client_reference_id || kunder.get(epost));
    }
    if (!d.has_more) break;
    efter = `&starting_after=${d.data.at(-1).id}`;
  }
  let skickade = 0; const fel = [];
  for (const [epost, kod] of kunder) {
    const val = tolkaVal(kod);
    if (!val.kategorier.length) { fel.push("saknar val"); continue; }
    const lista = await matchningar(val, 7);
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { authorization: `Bearer ${resend}`, "content-type": "application/json" },
      body: JSON.stringify({ from: fran, to: [epost], subject: `${lista.length} öppna upphandlingar – ${val.lanNamn || "Sverige"}`, html: rapportHtml(val, lista) }),
    });
    r.ok ? skickade++ : fel.push(`resend ${r.status}`);
  }
  return { prenumeranter: kunder.size, skickade, fel: fel.length };
}

export function sida() {
  const lanVal = Object.entries(LAN).map(([k, v]) => `<option value="${k}" ${k === "SE232" ? "selected" : ""}>${esc(v)}</option>`).join("");
  const bygg = ["45", "44", "43", "50", "51", "71", "90", "77", "65", "70"];
  const ovr = Object.keys(CPV).filter(k => !bygg.includes(k));
  const box = k => `<label class="k"><input type="checkbox" value="${k}" ${k === "45" ? "checked" : ""}> ${esc(CPV[k])}</label>`;
  const betallank = process.env.STRIPE_BETALLANK || "";
  return `<!DOCTYPE html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Upphandlingsbevakning – nya offentliga uppdrag varje måndag</title>
<meta name="description" content="Få nya offentliga upphandlingar i ditt län och din bransch direkt i mejlen varje måndag. Bygg, el, VVS, städ, IT med mera. ${PRIS_KR} kr/mån, ingen bindningstid.">
<style>
:root{--b:#1d4ed8;--g:#f3f4f6;--t:#111827;--m:#4b5563}
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,sans-serif;color:var(--t);background:#fff;line-height:1.5}
main{max-width:720px;margin:auto;padding:28px 18px 60px}
h1{font-size:30px;line-height:1.15;margin:8px 0 10px}.lead{color:var(--m);font-size:18px;margin:0 0 22px}
.kort{background:var(--g);border-radius:14px;padding:18px;margin:18px 0}
select{width:100%;font-size:16px;padding:10px;border-radius:10px;border:1px solid #d1d5db;background:#fff}
.k{display:flex;gap:8px;align-items:center;padding:6px 0;font-size:15px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:0 14px}
details summary{cursor:pointer;color:var(--b);margin-top:8px}
button,.cta{display:block;width:100%;text-align:center;font-size:17px;font-weight:600;padding:14px;border-radius:12px;border:0;cursor:pointer;text-decoration:none}
button{background:#fff;border:2px solid var(--b);color:var(--b)}.cta{background:var(--b);color:#fff;margin-top:12px}
.cta[aria-disabled=true]{background:#9ca3af;pointer-events:none}
#res .u{background:#fff;border-radius:10px;padding:12px;margin-top:10px}.u b{display:block}.u small{color:var(--m)}
.big{font-size:40px;font-weight:700;color:var(--b)}ul.f{padding-left:20px;color:var(--m)}footer{color:#6b7280;font-size:13px;margin-top:30px}
@media(max-width:480px){.grid{grid-template-columns:1fr}h1{font-size:26px}}
</style></head><body><main>
<p style="color:var(--b);font-weight:600;margin:0">Upphandlingsbevakning</p>
<h1>Missa inga offentliga uppdrag i ditt län</h1>
<p class="lead">Varje måndag får du de nya öppna upphandlingarna som passar ditt företag, med sista anbudsdag och direktlänk. ${PRIS_KR} kr/mån, ingen bindningstid.</p>

<div class="kort">
  <label for="lan"><b>Län</b></label><select id="lan">${lanVal}</select>
  <p style="margin:16px 0 4px"><b>Bransch</b></p>
  <div class="grid">${bygg.map(box).join("")}</div>
  <details><summary>Fler branscher</summary><div class="grid">${ovr.map(box).join("")}</div></details>
  <div style="margin-top:16px"><button id="visa">Visa vad du hade fått den här veckan</button></div>
  <div id="res"></div>
  <a id="kop" class="cta" href="#" aria-disabled="${betallank ? "false" : "true"}">${betallank ? `Starta bevakningen – ${PRIS_KR} kr/mån` : "Öppnar snart"}</a>
</div>

<ul class="f"><li>Källa: TED, EU:s officiella databas för offentlig upphandling</li><li>Bara öppna upphandlingar, sorterade på sista anbudsdag</li><li>Säg upp när du vill med ett klick</li></ul>
<footer>Betalning hanteras säkert av Stripe. Vi sparar bara din e-post och dina val för att kunna skicka rapporten.</footer>
</main><script>
const BL=${JSON.stringify(betallank)};
const val=()=>{const l=document.getElementById('lan').value;const k=[...document.querySelectorAll('input[type=checkbox]:checked')].map(x=>x.value);return l+'_'+k.join('-')};
const upd=()=>{const a=document.getElementById('kop');if(BL)a.href=BL+(BL.includes('?')?'&':'?')+'client_reference_id='+encodeURIComponent(val())};
document.addEventListener('change',upd);upd();
document.getElementById('visa').onclick=async()=>{const r=document.getElementById('res');r.innerHTML='<p>Söker…</p>';
 try{const d=await (await fetch('/api/bevakning/forhandsvisning?val='+encodeURIComponent(val()))).json();
 if(d.fel){r.innerHTML='<p>'+d.fel+'</p>';return}
 const e=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 r.innerHTML='<p style="margin:16px 0 0"><span class="big">'+d.antal+'</span> öppna upphandlingar senaste veckan</p>'+d.exempel.map(u=>'<div class="u"><b>'+e(u.titel)+'</b><small>'+e(u.kopare)+' · sista anbudsdag '+e(u.sistaAnbudsdag||'se annons')+'</small></div>').join('')+(d.antal>3?'<p><small>+ '+(d.antal-3)+' till i rapporten</small></p>':'');
 }catch(x){r.innerHTML='<p>Kunde inte hämta just nu, försök igen.</p>'}};
</script></body></html>`;
}
