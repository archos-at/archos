import type { KnowledgeCopy, KnowledgeEntry, Source } from '../../lib/knowledge';

const ris = (abfrage: string, number: number) => `https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=${abfrage}&Gesetzesnummer=${number}`;
const gazette = (year: number, number: number, published: string) => `https://www.ris.bka.gv.at/eli/lgbl/OB/${year}/${number}/${published}`;
const edition = 'Fassung vom 25.12.2026';

const sources: Source[] = [
  { title: 'Oö. Bauordnung 1994', passage: '§§ 3, 24 bis 33, 38 bis 44 und 55', edition, url: ris('LrOO', 10000411) },
  { title: 'Oö. Bautechnikgesetz 2013', passage: '§§ 40, 41 und 43', edition, url: ris('LrOO', 20000726) },
  { title: 'Oö. Bautechnikverordnung 2013', passage: '§§ 1 bis 6 und 8', edition, url: ris('LrOO', 20000727) },
  { title: 'Oö. Raumordnungsgesetz 1994', passage: '§§ 18 und 31', edition, url: ris('LrOO', 10000370) },
  { title: 'LGBl. Nr. 70/2025', passage: 'Novelle der Bautechnikverordnung', edition: 'kundgemacht am 2. September 2025', url: gazette(2025, 70, '20250902') },
  { title: 'LGBl. Nr. 84/2025', passage: '§ 24a Z 1 Oö. Bauordnung', edition: 'kundgemacht am 27. November 2025', url: gazette(2025, 84, '20251127') },
  { title: 'LGBl. Nr. 62/2026', passage: 'Oö. Deregulierungsgesetz 2026', edition: 'kundgemacht am 31. August 2026', url: gazette(2026, 62, '20260831') },
  { title: 'LGBl. Nr. 59/2026', passage: 'Oö. Bautechnikgesetz-Novelle 2026', edition: 'kundgemacht am 30. Juli 2026', url: gazette(2026, 59, '20260730') },
  { title: 'LGBl. Nr. 66/2020', passage: 'Art. II', edition: 'kundgemacht am 30. Juli 2020', url: gazette(2020, 66, '20200730') },
  { title: 'Allgemeines Verwaltungsverfahrensgesetz 1991', passage: '§ 42', edition, url: 'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10005768&Paragraf=42' },
  { title: 'DORIS, Geoinformationssystem des Landes Oberösterreich', url: 'https://www.doris.at' },
  { title: 'Oö. Bau-Übertragungsverordnung 2024', passage: '§§ 1 und 2', edition, url: ris('LrOO', 20001261) },
];

const de: KnowledgeCopy = {
  title: 'Bauordnung Oberösterreich: Oö. BauO und BauTG',
  description: 'Oö. Bauordnung, Bautechnikgesetz und Verordnung: was bewilligt oder angezeigt werden muss, wie das Verfahren läuft und welche OIB-Richtlinien gelten.',
  name: 'Oberösterreich',
  heading: 'Bauordnung und Bautechnik in Oberösterreich.',
  answer:
    'In Oberösterreich regelt die Oö. Bauordnung 1994 Bewilligung und Verfahren, das Oö. Bautechnikgesetz 2013 die technischen Anforderungen. Die Oö. Bautechnikverordnung 2013 macht die OIB-Richtlinien 1 bis 5 in der Ausgabe 2023 seit 1. Oktober 2025 verbindlich und die Richtlinie 6 seit 1. September 2020 in der Ausgabe April 2019, jeweils mit eigenen Abweichungen.',
  drawing: 'Karte Österreichs, in der das Land Oberösterreich hervorgehoben ist.',
  blocks: [
    {
      kind: 'rows',
      title: 'Welche Gesetze das Baurecht in Oberösterreich ausmachen.',
      cite: [0, 1, 2, 3],
      rows: [
        { key: 'Oö. Bauordnung 1994', value: 'Bauplatz, Bewilligung und Anzeige, Verfahren, Ausführung, Fertigstellung und Benützung.' },
        { key: 'Oö. Bautechnikgesetz 2013', value: 'Die bautechnischen Anforderungen, dazu Abstände zu den Grenzen, Stellplätze und Fahrradabstellplätze.' },
        {
          key: 'Oö. Bautechnikverordnung 2013',
          value: 'Macht die [OIB-Richtlinien](glossary/oib-richtlinien) verbindlich, ändert sie in Teilen und ergänzt eigene Regeln, etwa zu Stellplatzzahlen und Ladepunkten.',
        },
        {
          key: 'Oö. Raumordnungsgesetz 1994',
          value: 'Flächenwidmungsplan mit örtlichem Entwicklungskonzept und [Bebauungsplan](glossary/bebauungsplan) der Gemeinden.',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'Was sich zuletzt geändert hat und für wen das alte Recht gilt.',
      cite: [6, 7, 5, 4, 8],
      rows: [
        {
          key: '1. September 2026',
          value: 'Das Oö. Deregulierungsgesetz 2026, LGBl. Nr. 62/2026, bereinigt einzelne Verweise und Formulierungen der Bauordnung. Eine Übergangsregel für anhängige Bauverfahren enthält das Gesetz nicht.',
        },
        { key: '1. August 2026', value: 'LGBl. Nr. 59/2026 ändert das Bautechnikgesetz bei den Bauprodukten.' },
        {
          key: '28. November 2025',
          value: 'LGBl. Nr. 84/2025 öffnet die Baufreistellung nach § 24a auch für Gebäude, die Bürozwecken dienen.',
        },
        {
          key: '1. Oktober 2025',
          value: 'LGBl. Nr. 70/2025 stellt die Bautechnikverordnung auf die OIB-Richtlinien 1 bis 5 von 2023 um. Eine eigene Übergangsbestimmung für anhängige Verfahren enthält die Novelle nicht.',
        },
        {
          key: '1. September 2020',
          value: 'LGBl. Nr. 66/2020 brachte die Richtlinie 6 von 2019. Damals anhängige Verfahren liefen nach altem Recht weiter.',
        },
      ],
    },
    {
      kind: 'table',
      title: 'Was bewilligt wird, was angezeigt und was frei ist.',
      cite: [0],
      head: ['Weg', 'Klausel', 'Typische Fälle'],
      rows: [
        [
          'Baubewilligung',
          '§\u00a024\u00a0Abs.\u00a01',
          'Neubau, Zubau und Umbau von Gebäuden; andere Bauwerke, die erheblich gefährden, wesentlich belästigen oder das Ortsbild stören können; Änderung des Verwendungszwecks mit zusätzlichen schädlichen Umwelteinwirkungen; Abbruch an der Nachbargrenze angebauter Gebäude; Antennen über 3 m außerhalb bestimmter Widmungen',
        ],
        [
          'Anzeige mit Baufreistellung',
          '§\u00a024a',
          'Statt der Bewilligung, wenn die Nachbar:innen den Plan unterschreiben und eine befugte Planverfasser:in die Übereinstimmung mit dem Baurecht bestätigt: Wohn- und Bürogebäude bis 22 m Fluchtniveau; Betriebsgebäude und Schutzdächer bis 600 m² bebaute Fläche mit Bestand und 9 m Höhe, ohne Tierhaltung; Nebengebäude',
        ],
        [
          'Bauanzeige',
          '§\u00a025\u00a0Abs.\u00a01',
          'Größere Renovierung; Verglasung von Balkonen und Loggien, Wintergärten; Becken und Teiche tiefer als 1,50 m oder über 50 m² Wasserfläche; Schutzdächer bis 50 m², auch als Stellplatz; nicht Wohnzwecken dienende eingeschoßige Gebäude bis 35 m²; Stützmauern über 1,50 m',
        ],
        [
          'Weder noch',
          '§\u00a026',
          'Innenausbau und Sanitärräume im Bestand ohne Umbau oder Einfluss auf Standsicherheit, Brandschutz oder Hygiene; Mauern bis 1,50 m; Pergolen; Becken bis 1,50 m Tiefe und 50 m²; freistehende, ebenerdige Gebäude oder Schutzdächer ohne Wohnzweck bis 15 m² im Bauland, wenn sie Widmung und Plänen entsprechen; Ladestationen für Elektroautos',
        ],
      ],
      note: 'Anzeigepflichtige Vorhaben nach § 25 Abs. 1 Z 3 bis 15 brauchen keine eigene Anzeige, wenn sie Teil eines bewilligungspflichtigen Vorhabens sind und im Bauplan stehen (§ 25 Abs. 1a).',
    },
    {
      kind: 'rows',
      title: 'Wie das Verfahren läuft.',
      cite: [0, 9, 11],
      rows: [
        {
          key: 'Behörde und Bauplatz',
          value: 'Bürgermeisterin oder Bürgermeister, in Städten mit eigenem Statut der Magistrat (§ 55). Für gewerblich genehmigungspflichtige Betriebsanlagen ist in manchen Gemeinden die Bezirkshauptmannschaft zuständig. Neubau, Zubau und Umbau setzen in der Regel eine Bauplatzbewilligung voraus (§ 3).',
        },
        {
          key: 'Unterlagen',
          value: 'Schriftlicher Antrag, bei fremdem oder gemeinsamem Grund mit Zustimmung der Eigentümer:innen, Verzeichnis der Nachbar:innen, Bauplan zweifach, oder einfach samt digitalem Plan bis DIN A3, Wasserbefund, gegebenenfalls Energieausweis und Prüfung alternativer Energiesysteme (§ 28). Mehr zum [Einreichplan](glossary/einreichplan).',
        },
        {
          key: 'Nachbar:innen',
          value: 'Bei Wohngebäuden die Eigentümer:innen von Grundstücken in höchstens 10 m Entfernung, für Einwendungen gegen heranrückende Bebauung bis 50 m. Bei allen anderen Vorhaben bis 50 m. Voraussetzung ist jeweils, dass sie in subjektiven Rechten beeinträchtigt werden können (§ 31).',
        },
        {
          key: 'Bauverhandlung',
          value: 'Grundsätzlich an Ort und Stelle. Sie entfällt, wenn plangemäß zu bewilligen ist und die Nachbar:innen auf dem Plan unterschrieben haben (§ 32). Wer bis zum Tag davor während der Amtsstunden oder in der ordentlich kundgemachten Verhandlung nichts einwendet, verliert die Parteistellung (§ 42 AVG).',
        },
        {
          key: 'Anzeigeverfahren',
          value: 'Die Behörde hat acht Wochen ab vollständiger Anzeige, um die Ausführung zu untersagen. Tut sie es nicht oder teilt sie das vorher mit, darf gebaut werden (§ 25a).',
        },
        {
          key: 'Gültigkeit',
          value: 'Die Bewilligung erlischt, wenn nicht binnen drei Jahren ab Rechtskraft begonnen oder binnen fünf Jahren ab Beginn fertiggestellt wird. Beide Fristen sind auf Antrag verlängerbar (§ 38).',
        },
        {
          key: 'Baubeginn',
          value: 'Erst ab Rechtskraft (§ 39). Für Neubau, Zubau und Umbau braucht es eine Bauführerin oder einen Bauführer, die vor Beginn der Behörde anzuzeigen sind (§ 40).',
        },
        {
          key: 'Fertigstellung',
          value: 'Bei Wohngebäuden bis drei Wohnungen und Nebengebäuden eine Anzeige der Bauherr:in, sonst mit Befunden (§§ 42 und 43). Benützt werden darf acht Wochen nach vollständiger Anzeige, früher, wenn die Behörde mitteilt, nicht untersagen zu wollen (§ 44).',
        },
      ],
    },
    {
      kind: 'passage',
      title: 'Abweichen ist möglich, mit Nachweis.',
      cite: [2],
      intro: '§ 8 Abs. 1 der Oö. Bautechnikverordnung 2013:',
      quote:
        'Die Baubehörde hat auf Antrag Abweichungen von den Bestimmungen des 1. Hauptstücks, insbesondere den Richtlinien des Österreichischen Instituts für Bautechnik, zuzulassen, wenn die Bauwerberin oder der Bauwerber nachweist, dass das gleiche Schutzniveau wie bei Anwendung der Richtlinien erreicht wird.',
      quoteLang: 'de',
    },
    {
      kind: 'rows',
      title: 'Wo Oberösterreich von den OIB-Richtlinien abweicht.',
      cite: [2],
      rows: [
        {
          key: 'Richtlinie 2, Brandschutz',
          value: 'Die Punkte 3.7, 3.8 und 3.9.4 bis 3.9.9 gelten nicht. Eigene Maßgaben betreffen Öffnungen in Brandwänden beim Umbau und gemeinsam genutzte Räume benachbarter Gebäude (§ 2 Abs. 2).',
        },
        {
          key: 'Richtlinie 3',
          value: 'Die Punkte 5, 10.1.3 und 10.1.4 gelten nicht. Lichte [Raumhöhe](glossary/raumhoehe): 2,40 m in Wohnräumen ausgebauter Dachräume und im verdichteten Flachbau, 2,20 m im ausgebauten Dach bis drei Wohnungen und im Einfamilienhaus. Schlafräume haben mindestens 8 m² nutzbare Fläche (§ 3).',
        },
        {
          key: 'Richtlinie 4',
          value: 'Rampen in Gebäuden bis 5 m Länge dürfen in begründeten Fällen 10 % Gefälle haben. Punkt 2.4.2 gilt nicht. Treppen in Wohngebäuden mit Aufzug brauchen nur einen Handlauf. Beherbergungsbetriebe und Heime brauchen je angefangene 60 Gästebetten eine [barrierefreie](glossary/barrierefreiheit) Unterkunftseinheit, mindestens aber eine je 30 Einheiten (§ 4).',
        },
        { key: 'Richtlinie 5', value: 'Punkt 5 gilt nicht (§ 5).' },
        {
          key: 'Richtlinie 6, April 2019',
          value: 'Für Umbauten gelten die Anforderungen an größere Renovierungen. Die Punkte 4.11 und 4.13 gelten nicht. Bei Neu-, Zu- und Umbauten, bewilligungspflichtigen Änderungen des Verwendungszwecks und größeren Renovierungen sind die obersten zugänglichen Decken beheizter Räume oder die Dächer darüber im ganzen Gebäude zu dämmen, soweit keine Ausnahme greift (§ 6).',
        },
      ],
    },
    {
      kind: 'text',
      title: 'Wo Sie die Widmung nachsehen.',
      cite: [3, 10],
      paragraphs: [
        'Den Flächenwidmungsplan zeigt DORIS, das Geoinformationssystem des Landes. Verbindlich ist die Verordnung der Gemeinde. Das örtliche Entwicklungskonzept ist auf 15 Jahre ausgelegt, der Flächenwidmungsteil auf siebeneinhalb; Bebauungspläne erlässt die Gemeinde, soweit eine geordnete Bebauung das erfordert (§§ 18 und 31 Oö. ROG 1994).',
      ],
    },
  ],
  product:
    '{name} nimmt Bundesland, Gebäudeklasse und Nutzungen aus Ihrem Projekt und beantwortet Fragen zur Oö. Bauordnung, zum Bautechnikgesetz und zu den OIB-Richtlinien mit Fundstellen, die sich im Original öffnen.',
  faq: [
    {
      q: 'Welche OIB-Richtlinien gelten in Oberösterreich?',
      a: 'Die Richtlinien 1 bis 5 in der Ausgabe Mai 2023, seit 1. Oktober 2025, und die Richtlinie 6 in der Ausgabe April 2019, seit 1. September 2020. Verbindlich macht sie die Oö. Bautechnikverordnung 2013, die einzelne Punkte ausnimmt oder ändert.',
    },
    {
      q: 'Welchen Abstand verlangt das Oö. Bautechnikgesetz zur Grundgrenze?',
      a: 'Beim Neubau und Zubau ohne andere Festlegung im Bebauungsplan mindestens 3 m, gemessen von der fertigen Außenwand. Gebäudeteile über 9 m Höhe halten wenigstens ein Drittel ihrer Höhe, Gebäude mit mehr als 22 m Fluchtniveau oder allseitig mehr als 25 m Traufenhöhe die Hälfte. Schutzdächer halten 2 m (§ 40). Für Nebengebäude und Schutzdächer gibt es unter Bedingungen Ausnahmen (§ 41).',
    },
    {
      q: 'Braucht ein Carport eine Bewilligung?',
      a: 'Bis 50 m² bebaute Fläche nicht. Freistehende oder angebaute Schutzdächer dieser Größe sind anzuzeigen, auch als Stellplatz für Fahrzeuge (§ 25 Abs. 1 Z 9b). Freistehende Schutzdächer ohne Wohnzweck bis 15 m² im Bauland sind unter den Voraussetzungen des § 26 Z 11 frei.',
    },
    {
      q: 'Braucht ein Pool eine Anzeige?',
      a: 'Ab mehr als 1,50 m Tiefe oder mehr als 50 m² Wasserfläche ja (§ 25 Abs. 1 Z 6). Darunter weder Bewilligung noch Anzeige (§ 26 Z 7).',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Upper Austria building law: permits and OIB',
  description: 'Upper Austria’s building code, technology act and ordinance: what needs a permit or notice, how the procedure runs and which OIB guidelines apply.',
  name: 'Upper Austria',
  heading: 'Building law in Upper Austria.',
  answer:
    'In Upper Austria the Building Code 1994 (Oö. Bauordnung) governs permits and procedure and the Building Technology Act 2013 sets the technical requirements. The Building Technology Ordinance 2013 has made OIB guidelines 1 to 5 binding in their 2023 edition since 1 October 2025 and guideline 6 in its April 2019 edition since 1 September 2020, each with its own departures.',
  drawing: 'Map of Austria with the state of Upper Austria highlighted.',
  blocks: [
    {
      kind: 'rows',
      title: 'Which acts make up building law in Upper Austria.',
      cite: [0, 1, 2, 3],
      rows: [
        { key: 'Building Code 1994', value: 'Building plots, permits and notifications, procedure, construction, completion and use.' },
        { key: 'Building Technology Act 2013', value: 'The technical requirements, plus distances to boundaries, car parking and bicycle parking.' },
        {
          key: 'Building Technology Ordinance 2013',
          value: 'Makes the [OIB guidelines](glossary/oib-richtlinien) binding, amends parts of them and adds its own rules, for example on parking numbers and charging points.',
        },
        {
          key: 'Spatial Planning Act 1994',
          value: 'The municipal zoning plan (Flächenwidmungsplan) with its local development concept, and the [development plan](glossary/bebauungsplan).',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'What changed last and who keeps the old law.',
      cite: [6, 7, 5, 4, 8],
      rows: [
        { key: '1 September 2026', value: 'The Deregulation Act 2026, LGBl. No. 62/2026, tidies individual references and wording in the Building Code. The act has no transitional rule for pending building procedures.' },
        { key: '1 August 2026', value: 'LGBl. No. 59/2026 amends the Building Technology Act on construction products.' },
        { key: '28 November 2025', value: 'LGBl. No. 84/2025 opens the notification route under § 24a to office buildings as well.' },
        {
          key: '1 October 2025',
          value: 'LGBl. No. 70/2025 moves the ordinance to the 2023 editions of OIB guidelines 1 to 5. The amendment contains no transitional rule of its own for pending procedures.',
        },
        { key: '1 September 2020', value: 'LGBl. No. 66/2020 introduced guideline 6 of 2019. Procedures pending then continued under the old law.' },
      ],
    },
    {
      kind: 'table',
      title: 'What needs a permit, what a notice and what is free.',
      cite: [0],
      head: ['Route', 'Clause', 'Typical cases'],
      rows: [
        [
          'Building permit',
          '§\u00a024(1)',
          'New buildings, extensions and alterations; other structures that may cause significant danger or nuisance or disturb the townscape; change of use with additional harmful environmental effects; demolition of buildings attached at a neighbouring boundary; antennas over 3 m outside certain zones',
        ],
        [
          'Notification with release (Baufreistellung)',
          '§\u00a024a',
          'Instead of a permit, if the neighbours sign the plan and an authorised designer confirms compliance: residential and office buildings up to 22 m fire escape level; commercial buildings and canopies up to 600 m² built area including existing and 9 m height, not for animals; outbuildings',
        ],
        [
          'Notification',
          '§\u00a025(1)',
          'Major renovation; glazing balconies and loggias, conservatories; pools and ponds deeper than 1.50 m or over 50 m²; canopies up to 50 m², also as parking; single-storey non-residential buildings up to 35 m²; retaining walls over 1.50 m',
        ],
        [
          'Neither',
          '§\u00a026',
          'Interior fit-out and sanitary rooms in existing buildings without alteration work or effect on stability, fire safety or hygiene; walls up to 1.50 m; pergolas; pools up to 1.50 m deep and 50 m²; free-standing ground-level non-residential buildings or canopies up to 15 m² on building land that comply with zoning and plans; electric vehicle chargers',
        ],
      ],
      note: 'Items under § 25(1) nos. 3 to 15 need no notice of their own when they are part of a project that needs a permit and are shown on its plans (§ 25(1a)).',
    },
    {
      kind: 'rows',
      title: 'How the procedure runs.',
      cite: [0, 9, 11],
      rows: [
        {
          key: 'Authority and building plot',
          value: 'The mayor, in cities with their own statute the municipal administration (§ 55). For commercial plants that need a trade licence, the district authority is competent in some municipalities. New buildings, extensions and alterations as a rule require a building plot approval (§ 3).',
        },
        {
          key: 'Documents',
          value: 'A written application with the owners’ consent where the applicant is not sole owner, a list of neighbours, plans in duplicate, or once plus a digital plan up to A3, proof of drinking water and, where required, an energy certificate and a check of alternative energy systems (§ 28). More on the [submission plan](glossary/einreichplan).',
        },
        {
          key: 'Neighbours',
          value: 'For residential buildings, owners of land no more than 10 m away, and up to 50 m for objections where new housing approaches an existing business or farm. For all other projects up to 50 m. In each case only if their individual rights may be affected (§ 31).',
        },
        {
          key: 'Hearing',
          value: 'As a rule on site. It is dropped where the project must be approved as drawn and the neighbours have signed the plan (§ 32). A neighbour who does not object at the authority by the day before, during office hours, or at the properly announced hearing loses party status (§ 42 of the federal administrative procedure act).',
        },
        {
          key: 'Notification procedure',
          value: 'The authority has eight weeks from a complete notification to prohibit the works. If it does not, or says earlier that it will not, work may start (§ 25a).',
        },
        {
          key: 'Validity',
          value: 'A permit lapses if work does not start within three years of becoming final or is not completed within five years of starting. Both periods can be extended on application (§ 38).',
        },
        { key: 'Start of work', value: 'Not before the permit is final (§ 39). New buildings, extensions and alterations need a construction supervisor (Bauführer), named to the authority before work starts (§ 40).' },
        {
          key: 'Completion',
          value: 'For residential buildings up to three flats and outbuildings a notice by the client, otherwise with expert reports (§§ 42 and 43). Use may start eight weeks after a complete notice, earlier if the authority says it will not prohibit it (§ 44).',
        },
      ],
    },
    {
      kind: 'passage',
      title: 'Departures are possible, with proof.',
      cite: [2],
      intro: '§ 8(1) of the ordinance. The authority must allow departures from the OIB guidelines if the applicant shows the same level of protection is reached.',
      quote:
        'Die Baubehörde hat auf Antrag Abweichungen von den Bestimmungen des 1. Hauptstücks, insbesondere den Richtlinien des Österreichischen Instituts für Bautechnik, zuzulassen, wenn die Bauwerberin oder der Bauwerber nachweist, dass das gleiche Schutzniveau wie bei Anwendung der Richtlinien erreicht wird.',
      quoteLang: 'de',
    },
    {
      kind: 'rows',
      title: 'Where Upper Austria departs from the OIB guidelines.',
      cite: [2],
      rows: [
        {
          key: 'Guideline 2, fire safety',
          value: 'Points 3.7, 3.8 and 3.9.4 to 3.9.9 do not apply. Own provisions cover openings in fire walls during alterations and rooms shared between neighbouring buildings (§ 2(2)).',
        },
        {
          key: 'Guideline 3',
          value: 'Points 5, 10.1.3 and 10.1.4 do not apply. Clear [room height](glossary/raumhoehe): 2.40 m in living rooms in converted roof spaces and in dense low-rise, 2.20 m in converted roofs of buildings up to three flats and in single-family houses. Bedrooms have at least 8 m² usable area (§ 3).',
        },
        {
          key: 'Guideline 4',
          value: 'Ramps inside buildings up to 5 m long may slope 10 % in justified cases. Point 2.4.2 does not apply. Stairs in residential buildings with a lift need only one handrail. Lodging and care homes need one [accessible](glossary/barrierefreiheit) unit per 60 beds or part thereof, and at least one per 30 units (§ 4).',
        },
        { key: 'Guideline 5', value: 'Point 5 does not apply (§ 5).' },
        {
          key: 'Guideline 6, April 2019',
          value: 'Alterations must meet the requirements for major renovation. Points 4.11 and 4.13 do not apply. New buildings, extensions, alterations, changes of use that need a permit and major renovations require the top accessible ceilings of heated rooms, or the roofs above, to be insulated throughout the building, unless an exception applies (§ 6).',
        },
      ],
    },
    {
      kind: 'text',
      title: 'Where to look up the zoning.',
      cite: [3, 10],
      paragraphs: [
        'DORIS, the state’s geographic information system, shows the zoning plan. The binding text is the municipal ordinance. The local development concept looks fifteen years ahead, the zoning part seven and a half; municipalities adopt development plans where orderly development requires them (§§ 18 and 31 Spatial Planning Act 1994).',
      ],
    },
  ],
  product:
    '{name} takes the state, building class and uses from your project and answers questions on the Upper Austrian Building Code, the Building Technology Act and the OIB guidelines with citations that open in the original.',
  faq: [
    {
      q: 'Which OIB guidelines apply in Upper Austria?',
      a: 'Guidelines 1 to 5 in the May 2023 edition since 1 October 2025, and guideline 6 in the April 2019 edition since 1 September 2020. The Building Technology Ordinance 2013 makes them binding and excludes or changes individual points.',
    },
    {
      q: 'How far from the boundary must a building stand?',
      a: 'For new buildings and extensions, unless a development plan says otherwise, at least 3 m, measured from the finished external wall. Parts over 9 m high keep at least a third of their height, buildings with a fire escape level over 22 m or eaves over 25 m on all sides half. Canopies keep 2 m (§ 40 Building Technology Act). Outbuildings and canopies have exceptions on conditions (§ 41).',
    },
    {
      q: 'Does a carport need a permit?',
      a: 'Not up to 50 m² built area. Free-standing or attached canopies of that size need a notification, also when used to park vehicles (§ 25(1) no. 9b). Free-standing non-residential canopies up to 15 m² on building land are free under the conditions of § 26 no. 11.',
    },
    {
      q: 'Does a swimming pool need a notification?',
      a: 'Yes above 1.50 m deep or 50 m² of water (§ 25(1) no. 6). Below that, neither permit nor notification (§ 26 no. 7).',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['state/salzburg', 'state/niederoesterreich', 'state/steiermark', 'glossary/bebauungsplan', 'glossary/raumhoehe', 'glossary/einreichplan'],
  sources,
  de,
  en,
} satisfies KnowledgeEntry;
