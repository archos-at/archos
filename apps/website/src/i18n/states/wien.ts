import type { KnowledgeCopy, KnowledgeEntry, Source } from '../../lib/knowledge';

const bo = 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006';
const edition = 'Fassung vom 25.12.2026';

const sources: Source[] = [
  { title: 'Bauordnung für Wien', passage: '§§ 60 bis 62a, 70a, 70b', edition, url: bo },
  { title: 'Bauordnung für Wien', passage: '§§ 63 bis 64, 70, 74, 124, 127, 128, 132 bis 136', edition, url: bo },
  { title: 'Bauordnung für Wien', passage: '§§ 5, 7, 69, 75, 76, 79, 111, 118e, 133', edition, url: bo },
  { title: 'Wiener Bautechnikverordnung 2023', passage: '§§ 1, 2, 5 und Anlagen', edition, url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000702' },
  { title: 'Wiener Garagengesetz 2008', passage: '§§ 4 bis 57', edition, url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000052' },
  { title: 'Wiener Kleingartengesetz 1996', passage: '§ 1', edition, url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000061' },
  { title: 'LGBl. für Wien Nr. 25/2026, Wiener EU-Gebäuderichtlinie-Umsetzungsgesetz 2026', passage: 'Übergangsbestimmung', url: 'https://www.ris.bka.gv.at/eli/lgbl/WI/2026/25/20260714' },
  { title: 'LGBl. für Wien Nr. 26/2026, Änderung der Wiener Bautechnikverordnung 2023', passage: 'Art. II', url: 'https://www.ris.bka.gv.at/eli/lgbl/WI/2026/26/20260715' },
  { title: 'LGBl. für Wien Nr. 40/2026', passage: 'Art. III und IV', url: 'https://www.ris.bka.gv.at/eli/lgbl/WI/2026/40/20261109' },
  { title: 'LGBl. für Wien Nr. 45/2025', passage: 'Art. II Abs. 3', url: 'https://www.ris.bka.gv.at/eli/lgbl/WI/2025/45/20251021' },
  { title: 'LGBl. für Wien Nr. 37/2023, Bauordnungsnovelle 2023', passage: 'Übergangsbestimmungen', url: 'https://www.ris.bka.gv.at/eli/lgbl/WI/2023/37/20231213' },
  { title: 'Flächenwidmungs- und Bebauungsplan, Stadt Wien', url: 'https://www.wien.gv.at/flaechenwidmung/public/' },
  { title: 'Baurechtliche Anforderungen, Baupolizei (MA 37), Stadt Wien', url: 'https://www.wien.gv.at/wohnen/baurechtliche-anforderungen-baupolizei' },
];

const de: KnowledgeCopy = {
  title: 'Bauordnung für Wien: Baurecht Wien im Überblick',
  description:
    'Bauordnung für Wien und OIB-Richtlinien mit Stand 2026: was eine Bewilligung braucht, wie das Verfahren läuft und wo Wien abweicht. Mit §§ und Fristen.',
  name: 'Wien',
  heading: 'Bauordnung für Wien.',
  answer:
    'Das Baurecht in Wien steht vor allem in der Bauordnung für Wien, zuletzt geändert durch das LGBl. Nr. 40/2026. Die Wiener Bautechnikverordnung 2023 macht die OIB-Richtlinien 1 bis 5, Ausgabe Mai 2023, seit 23. Februar 2024 verbindlich, die OIB-Richtlinie 6, Ausgabe September 2025, seit 15. Juli 2026.',
  drawing: 'Österreichkarte, Wien hervorgehoben.',
  blocks: [
    {
      kind: 'rows',
      title: 'Welche Gesetze gehören zum Wiener Baurecht?',
      intro: 'Die Bauordnung ist Raumplanungs-, Verfahrens- und Baugesetz in einem. Daneben stehen diese Vorschriften.',
      rows: [
        { key: 'Bauordnung für Wien', value: 'Widmungs- und [Bebauungsplan](glossary/bebauungsplan), Bauverfahren, bautechnische Grundanforderungen, Strafen.' },
        { key: 'Wiener Bautechnikverordnung 2023', value: 'Macht die [OIB-Richtlinien](glossary/oib-richtlinien) verbindlich und nennt die Abweichungen davon.' },
        { key: 'Wiener Garagengesetz 2008', value: 'Stellplatzverpflichtung, Ausgleichsabgabe und Anforderungen an Garagen.' },
        { key: 'Wiener Kleingartengesetz 1996', value: 'Gilt für Kleingartengebiete im Grünland-Erholungsgebiet, auch bei ganzjährigem Wohnen. Sonst gilt die Bauordnung.' },
      ],
      cite: [2, 3, 4, 5],
    },
    {
      kind: 'rows',
      title: 'Was ist an der Wiener Bauordnung neu?',
      intro: 'Hier stehen die Änderungen, die Bauprojekte am ehesten betreffen. Entscheidend ist, wann das Verfahren anhängig wurde. Die Übergangsbestimmung steht im jeweiligen Landesgesetzblatt.',
      rows: [
        { key: 'LGBl. Nr. 40/2026, seit 10. November 2026', value: 'Umwandlung von Wohnungen in Beherbergungsstätten und kurzfristige Vermietung. Für alle bis zum 10. Oktober 2026 anhängigen Verfahren gilt das alte Recht.' },
        { key: 'LGBl. Nr. 25/2026, seit 15. Juli 2026', value: 'Umsetzung der EU-Gebäuderichtlinie, unter anderem zur Solarpflicht. Anhängige Verfahren laufen nach altem Recht.' },
        { key: 'LGBl. Nr. 26/2026, seit 15. Juli 2026', value: 'Neue OIB-Richtlinie 6 in der Bautechnikverordnung. Anhängige Verfahren laufen nach altem Recht.' },
        { key: 'LGBl. Nr. 45/2025, seit 22. Oktober 2025', value: 'Beschleunigungsgebiete für erneuerbare Energie, die Glasfaserregeln erst seit 12. Februar 2026. Anhängige Verfahren laufen nach altem Recht.' },
        { key: 'LGBl. Nr. 37/2023, seit 14. Dezember 2023', value: 'Bauordnungsnovelle 2023. Einzelne Punkte traten später in Kraft, für anhängige Verfahren gibt es Ausnahmen.' },
      ],
      cite: [8, 6, 7, 9, 10],
    },
    {
      kind: 'table',
      title: 'Was braucht eine Bewilligung, was nur eine Anzeige, was gar nichts?',
      intro: 'Maßgeblich ist der Wortlaut der §§ 60 bis 62a. Die Beispiele sind eine Auswahl.',
      head: ['Verfahren', 'Typische Fälle', 'Stelle'],
      rows: [
        [
          'Baubewilligung',
          'Neubau, Zubau, Umbau. Flugdächer über 25 m² oder über 2,50 m Höhe. Änderungen, die Wohnungen umwidmen. Abbruch in Schutzzonen, in Gebieten mit Bausperre und von vor 1945 errichteten Gebäuden ohne Bestätigung des Magistrats. Photovoltaik in bestimmten Fällen.',
          '§ 60 Abs. 1',
        ],
        [
          'Bauanzeige',
          'Bad mit Lüftung, die das Äußere ändert. Loggienverglasung. Fenstertausch in Schutzzonen und in Gebäuden vor 1945. Änderungen ohne wesentliche Wirkung nach außen, die weder Wohnungen umwidmen noch Stellplätze schaffen.',
          '§ 62 Abs. 1',
        ],
        [
          'Weder noch',
          'Gartenhäuschen bis 12 m² und 2,50 m im Bauland. Flugdach bis 25 m² und 2,50 m auf unmittelbar bebaubaren Flächen, außerhalb von Schutzzonen und Bausperre. Schwimmbecken bis 60 m³ im Bauland, 3 m von der Grenze, Rand höchstens 1,50 m über Gelände. Einfriedung bis 2,50 m, die nicht an öffentliche Flächen grenzt.',
          '§ 62a Abs. 1',
        ],
        [
          'Vereinfacht, mit Bestätigung',
          'Eine unabhängige Ziviltechnikerin oder ein unabhängiger Ziviltechniker bestätigt, dass die Pläne den Vorschriften entsprechen. Nicht möglich etwa bei Abweichungen vom Bebauungsplan, in Schutzgebieten oder in Bauklasse VI.',
          '§ 70a',
        ],
        [
          'Kleine Bauvorhaben',
          'In Gartensiedlungsgebieten und in Bauklasse I bis 150 m² bebauter Fläche, mit weniger Unterlagen.',
          '§ 70b',
        ],
      ],
      note: 'Auch ein bewilligungsfreies Vorhaben muss die Bauvorschriften einhalten. Wo bautechnische Kenntnisse nötig sind, braucht es einen befugten Bauführer (§ 62a Abs. 2 und 3).',
      cite: [0],
    },
    {
      kind: 'steps',
      title: 'Wie läuft ein Bauverfahren in Wien ab?',
      intro: 'Behörde erster Instanz ist der Magistrat, in der Praxis die Baupolizei (MA 37). Über Bescheide entscheidet das Verwaltungsgericht Wien.',
      steps: [
        {
          title: 'Einreichen',
          text: 'Baupläne von befugten Planverfassern, dreifach oder elektronisch (§ 63a), Zustimmung der Eigentümer, Energieausweis, Stellplatzberechnung, statische Vorbemessung und weitere Unterlagen. Was der [Einreichplan](glossary/einreichplan) zeigen muss, steht in den §§ 63 und 64.',
        },
        {
          title: 'Nachbarn beteiligen',
          text: 'Berührt das Vorhaben Nachbarrechte, gibt es eine mündliche Verhandlung oder eine schriftliche Verständigung mit mindestens drei Wochen Frist (§ 70). Im Verfahren nach §§ 70a und 70b gibt es das nicht: Dort können Nachbarn bis drei Monate nach Baubeginn Einwendungen erheben. Nachbarrechte zählt § 134a abschließend auf: Abstand, Gebäudehöhe, Ausnützbarkeit, Fluchtlinien, Immissionsschutz und Berechtigung zu Emissionen.',
        },
        {
          title: 'Bewilligung',
          text: 'Die Behörde entscheidet mit schriftlichem Bescheid. Die Bewilligung erlischt, wenn der Bau nicht binnen vier Jahren ab Rechtskraft beginnt oder nicht binnen vier Jahren ab Baubeginn fertig wird (§ 74 Abs. 1).',
        },
        {
          title: 'Baubeginn melden',
          text: 'Der Bauführer meldet den Beginn mindestens drei Tage vorher, bei Bauanzeigen spätestens am Tag des Beginns (§ 124 Abs. 2). Bei bewilligten Vorhaben ist spätestens an diesem Tag eine Tafel anzubringen (§ 124 Abs. 2a).',
        },
        {
          title: 'Fertigstellung anzeigen',
          text: 'Mit Bestätigung einer unabhängigen Ziviltechnikerin oder eines unabhängigen Ziviltechnikers und weiteren Befunden. Bei kleineren Änderungen ohne statische Vorbemessung genügt eine Erklärung des Bauführers. Vor einer vollständigen Anzeige darf das Bauwerk nicht benützt werden (§ 128).',
        },
      ],
      cite: [1],
    },
    {
      kind: 'rows',
      title: 'Wo weicht Wien von den OIB-Richtlinien ab?',
      intro: 'Die Bautechnikverordnung nimmt diese Punkte aus. Sonst darf abweichen, wer das gleiche Schutzniveau nachweist (§ 2 WBTV 2023).',
      rows: [
        { key: 'OIB-Richtlinie 4, Punkte 2.1.5 und 2.1.6', value: 'Ausgenommen. Sie betreffen Rampen und Aufzüge in barrierefreien Gebäuden und Rollstuhlplätze in Versammlungsstätten. Wann ein Aufzug nötig ist, regelt § 111 der Bauordnung.' },
        { key: 'OIB-Richtlinie 5, Punkt 5', value: 'Ausgenommen. Er betrifft Geräusche gebäudetechnischer Anlagen ins Freie, etwa von Wärmepumpen.' },
        { key: 'OIB-Richtlinie 6, Punkt 4.10 Buchstaben A und B', value: 'Ausgenommen, weil die Bauordnung die Solarpflicht selbst regelt (§ 118e Abs. 3).' },
        { key: 'OIB-Richtlinie 6, Beherbergung', value: 'Statt „Beherbergungsbetrieb“ gilt die „Beherbergungsstätte“ der Bauordnung. Energieausweis-Muster ohne QR-Code.' },
      ],
      cite: [3, 2],
    },
    {
      kind: 'rows',
      title: 'Was bedeuten Bauklasse, Schutzzone und § 69?',
      rows: [
        { key: 'Bauklasse', value: 'Legt die zulässige Gebäudehöhe fest: I 2,5 bis 9 m, II 2,5 bis 12 m, III 9 bis 16 m, IV 12 bis 21 m, V 16 bis 26 m, VI ab 21 m (§ 75). Mehr zur [Bauklasse](glossary/bauklasse).' },
        { key: 'Bauweise und Abstand', value: 'In der offenen Bauweise gelten Abstände nach Bauklasse, in den Klassen I und II mindestens 6 m. In Bauklasse I darf ein Gebäude auf höchstens 15 m Frontlänge auf die halbe Gebäudehöhe, mindestens 3 m, heranrücken (§ 79 Abs. 3). Siehe [Abstandsflächen](glossary/abstandsflaechen).' },
        { key: 'Schutzzone', value: 'Für das Stadtbild erhaltenswerte Gebiete, ausgewiesen im Flächenwidmungs- und Bebauungsplan (§ 7). Abbrüche und Änderungen am Äußeren werden dort strenger beurteilt.' },
        { key: '§ 69', value: 'Abweichungen vom Bebauungsplan, die dessen Ziele nicht unterlaufen. Darüber entscheidet der Bauausschuss der Bezirksvertretung (§ 133). Ein Ansuchen um Baubewilligung gilt zugleich als Antrag.' },
        { key: 'MA-37-Richtlinien', value: 'Auslegungen und Merkblätter der Baupolizei beschreiben die Verwaltungspraxis. Sie sind kein Gesetz und keine Verordnung.' },
      ],
      cite: [2, 12],
    },
    {
      kind: 'text',
      title: 'Wo finden Sie Flächenwidmungs- und Bebauungsplan?',
      paragraphs: [
        'Die Stadt Wien stellt ihn online bereit, die Dienste stehen bei den Quellen unten. Ein Klick auf das Grundstück führt zum Plandokument. Die Darstellung in der Karte ist ohne Gewähr. Verbindlich ist das Plandokument aus Plan und Textteil.',
      ],
      cite: [11],
    },
  ],
  product:
    '{name} beantwortet Fragen zum Wiener Baurecht und zu den OIB-Richtlinien mit Fundstellen, die sich im Original öffnen. Bundesland, Gebäudeklasse und Nutzungen kommen aus dem Projekt. Über das Ansuchen entscheidet weiterhin die Behörde.',
  faq: [
    {
      q: 'Welche OIB-Richtlinien gelten in Wien?',
      a: 'Die OIB-Richtlinien 1 bis 5 in der Ausgabe Mai 2023 seit 23. Februar 2024 und die OIB-Richtlinie 6 in der Ausgabe September 2025 seit 15. Juli 2026, jeweils nach der Wiener Bautechnikverordnung 2023 mit den dort genannten Ausnahmen.',
    },
    {
      q: 'Gilt die neue Wiener Bauordnung auch für laufende Verfahren?',
      a: 'Meist nicht. Die oben genannten Novellen aus 2025 und 2026 sehen für anhängige Verfahren das bisherige Recht vor, beim LGBl. Nr. 40/2026 für Verfahren, die bis 10. Oktober 2026 anhängig waren. Die Übergangsbestimmung steht im jeweiligen Landesgesetzblatt.',
    },
    {
      q: 'Wie lange gilt eine Baubewilligung in Wien?',
      a: 'Sie erlischt, wenn nicht binnen vier Jahren ab Rechtskraft begonnen oder nicht binnen vier Jahren nach Baubeginn vollendet wird (§ 74 Abs. 1 BO für Wien). Die Vollendungsfrist kann in begründeten Ausnahmefällen verlängert werden, wenn vor ihrem Ablauf darum angesucht wird.',
    },
    {
      q: 'Brauche ich für einen Zubau in Wien eine Bewilligung?',
      a: 'Ja. Neu-, Zu- und Umbauten sind nach § 60 Abs. 1 lit. a bewilligungspflichtig, je nach Vorhaben im vereinfachten Verfahren nach § 70a oder als kleines Bauvorhaben nach § 70b.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Vienna Building Code: building law in Vienna',
  description:
    'The Vienna Building Code and OIB guidelines in 2026: what needs a permit, how the procedure runs and where Vienna departs. With sections and deadlines.',
  name: 'Vienna',
  heading: 'Vienna Building Code.',
  answer:
    'Building law in Vienna sits mainly in the Vienna Building Code (Bauordnung für Wien), last amended by gazette LGBl. No. 40/2026. The Vienna Building Technology Ordinance 2023 (Wiener Bautechnikverordnung 2023) makes OIB Guidelines 1 to 5, May 2023 edition, binding since 23 February 2024, and OIB Guideline 6, September 2025 edition, since 15 July 2026.',
  drawing: 'Map of Austria with Vienna highlighted.',
  blocks: [
    {
      kind: 'rows',
      title: 'Which laws make up building law in Vienna?',
      intro: 'The Building Code is planning, procedure and construction law in one. These sit beside it.',
      rows: [
        { key: 'Bauordnung für Wien', value: 'Zoning and [development plan](glossary/bebauungsplan), building procedure, basic technical requirements, penalties.' },
        { key: 'Wiener Bautechnikverordnung 2023', value: 'Makes the [OIB guidelines](glossary/oib-richtlinien) binding and names the departures from them.' },
        { key: 'Garage Act 2008 (Wiener Garagengesetz)', value: 'Parking obligation, compensation levy and requirements for garages.' },
        { key: 'Allotment Garden Act 1996 (Wiener Kleingartengesetz)', value: 'Applies to allotment areas in the green recreation zone, including year-round living. Elsewhere the Building Code applies.' },
      ],
      cite: [2, 3, 4, 5],
    },
    {
      kind: 'rows',
      title: 'What is new in the Vienna Building Code?',
      intro: 'These are the changes most likely to affect building projects. What counts is when the procedure became pending. The transitional rule is in the gazette concerned.',
      rows: [
        { key: 'LGBl. No. 40/2026, since 10 November 2026', value: 'Conversion of flats into lodging premises and short-term letting. Procedures pending up to 10 October 2026 stay under the old law.' },
        { key: 'LGBl. No. 25/2026, since 15 July 2026', value: 'Transposition of the EU Buildings Directive, including the solar obligation. Pending procedures run under the old law.' },
        { key: 'LGBl. No. 26/2026, since 15 July 2026', value: 'New OIB Guideline 6 in the Technology Ordinance. Pending procedures run under the old law.' },
        { key: 'LGBl. No. 45/2025, since 22 October 2025', value: 'Acceleration areas for renewable energy, the fibre network rules only since 12 February 2026. Pending procedures run under the old law.' },
        { key: 'LGBl. No. 37/2023, since 14 December 2023', value: 'Building Code amendment 2023. Some points started later, with exceptions for pending procedures.' },
      ],
      cite: [8, 6, 7, 9, 10],
    },
    {
      kind: 'table',
      title: 'What needs a permit, what only a notification, what neither?',
      intro: 'The wording of §§ 60 to 62a decides. The examples are a selection.',
      head: ['Route', 'Typical cases', 'Section'],
      rows: [
        [
          'Building permit (Baubewilligung)',
          'New buildings, extensions, conversions. Canopies over 25 m² or 2.50 m high. Alterations that change flats into other uses. Demolition in protection zones, in areas under a building freeze and of buildings built before 1945 without the city\'s confirmation. Photovoltaics in certain cases.',
          '§ 60(1)',
        ],
        [
          'Notification (Bauanzeige)',
          'Bathroom whose ventilation changes the exterior. Glazing of loggias. Window replacement in protection zones and pre-1945 buildings. Alterations with no substantial outside effect that neither change flats into other uses nor create parking spaces.',
          '§ 62(1)',
        ],
        [
          'Neither',
          'Garden huts up to 12 m² and 2.50 m on building land. Canopy up to 25 m² and 2.50 m on directly buildable land, outside protection zones and building freezes. Swimming pool up to 60 m³ on building land, 3 m from the boundary, rim at most 1.50 m above ground. Fence up to 2.50 m not facing public land.',
          '§ 62a(1)',
        ],
        [
          'Simplified, with confirmation',
          'An independent civil engineer confirms that the plans comply. Not open, for example, with departures from the development plan, in protected areas or in building class VI.',
          '§ 70a',
        ],
        [
          'Small projects',
          'In garden settlement areas and building class I up to 150 m² built area, with fewer documents.',
          '§ 70b',
        ],
      ],
      note: 'A project that needs no permit still has to meet the building rules. Where technical knowledge is needed, a licensed site manager (Bauführer) is required (§ 62a(2) and (3)).',
      cite: [0],
    },
    {
      kind: 'steps',
      title: 'How does a building procedure in Vienna run?',
      intro: 'The first-instance authority is the city administration (Magistrat), in practice the building inspectorate (MA 37). Appeals go to the Vienna Administrative Court.',
      steps: [
        {
          title: 'Apply',
          text: 'Plans by authorised planners, in triplicate or electronically (§ 63a), owners\' consent, energy performance certificate, parking calculation, preliminary structural design and further documents. What the [submission drawings](glossary/einreichplan) must show is in §§ 63 and 64.',
        },
        {
          title: 'Involve neighbours',
          text: 'Where a project touches neighbours\' rights there is an oral hearing, or written notice with at least three weeks to object (§ 70). Not so under §§ 70a and 70b: there neighbours can object until three months after work starts. § 134a lists those rights exhaustively: distance to boundaries, building height, site coverage, building lines, protection from emissions and a right to emit.',
        },
        {
          title: 'Permit',
          text: 'The authority decides by written ruling. The permit lapses if building does not start within four years of becoming final, or is not finished within four years of the start (§ 74(1)).',
        },
        {
          title: 'Report the start',
          text: 'The site manager reports the start at least three days ahead, for notifications no later than on the day (§ 124(2)). For permitted projects a site board must be up that day (§ 124(2a)).',
        },
        {
          title: 'Report completion',
          text: 'With a confirmation by an independent civil engineer and further reports. For minor alterations that need no preliminary structural design, the site manager\'s declaration is enough. The building may not be used before the report is complete (§ 128).',
        },
      ],
      cite: [1],
    },
    {
      kind: 'rows',
      title: 'Where does Vienna depart from the OIB guidelines?',
      intro: 'The ordinance leaves these points out. Otherwise you may depart if you show the same level of protection (§ 2 of the ordinance).',
      rows: [
        { key: 'OIB Guideline 4, points 2.1.5 and 2.1.6', value: 'Left out. They cover ramps and lifts in barrier-free buildings and wheelchair places in assembly venues. When a lift is required is set by § 111 of the Building Code.' },
        { key: 'OIB Guideline 5, point 5', value: 'Left out. It covers noise from building services outdoors, for example from heat pumps.' },
        { key: 'OIB Guideline 6, point 4.10, letters A and B', value: 'Left out because the Building Code regulates the solar obligation itself (§ 118e(3)).' },
        { key: 'OIB Guideline 6, lodging', value: 'The "lodging premises" (Beherbergungsstätte) of the Building Code replaces "lodging business". Certificate templates without a QR code.' },
      ],
      cite: [3, 2],
    },
    {
      kind: 'rows',
      title: 'What do building class, protection zone and § 69 mean?',
      rows: [
        { key: 'Building class (Bauklasse)', value: 'Sets the permitted building height: I 2.5 to 9 m, II 2.5 to 12 m, III 9 to 16 m, IV 12 to 21 m, V 16 to 26 m, VI from 21 m (§ 75). More on the [building class](glossary/bauklasse).' },
        { key: 'Building pattern and distance', value: 'Detached building (offene Bauweise) keeps distances by building class, at least 6 m in classes I and II. In class I a building may come as close as half its height, at least 3 m, along no more than 15 m of frontage (§ 79(3)). See [setback areas](glossary/abstandsflaechen).' },
        { key: 'Protection zone (Schutzzone)', value: 'Areas worth preserving for the townscape, marked in the zoning and development plan (§ 7). Demolition and changes to the exterior are judged more strictly there.' },
        { key: '§ 69', value: 'Departures from the development plan that do not undermine its aims. The building committee of the district council decides (§ 133). A permit application counts as the request.' },
        { key: 'MA 37 guidance', value: 'Interpretations and leaflets from the building inspectorate describe administrative practice. They are neither law nor ordinance.' },
      ],
      cite: [2, 12],
    },
    {
      kind: 'text',
      title: 'Where do you find the zoning and development plan?',
      paragraphs: [
        'The City of Vienna puts it online, and the service is listed with the sources below. Clicking a plot leads to the plan document. The map view carries no warranty. What binds is the plan document, drawing and text together.',
      ],
      cite: [11],
    },
  ],
  product:
    '{name} answers questions on Vienna building law and the OIB guidelines with citations that open in the original. State, building class and uses come from the project. The authority still decides on the application.',
  faq: [
    {
      q: 'Which OIB guidelines apply in Vienna?',
      a: 'OIB Guidelines 1 to 5 in the May 2023 edition since 23 February 2024 and OIB Guideline 6 in the September 2025 edition since 15 July 2026, each under the Wiener Bautechnikverordnung 2023 with the exceptions it names.',
    },
    {
      q: 'Does the new Vienna Building Code apply to pending procedures?',
      a: 'Mostly not. The 2025 and 2026 amendments listed above keep the previous law for pending procedures, under LGBl. No. 40/2026 for procedures pending up to 10 October 2026. The transitional rule is in the gazette concerned.',
    },
    {
      q: 'How long is a building permit valid in Vienna?',
      a: 'It lapses if work does not start within four years of the permit becoming final or is not finished within four years of the start (§ 74(1) Vienna Building Code). The completion period can be extended in justified exceptional cases if you apply before it runs out.',
    },
    {
      q: 'Do I need a permit for an extension in Vienna?',
      a: 'Yes. New buildings, extensions and conversions need a permit under § 60(1)(a), depending on the project through the simplified route under § 70a or as a small project under § 70b.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['state/niederoesterreich', 'state/burgenland', 'glossary/bauklasse', 'glossary/bebauungsplan', 'glossary/einreichplan', 'glossary/oib-richtlinien'],
  sources,
  de,
  en,
} satisfies KnowledgeEntry;
