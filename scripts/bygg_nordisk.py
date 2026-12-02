"""
Builds a small data file with company events in Norway and Finland from open bulk files:
  - Norway: Brønnøysundregistrene (Enhetsregisteret, CSV, daily)
  - Finland: PRH / YTJ open data (JSON, daily)
Events: new companies (registered last DAYS days) and bankruptcy, liquidation and
restructuring started last DAYS days.

Privacy: sole proprietorships (NO: ENK) are excluded. No contact details (email/phone) are kept.

Usage: python3 scripts/bygg_nordisk.py enheter.csv.gz fi_all_companies.zip out.json.gz [days]
"""
import csv, datetime, gzip, io, json, sys, zipfile

NO_CSV, FI_ZIP, UT = sys.argv[1], sys.argv[2], sys.argv[3]
DAGAR = int(sys.argv[4]) if len(sys.argv) > 4 else 90
GRANS = (datetime.date.today() - datetime.timedelta(days=DAGAR)).isoformat()

def industry(code):
    try:
        n = int(str(code).replace(".", "")[:2])
    except ValueError:
        return None
    for lo, hi, name in [
        (1, 3, "Agriculture, forestry & fishing"), (5, 9, "Mining"), (10, 33, "Manufacturing"), (35, 35, "Energy"),
        (36, 39, "Water & waste"), (41, 43, "Construction"), (45, 47, "Trade"), (49, 53, "Transport"),
        (55, 56, "Hotels & restaurants"), (58, 63, "IT, media & telecom"), (64, 66, "Finance & insurance"),
        (68, 68, "Real estate"), (69, 75, "Professional services"), (77, 82, "Admin & support services"),
        (84, 84, "Public administration"), (85, 85, "Education"), (86, 88, "Health & social care"),
        (90, 93, "Arts & recreation"), (94, 96, "Other services"),
    ]:
        if lo <= n <= hi:
            return name
    return None

poster = []

# ---------- Norway ----------
with gzip.open(NO_CSV, "rt", encoding="utf-8", newline="") as f:
    for r in csv.DictReader(f):
        if r["organisasjonsform.kode"] in ("ENK", "KBO", "BO"):
            continue  # sole proprietorship (a person) and bankruptcy/estate units are not companies
        if "KONKURSBO" in r["navn"].upper() or "DØDSBO" in r["navn"].upper():
            continue
        reg = r["registreringsdatoenhetsregisteret"] or ""
        handelse = None
        for typ, falt in (("bankruptcy", "konkursdato"), ("liquidation", "underAvviklingDato"),
                          ("restructuring", "underRekonstruksjonsforhandlingDato")):
            if (r.get(falt) or "") >= GRANS:
                handelse = (typ, r[falt])
                break
        ny = reg >= GRANS
        if not ny and not handelse:
            continue
        kod = r["naeringskode1.kode"]
        poster.append({
            "country": "NO", "id": r["organisasjonsnummer"], "name": r["navn"],
            "form": r["organisasjonsform.beskrivelse"], "registered": reg,
            "industryCode": kod or None, "industry": industry(kod), "industryText": r["naeringskode1.beskrivelse"] or None,
            "town": (r["forretningsadresse.poststed"] or r["postadresse.poststed"]).title(),
            "municipality": (r["forretningsadresse.kommune"] or "").title() or None,
            "activity": (r["aktivitet"] or r["vedtektsfestetFormaal"] or "")[:400] or None,
            "new": ny, "event": handelse[0] if handelse else None, "eventDate": handelse[1] if handelse else None,
        })

# ---------- Finland ----------
import ijson
SIT = {"KONK": "bankruptcy", "SELTILA": "liquidation", "SANE": "restructuring"}
def eng(desc_list):
    d = {x.get("languageCode"): x.get("description") for x in (desc_list or [])}
    return d.get("3") or d.get("2") or d.get("1")
with zipfile.ZipFile(FI_ZIP) as z, z.open(z.namelist()[0]) as f:
    for c in ijson.items(f, "item"):
        reg = c.get("registrationDate") or ""
        handelse = None
        for s in c.get("companySituations") or []:
            if s.get("type") in SIT and not s.get("endDate") and (s.get("registrationDate") or "") >= GRANS:
                handelse = (SIT[s["type"]], s["registrationDate"])
                break
        ny = reg >= GRANS
        if not ny and not handelse:
            continue
        namn = next((n["name"] for n in c.get("names") or [] if not n.get("endDate") and n.get("type") == "1"), None) \
            or ((c.get("names") or [{}])[0].get("name"))
        form = next((eng(x.get("descriptions")) for x in c.get("companyForms") or [] if not x.get("endDate")), None)
        mbl = c.get("mainBusinessLine") or {}
        adr = next((a for a in c.get("addresses") or [] if a.get("type") == 1), None) or ((c.get("addresses") or [None])[0])
        town = None
        if adr:
            po = adr.get("postOffices") or []
            town = next((p["city"] for p in po if p.get("languageCode") == "1"), po[0]["city"] if po else None)
        poster.append({
            "country": "FI", "id": c["businessId"]["value"], "name": namn, "form": form, "registered": reg,
            "industryCode": mbl.get("type"), "industry": industry(mbl.get("type")), "industryText": eng(mbl.get("descriptions")),
            "town": town.title() if town else None, "municipality": None, "activity": None,
            "new": ny, "event": handelse[0] if handelse else None, "eventDate": handelse[1] if handelse else None,
        })

poster.sort(key=lambda p: p["eventDate"] or p["registered"], reverse=True)
ut = {
    "created": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
    "from": GRANS,
    "sources": ["Brønnøysundregistrene (NO, open data)", "PRH / YTJ (FI, open data)"],
    "counts": {land: {"new": sum(p["new"] for p in poster if p["country"] == land),
                      **{e: sum(p["event"] == e for p in poster if p["country"] == land) for e in SIT.values()}}
               for land in ("NO", "FI")},
    "records": poster,
}
with gzip.open(UT, "wt", encoding="utf-8") as g:
    json.dump(ut, g, ensure_ascii=False, separators=(",", ":"))
print(json.dumps(ut["counts"]), "→", UT)
