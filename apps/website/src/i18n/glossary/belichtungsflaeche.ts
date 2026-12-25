import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const architekturlichte =
  'Fertigmaß der Öffnung für Belichtungselemente in Wänden oder Dächern, gemessen in der Fassadenebene bzw. in der Ebene der Dachhaut.';

const de: KnowledgeCopy = {
  title: 'Belichtungsfläche: 12 % nach OIB-RL 3',
  description:
    'Wie groß Fenster in Aufenthaltsräumen sein müssen: 12 % Architekturlichte, Zuschläge bei Auskragung und Raumtiefe, 45° Lichteinfall und Sicht.',
  name: 'Belichtungsfläche',
  heading: 'Wie groß muss die Belichtungs\u00ADfläche sein?',
  answer:
    'In Aufenthaltsräumen muss die gesamte Lichteintrittsfläche mindestens 12 % der Bodenfläche betragen (OIB-Richtlinie 3, Punkt 9.1.1). Gemessen wird die Architekturlichte, also das Fertigmaß der Öffnung in der Fassade oder Dachhaut. Auskragungen über 1,50 m und Raumtiefen über 5,00 m erhöhen den Wert.',
  drawing:
    'Schnitt durch einen Aufenthaltsraum. Rot sind die Öffnungen, die Licht einlassen: das Fenster in der Rückwand und die Balkontür in der Außenwand.',
  blocks: [
    {
      kind: 'passage',
      title: 'Was gemessen wird: die Architekturlichte.',
      intro: 'OIB-Richtlinien, Begriffsbestimmungen, Ausgabe Mai 2023:',
      quote: architekturlichte,
      quoteLang: 'de',
      cite: [0],
    },
    {
      kind: 'text',
      title: 'Die Grundregel.',
      paragraphs: [
        'Punkt 9.1.1 nennt Fenster, Lichtkuppeln und Oberlichtbänder und addiert ihre Flächen. 12 % sind die Untergrenze für den Raum als Ganzes. Die [Rohbaulichte](glossary/rohbaulichte) aus dem Plan ist zu groß, um damit zu rechnen. Zählen Sie das Fertigmaß, so wie es eingebaut wird.',
      ],
      cite: [1],
    },
    {
      kind: 'table',
      title: 'Zuschlag bei Auskragungen über dem Fenster.',
      intro:
        'Balkone, Dachvorsprünge, Loggien, Erker und vorspringende Geschoße desselben Bauwerks, die den erforderlichen freien Lichteinfall beeinträchtigen. Gemessen wird von der Fassadenflucht bei der jeweiligen Lichteintrittsfläche.',
      head: ['Auskragung', 'Ausgabe 2023 (Punkt 9.1.3)', 'Ausgabe 2019 (Punkt 9.1.3)'],
      rows: [
        ['bis 1,50 m', '12 %', '12 %'],
        ['über 1,50 m bis 3,00 m', '15 %', '15 %'],
        ['über 3,00 m', '15 % und je angefangenem weiteren Meter 2 % dazu', '15 %'],
      ],
      note: 'Alle Werte in Prozent der Bodenfläche des Raums. Ausgabe 2019 gilt in der Steiermark, in Vorarlberg und im Burgenland. Dort bleibt es ab 1,50 m bei 15 %, auch wenn die Auskragung tiefer als 3,00 m ist.',
      cite: [1, 2],
    },
    {
      kind: 'text',
      title: 'Zuschlag bei tiefen Räumen.',
      paragraphs: [
        'Ab einer Raumtiefe von mehr als 5,00 m steigt die nötige Fläche um 1 % der gesamten Bodenfläche je angefangenem Meter zusätzlicher Tiefe (Punkt 9.1.4). Ein 5,20 m tiefer Raum bekommt also bereits den vollen Zuschlag von 1 %. Nach der Ausgabe 2023 gehen abweichende Regeln aus anderen Rechtsmaterien vor, etwa aus der Arbeitsstättenverordnung. Ausgabe 2019 enthält diesen Zusatz nicht.',
      ],
      cite: [1, 2],
    },
    {
      kind: 'steps',
      title: 'Rechenbeispiel.',
      intro: 'Beispiel nach Ausgabe 2023, nicht Teil der Richtlinie: ein Wohnzimmer 4,00 m breit und 6,00 m tief, also 24 m² Bodenfläche, mit einem 2,00 m tiefen Balkon darüber, der den Lichteinfall beeinträchtigt.',
      steps: [
        {
          title: 'Grundwert.',
          text: 'Die Auskragung liegt zwischen 1,50 und 3,00 m, es gelten 15 %: 3,60 m².',
        },
        {
          title: 'Raumtiefe.',
          text: '6,00 m sind 1,00 m über 5,00 m, also ein angefangener Meter: 1 % dazu, das sind 0,24 m².',
        },
        {
          title: 'Ergebnis.',
          text: 'Mindestens 3,84 m² Architekturlichte. Ohne Balkon wären es 2,88 m² plus 0,24 m², also 3,12 m². Bei einem 3,50 m tiefen Balkon kämen 2 % dazu, zusammen 4,32 m².',
        },
      ],
      cite: [1],
    },
    {
      kind: 'text',
      title: 'Freier Lichteinfall unter 45 Grad.',
      paragraphs: [
        'Die 12 % zählen nur, wenn Licht ankommt. Nach Punkt 9.1.2 ist das erfüllt, wenn ein freier Lichteinfallswinkel von 45 Grad zur Horizontalen eingehalten wird, gemessen von der Fassadenflucht oder von der Ebene der Dachhaut. Dieser Winkel darf seitlich um höchstens 30 Grad verschwenkt werden. Die Erläuterungen beschreiben dafür ein Lichtprisma, das man auf die Lichteintrittsfläche konstruiert.',
        'Was als freier Lichteinfall gilt, etwa gegenüber dem Nachbarn, richtet sich nach Raumordnungsrecht und Baurecht des Landes. So dürfen 45 Grad in [Oberösterreich](state/oberoesterreich) überschritten werden, wenn die zulässige oder vorhandene Nachbarbebauung das bedingt und eine andere Lage der Räume nicht möglich oder eine besondere Härte wäre. [Wien](state/wien) regelt in § 106 Abs. 2 der Bauordnung, welcher Bestand und welche Bauteile bei den Lichtprismen zählen. Nach Abs. 3 gilt der Lichteinfall an manchen Straßenfronten jedenfalls als gesichert.',
      ],
      cite: [1, 3, 4, 5],
    },
    {
      kind: 'rows',
      title: 'Die Sicht nach außen ist ein eigener Nachweis.',
      intro: 'Punkt 9.2 gilt für Aufenthaltsräume von Wohnungen.',
      rows: [
        {
          key: 'Alle nötigen Öffnungen (9.2.1)',
          value: 'Mindestens 2,00 m freie Sicht, von der Fassadenflucht und normal auf die Öffnung. Die Erläuterungen erlauben hier kein Verschwenken.',
        },
        {
          key: 'Ein Raum je Wohnung (9.2.2)',
          value: 'Mindestens eine nötige Öffnung mit 6,00 m freier waagrechter Sicht in 1,20 m Höhe. Reine Sicht zum Himmel reicht nicht.',
        },
        {
          key: 'Dachflächenfenster (9.2.3)',
          value: '9.2.1 und 9.2.2 gelten sinngemäß. Gemessen wird ab der Flucht der Dachhaut.',
        },
      ],
      cite: [1, 3],
    },
    {
      kind: 'text',
      title: 'Wintergarten, Ausnahmen und Bestand.',
      paragraphs: [
        'Liegt ein Wintergarten oder eine verglaste Loggia vor dem Fenster, muss außen und innen nachgewiesen werden. Außen zählen beide Bodenflächen samt Raumtiefe, und die äußere Fläche darf nicht kleiner sein als die innere (Punkt 9.1.5).',
        'Für Räume, deren Nutzung weniger oder kein Tageslicht erfordert, gelten die Punkte 9.1.1 bis 9.1.5 nicht (Punkt 9.1.6). Die Erläuterungen nennen Dunkelkammern, Räume in Tiefgaragen, kulturelle Einrichtungen und Kellerlokale.',
        'Bei Umbauten im Bestand sind Abweichungen für die bestehenden Bauwerksteile zulässig, wenn sich das ursprüngliche Anforderungsniveau des rechtmäßigen Bestands nicht verschlechtert (Punkt 14).',
      ],
      cite: [1, 3],
    },
    {
      kind: 'text',
      title: 'Sonderregeln in den Ländern und für Arbeitsstätten.',
      paragraphs: [
        'In [Niederösterreich](state/niederoesterreich) kann der Bauwerber bei Wohngebäuden mit höchstens zwei Wohnungen und drei oberirdischen Geschoßen ausdrücklich verlangen, dass die Punkte 9.1 und 9.2 nicht gelten (§ 5 Bautechnikverordnung). Das betrifft nicht Bereiche außerhalb der Wohnungen.',
        'In Arbeitsstätten verlangt § 25 der Arbeitsstättenverordnung Lichteintrittsflächen von mindestens 10 % der Bodenfläche, die direkt ins Freie führen, und eine Sichtverbindung von mindestens 5 %. Lichtkuppeln und Glasdächer zählen dort nicht als Sichtverbindung.',
      ],
      cite: [6, 7],
    },
  ],
  product:
    'Mit den Angaben aus Ihrem Projekt beantwortet {name} Fragen zur Belichtung nach der Ausgabe, die für den Bauplatz gilt, mit Punkt und Fundstelle zum Öffnen. Gemessen wird im Plan weiterhin von Ihnen.',
  faq: [
    {
      q: 'Wie viel Prozent Fensterfläche braucht ein Wohnzimmer?',
      a: 'Mindestens 12 % der Bodenfläche als Architekturlichte aller Lichteintrittsflächen (OIB-Richtlinie 3, Punkt 9.1.1). Bei einem 24 m² großen Raum sind das 2,88 m², bei Auskragungen oder mehr als 5 m Raumtiefe mehr.',
    },
    {
      q: 'Zählt die Rohbaulichte oder die Glasfläche?',
      a: 'Weder noch. Die Richtlinie rechnet mit der Architekturlichte, dem Fertigmaß der Öffnung in der Fassadenebene. Die Rohbaulichte ist größer, die Glasfläche kleiner.',
    },
    {
      q: 'Was gilt bei Dachflächenfenstern?',
      a: 'Ihre Architekturlichte wird in der Ebene der Dachhaut gemessen und zählt mit. Der freie Lichteinfall wird von dieser Ebene aus geprüft, und die Sichtregeln 9.2.1 und 9.2.2 gelten sinngemäß. Ein hoch liegendes Dachfenster allein mit Blick zum Himmel erfüllt die waagrechte Sicht nicht.',
    },
    {
      q: 'Muss ein Bad ein Fenster haben?',
      a: 'Für die Belichtung nach Punkt 9.1 nicht, weil ein Badezimmer kein Aufenthaltsraum ist. Lüftung braucht es trotzdem, natürlich oder mechanisch (Punkt 10.1.2).',
    },
    {
      q: 'Gilt die 12-%-Regel auch beim Dachgeschoßausbau im Bestand?',
      a: 'Die Erleichterung in Punkt 14 gilt nur für bestehende Bauwerksteile: Dort sind Abweichungen zulässig, wenn sich das Niveau des rechtmäßigen Bestands nicht verschlechtert. Was das im Einzelfall heißt, klärt die Behörde.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Daylight area: the Austrian 12 % rule',
  description:
    'How large windows of habitable rooms must be: 12 % finished opening, more for projections and deep rooms, 45° light and a view to the outside.',
  name: 'Daylight opening',
  heading: 'How large must the daylight opening be?',
  answer:
    'In habitable rooms the total light opening (Lichteintrittsfläche) must be at least 12 % of the floor area (OIB guideline 3, point 9.1.1). The figure counted is the finished opening in the facade or roof plane (Architekturlichte). Projections over 1.50 m and rooms deeper than 5.00 m raise it.',
  drawing: 'Section through a habitable room. In red, the openings that let light in: the window in the back wall and the balcony door in the outer wall.',
  blocks: [
    {
      kind: 'passage',
      title: 'What is measured: the finished opening (Architekturlichte).',
      intro: 'OIB guidelines, definitions, May 2023 edition, our translation:',
      quote:
        'Finished dimension of the opening for daylight elements in walls or roofs, measured in the facade plane or in the plane of the roof covering.',
      quoteLang: 'en',
      cite: [0],
    },
    {
      kind: 'text',
      title: 'The basic rule.',
      paragraphs: [
        'Point 9.1.1 names windows, dome lights and ribbon rooflights and adds their areas. 12 % is the floor for the room as a whole. The raw opening (Rohbaulichte) on the drawing is too large to use; see [raw opening](glossary/rohbaulichte). Count the finished dimension as it will be installed.',
      ],
      cite: [1],
    },
    {
      kind: 'table',
      title: 'Surcharge for projections above the window.',
      intro:
        'Balconies, roof overhangs, loggias, oriels and projecting storeys of the same structure that interfere with the required free light. The projection is measured from the facade line at the light opening concerned.',
      head: ['Projection', '2023 edition (point 9.1.3)', '2019 edition (point 9.1.3)'],
      rows: [
        ['up to 1.50 m', '12 %', '12 %'],
        ['over 1.50 m up to 3.00 m', '15 %', '15 %'],
        ['over 3.00 m', '15 % plus 2 % for every further metre started', '15 %'],
      ],
      note: 'All values are percentages of the room’s floor area. The 2019 edition applies in Styria, Vorarlberg and Burgenland. There the figure stays at 15 % beyond 1.50 m, even if the projection is deeper than 3.00 m.',
      cite: [1, 2],
    },
    {
      kind: 'text',
      title: 'Surcharge for deep rooms.',
      paragraphs: [
        'Once the room is deeper than 5.00 m, the required area rises by 1 % of the total floor area for every further metre started (point 9.1.4). A room 5.20 m deep already gets the full 1 %. Under the 2023 edition, differing rules from other fields of law, for instance the Workplace Ordinance, take precedence. The 2019 edition has no such clause.',
      ],
      cite: [1, 2],
    },
    {
      kind: 'steps',
      title: 'Worked example.',
      intro: 'An example under the 2023 edition, not part of the guideline: a living room 4.00 m wide and 6.00 m deep, so 24 m² of floor, with a 2.00 m deep balcony above that interferes with the light.',
      steps: [
        {
          title: 'Base figure.',
          text: 'The projection lies between 1.50 and 3.00 m, so 15 % applies: 3.60 m².',
        },
        {
          title: 'Room depth.',
          text: '6.00 m is 1.00 m over 5.00 m, one metre started: add 1 %, which is 0.24 m².',
        },
        {
          title: 'Result.',
          text: 'At least 3.84 m² of finished opening. Without the balcony it would be 2.88 m² plus 0.24 m², so 3.12 m². A balcony 3.50 m deep adds 2 %, 4.32 m² in total.',
        },
      ],
      cite: [1],
    },
    {
      kind: 'text',
      title: 'Free light at 45 degrees.',
      paragraphs: [
        'The 12 % only count if light arrives. Under point 9.1.2 this is met if a free angle of 45 degrees to the horizontal is kept, measured from the facade line or the roof plane. The angle may be swung sideways by no more than 30 degrees. The explanatory notes describe it as a light prism constructed on the light opening.',
        'What counts as free light, towards a neighbour for instance, depends on the state’s planning and building law. In [Upper Austria](state/oberoesterreich) the 45 degrees may be exceeded where permissible or existing neighbouring buildings force it and placing the rooms elsewhere is impossible or would be a particular hardship. [Vienna](state/wien) sets out in § 106(2) of its building code which existing buildings and parts count for the light prisms. Under § 106(3) the light counts as secured on certain street fronts.',
      ],
      cite: [1, 3, 4, 5],
    },
    {
      kind: 'rows',
      title: 'The view to the outside is a separate check.',
      intro: 'Point 9.2 applies to habitable rooms in dwellings.',
      rows: [
        {
          key: 'All required openings (9.2.1)',
          value: 'At least 2.00 m of free view, measured from the facade line and square to the opening. The explanatory notes do not allow swinging it here.',
        },
        {
          key: 'One room per dwelling (9.2.2)',
          value: 'At least one required opening with 6.00 m of free horizontal view at 1.20 m height. A view of the sky alone is not enough.',
        },
        {
          key: 'Roof windows (9.2.3)',
          value: '9.2.1 and 9.2.2 apply correspondingly. Distances are measured from the line of the roof covering.',
        },
      ],
      cite: [1, 3],
    },
    {
      kind: 'text',
      title: 'Conservatories, exceptions and existing buildings.',
      paragraphs: [
        'With a conservatory or glazed loggia in front of the window, check the outer and the inner opening. For the outer one both floor areas and depths count, and the outer area must be at least as large as the required inner one (point 9.1.5).',
        'Points 9.1.1 to 9.1.5 do not apply to rooms whose use needs less or no daylight (point 9.1.6). The explanatory notes name darkrooms, rooms in underground garages, cultural facilities and cellar bars.',
        'In alterations of existing buildings, deviations are allowed for existing building parts if the original level of requirements of the lawful stock is not made worse (point 14).',
      ],
      cite: [1, 3],
    },
    {
      kind: 'text',
      title: 'State rules and workplaces.',
      paragraphs: [
        'In [Lower Austria](state/niederoesterreich) the applicant may expressly ask that points 9.1 and 9.2 do not apply to residential buildings with no more than two dwellings and three storeys above ground (§ 5 of the building technology ordinance). This does not cover areas outside the dwellings.',
        'In workplaces § 25 of the Workplace Ordinance requires light openings of at least 10 % of the floor area leading directly outside, and a view to the outside of at least 5 %. Dome lights and glass roofs do not count as a view there.',
      ],
      cite: [6, 7],
    },
  ],
  product:
    'With the details from your project, {name} answers daylight questions under the edition binding on the site, with point and passage to open. You still take the measurements from your drawings.',
  faq: [
    {
      q: 'How much window area does a living room need?',
      a: 'At least 12 % of the floor area as finished opening of all light openings (OIB guideline 3, point 9.1.1). For a 24 m² room that is 2.88 m², more with projections or a depth over 5 m.',
    },
    {
      q: 'Do you count the raw opening or the glass area?',
      a: 'Neither. The guideline uses the finished opening in the facade plane (Architekturlichte). The raw opening is larger, the glass area smaller.',
    },
    {
      q: 'What applies to roof windows?',
      a: 'Their finished opening is measured in the plane of the roof covering and counts. Free light is checked from that plane, and view rules 9.2.1 and 9.2.2 apply correspondingly. A high roof window showing only sky does not satisfy the horizontal view.',
    },
    {
      q: 'Does a bathroom need a window?',
      a: 'Not for daylight under point 9.1, because a bathroom is not a habitable room. It still needs natural or mechanical ventilation (point 10.1.2).',
    },
    {
      q: 'Does the 12 % rule apply when converting an existing attic?',
      a: 'The relief in point 14 covers existing building parts only: there deviations are allowed if the level of the lawful stock is not made worse. The authority decides what that means in a given case.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: [
    'glossary/aufenthaltsraum',
    'glossary/rohbaulichte',
    'glossary/raumhoehe',
    'state/niederoesterreich',
    'state/wien',
  ],
  sources: [
    {
      title: 'OIB-Richtlinien, Begriffsbestimmungen',
      passage: 'Architekturlichte',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 3',
      passage: 'Punkte 9 und 14',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 3 als Anlage zur Steiermärkischen Bautechnikverordnung 2020',
      passage: 'Punkt 9',
      edition: 'Ausgabe April 2019',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrStmk&Gesetzesnummer=20001611',
    },
    {
      title: 'OIB-Richtlinie 3, Erläuterungen',
      passage: 'zu Punkt 9',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'Oö. Bautechnikverordnung 2013',
      passage: '§ 3 Abs. 2',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrOO&Gesetzesnummer=20000727',
    },
    {
      title: 'Bauordnung für Wien',
      passage: '§ 106',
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
      title: 'Arbeitsstättenverordnung (AStV)',
      passage: '§ 25',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10009098',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
