// Kunskapsbasen som agenten säljer. Varje term: kort förklaring + exempel från bygget.
// Lägg gärna till fler – nyckeln ska vara gemener.

export const byggtermer = {
  "ama": {
    term: "AMA",
    forklaring: "Allmän material- och arbetsbeskrivning. Ett referensverk från Svensk Byggtjänst som beskriver hur material ska vara och hur arbeten ska utföras. Beskrivningar i bygghandlingar hänvisar till AMA-koder.",
    exempel: "I beskrivningen står 'BED.1 Fyllning för grundkonstruktion' – då gäller kraven under den koden i AMA Anläggning."
  },
  "ab 04": {
    term: "AB 04",
    forklaring: "Allmänna bestämmelser för byggnads-, anläggnings- och installationsentreprenader. Standardavtal för utförandeentreprenader där beställaren står för projekteringen.",
    exempel: "Entreprenören bygger efter beställarens ritningar och ansvarar för utförandet, inte för konstruktionen."
  },
  "abt 06": {
    term: "ABT 06",
    forklaring: "Standardavtal för totalentreprenader. Entreprenören ansvarar både för projektering och utförande.",
    exempel: "Beställaren beskriver funktionen ('ett kontor för 50 personer') och entreprenören tar fram ritningarna."
  },
  "armering": {
    term: "Armering",
    forklaring: "Stålstänger eller nät som gjuts in i betong för att ta upp dragkrafter. Betong tål tryck bra men drag dåligt.",
    exempel: "Underkant på en bjälklagsplatta armeras eftersom den dras isär när plattan böjer ner."
  },
  "täckande betongskikt": {
    term: "Täckande betongskikt",
    forklaring: "Avståndet från armeringens yta till betongens yta. Skyddar armeringen mot rost och brand.",
    exempel: "Distanser (pallningsklossar) läggs under armeringsnätet för att få rätt täckskikt, t.ex. 30 mm."
  },
  "bjälklag": {
    term: "Bjälklag",
    forklaring: "Bärande horisontell konstruktion som skiljer två våningsplan åt, alltså golv och tak samtidigt.",
    exempel: "Ett platsgjutet betongbjälklag eller ett träbjälklag med reglar mellan våningarna."
  },
  "grundläggning": {
    term: "Grundläggning",
    forklaring: "Hur byggnaden för ner sina laster i marken – platta på mark, plintar, pålar eller källare.",
    exempel: "På lera längs Göta älv krävs ofta pålning eftersom leran har dålig bärighet."
  },
  "platta på mark": {
    term: "Platta på mark",
    forklaring: "Grundläggning där en betongplatta gjuts direkt på ett isolerat och dränerat underlag.",
    exempel: "Vanligt för villor: makadam, cellplast (EPS) och sedan gjuten armerad platta med kantbalk."
  },
  "pålning": {
    term: "Pålning",
    forklaring: "Pålar slås eller borras ner i marken för att föra ner laster till fast mark eller berg, eller ta dem via friktion.",
    exempel: "Betongpålar slås ner till stopp mot berg under ett flerbostadshus på lerjord."
  },
  "dränering": {
    term: "Dränering",
    forklaring: "System som leder bort vatten från grund och mark så att det inte tränger in eller orsakar tjäle.",
    exempel: "Dräneringsrör i makadambädd runt husgrunden med fall mot dagvattenbrunn."
  },
  "tjäle": {
    term: "Tjäle",
    forklaring: "Frusen mark. Tjällyftning uppstår när vatten i finkornig jord fryser och bildar islinser som lyfter marken.",
    exempel: "Grunden tjälisoleras med markisolering så att marken under inte fryser."
  },
  "makadam": {
    term: "Makadam",
    forklaring: "Krossat berg i en jämn fraktion utan finmaterial, t.ex. 16–32 mm. Dränerande och kapillärbrytande.",
    exempel: "Ett 150 mm kapillärbrytande skikt av makadam under en platta på mark."
  },
  "kapillärbrytande skikt": {
    term: "Kapillärbrytande skikt",
    forklaring: "Lager av grovt material som hindrar markfukt från att sugas upp mot konstruktionen.",
    exempel: "Makadam under betongplattan så att fukt inte vandrar upp i golvet."
  },
  "packning": {
    term: "Packning",
    forklaring: "Material komprimeras med vält eller vibratorplatta för att få högre bärighet och mindre sättningar.",
    exempel: "Fyllningen packas lagervis, ca 30 cm i taget, enligt AMA."
  },
  "sättning": {
    term: "Sättning",
    forklaring: "När marken eller en konstruktion sjunker ihop över tid, ofta på grund av lös jord eller dålig packning.",
    exempel: "Sprickor i en husvägg kan bero på ojämna sättningar i grunden."
  },
  "schakt": {
    term: "Schakt",
    forklaring: "Utgrävning av jord, t.ex. för grund, ledningar eller källare. Även namnet på den grop som bildas.",
    exempel: "Schaktslänten lutas eller spontas så att den inte rasar."
  },
  "spont": {
    term: "Spont",
    forklaring: "Vägg av stål, trä eller betong som håller jord och vatten tillbaka vid djupa schakter.",
    exempel: "Stålspont slås runt en byggrop i stan där det inte finns plats att slänta."
  },
  "formsättning": {
    term: "Formsättning",
    forklaring: "Att bygga formen som betongen gjuts i. Formen avlägsnas (rivs) när betongen härdat.",
    exempel: "Formvirke och plywood till en grundmur som gjuts på plats."
  },
  "gjutning": {
    term: "Gjutning",
    forklaring: "När betong fylls i en form och vibreras så att den blir tät och omsluter armeringen.",
    exempel: "Bjälklaget gjuts med pumpbil och vibreras med stavvibrator."
  },
  "härdning": {
    term: "Härdning",
    forklaring: "Betongens kemiska process när cementen reagerar med vatten och hållfastheten växer.",
    exempel: "Vintergjutning kräver värme och täckning så att betongen inte fryser innan den härdat."
  },
  "hållfasthetsklass": {
    term: "Hållfasthetsklass",
    forklaring: "Anger betongens tryckhållfasthet, t.ex. C30/37 = 30 MPa på cylinder och 37 MPa på kub.",
    exempel: "Konstruktören föreskriver C30/37 för en husgrund."
  },
  "u-värde": {
    term: "U-värde",
    forklaring: "Hur mycket värme som läcker genom en byggdel, i W/m²K. Lägre värde = bättre isolering.",
    exempel: "Ett modernt fönster kan ha U-värde 0,9 W/m²K; ett gammalt tvåglasfönster ca 2,8."
  },
  "köldbrygga": {
    term: "Köldbrygga",
    forklaring: "Del av klimatskalet där värme läcker ut lättare, t.ex. genom bjälklagskanter eller balkonginfästningar.",
    exempel: "En betongbalkong som går rakt igenom väggen blir en köldbrygga."
  },
  "klimatskal": {
    term: "Klimatskal",
    forklaring: "Byggnadens yttre gräns mot uteluften: grund, väggar, tak, fönster och dörrar.",
    exempel: "Ett tätt klimatskal minskar både värmeförluster och fuktproblem."
  },
  "ångspärr": {
    term: "Ångspärr",
    forklaring: "Plastfolie på varma sidan av isoleringen som hindrar fuktig inomhusluft från att tränga in i konstruktionen.",
    exempel: "Ångspärren tejpas i alla skarvar och runt genomföringar."
  },
  "vindskydd": {
    term: "Vindskydd",
    forklaring: "Skikt på kalla sidan av isoleringen som hindrar vind från att blåsa genom men släpper ut fukt.",
    exempel: "Vindskyddsskivor av gips eller boards bakom fasadpanelen."
  },
  "luftspalt": {
    term: "Luftspalt",
    forklaring: "Ventilerad spalt bakom fasad eller under tak som låter fukt torka ut.",
    exempel: "Läkt ger en luftspalt på ca 25 mm bakom träpanelen."
  },
  "regel": {
    term: "Regel",
    forklaring: "Virke i en stomme, t.ex. väggreglar som bär och ger plats för isolering.",
    exempel: "45×170 reglar c/c 600 i en yttervägg."
  },
  "c/c": {
    term: "c/c (centrum-centrum)",
    forklaring: "Avståndet mellan mittpunkterna på t.ex. reglar, balkar eller armeringsjärn.",
    exempel: "Reglar c/c 600 betyder 600 mm mellan regelns mitt och nästa regels mitt."
  },
  "bärande vägg": {
    term: "Bärande vägg",
    forklaring: "Vägg som tar last från bjälklag eller tak och för ner den till grunden.",
    exempel: "En bärande vägg får inte tas bort utan konstruktörens beräkning och ofta en balk."
  },
  "takstol": {
    term: "Takstol",
    forklaring: "Prefabricerad fackverkskonstruktion i trä som bär yttertaket.",
    exempel: "Takstolar levereras till bygget och monteras c/c 1200."
  },
  "takfot": {
    term: "Takfot",
    forklaring: "Takets nedre kant där det möter ytterväggen, ofta med utstick.",
    exempel: "Hängrännor monteras vid takfoten."
  },
  "nockhöjd": {
    term: "Nockhöjd",
    forklaring: "Höjd till takets högsta punkt (nocken). Används i detaljplaner och bygglov.",
    exempel: "Detaljplanen tillåter högst 8,5 m nockhöjd."
  },
  "bygglov": {
    term: "Bygglov",
    forklaring: "Tillstånd från kommunen enligt plan- och bygglagen (PBL) för att bygga nytt, bygga till eller ändra användning.",
    exempel: "En tillbyggnad på villan kräver bygglov och sedan startbesked innan arbetet börjar."
  },
  "startbesked": {
    term: "Startbesked",
    forklaring: "Kommunens besked att byggarbetet får påbörjas. Kommer efter bygglov och tekniskt samråd.",
    exempel: "Att börja bygga utan startbesked ger byggsanktionsavgift."
  },
  "kontrollplan": {
    term: "Kontrollplan",
    forklaring: "Plan för vilka kontroller som ska göras under bygget, av vem och hur.",
    exempel: "Kontroll av fuktmätning innan golvläggning skrivs in i kontrollplanen."
  },
  "slutbesked": {
    term: "Slutbesked",
    forklaring: "Kommunens besked att byggnaden får tas i bruk.",
    exempel: "Man får inte flytta in förrän slutbesked finns."
  },
  "ka": {
    term: "KA (kontrollansvarig)",
    forklaring: "Certifierad person som hjälper byggherren att se till att kontrollplanen följs och lagkrav uppfylls.",
    exempel: "KA deltar på tekniskt samråd och slutsamråd."
  },
  "bas-p": {
    term: "BAS-P",
    forklaring: "Byggarbetsmiljösamordnare för planering och projektering. Ansvarar för arbetsmiljöplanen inför bygget.",
    exempel: "BAS-P ser till att risker som fallrisk planeras bort redan i ritningarna."
  },
  "bas-u": {
    term: "BAS-U",
    forklaring: "Byggarbetsmiljösamordnare för utförande. Samordnar arbetsmiljön på arbetsplatsen.",
    exempel: "BAS-U håller skyddsronder och uppdaterar arbetsmiljöplanen."
  },
  "arbetsmiljöplan": {
    term: "Arbetsmiljöplan",
    forklaring: "Dokument som beskriver hur arbetsmiljön ska ordnas på bygget, inklusive riskfyllda arbeten.",
    exempel: "Arbeten med fallrisk över 2 m ska finnas med i arbetsmiljöplanen."
  },
  "ata": {
    term: "ÄTA",
    forklaring: "Ändrings-, tilläggs- och avgående arbeten. Arbeten som avviker från det som ingick i kontraktet.",
    exempel: "Beställaren vill ha ett extra fönster – det blir en ÄTA som ska prissättas och godkännas."
  },
  "ue": {
    term: "UE (underentreprenör)",
    forklaring: "Företag som anlitas av huvudentreprenören för en del av arbetet.",
    exempel: "Elfirman är UE till byggföretaget."
  },
  "tidplan": {
    term: "Tidplan",
    forklaring: "Plan över när aktiviteter i projektet ska göras, ofta som Gantt-schema.",
    exempel: "Gjutning av bjälklag plan 2 ligger vecka 14 i tidplanen."
  },
  "etablering": {
    term: "Etablering",
    forklaring: "Att sätta upp arbetsplatsen: bodar, staket, el, vatten, upplag och kranar.",
    exempel: "APD-planen visar var bodar och kran står vid etableringen."
  },
  "apd-plan": {
    term: "APD-plan",
    forklaring: "Arbetsplatsdispositionsplan. Ritning över hur byggarbetsplatsen är organiserad.",
    exempel: "Visar in- och utfart, upplag, bodar, kranens räckvidd och avfallssortering."
  },
  "fuktmätning": {
    term: "Fuktmätning",
    forklaring: "Mätning av relativ fuktighet (RF) i betong innan golv läggs, så att golvet inte tar skada.",
    exempel: "RBK-auktoriserad fuktmätare mäter att RF ligger under golvleverantörens gräns, t.ex. 85 %."
  },
  "egenkontroll": {
    term: "Egenkontroll",
    forklaring: "Kontroll som entreprenören själv gör och dokumenterar för att visa att arbetet uppfyller kraven.",
    exempel: "Snickaren fyller i en checklista för tätskikt i badrummet."
  },
  "besiktning": {
    term: "Besiktning",
    forklaring: "Opartisk granskning av att entreprenaden är utförd enligt kontraktet. Slutbesiktning avgör om den godkänns.",
    exempel: "Besiktningsmannen noterar fel som måste åtgärdas innan entreprenaden godkänns."
  }
};

// Gör 'äta' sökbar också
byggtermer["äta"] = byggtermer["ata"];

export function sokTerm(fraga) {
  if (!fraga) return null;
  const q = fraga.trim().toLowerCase();
  if (byggtermer[q]) return byggtermer[q];
  // Matcha på visningsnamnet, t.ex. "kontrollansvarig" -> "KA (kontrollansvarig)"
  const traff = Object.values(byggtermer).find(t => {
    const namn = t.term.toLowerCase();
    const inom = (namn.match(/\((.*)\)/) || [])[1];
    return namn === q || namn.split(" (")[0] === q || inom === q;
  });
  if (traff) return traff;
  // Delmatchning bara för längre sökord (minst 5 tecken), så "kantbalk" inte blir "KA"
  if (q.length < 5) return null;
  const nyckel = Object.keys(byggtermer).find(k => k.length >= 5 && (k.includes(q) || q.includes(k)));
  return nyckel ? byggtermer[nyckel] : null;
}

export function allaTermer() {
  return [...new Set(Object.values(byggtermer).map(t => t.term))].sort((a, b) => a.localeCompare(b, "sv"));
}
