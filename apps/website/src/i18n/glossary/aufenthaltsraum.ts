import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const definition =
  'Ein Raum, der zum länger dauernden Aufenthalt von Personen bestimmt ist (z.B. Wohn- und Schlafraum, Wohnküche, Arbeitsraum, Unterrichtsraum), nicht dazu zählen jedenfalls Badezimmer und Toiletten.';

const de: KnowledgeCopy = {
  title: 'Aufenthaltsraum: Definition nach OIB',
  description:
    'Was ein Aufenthaltsraum ist, ob Küche, Bad oder Kellerraum zählen und was daraus für Licht, Sicht, Raumhöhe und Lüftung folgt. Mit Punkt und Ausgabe.',
  name: 'Aufenthaltsraum',
  heading: 'Was ist ein Aufenthaltsraum?',
  answer:
    'Ein Aufenthaltsraum ist ein Raum, der zum länger dauernden Aufenthalt von Personen bestimmt ist, etwa Wohn- und Schlafraum, Wohnküche, Arbeitsraum oder Unterrichtsraum. Badezimmer und Toiletten zählen nach den OIB-Begriffsbestimmungen jedenfalls nicht dazu. An der Einstufung hängen Belichtung, Sicht nach außen, Raumhöhe, Lüftung und Heizung.',
  drawing:
    'Schnitt durch ein Geschoß: Die Aufenthaltsräume sind rot markiert, Bad, Vorraum und Abstellraum bleiben unmarkiert.',
  blocks: [
    {
      kind: 'passage',
      title: 'Die Definition im Wortlaut.',
      intro:
        'OIB-Richtlinien, Begriffsbestimmungen, Ausgabe Mai 2023. Die Ausgabe 2019, die in der Steiermark, in Vorarlberg und im Burgenland noch gilt, hat denselben Wortlaut.',
      quote: definition,
      quoteLang: 'de',
      cite: [0],
    },
    {
      kind: 'table',
      title: 'Welche Räume zählen?',
      intro:
        'Entscheidend ist, wofür der Raum bestimmt ist. Die Fläche oder die Ausstattung allein sagen das nicht.',
      head: ['Raum', 'Aufenthaltsraum?', 'Grundlage'],
      rows: [
        ['Wohnzimmer, Schlafzimmer, Kinderzimmer', 'Ja', 'Wohn- und Schlafraum, in der Definition genannt'],
        ['Wohnküche', 'Ja', 'in der Definition genannt'],
        ['Arbeitszimmer, Homeoffice', 'Ja, wenn als Arbeitsraum bestimmt', 'Arbeitsraum, in der Definition genannt'],
        ['Küche ohne Essplatz', 'Nicht ausdrücklich geregelt', 'Zweck des Raums, im Zweifel mit der Behörde klären'],
        ['Badezimmer, Toilette', 'Nein', 'ausdrücklich ausgenommen'],
        ['Vorraum, Gang, Stiegenhaus', 'In der Regel nein', 'nicht für längeren Aufenthalt bestimmt'],
        ['Abstellraum, Kellerabteil', 'In der Regel nein', 'Abstellräume gelten als Räume der täglichen Nutzung, nicht als Aufenthaltsräume'],
        ['Hobbyraum oder Büro im Keller', 'Ja, wenn für längeren Aufenthalt bestimmt', 'dann gelten auch Licht, Höhe und Lüftung'],
      ],
      note: 'Wo die Definition einen Raum nicht nennt, steht die Zeile für unsere Auslegung. Verbindlich ist die Einreichung samt Beurteilung der Behörde.',
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'Was aus der Einstufung folgt.',
      intro: 'OIB-Richtlinie 3, Ausgabe 2023. Die Zahlen gelten für Aufenthaltsräume, bei Sichtverbindung und Raumhöhe teils nur in Wohnungen.',
      rows: [
        {
          key: 'Belichtung, Punkt 9.1.1',
          value: 'Lichteintrittsfläche (Architekturlichte) mindestens 12 % der Bodenfläche. Mehr bei Auskragungen und tiefen Räumen, siehe [Belichtungsfläche](glossary/belichtungsflaeche).',
        },
        {
          key: 'Freier Lichteinfall, Punkt 9.1.2',
          value: '45 Grad zur Horizontalen, seitlich um höchstens 30 Grad verschwenkbar.',
        },
        {
          key: 'Sicht nach außen, Punkt 9.2',
          value: 'In Wohnungen mindestens 2,00 m freie Sicht vor jeder notwendigen Lichteintrittsfläche, in mindestens einem Aufenthaltsraum je Wohnung 6,00 m.',
        },
        {
          key: 'Raumhöhe, Punkt 11.2',
          value: 'Mit 2,50 m in Wohnungen, 2,40 m bei höchstens drei Wohnungen und in Reihenhäusern, jedenfalls ausreichend, siehe [Raumhöhe](glossary/raumhoehe).',
        },
        {
          key: 'Lüftung, Punkt 10.1.1',
          value: 'Fenster oder Türen ins Freie. Ganz oder teilweise ersetzbar durch mechanische Lüftung mit ausreichender Luftwechselrate.',
        },
        {
          key: 'Heizung, Punkt 10.2',
          value: 'Beheizbar, außer der Verwendungszweck erfordert es nicht oder der Raum ist nicht für die Heizperiode gedacht.',
        },
        {
          key: 'Boden über Gelände, Punkt 11.1',
          value: 'In jeder Wohnungsebene wenigstens in einem Aufenthaltsraum, an einer Fensterseite über deren ganze Länge.',
        },
      ],
      cite: [1],
    },
    {
      kind: 'text',
      title: 'Die Ausgabe 2019 ist beim Fußbodenniveau strenger.',
      paragraphs: [
        'Ausgabe 2023 verlangt den Boden über dem angrenzenden Gelände nur in einem Aufenthaltsraum je Wohnungsebene. Ausgabe 2019 verlangt es für die Aufenthaltsräume von Wohnungen insgesamt. Wer in der Steiermark oder im Burgenland plant, rechnet also mit jedem Zimmer.',
        'Vorarlberg weicht in § 26 Abs. 8 der Bautechnikverordnung ab: Dort genügt es, dass der Boden zumindest im Bereich eines Fensters über dem Gelände liegt.',
      ],
      cite: [2, 3],
    },
    {
      kind: 'text',
      title: 'Was die Länder anders regeln.',
      paragraphs: [
        '[Wien](state/wien) definiert den Begriff in § 87 Abs. 3 der Bauordnung selbst: "Aufenthaltsräume sind Räume, die zum länger dauernden Aufenthalt von Personen bestimmt sind (zB Wohn- und Schlafräume, Arbeitsräume, Unterrichtsräume)." Die Bauordnung verlangt außerdem eine Mindestnutzfläche von 30 m² je Wohnung und mindestens einen Aufenthaltsraum (§ 119 Abs. 2). § 106 nimmt Verkaufsräume, Gaststätten und ähnliche Räume von den Regeln zum Lichteinfall aus.',
        '[Niederösterreich](state/niederoesterreich) hat in § 4 der Bauordnung dieselbe Abgrenzung wie die OIB-Begriffsbestimmungen. Bei Wohngebäuden mit höchstens zwei Wohnungen und höchstens drei oberirdischen Geschoßen kann der Bauwerber ausdrücklich verlangen, dass die Punkte 9.1, 9.2, 11.1 und 11.2.1 nicht gelten (§ 5 Bautechnikverordnung). Seit 1. März 2026 sind dort zudem die Zahlenwerte für die Raumhöhe aus Punkt 11.2.2 bis 11.3.2 aufgehoben. Verfahren, die an diesem Tag anhängig waren, laufen nach altem Recht weiter.',
        '[Oberösterreich](state/oberoesterreich) verlangt für Schlafräume in Wohnungen mindestens 8 m² nutzbare Fläche und hat bei der Raumhöhe eigene Werte. Die OIB-Richtlinie 3 selbst nennt keine Mindestfläche für Aufenthaltsräume.',
      ],
      cite: [4, 5, 6, 7, 9],
    },
    {
      kind: 'text',
      title: 'Arbeitsstätten haben eigene Regeln.',
      paragraphs: [
        'Für Arbeitsräume gilt neben dem Baurecht die Arbeitsstättenverordnung (AStV). § 23 verlangt grundsätzlich 3,00 m lichte Höhe, § 25 eine Lichteintrittsfläche von mindestens 10 % der Bodenfläche und eine Sichtverbindung nach außen mit mindestens 5 % der Bodenfläche. Die Ausnahmen stehen im selben Paragraphen. Welche Vorschrift im Einzelfall strenger ist, prüfen Sie getrennt für Baurecht und Arbeitnehmerschutz.',
      ],
      cite: [8],
    },
  ],
  product:
    'Ob ein Raum als Aufenthaltsraum zählt, können Sie in {name} direkt zum Projekt fragen: Die Antwort nennt Punkt und Ausgabe, öffnet die Stelle im Original und sagt, wenn sie eine eigene Einschätzung ist.',
  faq: [
    {
      q: 'Ist die Küche ein Aufenthaltsraum?',
      a: 'Eine Wohnküche ja, sie steht wörtlich in der Definition. Bei einer reinen Kochküche ohne Essplatz sagt die Definition nichts. Klären Sie das mit der Behörde. Küchen brauchen unabhängig davon eine natürliche oder mechanische Be- oder Entlüftung (OIB-Richtlinie 3, Punkt 10.1.2).',
    },
    {
      q: 'Ist das Badezimmer ein Aufenthaltsraum?',
      a: 'Nein. Badezimmer und Toiletten sind in den OIB-Begriffsbestimmungen jedenfalls ausgenommen. Lüftung und Heizung verlangt die Richtlinie 3 für Bäder trotzdem (Punkte 10.1 und 10.2).',
    },
    {
      q: 'Ist ein Kellerraum oder Hobbyraum ein Aufenthaltsraum?',
      a: 'Das hängt von der Widmung ab. Ein Lagerkeller nicht. Ein Raum, der als Büro, Gästezimmer oder Hobbyraum für längeren Aufenthalt geplant ist, ja. Dann braucht er Licht, Sicht, Lüftung, Heizung und die Raumhöhe.',
    },
    {
      q: 'Zählt ein Homeoffice als Aufenthaltsraum?',
      a: 'Wird das Zimmer als Arbeitsraum eingereicht, ja. Arbeitsraum ist in der Definition genannt.',
    },
    {
      q: 'Wie groß muss ein Aufenthaltsraum mindestens sein?',
      a: 'Die OIB-Richtlinie 3 nennt keine Mindestfläche. Oberösterreich verlangt für Schlafräume in Wohnungen 8 m², Wien 30 m² Nutzfläche für die ganze Wohnung.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Habitable room (Aufenthaltsraum): definition',
  description:
    'What counts as a habitable room in Austrian building law, whether kitchen, bathroom or cellar room do, and what follows for light, view and height.',
  name: 'Habitable room',
  heading: 'What is a habitable room (Aufenthaltsraum)?',
  answer:
    'A habitable room (Aufenthaltsraum) is a room intended for people to stay in for longer periods, such as a living room, bedroom, kitchen-diner, workroom or classroom. Bathrooms and toilets never count under the OIB definitions. The classification decides daylight, view to the outside, ceiling height, ventilation and heating.',
  drawing:
    'Section through one storey: the habitable rooms are marked red, the bathroom, hall and store room are left plain.',
  blocks: [
    {
      kind: 'passage',
      title: 'The definition.',
      intro:
        'OIB guidelines, definitions (Begriffsbestimmungen), May 2023 edition, our translation. The 2019 edition, still binding in Styria, Vorarlberg and Burgenland, uses the same wording.',
      quote:
        'A room intended for persons to stay in for longer periods (e.g. living room and bedroom, kitchen-diner, workroom, classroom); bathrooms and toilets are in any case not included.',
      quoteLang: 'en',
      cite: [0],
    },
    {
      kind: 'table',
      title: 'Which rooms count?',
      intro: 'What matters is the intended use of the room. Floor area or fittings alone do not tell you.',
      head: ['Room', 'Habitable room?', 'Basis'],
      rows: [
        ['Living room, bedroom, child’s room', 'Yes', 'living room and bedroom are named in the definition'],
        ['Kitchen-diner (Wohnküche)', 'Yes', 'named in the definition'],
        ['Study, home office', 'Yes, if intended as a workroom', 'workroom is named in the definition'],
        ['Kitchen without a dining place', 'Not expressly regulated', 'depends on its purpose; settle it with the authority'],
        ['Bathroom, toilet', 'No', 'expressly excluded'],
        ['Entrance hall, corridor, stairwell', 'Usually not', 'not intended for longer stays'],
        ['Store room, cellar compartment', 'Usually not', 'store rooms count as rooms of daily use, not as habitable rooms'],
        ['Hobby room or office in the basement', 'Yes, if intended for longer stays', 'then daylight, height and ventilation apply too'],
      ],
      note: 'Where the definition does not name a room, the row is our reading. What binds you is the submission and the authority’s assessment.',
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'What follows from the classification.',
      intro: 'OIB guideline 3, 2023 edition. The figures apply to habitable rooms; view and ceiling height in part only in dwellings.',
      rows: [
        {
          key: 'Daylight, point 9.1.1',
          value: 'Glazed opening (Architekturlichte) of at least 12 % of the floor area. More with projections and deep rooms, see [daylight opening](glossary/belichtungsflaeche).',
        },
        {
          key: 'Free light, point 9.1.2',
          value: '45 degrees to the horizontal, which may be swung sideways by no more than 30 degrees.',
        },
        {
          key: 'View out, point 9.2',
          value: 'In dwellings at least 2.00 m of free view in front of every required opening, and 6.00 m in at least one habitable room per dwelling.',
        },
        {
          key: 'Ceiling height, point 11.2',
          value: 'Always sufficient: 2.50 m in dwellings, 2.40 m with no more than three dwellings and in terraced houses, see [ceiling height](glossary/raumhoehe).',
        },
        {
          key: 'Ventilation, point 10.1.1',
          value: 'Windows or doors to the open air. Mechanical ventilation with a sufficient air change rate can replace them wholly or partly.',
        },
        {
          key: 'Heating, point 10.2',
          value: 'Heatable, unless the use does not require it or the room is not meant for the heating season.',
        },
        {
          key: 'Floor above ground, point 11.1',
          value: 'On every dwelling level, in at least one habitable room, along the whole length of one window side.',
        },
      ],
      cite: [1],
    },
    {
      kind: 'text',
      title: 'The 2019 edition is stricter on floor level.',
      paragraphs: [
        'The 2023 edition asks for the floor to sit above the adjoining ground in only one habitable room per dwelling level. The 2019 edition asks it for the habitable rooms of dwellings as a whole. If you design in Styria or Burgenland, count every room.',
        'Vorarlberg departs in § 26(8) of its building technology ordinance: there it is enough if the floor lies above the ground at least in the area of one window.',
      ],
      cite: [2, 3],
    },
    {
      kind: 'text',
      title: 'What the states do differently.',
      paragraphs: [
        '[Vienna](state/wien) defines the term itself in § 87(3) of its building code, in our translation: habitable rooms are rooms intended for persons to stay in for longer periods (such as living rooms and bedrooms, workrooms, classrooms). The code also requires at least 30 m² of usable area per dwelling and at least one habitable room (§ 119(2)). § 106 exempts sales rooms, restaurants and similar rooms from the daylight rules.',
        '[Lower Austria](state/niederoesterreich) draws the line in § 4 of its building code as the OIB definitions do. For residential buildings with no more than two dwellings and no more than three storeys above ground, the applicant may expressly ask that points 9.1, 9.2, 11.1 and 11.2.1 do not apply (§ 5 of the building technology ordinance). Since 1 March 2026 the numeric ceiling heights in points 11.2.2 to 11.3.2 have been repealed there. Proceedings pending on that day continue under the old law.',
        '[Upper Austria](state/oberoesterreich) requires at least 8 m² of usable area for bedrooms in dwellings and has its own ceiling heights. OIB guideline 3 itself names no minimum floor area for habitable rooms.',
      ],
      cite: [4, 5, 6, 7, 9],
    },
    {
      kind: 'text',
      title: 'Workplaces have their own rules.',
      paragraphs: [
        'For workrooms the Workplace Ordinance (Arbeitsstättenverordnung, AStV) applies alongside building law. § 23 requires a clear height of 3.00 m as a rule, § 25 a light opening of at least 10 % of the floor area and a view to the outside of at least 5 % of the floor area. The exceptions are in the same section. Check building law and worker protection separately to find which is stricter.',
      ],
      cite: [8],
    },
  ],
  product:
    'Whether a room counts as habitable is a question you can put to {name} for your project: the answer names point and edition, opens the passage in the original and says when it is its own assessment.',
  faq: [
    {
      q: 'Is a kitchen a habitable room?',
      a: 'A kitchen-diner is, the definition names it. For a pure cooking kitchen without a dining place the definition says nothing, so settle it with the authority. Either way kitchens need natural or mechanical ventilation (OIB guideline 3, point 10.1.2).',
    },
    {
      q: 'Is a bathroom a habitable room?',
      a: 'No. The OIB definitions expressly exclude bathrooms and toilets. Guideline 3 still requires ventilation and heating for bathrooms (points 10.1 and 10.2).',
    },
    {
      q: 'Is a cellar room or hobby room a habitable room?',
      a: 'It depends on the intended use. A storage cellar is not. A room planned as an office, guest room or hobby room for longer stays is, and then needs daylight, view, ventilation, heating and the ceiling height.',
    },
    {
      q: 'Does a home office count as a habitable room?',
      a: 'If the room is submitted as a workroom, yes. Workroom is named in the definition.',
    },
    {
      q: 'What is the minimum size of a habitable room?',
      a: 'OIB guideline 3 sets no minimum floor area. Upper Austria requires 8 m² for bedrooms in dwellings, Vienna 30 m² of usable area for the whole dwelling.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: [
    'glossary/belichtungsflaeche',
    'glossary/raumhoehe',
    'glossary/oberirdisches-geschoss',
    'state/wien',
    'state/niederoesterreich',
  ],
  sources: [
    {
      title: 'OIB-Richtlinien, Begriffsbestimmungen',
      passage: 'Aufenthaltsraum',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 3',
      passage: 'Punkte 9 bis 11',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 3 als Anlage zur Steiermärkischen Bautechnikverordnung 2020',
      passage: 'Punkt 11.1',
      edition: 'Ausgabe April 2019',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrStmk&Gesetzesnummer=20001611',
    },
    {
      title: 'Vorarlberger Bautechnikverordnung',
      passage: '§ 26 Abs. 8',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrVbg&Gesetzesnummer=20000735',
    },
    {
      title: 'Bauordnung für Wien',
      passage: '§§ 87, 106 und 119',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006',
    },
    {
      title: 'NÖ Bautechnikverordnung 2014',
      passage: '§ 5',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001081',
    },
    {
      title: 'NÖ LGBl. Nr. 9/2026',
      passage: '§ 70 Abs. 24 und 26 NÖ Bauordnung 2014',
      edition: 'ausgegeben am 22. Jänner 2026',
      url: 'https://www.ris.bka.gv.at/eli/lgbl/NI/2026/9/20260122',
    },
    {
      title: 'Oö. Bautechnikverordnung 2013',
      passage: '§ 3',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrOO&Gesetzesnummer=20000727',
    },
    {
      title: 'Arbeitsstättenverordnung (AStV)',
      passage: '§§ 23 und 25',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10009098',
    },
    {
      title: 'NÖ Bauordnung 2014',
      passage: '§ 4',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001079',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
