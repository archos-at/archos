import type { KnowledgeCopy, KnowledgeEntry, Source } from '../../lib/knowledge';

const bg = 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrBgld&Gesetzesnummer=10000504';
const edition = 'Fassung vom 25.12.2026';

const sources: Source[] = [
  { title: 'Burgenländisches Baugesetz 1997', passage: '§§ 1, 15 bis 18d, 20', edition, url: bg },
  { title: 'Burgenländisches Baugesetz 1997', passage: '§§ 2, 3a, 5, 14, 19, 21, 23a, 24, 24a, 27, 30, 35', edition, url: bg },
  { title: 'Burgenländische Bauverordnung 2008', passage: '§§ 30, 34f, 35, 36, 38, 40', edition, url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrBgld&Gesetzesnummer=20000684' },
  { title: 'Burgenländisches Raumplanungsgesetz 2019', passage: '§ 50', edition, url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrBgld&Gesetzesnummer=20001224' },
  { title: 'LGBl. für das Burgenland Nr. 87/2026, Änderung des Raumplanungsgesetzes', url: 'https://www.ris.bka.gv.at/eli/lgbl/BU/2026/87/20261221' },
  { title: 'LGBl. für das Burgenland Nr. 79/2026, Sammelgesetz zur Gebäuderichtlinie', url: 'https://www.ris.bka.gv.at/eli/lgbl/BU/2026/79/20261123' },
  { title: 'LGBl. für das Burgenland Nr. 75/2026, Änderung der Bauverordnung', url: 'https://www.ris.bka.gv.at/eli/lgbl/BU/2026/75/20261104' },
  { title: 'LGBl. für das Burgenland Nr. 72/2026, Änderung des Raumplanungsgesetzes', url: 'https://www.ris.bka.gv.at/eli/lgbl/BU/2026/72/20261028' },
  { title: 'LGBl. für das Burgenland Nr. 106/2025, Zweites Erneuerbaren-Ausbau-Gesetz', url: 'https://www.ris.bka.gv.at/eli/lgbl/BU/2025/106/20251229' },
  { title: 'Digitaler Flächenwidmungsplan, GeoDaten Burgenland', url: 'https://geodaten.bgld.gv.at/de/home.html' },
];

const de: KnowledgeCopy = {
  title: 'Burgenländisches Baugesetz: Baurecht Burgenland',
  description:
    'Baurecht im Burgenland mit Stand 2026: Baubewilligung, geringfügige Bauvorhaben, Abstände, Fristen und welche OIB-Richtlinien gelten. Mit §§ und Quellen.',
  name: 'Burgenland',
  heading: 'Baurecht im Burgenland.',
  answer:
    'Das Baurecht im Burgenland steht vor allem im Burgenländischen Baugesetz 1997, zuletzt geändert durch das LGBl. Nr. 79/2026. Die Burgenländische Bauverordnung 2008 macht die OIB-Richtlinien 1 bis 5, Ausgabe 2019, seit 10. April 2021 verbindlich und die OIB-Richtlinie 6, Ausgabe 2025, seit 5. November 2026.',
  drawing: 'Österreichkarte, Burgenland hervorgehoben.',
  blocks: [
    {
      kind: 'rows',
      title: 'Welche Gesetze gehören zum Baurecht im Burgenland?',
      rows: [
        { key: 'Burgenländisches Baugesetz 1997', value: 'Bauverfahren, Parteien, Abstände und die Aufsicht über die Ausführung.' },
        { key: 'Burgenländische Bauverordnung 2008', value: 'Technische Anforderungen, macht die [OIB-Richtlinien](glossary/oib-richtlinien) verbindlich und regelt Stellplätze.' },
        { key: 'Burgenländisches Raumplanungsgesetz 2019', value: 'Flächenwidmung, [Bebauungsplan](glossary/bebauungsplan) und Bebauungsrichtlinien.' },
        { key: 'Heizungs- und Klimaanlagengesetz', value: 'Landesgesetz für Heizungs- und Klimaanlagen, zuletzt mit dem LGBl. Nr. 79/2026 angepasst.' },
      ],
      cite: [0, 2, 3, 5],
    },
    {
      kind: 'rows',
      title: 'Was hat sich im Burgenland 2025 und 2026 geändert?',
      intro: 'Neu ist eine Pflicht zu Solaranlagen, soweit technisch, wirtschaftlich und funktional machbar: ab 2027 auf neuen Nichtwohngebäuden über 250 m², ab 2028 bei größeren Renovierungen und bestimmten bewilligungspflichtigen Arbeiten an Nichtwohngebäuden über 500 m², ab 2030 auf neuen Wohngebäuden und neuen angebauten überdachten Parkplätzen (§ 34f Bauverordnung). Für Verfahren, die am 31. Dezember davor schon anhängig sind, gilt die jeweilige Stufe nicht (§ 35 Abs. 20 Baugesetz).',
      rows: [
        { key: 'LGBl. Nr. 87/2026, seit 22. Dezember 2026', value: 'Raumplanungsgesetz: neue Regeln für Standorte von Rechenzentren.' },
        { key: 'LGBl. Nr. 79/2026, seit 24. November 2026', value: 'Baugesetz an die EU-Gebäuderichtlinie angepasst, mit neuen Begriffen und Renovierungspass.' },
        { key: 'LGBl. Nr. 75/2026, seit 5. November 2026', value: 'Bauverordnung: OIB-Richtlinie 6, Ausgabe 2025, Solarenergie, Ladepunkte und Fahrradabstellplätze.' },
        { key: 'LGBl. Nr. 72/2026, seit 29. Oktober 2026', value: 'Änderung des Raumplanungsgesetzes, unter anderem zu Vereinbarungen mit Grundeigentümern.' },
        { key: 'LGBl. Nr. 106/2025, seit 30. Dezember 2025', value: 'Verfahren für erneuerbare Energie und Bewilligung von Solaranlagen.' },
      ],
      cite: [4, 5, 6, 7, 8, 2, 1],
    },
    {
      kind: 'table',
      title: 'Was braucht eine Baubewilligung, was nur eine Mitteilung?',
      intro: 'Das Baugesetz kennt zwei Arten von Bauvorhaben: geringfügige und bewilligungspflichtige (§ 15).',
      head: ['Verfahren', 'Typische Fälle', 'Stelle'],
      rows: [
        ['Baubewilligung', 'Alle Bauvorhaben und Verwendungszweckänderungen, die nicht geringfügig sind, etwa Neubau, Zubau und Umbau. Solaranlagen, an baulichen Anlagen oder freistehend, soweit das Gesetz sie nicht ausnimmt.', '§§\u00a017, 18d'],
        ['Geringfügig, schriftliche Mitteilung', 'Freistehende Bauten und Gebäude bis 20 m² Brutto-Grundfläche im Bauland und in Hausgärten. Einfriedungen bis 2 m. Fenstertausch, nachträgliche Wärmedämmung, Dachsanierung. Balkon- und Loggienverglasung. Pool bis 50 m² Wasserfläche und 1,8 m durchschnittlicher Tiefe. Wärmepumpe im Freien und Klimaanlage bis 35 dB.', '§\u00a016'],
        ['Abbruch allein', 'Schriftlich mitteilen, mit Zustimmung der unmittelbaren Anrainer. Verlangt die Behörde nicht binnen vier Wochen eine Bewilligung, darf abgebrochen werden.', '§\u00a020'],
        ['Außerhalb des Gesetzes', 'Sonnenkollektoren bis 20 kW und Photovoltaik bis 20 kWp in Gebäudeklasse 1 bis 3, an Dach oder Wand anliegend oder bis 15 Grad aufgeständert und höchstens 30 cm abstehend, Markisen, Außenjalousien, unüberdachte Pergolen, Hochbeete, Ladestationen.', '§\u00a01 Abs. 2'],
      ],
      note: 'Geringfügig ist ein Vorhaben nur, wenn baupolizeiliche Interessen nicht wesentlich beeinträchtigt werden. Die Mitteilung muss spätestens 14 Tage vor Baubeginn bei der Behörde sein. Im Zweifel stellt die Behörde fest, was gilt (§ 16 Abs. 1 und 2).',
      cite: [0],
    },
    {
      kind: 'steps',
      title: 'Wie läuft ein Bauverfahren im Burgenland ab?',
      intro: 'Baubehörde erster Instanz ist der Bürgermeister, zweiter Instanz der Gemeinderat. Für Eisenstadt und Rust gilt in bestimmten Fällen der Magistrat, in zweiter Instanz der Stadtsenat (§ 30).',
      steps: [
        { title: 'Grundlagen erfragen', text: 'Vor Planungsbeginn hat der Bauwerber bei der Baubehörde Flächenwidmung, Bebauungsplan, Bebauungsweise und Abstände zu erfragen (§ 14).' },
        { title: 'Einreichen', text: 'Lageplan 1:200 oder 1:500, Pläne 1:100 oder 1:50 und Baubeschreibung dreifach, Grundbuchsauszug, Verzeichnis der Nachbarn und Energieausweis. Ein befugter Planverfasser unterfertigt (§ 17). Siehe [Einreichplan](glossary/einreichplan).' },
        { title: 'Nachbarn beteiligen', text: 'Nachbarn sind Eigentümer von Grundstücken, die weniger als 15 m von den Fronten des Baus entfernt sind (§ 21). Liegen alle Zustimmungen vor und spricht sonst nichts für eine Verhandlung, entscheidet die Behörde binnen acht Wochen ab vollständigen Unterlagen (§ 17 Abs. 4).' },
        { title: 'Verhandlung', text: 'Fehlen Zustimmungen, gibt es eine mündliche Verhandlung und binnen drei Monaten einen Bescheid (§ 18). Übergangene Parteien können bis vier Wochen nach Baubeginn ihre Rechte geltend machen (§ 21 Abs. 6).' },
        { title: 'Bauen', text: 'Die Bewilligung erlischt ohne Baubeginn binnen zwei Jahren ab Rechtskraft oder ohne Fertigstellung binnen fünf Jahren ab Beginn (§ 19). Den Beginn anzeigen. Neubau, Zubau und Umbau von Gebäuden mit mehr als 200 m² Nutzfläche, bei Wohngebäuden Wohnnutzfläche, brauchen einen Bauführer (§ 24a).' },
        { title: 'Fertigstellung', text: 'Anzeige mit Schlussüberprüfungsprotokoll einer befugten Fachkraft, die nicht an der Ausführung beteiligt war. Vorher darf das Gebäude nicht benützt werden (§ 27).' },
      ],
      cite: [1, 0],
    },
    {
      kind: 'rows',
      title: 'Welche OIB-Richtlinien und Sonderregeln gelten im Burgenland?',
      intro: 'Die Richtlinien 1 bis 5 liegen noch in der Ausgabe 2019 zugrunde, anders als etwa in Wien und Niederösterreich. Abweichungen sind möglich, wenn das gleiche Schutzniveau nachgewiesen wird oder die Anforderungen im Einzelfall trotzdem erfüllt sind (§ 36 Abs. 4 und 5 Bauverordnung).',
      rows: [
        { key: 'Stellplätze', value: 'Bei Wohngebäuden je Wohneinheit mindestens ein Stellplatz oder eine Garage, außer die Errichtung ist dort unmöglich oder unangemessen teuer (§ 40).' },
        { key: 'Barrierefreiheit', value: 'Die Verordnung zählt Bauten auf, die barrierefrei sein müssen, darunter öffentliche Gebäude, Hotels und sonstige allgemein zugängliche Bauten für mindestens 50 Besucherinnen und Besucher (§ 30). Siehe [Barrierefreiheit](glossary/barrierefreiheit).' },
        { key: 'Toiletten', value: 'In öffentlichen Gebäuden und Gaststätten getrennt nach Geschlechtern, je 50 Frauen und je 100 Männer mindestens ein Klosett, je 50 Männer zusätzlich ein Pissoir. Je nach Verwendungszweck sind Abweichungen zulässig (§ 38).' },
        { key: 'Denkmalschutz', value: 'Bei Änderungen an denkmalgeschützten Bauten kann die Behörde Ausnahmen zulassen, etwa bei Brandschutz, Raumhöhe und Barrierefreiheit. Voraussetzung ist, dass die Einhaltung aus Denkmalschutzgründen unmöglich oder unverhältnismäßig teuer ist und die Sicherheit nicht gefährdet wird (§ 3a Baugesetz).' },
      ],
      cite: [2, 1],
    },
    {
      kind: 'rows',
      title: 'Welche Begriffe sind im Burgenland besonders?',
      rows: [
        { key: 'Bebauungsweise', value: 'Ohne Bebauungsplan oder Richtlinien: geschlossen, halboffen oder offen. Zu seitlichen Grenzen, soweit nicht angebaut wird, mindestens 3 m, hinten mindestens 3 m, außer das Grundstück grenzt an mehr als einer Seite an öffentliche Verkehrsflächen. Offene Bebauung braucht 15 m Grundstücksbreite (§ 5). Siehe [Abstandsflächen](glossary/abstandsflaechen).' },
        { key: 'Nebengebäude', value: 'Nicht zum Wohnen bestimmte, untergeordnete Gebäude wie Geräteschuppen. In der seitlichen und hinteren Abstandsfläche bis 3 m Außenwandhöhe und 45 Grad Dachneigung zulässig (§§ 2 Abs. 9, 5 Abs. 2).' },
        { key: 'Bebauungsrichtlinien', value: 'Wo kein Bebauungsplan gilt, legt der Gemeinderat die Grundsätze der Bebauung durch Verordnung fest (§ 50 Raumplanungsgesetz).' },
        { key: 'Rechtmäßiger Bestand', value: 'Ein vor 1970 errichtetes Bauwerk ohne nachweisbare Bewilligung gilt als rechtmäßig (§ 23a). Auf Antrag stellt die Behörde das mit Bescheid fest. Mehr als geringfügige spätere Änderungen und alle nach dem 31. Jänner 1998 brauchen eine nachträgliche Bewilligung.' },
      ],
      cite: [1, 3],
    },
    {
      kind: 'text',
      title: 'Wo finden Sie den Flächenwidmungsplan?',
      paragraphs: [
        'GeoDaten Burgenland führt den digitalen Flächenwidmungsplan, die Seite steht bei den Quellen. Die Grundlagen für Ihr Grundstück gibt Ihnen die Baubehörde der Gemeinde auf Verlangen auch schriftlich.',
      ],
      cite: [9, 1],
    },
  ],
  product:
    '{name} beantwortet Fragen zum burgenländischen Baurecht und zu den OIB-Richtlinien mit Fundstellen, die sich im Original öffnen. Bundesland, Gebäudeklasse und Nutzungen kommen aus dem Projekt. Über das Ansuchen entscheidet weiterhin die Behörde.',
  faq: [
    {
      q: 'Welche OIB-Richtlinien gelten im Burgenland?',
      a: 'Die OIB-Richtlinien 1 bis 5 in der Ausgabe 2019 seit 10. April 2021 und die OIB-Richtlinie 6 in der Ausgabe 2025 seit 5. November 2026, jeweils nach der Burgenländischen Bauverordnung 2008.',
    },
    {
      q: 'Was ist im Burgenland ein geringfügiges Bauvorhaben?',
      a: 'Instandsetzungen und kleine Vorhaben ohne wesentliche Wirkung auf baupolizeiliche Interessen, etwa ein freistehendes Gebäude bis 20 m² Brutto-Grundfläche. Statt eines Bauverfahrens genügt eine Mitteilung spätestens 14 Tage vor Baubeginn (§ 16).',
    },
    {
      q: 'Wie weit muss man im Burgenland von der Grundstücksgrenze bauen?',
      a: 'Ohne Bebauungsplan oder Bebauungsrichtlinien grundsätzlich mindestens 3 m zur hinteren Grenze und bei offener Bauweise zu beiden Seiten, halboffen zu einer Seite (§ 5). Nebengebäude bis 3 m Wandhöhe dürfen in die seitliche und hintere Abstandsfläche.',
    },
    {
      q: 'Wie lange gilt eine Baubewilligung im Burgenland?',
      a: 'Sie erlischt, wenn nicht binnen zwei Jahren ab Rechtskraft begonnen oder nicht binnen fünf Jahren ab Beginn fertiggestellt wird. Die Frist kann in begründeten Fällen verlängert werden (§ 19).',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Burgenland Building Act: building law',
  description:
    'Building law in Burgenland in 2026: building permits, minor projects, setbacks, deadlines and which OIB guidelines apply. With sections and official sources.',
  name: 'Burgenland',
  heading: 'Building law in Burgenland.',
  answer:
    'Building law in Burgenland sits mainly in the Burgenland Building Act 1997 (Burgenländisches Baugesetz), last amended by gazette LGBl. No. 79/2026. The Burgenland Building Ordinance 2008 (Burgenländische Bauverordnung 2008) makes OIB Guidelines 1 to 5, 2019 edition, binding since 10 April 2021 and OIB Guideline 6, 2025 edition, since 5 November 2026.',
  drawing: 'Map of Austria with Burgenland highlighted.',
  blocks: [
    {
      kind: 'rows',
      title: 'Which laws make up building law in Burgenland?',
      rows: [
        { key: 'Burgenländisches Baugesetz 1997', value: 'Building procedure, parties, distances and supervision of works.' },
        { key: 'Burgenländische Bauverordnung 2008', value: 'Technical requirements, makes the [OIB guidelines](glossary/oib-richtlinien) binding and regulates parking.' },
        { key: 'Spatial Planning Act 2019 (Burgenländisches Raumplanungsgesetz)', value: 'Zoning, [development plan](glossary/bebauungsplan) and development guidelines.' },
        { key: 'Heating and Air Conditioning Act (Heizungs- und Klimaanlagengesetz)', value: 'State law on heating and air conditioning systems, last adjusted by LGBl. No. 79/2026.' },
      ],
      cite: [0, 2, 3, 5],
    },
    {
      kind: 'rows',
      title: 'What changed in Burgenland in 2025 and 2026?',
      intro: 'New is a duty to install solar systems where technically, economically and functionally feasible: from 2027 on new non-residential buildings over 250 m², from 2028 on major renovations and certain works needing a permit on non-residential buildings over 500 m², from 2030 on new housing and new attached roofed car parks (§ 34f of the ordinance). A stage does not apply to procedures already pending on the preceding 31 December (§ 35(20) of the Act).',
      rows: [
        { key: 'LGBl. No. 87/2026, since 22 December 2026', value: 'Spatial Planning Act: new rules on sites for data centres.' },
        { key: 'LGBl. No. 79/2026, since 24 November 2026', value: 'Building Act adjusted to the EU Buildings Directive, with new definitions and the renovation passport.' },
        { key: 'LGBl. No. 75/2026, since 5 November 2026', value: 'Building ordinance: OIB Guideline 6, 2025 edition, solar energy, charging points and bicycle parking.' },
        { key: 'LGBl. No. 72/2026, since 29 October 2026', value: 'Amendment to the Spatial Planning Act, among other things on agreements with landowners.' },
        { key: 'LGBl. No. 106/2025, since 30 December 2025', value: 'Procedures for renewable energy and permits for solar systems.' },
      ],
      cite: [4, 5, 6, 7, 8, 2, 1],
    },
    {
      kind: 'table',
      title: 'What needs a building permit, what only a written notice?',
      intro: 'The Act has two categories of building work, minor projects and projects needing a permit (§ 15).',
      head: ['Route', 'Typical cases', 'Section'],
      rows: [
        ['Building permit', 'All projects and changes of use that are not minor, such as new buildings, extensions and conversions. Solar systems, on structures or free-standing, unless the Act excludes them.', '§§\u00a017, 18d'],
        ['Minor project, written notice', 'Free-standing structures and buildings up to 20 m² gross floor area on building land and in house gardens. Fences up to 2 m. Window replacement, retrofit insulation, roof refurbishment. Glazing of balconies and loggias. Pool up to 50 m² water surface and 1.8 m average depth. Outdoor heat pump and air conditioning up to 35 dB.', '§\u00a016'],
        ['Demolition alone', 'Give written notice with the consent of the directly adjoining owners. If the authority does not ask for a permit within four weeks, you may demolish.', '§\u00a020'],
        ['Outside the Act', 'Solar thermal up to 20 kW and photovoltaics up to 20 kWp in building classes 1 to 3, flush with roof or wall or raised by up to 15 degrees and standing off no more than 30 cm, awnings, external blinds, open pergolas, raised beds, charging stations.', '§\u00a01(2)'],
      ],
      note: 'A project is minor only if it does not substantially affect building police interests. The notice must reach the authority at least 14 days before work starts. In case of doubt the authority determines which applies (§ 16(1) and (2)).',
      cite: [0],
    },
    {
      kind: 'steps',
      title: 'How does a building procedure in Burgenland run?',
      intro: 'The first-instance building authority is the mayor, the second the municipal council. In Eisenstadt and Rust certain cases go to the city administration and, on appeal, the city senate (§ 30).',
      steps: [
        { title: 'Ask for the parameters', text: 'Before planning starts, the client has to ask the building authority for zoning, development plan, building pattern and distances (§ 14).' },
        { title: 'Apply', text: 'Site plan 1:200 or 1:500, drawings 1:100 or 1:50 and building description in triplicate, land register extract, list of neighbours and energy performance certificate. An authorised planner signs (§ 17). See [submission drawings](glossary/einreichplan).' },
        { title: 'Involve neighbours', text: 'Neighbours own plots less than 15 m from the fronts of the building (§ 21). With all their consents and nothing else calling for a hearing, the authority decides within eight weeks of complete documents (§ 17(4)).' },
        { title: 'Hearing', text: 'If consents are missing, there is an oral hearing and a ruling within three months (§ 18). Parties who were passed over can assert their rights up to four weeks after work starts (§ 21(6)).' },
        { title: 'Build', text: 'The permit lapses if work does not start within two years of becoming final or is not finished within five years of the start (§ 19). Report the start. New buildings, extensions and conversions of buildings with more than 200 m² of usable floor area, for housing residential floor area, need a site manager (§ 24a).' },
        { title: 'Completion', text: 'Notice with a final inspection record by an authorised expert who took no part in the works. The building may not be used before that (§ 27).' },
      ],
      cite: [1, 0],
    },
    {
      kind: 'rows',
      title: 'Which OIB guidelines and special rules apply in Burgenland?',
      intro: 'Guidelines 1 to 5 are still based on the 2019 edition, unlike in Vienna and Lower Austria. Departures are possible if the same level of protection is shown or the requirements are still met in the individual case (§ 36(4) and (5) of the ordinance).',
      rows: [
        { key: 'Parking', value: 'In residential buildings at least one space or garage per flat, unless building it on the site is impossible or unreasonably expensive (§ 40).' },
        { key: 'Barrier-free access', value: 'The ordinance lists buildings that must be barrier-free, among them public buildings, hotels and other publicly accessible buildings for at least 50 visitors (§ 30). See [barrier-free access](glossary/barrierefreiheit).' },
        { key: 'Toilets', value: 'In public buildings and restaurants separate by sex, at least one WC per 50 women and per 100 men, plus one urinal per 50 men. Departures are allowed depending on the use of the building (§ 38).' },
        { key: 'Listed buildings', value: 'For changes to listed structures the authority can allow exceptions, for example on fire safety, room height and barrier-free access. Compliance must be impossible or disproportionately expensive for reasons of monument protection, and safety must not be endangered (§ 3a of the Act).' },
      ],
      cite: [2, 1],
    },
    {
      kind: 'rows',
      title: 'Which terms are particular to Burgenland?',
      rows: [
        { key: 'Building pattern (Bebauungsweise)', value: 'Without a development plan or guidelines: closed, semi-open or open. At least 3 m to side boundaries where you do not build against them, and at least 3 m to the rear unless public roads border the plot on more than one side. Open building needs a plot 15 m wide (§ 5). See [setback areas](glossary/abstandsflaechen).' },
        { key: 'Outbuilding (Nebengebäude)', value: 'A subordinate building not meant for living, such as a tool shed. Allowed in side and rear setbacks up to 3 m external wall height and a roof pitch of 45 degrees (§§ 2(9), 5(2)).' },
        { key: 'Development guidelines (Bebauungsrichtlinien)', value: 'Where there is no development plan, the municipal council sets the principles of development by ordinance (§ 50 Spatial Planning Act).' },
        { key: 'Lawful existing stock (rechtmäßiger Bestand)', value: 'A structure built before 1970 with no provable permit counts as lawful (§ 23a). On request the authority confirms this by ruling. Later changes that are more than minor, and all after 31 January 1998, need a retrospective permit.' },
      ],
      cite: [1, 3],
    },
    {
      kind: 'text',
      title: 'Where do you find the zoning plan?',
      paragraphs: [
        'GeoDaten Burgenland holds the digital zoning plan, and the page is listed with the sources. The municipal building authority gives you the parameters for your plot, in writing if you ask.',
      ],
      cite: [9, 1],
    },
  ],
  product:
    '{name} answers questions on Burgenland building law and the OIB guidelines with citations that open in the original. State, building class and uses come from the project. The authority still decides on the application.',
  faq: [
    {
      q: 'Which OIB guidelines apply in Burgenland?',
      a: 'OIB Guidelines 1 to 5 in the 2019 edition since 10 April 2021 and OIB Guideline 6 in the 2025 edition since 5 November 2026, each under the Burgenländische Bauverordnung 2008.',
    },
    {
      q: 'What is a minor building project in Burgenland?',
      a: 'Maintenance and small projects without a substantial effect on building police interests, such as a free-standing building up to 20 m² gross floor area. Instead of a procedure, a written notice at least 14 days before work starts is enough (§ 16).',
    },
    {
      q: 'How close to the boundary can you build in Burgenland?',
      a: 'Without a development plan or guidelines at least 3 m to the rear boundary and, in open building, to both sides, semi-open to one side (§ 5). Outbuildings up to 3 m wall height may stand in the side and rear setbacks.',
    },
    {
      q: 'How long is a building permit valid in Burgenland?',
      a: 'It lapses if work does not start within two years of the permit becoming final or is not finished within five years of the start. The period can be extended in justified cases (§ 19).',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['state/niederoesterreich', 'state/wien', 'state/steiermark', 'glossary/abstandsflaechen', 'glossary/bebauungsplan', 'glossary/einreichplan', 'glossary/oib-richtlinien'],
  sources,
  de,
  en,
} satisfies KnowledgeEntry;
