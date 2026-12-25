import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Raumhöhe: Mindestmaße nach OIB-RL 3',
  description:
    '2,50 m, 2,40 m oder 2,10 m: welche lichte Raumhöhe die OIB-Richtlinie 3 verlangt, wie Dachschrägen zählen und wo die Länder anders rechnen.',
  name: 'Raumhöhe',
  heading: 'Wie hoch muss ein Raum sein?',
  answer:
    'In Wohnungen gilt eine lichte Raumhöhe von 2,50 m jedenfalls als ausreichend, bei höchstens drei Wohnungen und in Reihenhäusern schon 2,40 m. Andere Räume brauchen mindestens 2,10 m (OIB-Richtlinie 3, Punkte 11.2 und 11.3). In Niederösterreich sind diese Zahlenwerte seit 1. März 2026 aufgehoben.',
  drawing:
    'Schnitt durch einen Raum: Die lichte Raumhöhe vom fertigen Fußboden bis zur fertigen Decke ist rot eingetragen.',
  blocks: [
    {
      kind: 'table',
      title: 'Die Mindestmaße im Überblick.',
      intro: 'Lichte Höhen nach Ausgabe 2023. Die Werte aus Punkt 11.2 und 11.3 stehen unverändert auch in der Ausgabe 2019.',
      head: ['Situation', 'Mindestens', 'Fundstelle'],
      rows: [
        ['Aufenthaltsräume von Wohnungen, Arbeitsräume mit geringer körperlicher Belastung', '2,50 m', 'RL 3, Punkt 11.2.2'],
        ['Aufenthaltsräume von Wohnungen bei höchstens drei Wohnungen und in Reihenhäusern', '2,40 m', 'RL 3, Punkt 11.2.3'],
        ['Aufenthaltsraum unter Dachschräge', 'Mindestmaß über der halben Fußbodenfläche', 'RL 3, Punkt 11.2.4'],
        ['Räume, die keine Aufenthaltsräume sind', '2,10 m', 'RL 3, Punkt 11.3.1'],
        ['Andere Räume unter Dachschräge', '2,10 m über der halben Fußbodenfläche', 'RL 3, Punkt 11.3.2'],
        ['Treppen, Gänge, Rampen', '2,10 m', 'RL 4, Punkt 2.4.8 (2019: Punkt 2.5)'],
        ['Türen, nutzbare Höhe der Durchgangslichte', '2,00 m', 'RL 4, Punkt 2.7.2'],
      ],
      note: 'Die Höhe für andere Räume gilt nicht für Technikräume, die nur zu Servicezwecken betreten werden. Bei Dachschrägen bleiben Flächen mit weniger als 1,50 m Höhe außer Betracht.',
      cite: [0, 2],
    },
    {
      kind: 'text',
      title: 'Was "jedenfalls erfüllt" bedeutet.',
      paragraphs: [
        'Der eigentliche Maßstab steht in Punkt 11.2.1: Die lichte Raumhöhe muss nach Verwendungszweck, Raumfläche und Personenzahl so festgelegt werden, dass das Luftvolumen ausreicht. 2,50 m und 2,40 m sind die Werte, bei denen diese Anforderung ohne weiteren Nachweis erfüllt ist.',
        'Stellenweise Unterschreitungen durch Unterzüge, Leitungen oder Treppenläufe sind zulässig (Punkt 11.2.5). Die Erläuterungen lassen auch niedrigere Teilbereiche zu, wenn der Rest höher ist und das Luftvolumen der Mindesthöhe erreicht wird. Eine zu niedrige Höhe lässt sich laut Erläuterungen nicht durch eine Lüftungsanlage ausgleichen.',
        'Als Orientierung für das Luftvolumen nennen die Erläuterungen aus der Literatur 6 m³ pro Person im Schlafraum und 10 m³ bei körperlicher oder manueller Tätigkeit.',
      ],
      cite: [0, 1],
    },
    {
      kind: 'rows',
      title: 'Lichte Raumhöhe und Geschoßhöhe.',
      intro: 'Zwei Maße, die im Plan leicht verwechselt werden.',
      rows: [
        {
          key: 'Lichte Raumhöhe (RH)',
          value: 'Vom fertigen Fußboden bis zur fertigen Unterseite der Decke. Die Maße der Richtlinie 3 sind Fertigmaße nach Vollendung der Bauführung. Toleranzen dürfen nur in der Ausführung, nicht in der Planung genutzt werden.',
        },
        {
          key: 'Geschoßhöhe (GH)',
          value: 'Von Oberkante Fußboden bis Oberkante Fußboden des darüberliegenden Geschoßes, so definiert etwa die NÖ Bauordnung das Geschoß. Sie enthält Decke und Fußbodenaufbau.',
        },
        {
          key: 'Beispiel',
          value: '2,50 m lichte Höhe plus 0,40 m Decke und Fußbodenaufbau ergeben 2,90 m Geschoßhöhe. Die 0,40 m sind eine Annahme, kein Richtwert.',
        },
      ],
      cite: [0, 3, 4],
    },
    {
      kind: 'rows',
      title: 'Was die Länder anders machen.',
      intro: 'Stand 25. Dezember 2026. Maßgeblich ist der Verordnungstext am Bauplatz.',
      rows: [
        {
          key: 'Niederösterreich',
          value: 'Punkte 11.2.2 bis 11.2.5 und 11.3 bis 11.3.2 seit 1. März 2026 aufgehoben (LGBl. Nr. 9/2026). Punkt 11.2.1 gilt weiter, bei Wohngebäuden mit bis zu zwei Wohnungen und drei oberirdischen Geschoßen auf Verlangen auch dieser nicht. Gruppen-, Bewegungs- und Unterrichtsräume in Kindergärten und Schulen: mindestens 3,00 m, in Kindergärten in bestehenden Gebäuden unter Bedingungen 2,50 m.',
        },
        {
          key: 'Oberösterreich',
          value: 'Wohnräume in ausgebauten Dachräumen und in verdichteter Flachbauweise 2,40 m. In ausgebauten Dachräumen bei höchstens drei Wohnungen 2,20 m, in Wohngebäuden mit nur einer Wohnung 2,20 m.',
        },
        {
          key: 'Salzburg',
          value: 'Für Start- und Übergangswohnungen genügen 2,40 m statt 2,50 m.',
        },
        {
          key: 'Vorarlberg',
          value: 'In Wohnungen reichen 2,40 m auch dort, wo die Punkte 11.2.2 und 11.2.3 mehr verlangen würden (§ 26 Abs. 9 Bautechnikverordnung).',
        },
        {
          key: 'Wien',
          value: 'Werden in Gebäuden, die bei Inkrafttreten der WBTV 2020 bestanden, Flächenheizungen zur Dekarbonisierung eingebaut, genügen 2,40 m (Art. V Abs. 8 Bauordnung). Für Unterkunftsräume in Beherbergungsstätten genügen bei 15 m³ Luftraum je Schlafstelle und Lüftungsvorkehrungen 2,20 m im Mittel (§ 119 Abs. 3).',
        },
      ],
      cite: [5, 6, 7, 8, 9, 11],
    },
    {
      kind: 'text',
      title: 'Arbeitsstätten: § 23 AStV.',
      paragraphs: [
        'Arbeitsräume brauchen grundsätzlich mindestens 3,00 m lichte Höhe. Bei Arbeiten mit geringer körperlicher Belastung und ohne erschwerende Bedingungen genügen 2,80 m bei mehr als 100 m² bis 500 m² Bodenfläche und 2,50 m bis 100 m². Bei unebenen Decken zählt die durchschnittliche Höhe.',
        'Das ist Arbeitnehmerschutzrecht und gilt neben dem Baurecht. Ein Büro, das nach der Baubehörde in Ordnung ist, kann arbeitnehmerschutzrechtlich zu niedrig sein.',
      ],
      cite: [10],
    },
  ],
  product:
    'Welche Raumhöhe für Ihr Dachgeschoß in Ihrem Bundesland gilt, beantwortet {name} am Projekt mit Punkt, Ausgabe und Fundstelle zum Öffnen. Gebäudeklasse und Nutzung kommen aus dem Projekt.',
  faq: [
    {
      q: 'Wie hoch muss ein Wohnzimmer mindestens sein?',
      a: 'Mit 2,50 m lichter Höhe ist die Richtlinie jedenfalls erfüllt, bei höchstens drei Wohnungen im Gebäude und in Reihenhäusern mit 2,40 m. In Niederösterreich, Oberösterreich und Vorarlberg gilt anderes.',
    },
    {
      q: 'Welche Raumhöhe braucht man im Dachgeschoß?',
      a: 'Das jeweilige Mindestmaß muss über mindestens der Hälfte der Fußbodenfläche eingehalten sein. Flächen unter 1,50 m zählen bei dieser Berechnung nicht mit. Ein Raum mit 30 m² Fläche über 1,50 m braucht das Mindestmaß also auf mindestens 15 m².',
    },
    {
      q: 'Wie hoch muss ein Keller sein?',
      a: 'Kellerräume, die keine Aufenthaltsräume sind, mindestens 2,10 m. Reine Technikräume, die nur zum Service betreten werden, sind ausgenommen. Wird ein Kellerraum zum Aufenthaltsraum, gelten die höheren Werte.',
    },
    {
      q: 'Was ist der Unterschied zwischen lichter Raumhöhe und Geschoßhöhe?',
      a: 'Die lichte Raumhöhe ist das freie Maß zwischen fertigem Fußboden und fertiger Decke. Die Geschoßhöhe reicht von Fußboden zu Fußboden und enthält damit Decke und Aufbauten.',
    },
    {
      q: 'Darf ein Unterzug die Mindestraumhöhe unterschreiten?',
      a: 'Ja, stellenweise. Punkt 11.2.5 der OIB-Richtlinie 3 erlaubt Unterschreitungen durch Unterzüge, Leitungsführungen und Treppenläufe.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Minimum ceiling height in Austria',
  description:
    '2.50 m, 2.40 m or 2.10 m: the clear room height OIB guideline 3 asks for, how sloped ceilings count and where the states calculate differently.',
  name: 'Ceiling height',
  heading: 'How high must a room be?',
  answer:
    'In dwellings a clear height (lichte Raumhöhe) of 2.50 m is always sufficient, and 2.40 m with no more than three dwellings and in terraced houses. Other rooms need at least 2.10 m (OIB guideline 3, points 11.2 and 11.3). Lower Austria repealed these figures with effect from 1 March 2026.',
  drawing: 'Section through a room: the clear height from finished floor to finished ceiling is drawn in red.',
  blocks: [
    {
      kind: 'table',
      title: 'The minimum heights at a glance.',
      intro: 'Clear heights under the 2023 edition. The figures in points 11.2 and 11.3 are the same in the 2019 edition.',
      head: ['Situation', 'At least', 'Source'],
      rows: [
        ['Habitable rooms in dwellings, workrooms with light physical work', '2.50 m', 'guideline 3, point 11.2.2'],
        ['Habitable rooms in dwellings with no more than three dwellings and in terraced houses', '2.40 m', 'guideline 3, point 11.2.3'],
        ['Habitable room under a sloped roof', 'minimum over half of the floor area', 'guideline 3, point 11.2.4'],
        ['Rooms that are not habitable', '2.10 m', 'guideline 3, point 11.3.1'],
        ['Other rooms under a sloped roof', '2.10 m over half of the floor area', 'guideline 3, point 11.3.2'],
        ['Stairs, corridors, ramps', '2.10 m', 'guideline 4, point 2.4.8 (2019: point 2.5)'],
        ['Doors, usable clear height', '2.00 m', 'guideline 4, point 2.7.2'],
      ],
      note: 'The figure for other rooms does not apply to plant rooms entered only for servicing. Under sloped roofs, areas lower than 1.50 m are left out of the calculation.',
      cite: [0, 2],
    },
    {
      kind: 'text',
      title: 'What "always met" means.',
      paragraphs: [
        'The actual test is in point 11.2.1: the clear height must be set by use, floor area and number of people so that there is enough air volume. 2.50 m and 2.40 m are the heights at which this is met without further proof.',
        'Local shortfalls caused by beams, services or stair flights are allowed (point 11.2.5). The explanatory notes also accept lower areas if the rest of the room is higher and the air volume of the minimum height is reached. They say that a height that is too low cannot be made up with a ventilation system.',
        'As a guide to air volume the notes quote from the literature 6 m³ per sleeper in a bedroom and 10 m³ with physical or manual work.',
      ],
      cite: [0, 1],
    },
    {
      kind: 'rows',
      title: 'Clear height and storey height.',
      intro: 'Two dimensions easily confused on a drawing.',
      rows: [
        {
          key: 'Clear height (RH)',
          value: 'From finished floor to finished underside of the ceiling. The dimensions in guideline 3 are finished dimensions after completion. Tolerances may be used in execution only, not in design.',
        },
        {
          key: 'Storey height (GH)',
          value: 'From top of floor to top of floor of the storey above, as the Lower Austrian building code defines a storey, for instance. It includes the slab and floor build-up.',
        },
        {
          key: 'Example',
          value: '2.50 m clear plus 0.40 m of slab and floor build-up gives a storey height of 2.90 m. The 0.40 m is an assumption, not a benchmark.',
        },
      ],
      cite: [0, 3, 4],
    },
    {
      kind: 'rows',
      title: 'What the states do differently.',
      intro: 'As of 25 December 2026. The ordinance text for the site is decisive.',
      rows: [
        {
          key: 'Lower Austria',
          value: 'Points 11.2.2 to 11.2.5 and 11.3 to 11.3.2 repealed from 1 March 2026 (LGBl. 9/2026). Point 11.2.1 still applies, but not on request for residential buildings with up to two dwellings and three storeys above ground. Group, movement and classrooms in kindergartens and schools: at least 3.00 m, or 2.50 m under conditions for kindergartens in existing buildings.',
        },
        {
          key: 'Upper Austria',
          value: 'Living rooms in converted roof space and in dense low-rise development 2.40 m. In converted roof space with no more than three dwellings 2.20 m, in residential buildings with a single dwelling 2.20 m.',
        },
        {
          key: 'Salzburg',
          value: 'For starter and transitional dwellings 2.40 m is enough instead of 2.50 m.',
        },
        {
          key: 'Vorarlberg',
          value: 'In dwellings 2.40 m is enough even where points 11.2.2 and 11.2.3 would ask for more (§ 26(9) of the building technology ordinance).',
        },
        {
          key: 'Vienna',
          value: 'Where surface heating is retrofitted for decarbonisation in buildings existing when WBTV 2020 took effect, 2.40 m is enough (Art. V(8) of the building code). For rooms in accommodation businesses an average of 2.20 m is enough with 15 m³ of air per bed and ventilation measures (§ 119(3)).',
        },
      ],
      cite: [5, 6, 7, 8, 9, 11],
    },
    {
      kind: 'text',
      title: 'Workplaces: § 23 AStV.',
      paragraphs: [
        'Workrooms need a clear height of at least 3.00 m as a rule. For light physical work without aggravating conditions 2.80 m is enough with more than 100 m² up to 500 m² of floor area, and 2.50 m up to 100 m². With an uneven ceiling the average height counts.',
        'This is worker protection law and applies alongside building law. An office that satisfies the building authority can still be too low for worker protection.',
      ],
      cite: [10],
    },
  ],
  product:
    'Which ceiling height applies to your attic in your state is something {name} answers for the project, with point, edition and passage to open. Building class and uses come from the project.',
  faq: [
    {
      q: 'How high must a living room be?',
      a: 'With 2.50 m clear height the guideline is always met, and with 2.40 m if the building has no more than three dwellings or is a terraced house. Lower Austria, Upper Austria and Vorarlberg differ.',
    },
    {
      q: 'What ceiling height do you need in an attic?',
      a: 'The relevant minimum must be met over at least half the floor area. Areas below 1.50 m are not counted in that calculation. A room with 30 m² of floor above 1.50 m needs the minimum on at least 15 m².',
    },
    {
      q: 'How high must a basement be?',
      a: 'Basement rooms that are not habitable need at least 2.10 m. Pure plant rooms entered only for servicing are exempt. A basement room that becomes habitable needs the higher figures.',
    },
    {
      q: 'What is the difference between clear height and storey height?',
      a: 'The clear height is the free dimension between finished floor and finished ceiling. The storey height runs from floor to floor and so includes slab and build-up.',
    },
    {
      q: 'May a beam go below the minimum height?',
      a: 'Yes, locally. Point 11.2.5 of OIB guideline 3 allows shortfalls caused by beams, services and stair flights.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: [
    'glossary/aufenthaltsraum',
    'glossary/belichtungsflaeche',
    'glossary/stiege',
    'glossary/gebaeudeklasse',
    'state/niederoesterreich',
    'state/oberoesterreich',
  ],
  sources: [
    {
      title: 'OIB-Richtlinie 3',
      passage: 'Vorbemerkungen und Punkt 11',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 3, Erläuterungen',
      passage: 'zu Punkt 11',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 4',
      passage: 'Punkte 2.4.8 und 2.7',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'NÖ Bauordnung 2014',
      passage: '§ 4 (Geschoß)',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001079',
    },
    {
      title: 'Plandarstellung gemäß ÖNORM A 6240-2, Vorlesungsskriptum',
      passage: 'Abkürzungen',
      edition: 'Version 9, 2009/10',
      url: 'https://www.bauberufe.eu/images/doks/Plandarstellung_Oenorm_A_6240.pdf',
    },
    {
      title: 'NÖ LGBl. Nr. 9/2026',
      passage: '§ 70 Abs. 24 und 26 NÖ Bauordnung 2014',
      edition: 'ausgegeben am 22. Jänner 2026',
      url: 'https://www.ris.bka.gv.at/eli/lgbl/NI/2026/9/20260122',
    },
    {
      title: 'Oö. Bautechnikverordnung 2013',
      passage: '§ 3 Abs. 2',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrOO&Gesetzesnummer=20000727',
    },
    {
      title: 'Salzburger Bautechnikverordnung',
      passage: 'Anlage 1',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrSbg&Gesetzesnummer=20001612',
    },
    {
      title: 'Vorarlberger Bautechnikverordnung',
      passage: '§ 26 Abs. 9',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrVbg&Gesetzesnummer=20000735',
    },
    {
      title: 'Bauordnung für Wien',
      passage: '§ 119 Abs. 3 und Art. V Abs. 8',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006',
    },
    {
      title: 'Arbeitsstättenverordnung (AStV)',
      passage: '§ 23',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10009098',
    },
    {
      title: 'NÖ Bautechnikverordnung 2014',
      passage: '§§ 5 und 6',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001081',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
