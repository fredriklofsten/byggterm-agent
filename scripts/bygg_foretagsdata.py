"""
Bygger en liten datafil med företagshändelser ur Bolagsverkets och SCB:s öppna bulkfiler
(värdefulla datamängder, gratis och utan avtal, uppdateras veckovis):

  - nya företag (registrerade senaste DAGAR dagarna)
  - pågående konkurser, likvidationer och företagsrekonstruktioner som inleddes senaste DAGAR dagarna

Integritet:
  - Enskilda näringsidkare (E-ORGFO) tas INTE med: deras identitet är ägarens personnummer.
  - Företag med reklamspärr (SCB Reklamsparrtyp=2) markeras och filtreras bort i leadlistor.

Användning:  python3 scripts/bygg_foretagsdata.py bolagsverket_bulkfil.zip scb_bulkfil.zip ut.json.gz [dagar]
"""
import csv, datetime, gzip, io, json, re, sys, zipfile

BV_ZIP, SCB_ZIP, UT = sys.argv[1], sys.argv[2], sys.argv[3]
DAGAR = int(sys.argv[4]) if len(sys.argv) > 4 else 90
GRANS = (datetime.date.today() - datetime.timedelta(days=DAGAR)).isoformat()

FORMER = {
    "AB-ORGFO": "Aktiebolag", "HB-ORGFO": "Handelsbolag", "KB-ORGFO": "Kommanditbolag",
    "EK-ORGFO": "Ekonomisk förening", "BRF-ORGFO": "Bostadsrättsförening", "BF-ORGFO": "Bostadsförening",
    "I-ORGFO": "Ideell förening", "S-ORGFO": "Stiftelse", "FL-ORGFO": "Filial",
}
FORFARANDEN = {"KK": "konkurs", "LI": "likvidation", "FR": "företagsrekonstruktion"}
PAT = re.compile(r"([A-Z]+)-AVOMFO\$(\d{4}-\d{2}-\d{2})")

# SNI-avdelningar (de två första siffrorna i SNI-koden)
def bransch(sni):
    try:
        n = int(str(sni)[:2])
    except ValueError:
        return None
    for lo, hi, namn in [
        (1, 3, "Jordbruk, skog & fiske"), (5, 9, "Utvinning av mineral"), (10, 33, "Tillverkning"),
        (35, 35, "Energi"), (36, 39, "Vatten, avlopp & avfall"), (41, 43, "Bygg"),
        (45, 47, "Handel"), (49, 53, "Transport"), (55, 56, "Hotell & restaurang"),
        (58, 63, "IT, media & kommunikation"), (64, 66, "Finans & försäkring"), (68, 68, "Fastigheter"),
        (69, 75, "Juridik, ekonomi, konsult & teknik"), (77, 82, "Uthyrning & stödtjänster"),
        (84, 84, "Offentlig förvaltning"), (85, 85, "Utbildning"), (86, 88, "Vård & omsorg"),
        (90, 93, "Kultur, nöje & fritid"), (94, 96, "Andra tjänster"),
    ]:
        if lo <= n <= hi:
            return namn
    return None

def oppna(zipnamn):
    z = zipfile.ZipFile(zipnamn)
    return z.open(z.namelist()[0])

# ---------- 1. Bolagsverket: hitta händelser ----------
handelser = {}  # orgnr -> post
with oppna(BV_ZIP) as f:
    r = csv.reader(io.TextIOWrapper(f, encoding="utf-8", errors="replace"), delimiter=";", quotechar='"')
    h = next(r)
    i = {k: n for n, k in enumerate(h)}
    for rad in r:
        if len(rad) < len(h):
            continue
        form = rad[i["organisationsform"]]
        if form == "E-ORGFO" or form not in FORMER:
            continue  # enskilda firmor (personnummer) och ovanliga former tas inte med
        if rad[i["avregistreringsdatum"]]:
            continue  # bara företag som finns kvar
        orgnr = rad[i["organisationsidentitet"]].split("$")[0]
        regdatum = rad[i["registreringsdatum"]]
        forfaranden = [(FORFARANDEN[m.group(1)], m.group(2)) for m in PAT.finditer(rad[i["pagandeAvvecklingsEllerOmstruktureringsforfarande"]])
                       if m.group(1) in FORFARANDEN and m.group(2) >= GRANS]
        ny = regdatum >= GRANS
        if not ny and not forfaranden:
            continue
        namn = rad[i["organisationsnamn"]].split("|")[0].split("$")[0]
        adress = rad[i["postadress"]].split("$")
        handelser[orgnr] = {
            "orgnr": f"{orgnr[:6]}-{orgnr[6:]}",
            "namn": namn,
            "form": FORMER[form],
            "registrerad": regdatum,
            "verksamhet": rad[i["verksamhetsbeskrivning"]][:400],
            "postort": (adress[2] if len(adress) > 2 else "").title(),
            "postnr": adress[3] if len(adress) > 3 else "",
            "ny": ny,
            # Lagerbolag = tomma bolag som säljs vidare, inte riktiga nystartade verksamheter
            "lagerbolag": "lagerbolag" in rad[i["verksamhetsbeskrivning"]].lower(),
            "forfarande": forfaranden[0][0] if forfaranden else None,
            "forfarandeDatum": forfaranden[0][1] if forfaranden else None,
        }

# ---------- 2. SCB: bransch (SNI), kommun-ort och reklamspärr ----------
with oppna(SCB_ZIP) as f:
    huvud = f.readline().decode("latin1").rstrip("\r\n").split("\t")
    i = {k: n for n, k in enumerate(huvud)}
    for rad in f:
        c = rad.decode("latin1").rstrip("\r\n").split("\t")
        if len(c) < len(huvud) - 1:
            continue
        orgnr = c[i["PeOrgNr"]][2:]  # SCB har 12 siffror med prefix 16
        p = handelser.get(orgnr)
        if not p:
            continue
        p["sni"] = c[i["Ng1"]] or None
        p["bransch"] = bransch(c[i["Ng1"]])
        p["reklamsparr"] = c[i["Reklamsparrtyp"]] == "2"
        if not p["postort"]:
            p["postort"] = c[i["PostOrt"]].title()

poster = sorted(handelser.values(), key=lambda p: p.get("forfarandeDatum") or p["registrerad"], reverse=True)
ut = {
    "skapad": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
    "fran": GRANS,
    "kallor": ["Bolagsverket (värdefulla datamängder)", "SCB Företagsregistret (värdefulla datamängder)"],
    "antal": {
        "nya": sum(p["ny"] for p in poster),
        **{f: sum(p["forfarande"] == f for p in poster) for f in FORFARANDEN.values()},
    },
    "poster": poster,
}
with gzip.open(UT, "wt", encoding="utf-8") as g:
    json.dump(ut, g, ensure_ascii=False, separators=(",", ":"))
print(json.dumps(ut["antal"], ensure_ascii=False), "→", UT)
