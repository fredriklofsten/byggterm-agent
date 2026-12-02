// Instrumentpanel: en enkel webbsida som visar agentens ekonomi live. Fungerar i mobilen.

export function panelHtml() {
  return `<!DOCTYPE html>
<html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Byggterm-agenten – panel</title>
<style>
  :root{--bg:#0f1412;--kort:#17201c;--text:#e8efe9;--dim:#8fa197;--gron:#5fd08a;--gul:#f2c14e;--rod:#ef6b5b}
  *{box-sizing:border-box}body{margin:0;font:15px/1.45 system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--text);padding:16px;max-width:720px;margin:auto}
  h1{font-size:20px;margin:4px 0 2px}.sub{color:var(--dim);font-size:13px;margin-bottom:14px}
  .rutor{display:grid;grid-template-columns:repeat(2,1fr);gap:10px}
  .ruta{background:var(--kort);border-radius:12px;padding:12px}.ruta b{display:block;font-size:22px;font-variant-numeric:tabular-nums}
  .ruta span{color:var(--dim);font-size:12px}.gron{color:var(--gron)}.gul{color:var(--gul)}
  h2{font-size:15px;margin:20px 0 8px;color:var(--dim);font-weight:600}
  table{width:100%;border-collapse:collapse;background:var(--kort);border-radius:12px;overflow:hidden;font-size:13px}
  td,th{padding:8px 10px;text-align:left;border-bottom:1px solid #22302a}th{color:var(--dim);font-weight:500}
  a{color:var(--gron)}.tag{font-size:11px;padding:2px 7px;border-radius:99px;background:#22302a;color:var(--gul)}
</style></head><body>
<h1>🏗️ Byggterm-agenten</h1><div class="sub" id="natverk">Laddar…</div>
<div class="rutor">
  <div class="ruta"><span>Kassa på blockkedjan</span><b id="kassa" class="gron">–</b></div>
  <div class="ruta"><span>Vinst</span><b id="vinst">–</b></div>
  <div class="ruta"><span>Intäkter</span><b id="intakter">–</b></div>
  <div class="ruta"><span>Försäljningar</span><b id="antal">–</b></div>
</div>
<h2>Per tjänst</h2><table id="tjanster"><tr><th>Tjänst</th><th>Sålda</th><th>Intäkter</th></tr></table>
<h2>Senaste inköp (agenten betalar själv)</h2><table id="inkop"><tr><th>Tid</th><th>Vad</th><th>Pris</th></tr></table>
<p class="sub" style="margin-top:18px">Uppdateras var 15:e sekund · <a href="/">tjänstebeskrivning</a> · <a href="/api/upphandlingar/oversikt">upphandlingar (gratis översikt)</a></p>
<script>
const usd = x => x == null ? "–" : "$" + Number(x).toFixed(4);
async function uppdatera(){
  try{
    const s = await (await fetch("/api/statistik")).json();
    document.getElementById("natverk").innerHTML = '<span class="tag">' + s.natverk + '</span> · ' + s.mottagare.slice(0,6) + '…' + s.mottagare.slice(-4);
    document.getElementById("kassa").textContent = usd(s.kassaPaBlockkedjanUSD);
    const v = document.getElementById("vinst"); v.textContent = usd(s.vinstUSD); v.className = s.vinstUSD >= 0 ? "gron" : "gul";
    document.getElementById("intakter").textContent = usd(s.intakterUSD);
    document.getElementById("antal").textContent = s.forsaljningar;
    const t = document.getElementById("tjanster");
    t.innerHTML = "<tr><th>Tjänst</th><th>Sålda</th><th>Intäkter</th></tr>" +
      Object.entries(s.perTjanst || {}).map(([n, d]) => "<tr><td>" + n + "</td><td>" + d.antal + "</td><td>" + usd(d.intakterUSD) + "</td></tr>").join("");
    const i = document.getElementById("inkop");
    i.innerHTML = "<tr><th>Tid</th><th>Vad</th><th>Pris</th></tr>" +
      (s.senasteInkop || []).slice().reverse().map(k => "<tr><td>" + k.tid.slice(5,16).replace("T"," ") + "</td><td>" + k.term + "</td><td>" + usd(k.prisUSD) + "</td></tr>").join("");
  }catch(e){ document.getElementById("natverk").textContent = "Agenten svarar inte just nu"; }
}
uppdatera(); setInterval(uppdatera, 15000);
</script></body></html>`;
}
