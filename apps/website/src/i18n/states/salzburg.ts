import type { KnowledgeCopy, KnowledgeEntry, Source } from '../../lib/knowledge';

const ris = (abfrage: string, number: number) => `https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=${abfrage}&Gesetzesnummer=${number}`;
const edition = 'Fassung vom 25.12.2026';

const sources: Source[] = [
  { title: 'Baupolizeigesetz 1997 (BauPolG)', passage: '§§ 2 bis 4, 7 bis 12, 17 und 22', edition, url: ris('LrSbg', 10001005) },
  { title: 'Salzburger Bautechnikgesetz 2015', passage: '§ 3', edition, url: ris('LrSbg', 20001000) },
  { title: 'Salzburger Bautechnikverordnung', passage: '§§ 1 bis 5, 9 und Anlage 1', edition: 'LGBl. Nr. 83/2026', url: ris('LrSbg', 20001612) },
  { title: 'Bebauungsgrundlagengesetz (BGG)', passage: '§§ 12 und 25', edition, url: ris('LrSbg', 10000162) },
  { title: 'Salzburger Raumordnungsgesetz 2009', passage: '§§ 27 und 50', edition, url: ris('LrSbg', 20000615) },
  { title: 'LGBl. Nr. 78/2025', passage: 'Übergangsbestimmungen', edition: 'kundgemacht am 30. Juli 2025', url: 'https://www.ris.bka.gv.at/eli/lgbl/SA/2025/78/20250730' },
  { title: 'LGBl. Nr. 79/2026', passage: 'Änderung des Raumordnungsgesetzes 2009', edition: 'kundgemacht am 31. Juli 2026', url: 'https://www.ris.bka.gv.at/eli/lgbl/SA/2026/79/20260731' },
  { title: 'Allgemeines Verwaltungsverfahrensgesetz 1991', passage: '§ 42', edition, url: 'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10005768&Paragraf=42' },
  { title: 'SAGIS, Geoinformationssystem des Landes Salzburg', url: 'https://www.salzburg.gv.at/themen/salzburg/sagis' },
  { title: 'Bau-Delegierungsverordnung', passage: '§§ 1, 2 und Anlage', edition: 'LGBl. Nr. 89/2026', url: ris('LrSbg', 20001509) },
];

const de: KnowledgeCopy = {
  title: 'Bauordnung Salzburg: Baurecht und OIB-Richtlinien',
  description: 'Welche Gesetze in Salzburg anstelle einer Bauordnung gelten, was eine Bewilligung braucht und welche OIB-Richtlinien seit 1. September 2026 binden.',
  name: 'Salzburg',
  heading: 'Die Bauordnung heißt in Salzburg Baupolizeigesetz.',
  answer:
    'Ein Gesetz namens Bauordnung gibt es in Salzburg nicht. Bewilligung und Verfahren regelt das Baupolizeigesetz 1997, die Technik das Bautechnikgesetz 2015 mit der Salzburger Bautechnikverordnung. Diese macht seit 1. September 2026 die OIB-Richtlinien 1 bis 5 in der Ausgabe 2023 verbindlich und die Richtlinie 6 weiterhin in der Ausgabe März 2015, mit den Sonderregeln ihrer Anlage 1.',
  drawing: 'Karte Österreichs, in der das Land Salzburg hervorgehoben ist.',
  blocks: [
    {
      kind: 'rows',
      title: 'Welche Gesetze das Baurecht in Salzburg ausmachen.',
      cite: [0, 1, 2, 3, 4],
      rows: [
        { key: 'Baupolizeigesetz 1997', value: 'Bewilligung, Mitteilung und Anzeige, Verfahren, Baubeginn und Fertigstellung. Es übernimmt, was anderswo die Bauordnung regelt.' },
        {
          key: 'Bautechnikgesetz 2015',
          value: 'Die technischen Anforderungen an Bauwerke, in sieben Gruppen von der Standsicherheit bis zur nachhaltigen Nutzung der natürlichen Ressourcen.',
        },
        {
          key: 'Salzburger Bautechnikverordnung',
          value: 'Macht die [OIB-Richtlinien](glossary/oib-richtlinien) verbindlich, ändert sie in Anlage 1 und regelt Fahrradabstellplätze sowie zwei Dichteboni.',
        },
        { key: 'Bebauungsgrundlagengesetz', value: 'Die Bauplatzerklärung, ohne die keine Baubewilligung ergeht, und die Abstände im Bauplatz.' },
        {
          key: 'Raumordnungsgesetz 2009',
          value: 'Räumliches Entwicklungskonzept, Flächenwidmungsplan und [Bebauungsplan](glossary/bebauungsplan) der Gemeinden.',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'Was sich zuletzt geändert hat.',
      cite: [2, 5, 6],
      rows: [
        {
          key: '1. September 2026',
          value: 'Die neue Salzburger Bautechnikverordnung, LGBl. Nr. 83/2026, ersetzt die Verordnung LGBl. Nr. 55/2016 und die Fahrradabstellplätze-Verordnung LGBl. Nr. 79/2021. Seither gelten die OIB-Richtlinien 1 bis 5 von 2023.',
        },
        {
          key: '1. August 2026',
          value: 'LGBl. Nr. 79/2026 änderte das Raumordnungsgesetz 2009, unter anderem bei den Festlegungen für die touristische Beherbergung.',
        },
        {
          key: '1. August 2025',
          value: 'LGBl. Nr. 78/2025 änderte Raumordnungsgesetz, Baupolizeigesetz, Bebauungsgrundlagengesetz und Bautechnikgesetz. Für damals anhängige Bauverfahren gelten etwa die §§ 25 und 25a des Bebauungsgrundlagengesetzes in der alten Fassung weiter.',
        },
      ],
    },
    {
      kind: 'passage',
      title: 'Für anhängige Verfahren gilt das alte Recht.',
      cite: [2],
      intro: '§ 9 Abs. 2 der Salzburger Bautechnikverordnung zum 1. September 2026:',
      quote: 'Die zu dem im Abs 1 bestimmten Zeitpunkt anhängigen baurechtlichen Verfahren sind nach den bis dahin geltenden Bestimmungen fortzuführen.',
      quoteLang: 'de',
    },
    {
      kind: 'table',
      title: 'Was eine Bewilligung braucht und was nicht.',
      cite: [0],
      head: ['Weg', 'Klausel', 'Typische Fälle'],
      rows: [
        [
          'Bewilligung',
          '§\u00a02\u00a0Abs.\u00a01 BauPolG',
          'Neubau, Zubau und Aufbau, auch unterirdisch; Änderungen, die das Aussehen erheblich verändern oder Festigkeit oder Brandsicherheit beeinflussen können; Änderung des Verwendungszwecks; Heizung, Aufzug oder Lüftung mit Einfluss auf Festigkeit, Brandsicherheit oder andere bautechnische Belange; Abbruch, außer freistehende Bauten unter 500 m³; Stützmauern über 1,5 m; Mauern und Holzwände zum Nachbargrund über 1,5 m',
        ],
        [
          'Mitteilung',
          '§\u00a03a BauPolG',
          'Luftwärmepumpen mit höchstens 40 dB(A) bei Tag und 33 dB(A) bei Nacht an der Nachbargrenze, im reinen Wohngebiet nachts 30 dB(A); andere technische Einrichtungen, ausgenommen Heizkessel für fossile flüssige oder feste Brennstoffe',
        ],
        [
          'Anzeige vor Baubeginn',
          '§\u00a03 BauPolG',
          'Nachträgliche Wärmedämmung von Außenwänden bis 20 cm und von Dächern bis 30 cm; bestimmte Windkraftanlagen an Bauten oder freistehend',
        ],
        [
          'Weder noch',
          '§\u00a02\u00a0Abs.\u00a02 und 4 BauPolG',
          'Eingeschoßige Nebenanlage zum Wohnbau im Bauland, keine Garage, bis 12 m² Dachfläche, 4 m Seitenlänge und 2,5 m Höhe, einmal je Wohnbau; Loggienverglasung; Tausch von Fenstern und Haustüren ohne erhebliche Wirkung auf das Aussehen; Markisen; nichttragende Zwischenwände innerhalb einer Einheit; Solaranlagen mit höchstens 30 cm Abstand auf dem geneigten Dach',
        ],
      ],
      note: 'Die Freistellung für Solaranlagen gilt nicht im Schutzgebiet der Salzburger Altstadterhaltung und in Ortsbildschutzgebieten, an und auf erhaltungspflichtigen Bauten auch nicht. Die Mitteilung nach § 3a ist an allen diesen Orten ebenfalls ausgeschlossen, dazu etwa bei Schulen, Heimen, Kindergärten und Versammlungsbauten, und setzt voraus, dass für die Maßnahme eine eigene Bewilligung beantragt würde. Kommt binnen vier Wochen ab vollständiger Mitteilung keine Verständigung der Behörde, gilt die Maßnahme als bewilligt (§ 3a Abs. 4).',
    },
    {
      kind: 'rows',
      title: 'Wie das Verfahren läuft.',
      cite: [0, 3, 7, 9],
      rows: [
        { key: 'Behörde', value: 'Die Bürgermeisterin oder der Bürgermeister (§ 22 BauPolG). In manchen Gemeinden sind für bestimmte Bauten, etwa gewerbliche Betriebsanlagen, Schulen oder Heime, die Bezirkshauptmannschaft oder die Landesregierung zuständig. Die Fläche muss zum Bauplatz erklärt sein (§ 12 BGG).' },
        {
          key: 'Unterlagen',
          value: 'Grundbuchsauszug, höchstens drei Monate alt, Pläne und technische Beschreibung, Verzeichnis der Parteien und gegebenenfalls die Bauplatzerklärung (§ 4). Lageplan im Maßstab 1:500, Grundrisse, Schnitte und Ansichten in 1:100 oder 1:50 (§ 5). Zum [Einreichplan](glossary/einreichplan) im Glossar mehr.',
        },
        {
          key: 'Vereinfachtes Verfahren',
          value: 'Für Bauten bis 4.000 m³ umbauten Raum, bei Start- und Übergangswohnungen 5.000 m³, und höchstens drei oberirdische Geschoße. Nicht für Schulen, Kindergärten, Heime, Krankenanstalten, Versammlungsbauten, Geschäftshäuser, Handelsgroßbetriebe oder größere Gastbetriebe. Die Unterlagen stammen von einer befugten Person, die Behörde entscheidet spätestens drei Monate nach Einlangen des Ansuchens. Fordert sie binnen vier Wochen fehlende Unterlagen nach, beginnt die Frist erst, wenn alle vorliegen (§ 10 Abs. 8).',
        },
        {
          key: 'Nachbar:innen',
          value: 'Partei ist, wessen Grundstück bei Neu- und Zubauten nicht weiter von den Fronten entfernt ist, als diese im Sinn von § 25 Abs. 3 BGG hoch sind. Bei oberirdischen Bauten über 300 m³ sind es jedenfalls alle innerhalb von 15 m (§ 7).',
        },
        {
          key: 'Einwendungen',
          value: 'Ist die Verhandlung ordentlich kundgemacht, verliert die Parteistellung, wer nicht bis zum Tag davor während der Amtsstunden oder in der Verhandlung Einwendungen erhebt (§ 42 AVG). Übergangene Nachbar:innen können sie nur binnen sechs Monaten ab Beginn der Bauausführung nachholen (§ 8a BauPolG).',
        },
        {
          key: 'Gültigkeit',
          value: 'Die Bewilligung erlischt, wenn nicht binnen drei Jahren ab Rechtskraft begonnen wird. Die Behörde kann einmal um drei Jahre verlängern (§ 9 Abs. 7). Fertig sein muss das Vorhaben binnen drei Jahren ab Baubeginn, verlängerbar einmal um bis zu drei Jahre (§ 17 Abs. 7).',
        },
        {
          key: 'Baubeginn',
          value: 'Erst ab Rechtskraft. Vorher schriftlich anzeigen und die Bauführerin oder den Bauführer nennen (§ 12).',
        },
        {
          key: 'Fertigstellung',
          value: 'Anzeige durch die Bauherr:in. Benützt werden darf der Bau erst, wenn sie samt den verlangten Bestätigungen vollständig vorliegt (§ 17).',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'Wo Salzburg von den OIB-Richtlinien abweicht.',
      cite: [2],
      intro: 'Die Abweichungen stehen in Anlage 1 der Salzburger Bautechnikverordnung, Teile A bis F.',
      rows: [
        {
          key: 'Richtlinie 2, Brandschutz',
          value: 'Freistehende, an mindestens drei Seiten vom eigenen Grund oder von Verkehrsflächen für die Brandbekämpfung zugängliche Wohnbauten der [Gebäudeklasse 5](glossary/gebaeudeklasse) mit höchstens sechs oberirdischen Geschoßen kommen mit 60 Minuten Feuerwiderstand aus, abweichend von Tabelle 1b, Zeilen 1.2, 2.2 und 4.3, und den Punkten 5.3.1 und 5.3.5 (Teil A).',
        },
        { key: 'Richtlinie 3', value: 'Start- und Übergangswohnungen dürfen eine lichte [Raumhöhe](glossary/raumhoehe) von 2,40 m haben statt 2,50 m (Teil B).' },
        { key: 'Richtlinie 4', value: 'Für die [Barrierefreiheit](glossary/barrierefreiheit) zählen ausschließlich die Regelwerke dieser Verordnung (Teil C).' },
        {
          key: 'Richtlinie 5',
          value: 'Statt der Punkte 5.2.2 bis 5.2.4 eigene Grenzwerte an der Nachbargrenze für Anlagen zur Konditionierung von Gebäuden, für Tag, Abend und Nacht: 40, 35 und 33 dB im reinen Wohngebiet, 45, 40 und 35 dB etwa im erweiterten Wohngebiet und im Dorfgebiet, sonst 50, 45 und 40 dB. In ruhiger Lage, etwa im Innenhof, gelten die Werte des reinen Wohngebiets (Teil D).',
        },
        {
          key: 'Richtlinie 6, März 2015',
          value: 'Statt der Punkte 4.2.1, 4.2.2 und 4.3 gelten LEKT-Wert und Primärenergieindikator Pi: LEKT höchstens 22 im Neubau und 26 nach größerer Renovierung, Pi bei Wohnbauten 40 beziehungsweise 68. Die Punkte 1.2, 4.1, 4.5, 5.2 und 5.5 gelten nicht, statt 5.1 und 5.3 stehen eigene Vorgaben für Lüftung und Heizung (Teil E).',
        },
        {
          key: 'Zitierte Normen',
          value: 'Die Benchmarks der ÖNORM H 5059 sind mit 0,3 zu multiplizieren, für technisch getrocknetes Nutzholz und Massivholzplatten aus Fichte oder Tanne gilt in der ÖNORM B 8110-7 λ = 0,100 W/mK (Teil F).',
        },
      ],
    },
    {
      kind: 'text',
      title: 'Wo Sie die Widmung nachsehen.',
      cite: [4, 8],
      paragraphs: [
        'Die Flächenwidmung zeigt das Geoinformationssystem SAGIS des Landes. Verbindlich ist die Verordnung der Gemeinde. Sie erlässt den Flächenwidmungsplan auf Grundlage ihres Räumlichen Entwicklungskonzepts und stellt Bebauungspläne für jene Teile auf, die in höchstens zehn Jahren für eine Bebauung in Betracht kommen oder eine städtebauliche Ordnung brauchen (§§ 27 und 50 ROG 2009).',
      ],
    },
  ],
  product:
    '{name} nimmt Bundesland, Gebäudeklasse und Nutzungen aus Ihrem Projekt und beantwortet Fragen zum Salzburger Baurecht und zu den OIB-Richtlinien mit Fundstellen, die sich im Original öffnen.',
  faq: [
    {
      q: 'Gibt es eine Salzburger Bauordnung?',
      a: 'Nein. Ihre Aufgaben übernehmen das Baupolizeigesetz 1997 für Bewilligung und Verfahren, das Bautechnikgesetz 2015 für die technischen Anforderungen, das Bebauungsgrundlagengesetz für Bauplatz und Abstände und das Raumordnungsgesetz 2009 für die Widmung.',
    },
    {
      q: 'Welche OIB-Richtlinien gelten in Salzburg?',
      a: 'Seit 1. September 2026 die Richtlinien 1 bis 5 in der Ausgabe Mai 2023 und die Richtlinie 6 in der Ausgabe März 2015, jeweils mit den Sonderregeln der Anlage 1 der Salzburger Bautechnikverordnung. Für Verfahren, die am 1. September 2026 anhängig waren, gilt das bisherige Recht weiter.',
    },
    {
      q: 'Welchen Abstand muss ein Gebäude zur Grundgrenze halten?',
      a: 'Zur Straße gilt die Baufluchtlinie oder Baulinie. An den übrigen Grenzen mindestens drei Viertel der Höhe jeder Front bis zum obersten Gesimse oder zur Dachtraufe, jedenfalls aber 4 m, soweit der Bebauungsplan nichts anderes festlegt (§ 25 Abs. 3 BGG). Nebenanlagen wie Garagen dürfen unter Bedingungen näher an die Grenze (§ 25 Abs. 7a BGG). Unterirdische Bauteile halten in der Regel 2 m (§ 25 Abs. 5 BGG).',
    },
    {
      q: 'Braucht ein Fenstertausch eine Bewilligung?',
      a: 'Nein, wenn er sich nicht erheblich auf die äußere Gestalt oder das Ansehen des Baus auswirkt. Das gilt auch für Haustüren und für bodenwärts vergrößerte Fensterflächen (§ 2 Abs. 2 Z 18 BauPolG).',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Salzburg building law: permits and OIB guidelines',
  description: 'Which acts stand in for a building code in Salzburg, what needs a permit and which OIB guidelines have applied since 1 September 2026.',
  name: 'Salzburg',
  heading: 'Salzburg calls its building code something else.',
  answer:
    'Salzburg has no act called a building code. Permits and procedure sit in the Building Police Act 1997 (Baupolizeigesetz), technical requirements in the Building Technology Act 2015 and its ordinance. Since 1 September 2026 that ordinance has made OIB guidelines 1 to 5 binding in their 2023 edition and guideline 6 still in the March 2015 edition, subject to the special rules in its Annex 1.',
  drawing: 'Map of Austria with the state of Salzburg highlighted.',
  blocks: [
    {
      kind: 'rows',
      title: 'Which acts make up building law in Salzburg.',
      cite: [0, 1, 2, 3, 4],
      rows: [
        { key: 'Building Police Act 1997', value: 'Permits, notifications, procedure, start of work and completion. It does the job a building code does elsewhere.' },
        {
          key: 'Building Technology Act 2015',
          value: 'The technical requirements for construction works, in seven groups from structural stability to the sustainable use of natural resources.',
        },
        {
          key: 'Salzburg Building Technology Ordinance',
          value: 'Makes the [OIB guidelines](glossary/oib-richtlinien) binding, amends them in Annex 1, and adds rules on bicycle parking and two density bonuses.',
        },
        { key: 'Development Basics Act (Bebauungsgrundlagengesetz)', value: 'The declaration of a building plot, without which no permit is issued, and the distances within the plot.' },
        {
          key: 'Spatial Planning Act 2009',
          value: 'The municipal development concept, the zoning plan (Flächenwidmungsplan) and the [development plan](glossary/bebauungsplan).',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'What changed last.',
      cite: [2, 5, 6],
      rows: [
        {
          key: '1 September 2026',
          value: 'The new Salzburg Building Technology Ordinance, LGBl. No. 83/2026, replaced the ordinance LGBl. No. 55/2016 and the bicycle parking ordinance LGBl. No. 79/2021. OIB guidelines 1 to 5 of 2023 have applied since then.',
        },
        {
          key: '1 August 2026',
          value: 'LGBl. No. 79/2026 amended the Spatial Planning Act 2009, among other things on zoning rules for tourist accommodation.',
        },
        {
          key: '1 August 2025',
          value: 'LGBl. No. 78/2025 amended the Spatial Planning Act, the Building Police Act, the Development Basics Act and the Building Technology Act. Building procedures pending then keep, for example, §§ 25 and 25a of the Development Basics Act in their earlier version.',
        },
      ],
    },
    {
      kind: 'passage',
      title: 'Pending procedures keep the old law.',
      cite: [2],
      intro: '§ 9(2) of the ordinance, on 1 September 2026. In short, proceedings pending on that day continue under the provisions in force until then.',
      quote: 'Die zu dem im Abs 1 bestimmten Zeitpunkt anhängigen baurechtlichen Verfahren sind nach den bis dahin geltenden Bestimmungen fortzuführen.',
      quoteLang: 'de',
    },
    {
      kind: 'table',
      title: 'What needs a permit and what does not.',
      cite: [0],
      head: ['Route', 'Clause', 'Typical cases'],
      rows: [
        [
          'Permit (Bewilligung)',
          '§\u00a02(1) Building Police Act',
          'New buildings, extensions and added storeys, above or below ground; alterations that markedly change the appearance or may affect stability or fire safety; change of use; heating, lifts or ventilation that affect stability, fire safety or other technical requirements; demolition, except free-standing structures under 500 m³; retaining walls over 1.5 m; walls and timber walls over 1.5 m towards a neighbour',
        ],
        [
          'Short notice (Mitteilung)',
          '§\u00a03a Building Police Act',
          'Air-source heat pumps of at most 40 dB(A) by day and 33 dB(A) by night at the neighbouring boundary, 30 dB(A) at night in purely residential zones; other technical installations, except boilers for liquid or solid fossil fuels',
        ],
        [
          'Notification before work starts (Anzeige)',
          '§\u00a03 Building Police Act',
          'Retrofit insulation of external walls up to 20 cm and of roofs up to 30 cm; certain wind turbines on buildings or free-standing',
        ],
        [
          'Neither',
          '§\u00a02(2) and (4) Building Police Act',
          'A single-storey outbuilding to a residential building on building land, not a garage, up to 12 m² of roof, 4 m side length and 2.5 m height, once per residential building; loggia glazing; replacing windows and front doors without a marked effect on the appearance; awnings; non-load-bearing partitions within a unit; solar panels no more than 30 cm off a pitched roof',
        ],
      ],
      note: 'The solar exemption does not apply in the protected old town of Salzburg or in townscape protection areas, nor on buildings under a preservation order. The short notice under § 3a is excluded in all these cases, and also for schools, care homes, nurseries and assembly buildings, for example. It is only open where the measure would be applied for as a permit of its own. If the authority sends no notice within four weeks of a complete filing, the measure counts as permitted (§ 3a(4)).',
    },
    {
      kind: 'rows',
      title: 'How the procedure runs.',
      cite: [0, 3, 7, 9],
      rows: [
        { key: 'Authority', value: 'The mayor of the municipality (§ 22 Building Police Act). In some municipalities the district authority or the state government is competent for certain buildings, such as commercial plants, schools or care homes. The land must have been declared a building plot (§ 12 Development Basics Act).' },
        {
          key: 'Documents',
          value: 'A land register extract no older than three months, plans and a technical description, a list of parties and, where needed, the building plot declaration (§ 4). Site plan at 1:500; floor plans, sections and elevations at 1:100 or 1:50 (§ 5). More on the [submission plan](glossary/einreichplan) in the glossary.',
        },
        {
          key: 'Simplified procedure',
          value: 'For buildings up to 4,000 m³ of enclosed volume, 5,000 m³ for starter and transitional flats, and no more than three storeys above ground. Not for schools, nurseries, care homes, hospitals, assembly buildings, commercial buildings, large retail or larger hospitality businesses. An authorised person prepares the documents, and the authority decides within three months of receiving the application. If it asks for missing documents within four weeks, the period starts only once all of them are in (§ 10(8)).',
        },
        {
          key: 'Neighbours',
          value: 'For new buildings and extensions, owners are parties if their land is no further from the facades than the facade height measured under § 25(3) of the Development Basics Act. For buildings above ground over 300 m³, everyone within 15 m is a party in any case (§ 7).',
        },
        {
          key: 'Objections',
          value: 'If the hearing is properly announced, a neighbour loses party status by not objecting at the authority during office hours up to the day before, or at the hearing (§ 42 of the federal administrative procedure act). Overlooked neighbours can only raise objections within six months from the start of work (§ 8a).',
        },
        {
          key: 'Validity',
          value: 'A permit lapses if work does not start within three years of becoming final. The authority may extend once by three years (§ 9(7)). The works must be completed within three years of starting, extendable once by up to three years (§ 17(7)).',
        },
        { key: 'Start of work', value: 'Not before the permit is final. Notify in writing beforehand and name the construction supervisor (Bauführer) (§ 12).' },
        {
          key: 'Completion',
          value: 'The client notifies completion. The building may only be used once the notification is complete, with the confirmations required (§ 17).',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'Where Salzburg departs from the OIB guidelines.',
      cite: [2],
      intro: 'The departures are in Annex 1 of the ordinance, Parts A to F.',
      rows: [
        {
          key: 'Guideline 2, fire safety',
          value: 'Free-standing residential buildings of [building class 5](glossary/gebaeudeklasse), accessible for firefighting on at least three sides from the plot or from public roads and areas, with up to six storeys above ground need only 60 minutes of fire resistance, departing from Table 1b, rows 1.2, 2.2 and 4.3, and points 5.3.1 and 5.3.5 (Part A).',
        },
        { key: 'Guideline 3', value: 'Starter and transitional flats may have a clear [room height](glossary/raumhoehe) of 2.40 m instead of 2.50 m (Part B).' },
        { key: 'Guideline 4', value: 'Accessibility ([Barrierefreiheit](glossary/barrierefreiheit)) is judged only by the rules under this ordinance (Part C).' },
        {
          key: 'Guideline 5',
          value: 'Own limits at the neighbouring boundary for plant that conditions buildings instead of points 5.2.2 to 5.2.4, for day, evening and night: 40, 35 and 33 dB in purely residential zones, 45, 40 and 35 dB for example in extended residential and village zones, 50, 45 and 40 dB elsewhere. In quiet positions such as courtyards the purely residential values apply (Part D).',
        },
        {
          key: 'Guideline 6, March 2015',
          value: 'The LEKT value and the primary energy indicator Pi replace points 4.2.1, 4.2.2 and 4.3: LEKT at most 22 for new buildings and 26 after major renovation, Pi 40 and 68 for residential buildings. Points 1.2, 4.1, 4.5, 5.2 and 5.5 do not apply, and own rules on ventilation and heating replace 5.1 and 5.3 (Part E).',
        },
        {
          key: 'Cited standards',
          value: 'The benchmarks in ÖNORM H 5059 are multiplied by 0.3, and for kiln-dried spruce or fir timber and solid timber panels ÖNORM B 8110-7 is read with λ = 0.100 W/mK (Part F).',
        },
      ],
    },
    {
      kind: 'text',
      title: 'Where to look up the zoning.',
      cite: [4, 8],
      paragraphs: [
        'The state’s geographic information system SAGIS shows the zoning. The binding text is the municipal ordinance. Each municipality issues its zoning plan on the basis of its development concept and adopts development plans for the areas likely to be built on within ten years or needing urban design rules (§§ 27 and 50 Spatial Planning Act 2009).',
      ],
    },
  ],
  product:
    '{name} takes the state, building class and uses from your project and answers questions on Salzburg building law and the OIB guidelines with citations that open in the original.',
  faq: [
    {
      q: 'Is there a Salzburg building code?',
      a: 'No. Its job is split between the Building Police Act 1997 for permits and procedure, the Building Technology Act 2015 for technical requirements, the Development Basics Act for building plots and distances, and the Spatial Planning Act 2009 for zoning.',
    },
    {
      q: 'Which OIB guidelines apply in Salzburg?',
      a: 'Since 1 September 2026, guidelines 1 to 5 in the May 2023 edition and guideline 6 in the March 2015 edition, each with the special rules in Annex 1 of the Building Technology Ordinance. Procedures pending on 1 September 2026 continue under the earlier law.',
    },
    {
      q: 'How far from the boundary does a building have to stand?',
      a: 'Towards the street the building line applies. At the other boundaries, at least three quarters of the height of each facade to the top cornice or eaves and never less than 4 m, unless the development plan says otherwise (§ 25(3) Development Basics Act). Outbuildings such as garages may come closer on conditions (§ 25(7a)). Underground parts as a rule keep 2 m (§ 25(5)).',
    },
    {
      q: 'Does replacing windows need a permit?',
      a: 'No, if it has no marked effect on the external appearance of the building. The same applies to front doors and to windows enlarged downwards (§ 2(2) no. 18 Building Police Act).',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['state/oberoesterreich', 'state/tirol', 'state/steiermark', 'glossary/bebauungsplan', 'glossary/gebaeudeklasse', 'glossary/einreichplan'],
  sources,
  de,
  en,
} satisfies KnowledgeEntry;
