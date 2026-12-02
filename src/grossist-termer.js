// Grossistens sortiment: termer som säljaragenten INTE har från början.
// Säljaren köper dessa billigt och säljer dem vidare.

export const grossistTermer = {
  "tätskikt": { term: "Tätskikt", forklaring: "Vattentätt skikt i våtrum, under kakel eller matta, som hindrar vatten från att nå konstruktionen.", exempel: "Rollat tätskikt med förstärkningsremsa i hörn och runt golvbrunn, utfört enligt branschregler (t.ex. BBV)." },
  "geotextil": { term: "Geotextil", forklaring: "Duk av syntetfiber som separerar jordlager, filtrerar vatten eller förstärker marken.", exempel: "Geotextil läggs mellan lera och makadam så att materialen inte blandas." },
  "lättklinker": { term: "Lättklinker", forklaring: "Lätt, isolerande ballast av bränd lera (kulor). Används som fyllning och isolering.", exempel: "Lättklinker som lätt fyllning på dålig mark för att minska lasten." },
  "brandcell": { term: "Brandcell", forklaring: "Avgränsad del av en byggnad där en brand ska kunna begränsas under en viss tid.", exempel: "Varje lägenhet är en egen brandcell i klass EI 60." },
  "ei 60": { term: "EI 60", forklaring: "Brandteknisk klass: konstruktionen håller integritet (E) och isolering (I) i 60 minuter.", exempel: "Dörren till trapphuset ska vara EI 60." },
  "rei 60": { term: "REI 60", forklaring: "Bärförmåga (R), integritet (E) och isolering (I) i 60 minuter vid brand.", exempel: "Bärande väggar mellan lägenheter kan kräva REI 60." },
  "fogband": { term: "Fogband", forklaring: "Expanderande tätningsband för fogar, t.ex. runt fönster, som tätar mot luft och slagregn.", exempel: "Fogbandet monteras i karmens ytterkant innan fönstret sätts." },
  "drevning": { term: "Drevning", forklaring: "Isolering och tätning av springan mellan fönster/dörr och vägg.", exempel: "Fönstret drevas med mineralull och tätas på insidan med fogmassa." },
  "hammarband": { term: "Hammarband", forklaring: "Horisontellt virke överst i en regelvägg som bär takstolar eller bjälkar.", exempel: "Takstolarna spikas fast i hammarbandet med spikplåt." },
  "syll": { term: "Syll", forklaring: "Nedersta horisontella virket i en regelvägg, ligger mot grunden.", exempel: "Syllen läggs på syllisolering för att bryta fukt från betongen." },
  "kantbalk": { term: "Kantbalk", forklaring: "Förtjockad, armerad kant runt en platta på mark som tar laster från väggarna.", exempel: "Kantbalken isoleras med L-element av cellplast." },
  "sprängning": { term: "Sprängning", forklaring: "Losshållning av berg med sprängämnen, utförs av certifierad bergsprängare.", exempel: "Före sprängning görs riskanalys och syn av grannhus." },
  "frostfritt djup": { term: "Frostfritt djup", forklaring: "Djup där marken inte fryser vintertid. Ledningar och grunder läggs där eller isoleras.", exempel: "Vattenledningar läggs på frostfritt djup, ofta 1,5–2 m i Sverige." },
  "dagvatten": { term: "Dagvatten", forklaring: "Regn- och smältvatten från tak och hårdgjorda ytor.", exempel: "Stuprören kopplas till dagvattenledning eller fördröjs i makadammagasin." },
  "ledningsrätt": { term: "Ledningsrätt", forklaring: "Rätt för t.ex. ett elbolag att ha ledningar på någon annans fastighet.", exempel: "Kolla ledningsrätter innan schakt så att du inte gräver av kablar." },
  "rot-avdrag": { term: "ROT-avdrag", forklaring: "Skattereduktion för arbetskostnad vid reparation, ombyggnad och tillbyggnad av bostad.", exempel: "Kunden drar av en del av arbetskostnaden direkt på fakturan." },
  "omvänd byggmoms": { term: "Omvänd byggmoms", forklaring: "Köparen redovisar momsen i stället för säljaren vid byggtjänster mellan byggföretag.", exempel: "UE fakturerar huvudentreprenören utan moms med hänvisning till omvänd skattskyldighet." },
  "personalliggare": { term: "Personalliggare", forklaring: "Elektronisk liggare över alla som arbetar på ett byggarbetsplats, krav från Skatteverket.", exempel: "Alla checkar in med ID06-kort när de kommer till bygget." },
  "id06": { term: "ID06", forklaring: "Branschens ID-kort som visar vem man är och vilket företag man jobbar för.", exempel: "ID06-kortet används för att registrera sig i personalliggaren." }
};

export function grossistSok(fraga) {
  const q = (fraga || "").trim().toLowerCase();
  return grossistTermer[q] || null;
}
