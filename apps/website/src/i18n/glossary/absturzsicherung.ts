import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const erfordernis =
  'Alle im gewöhnlichen Gebrauch zugänglichen Stellen eines Gebäudes mit einer Absturzhöhe von 60 cm oder mehr, bei denen eine hohe Gefahr eines Absturzes besteht, jedenfalls aber ab einer Absturzhöhe von 1,00 m, sind mit einer Absturzsicherung zu sichern.';

const standflaeche =
  'Als Standfläche gelten die Fußbodenoberkante, Stufenauftrittsfläche sowie jede betretbare Fläche eines Bauteiles (z.B. Vormauerung, Sockel), wenn sich diese Fläche auf einer Höhe von höchstens 60 cm befindet und eine Tiefe von mindestens 15 cm aufweist.';

const de: KnowledgeCopy = {
  title: 'Absturzsicherung: Geländerhöhe nach OIB',
  description:
    'Geländerhöhe in Österreich: ab wann gesichert werden muss, 1,00 m oder 1,10 m, 12-cm-Öffnungen, Kletterschutz, Glas, Brüstungen und Ausnahmen.',
  name: 'Absturzsicherung',
  heading: 'Wie hoch muss ein Geländer sein?',
  answer:
    'Ab 1,00 m Absturzhöhe ist jede im gewöhnlichen Gebrauch zugängliche Stelle zu sichern, bei hoher Absturzgefahr schon ab 60 cm. Die Absturzsicherung ist mindestens 1,00 m hoch, ab mehr als 12 m Absturzhöhe 1,10 m, bei Wohnungstreppen genügen 90 cm (OIB-Richtlinie 4, Punkte 4.1.1 und 4.2.1).',
  drawing: 'Schnitt durch einen Balkon: Die Höhe des Geländers über dem Fußboden ist rot eingetragen.',
  blocks: [
    {
      kind: 'passage',
      title: 'Ab wann muss gesichert werden?',
      intro: 'OIB-Richtlinie 4, Ausgabe Mai 2023, Punkt 4.1.1:',
      quote: erfordernis,
      quoteLang: 'de',
      cite: [0],
    },
    {
      kind: 'text',
      title: 'Der Bereich zwischen 60 cm und 1,00 m ist Ihre Beurteilung.',
      paragraphs: [
        'Die Erläuterungen nennen unter 60 cm ein "akzeptiertes Risiko". Zwischen 60 cm und 1,00 m ist zu prüfen, ob eine hohe Gefahr besteht: nach Verwendungszweck, Nutzern, Gelände und Untergrund im Sturzbereich. Bei Bauten für Kinder, ältere Menschen oder Menschen mit Behinderung kann schon weniger als ein Meter gefährlich sein.',
        'Keine Absturzsicherung ist nötig, wenn sie dem Zweck widerspricht, etwa bei Laderampen und Schwimmbecken (Punkt 4.1.1).',
      ],
      cite: [0, 1],
    },
    {
      kind: 'table',
      title: 'Mindesthöhen.',
      intro: 'Gemessen ab der Standfläche, Punkt 4.2.1 und folgende.',
      head: ['Situation', 'Mindesthöhe', 'Punkt'],
      rows: [
        ['Absturzhöhe bis 12 m', '1,00 m', '4.2.1'],
        ['Absturzhöhe von mehr als 12 m', '1,10 m', '4.2.1'],
        ['Wohnungstreppen', '90 cm', '4.2.1'],
        ['obere Tiefe ab 20 cm, etwa Brüstung oder Fensterparapet', 'Höhe minus halbe Tiefe, mindestens 85 cm', '4.2.1'],
        ['Versammlungsstätten unmittelbar vor Sitzreihen', 'bis herab auf 80 cm', '4.2.2'],
        ['Freibereiche, neben Bauteilen bis 60 cm Höhe', '1,00 m über deren Oberkante, ab mehr als 12 m Absturzhöhe 1,10 m', '4.2.7'],
      ],
      note: 'Die Zeile für Bauteile in Freibereichen ist in Ausgabe 2023 neu. Sie betrifft zum Beispiel Einfassungen von Dachbegrünungen neben der Brüstung.',
      cite: [0, 1],
    },
    {
      kind: 'passage',
      title: 'Von wo gemessen wird: die Standfläche.',
      intro: 'OIB-Richtlinien, Begriffsbestimmungen, Ausgabe Mai 2023. Ein niedriger Sockel oder eine Vormauerung, auf die man treten kann, hebt die Messlatte.',
      quote: standflaeche,
      quoteLang: 'de',
      cite: [2],
    },
    {
      kind: 'steps',
      title: 'Die Abminderung bei der Brüstung.',
      intro: 'Beispiele, gerechnet nach Punkt 4.2.1, Absturzhöhe bis 12 m.',
      steps: [
        { title: '24 cm tiefe Brüstung.', text: '1,00 m minus 12 cm ergibt 88 cm.' },
        { title: '30 cm tiefe Brüstung.', text: '1,00 m minus 15 cm ergibt 85 cm, das Mindestmaß.' },
        { title: '40 cm tiefe Brüstung.', text: 'Rechnerisch 80 cm, verlangt sind trotzdem 85 cm.' },
      ],
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'Öffnungen: der Würfel mit 12 cm Kantenlänge.',
      intro: 'Punkt 4.2.4 prüft mit einem Würfel, nicht mit einer Kugel.',
      rows: [
        {
          key: 'Öffnungen im Geländer',
          value: 'In zumindest einer Richtung nicht größer als 12 cm. In Versammlungsstätten dürfen sie mehr als 80 cm über der Standfläche größer sein.',
        },
        {
          key: 'Geländer über der Standfläche',
          value: 'Unter der Geländerunterkante darf höchstens ein Würfel mit 12 cm Kantenlänge durchgehen.',
        },
        {
          key: 'Geländer neben der Standfläche',
          value: 'Höchstens ein Würfel mit 7,5 cm Kantenlänge, und höchstens 3 cm waagrechter Abstand.',
        },
        { key: 'Offene Setzstufen', value: 'Lichter Abstand höchstens 12 cm.' },
      ],
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'Kletterschutz zwischen 15 und 60 cm.',
      intro: 'Von 15 bis 60 cm über Stufenvorderkante oder Standfläche keine waagrechten oder schrägen Teile, außer das Hochklettern von Kindern wird erschwert. Beispiele aus Punkt 4.2.3:',
      rows: [
        { key: 'Vorsprünge', value: 'Waagrechte oder schräge Elemente stehen höchstens 3 cm vor.' },
        { key: 'Öffnungen', value: 'Senkrecht nicht größer als 2 cm.' },
        { key: 'Seilnetze', value: 'Maschenumfang höchstens 16 cm.' },
        { key: 'Lochbleche', value: 'Lochdurchmesser höchstens 4 cm.' },
        { key: 'Überstehender Handlauf', value: 'Geländeroberkante mindestens 15 cm nach innen überstehend.' },
      ],
      cite: [0],
    },
    {
      kind: 'text',
      title: 'Wann Brust- und Mittelwehr genügen.',
      paragraphs: [
        'Ist aufgrund der Nutzung mit Kindern üblicherweise nicht zu rechnen, reicht eine Sicherung aus Brust- und Mittelwehr (Punkt 4.2.5). Die Höhe bleibt gleich. Die Erläuterungen rechnen mit Kindern jedenfalls in Wohngebäuden, Kindergärten, Schulen, öffentlichen Gebäuden, Banken, Büros und Arztpraxen. Als Beispiel für die Ausnahme nennen sie Bereiche einer Betriebsstätte, die weder Besucher noch Kunden betreten.',
      ],
      cite: [0, 1],
    },
    {
      kind: 'text',
      title: 'Glas und Fenster.',
      paragraphs: [
        'Verglasungen, die vor Absturz schützen, müssen aus geeignetem Verbund-Sicherheitsglas sein, bei Isolierglas zumindest eine Scheibe (Punkt 4.2.6). Unabhängig davon braucht Glas entlang begehbarer Flächen bis 85 cm über der Standfläche Sicherheitsglas, Glastüren bis 1,50 m, in Gebäuden mit möglichem Menschengedränge auch die Flächen entlang der Wege bis 1,50 m (Punkt 5.1.1). Stattdessen geht auch eine Schutzvorrichtung gegen Anprall (Punkt 5.1.2).',
        'In Kindergärten, Schulen und ähnlichen Einrichtungen für Kinder bis zehn Jahre brauchen Fenster in für Kinder zugänglichen Räumen eine Kindersicherung, wenn die Oberkante des Fensterparapets mehr als 2,00 m über dem angrenzenden Gelände liegt (Punkt 4.1.2). Die Ausgabe 2023 nimmt Fenster aus, die Kinder nicht erreichen können.',
      ],
      cite: [0, 1],
    },
    {
      kind: 'table',
      title: 'Was die Ausgabe 2019 anders formuliert.',
      intro: 'In der Steiermark, in Vorarlberg und im Burgenland. Die Höhen und die 12 cm sind gleich.',
      head: ['Regel', 'Ausgabe 2019', 'Ausgabe 2023'],
      rows: [
        ['Begriff', 'Fallhöhe', 'Absturzhöhe'],
        ['Kletterschutz', 'Hochklettern wird erschwert', 'Hochklettern von Kindern wird erschwert'],
        ['Kindersicherung an Fenstern', 'ab mehr als 2,00 m Absturzhöhe', 'Oberkante Parapet mehr als 2,00 m über Gelände'],
        ['Bauteile in Freibereichen', 'keine eigene Regel', 'Punkt 4.2.7'],
      ],
      cite: [0, 3],
    },
    {
      kind: 'text',
      title: 'Bestand, Länder und Arbeitsstätten.',
      paragraphs: [
        'Bei Änderungen im Bestand darf für die bestehenden Bauwerksteile abgewichen werden, wenn das ursprüngliche Anforderungsniveau des rechtmäßigen Bestands nicht schlechter wird (Punkt 9). Das entscheidet im Einzelfall die Behörde.',
        '[Niederösterreich](state/niederoesterreich) verlangt in Kindergärten und Schulen in für Kinder und Jugendliche zugänglichen Absturzbereichen mindestens 1,25 m.',
        'Für Arbeitsstätten regelt die Arbeitsstättenverordnung die Sicherung eigens: An erhöhten Bereichen mit mehr als 1 m Absturzhöhe braucht es eine mindestens 1 m hohe Sicherung mit Mittelstange oder eine Brüstung, ab mehr als 2 m zusätzlich Fußleisten (§ 11 Abs. 3).',
      ],
      cite: [0, 4, 5],
    },
  ],
  product:
    'Ob eine Stelle zu sichern ist und wie hoch, hängt an Nutzung, Gebäude und Ausgabe. {name} beantwortet Fragen dazu für Ihr Projekt mit Punkt und Fundstelle zum Öffnen und sagt, wenn es eine eigene Einschätzung ist.',
  faq: [
    {
      q: 'Wie hoch muss ein Balkongeländer in Österreich sein?',
      a: 'Mindestens 1,00 m ab der Standfläche, bei mehr als 12 m Absturzhöhe 1,10 m (OIB-Richtlinie 4, Punkt 4.2.1). Bei einer tiefen Brüstung ab 20 cm darf die halbe Tiefe abgezogen werden, aber nicht unter 85 cm.',
    },
    {
      q: 'Ab welcher Höhe braucht man ein Geländer?',
      a: 'Jedenfalls ab 1,00 m Absturzhöhe, bei hoher Absturzgefahr schon ab 60 cm.',
    },
    {
      q: 'Wie groß dürfen die Abstände der Geländerstäbe sein?',
      a: 'In zumindest einer Richtung höchstens 12 cm. Darunter darf zwischen Geländer und Fußboden höchstens ein Würfel mit 12 cm Kante durchpassen, wenn das Geländer über der Standfläche steht.',
    },
    {
      q: 'Muss Balkonglas Verbund-Sicherheitsglas sein?',
      a: 'Wenn die Verglasung vor Absturz schützt, ja (Punkt 4.2.6). Bei Isolierglas zumindest eine Scheibe.',
    },
    {
      q: 'Braucht das Fensterparapet ein Geländer?',
      a: 'Die Parapethöhe selbst kann die Absturzsicherung sein. Sie misst ab der Standfläche: 1,00 m, ab mehr als 12 m Absturzhöhe 1,10 m, bei einer mindestens 20 cm tiefen Brüstung die halbe Tiefe weniger, nie unter 85 cm. Ist sie niedriger, braucht es eine zusätzliche Sicherung.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Guard and railing heights in Austria',
  description:
    'When a fall must be guarded in Austrian building law: 1.00 m or 1.10 m high, 12 cm openings, climbing, glass, parapets and exceptions.',
  name: 'Fall protection',
  heading: 'How high must a guard be?',
  answer:
    'Every place in ordinary use with a fall height (Absturzhöhe) of 1.00 m or more must be guarded, and from 60 cm where the risk of falling is high. The guard is at least 1.00 m high, 1.10 m above a fall of more than 12 m, and 90 cm on dwelling stairs (OIB guideline 4, points 4.1.1 and 4.2.1).',
  drawing: 'Section through a balcony: the height of the railing above the floor is drawn in red.',
  blocks: [
    {
      kind: 'passage',
      title: 'When must a place be guarded?',
      intro: 'OIB guideline 4, May 2023 edition, point 4.1.1, our translation:',
      quote:
        'All places in a building accessible in ordinary use with a fall height of 60 cm or more where there is a high risk of falling, and in any case from a fall height of 1.00 m, must be secured with fall protection.',
      quoteLang: 'en',
      cite: [0],
    },
    {
      kind: 'text',
      title: 'Between 60 cm and 1.00 m is your judgement.',
      paragraphs: [
        'The explanatory notes call a fall of less than 60 cm an accepted risk. Between 60 cm and 1.00 m you assess whether the risk is high: by use, users, terrain and the ground you would land on. In buildings used by children, older people or people with disabilities, less than a metre can already be dangerous.',
        'No guard is needed where it contradicts the purpose, as on loading ramps and swimming pools (point 4.1.1).',
      ],
      cite: [0, 1],
    },
    {
      kind: 'table',
      title: 'Minimum heights.',
      intro: 'Measured from the standing surface (Standfläche), point 4.2.1 and following.',
      head: ['Situation', 'Minimum height', 'Point'],
      rows: [
        ['Fall height up to 12 m', '1.00 m', '4.2.1'],
        ['Fall height over 12 m', '1.10 m', '4.2.1'],
        ['Dwelling stairs', '90 cm', '4.2.1'],
        ['top depth 20 cm or more, for instance parapet or window sill', 'height minus half the depth, at least 85 cm', '4.2.1'],
        ['Assembly venues directly in front of seat rows', 'down to 80 cm', '4.2.2'],
        ['Outdoor areas, next to elements up to 60 cm high', '1.00 m above their top edge, 1.10 m with a fall over 12 m', '4.2.7'],
      ],
      note: 'The rule for elements in outdoor areas is new in the 2023 edition. It covers, for example, edgings of green roofs next to the parapet.',
      cite: [0, 1],
    },
    {
      kind: 'passage',
      title: 'Where you measure from: the standing surface.',
      intro: 'OIB definitions, May 2023 edition, our translation. A low plinth or facing wall you can step on moves the starting point up.',
      quote:
        'The standing surface is the top of the floor, the tread of a step and every walkable surface of a component (e.g. facing wall, plinth) if this surface is at a height of no more than 60 cm and has a depth of at least 15 cm.',
      quoteLang: 'en',
      cite: [2],
    },
    {
      kind: 'steps',
      title: 'The reduction for parapets.',
      intro: 'Examples calculated from point 4.2.1, fall height up to 12 m.',
      steps: [
        { title: 'Parapet 24 cm deep.', text: '1.00 m minus 12 cm gives 88 cm.' },
        { title: 'Parapet 30 cm deep.', text: '1.00 m minus 15 cm gives 85 cm, the minimum.' },
        { title: 'Parapet 40 cm deep.', text: 'The sum gives 80 cm, but 85 cm is still required.' },
      ],
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'Openings: the cube with 12 cm edges.',
      intro: 'Point 4.2.4 tests with a cube, not a ball.',
      rows: [
        {
          key: 'Openings in the guard',
          value: 'No larger than 12 cm in at least one direction. In assembly venues they may be larger more than 80 cm above the standing surface.',
        },
        {
          key: 'Railing above the standing surface',
          value: 'Below the bottom edge of the railing no more than a cube with 12 cm edges may pass.',
        },
        {
          key: 'Railing beside the standing surface',
          value: 'No more than a cube with 7.5 cm edges, and no more than 3 cm horizontal distance.',
        },
        { key: 'Open risers', value: 'Clear gap of no more than 12 cm.' },
      ],
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'Climbing protection between 15 and 60 cm.',
      intro: 'From 15 to 60 cm above the nosing or standing surface there are no horizontal or sloped members unless climbing by children is made harder. Examples in point 4.2.3:',
      rows: [
        { key: 'Projections', value: 'Horizontal or sloped members project no more than 3 cm.' },
        { key: 'Openings', value: 'No larger than 2 cm vertically.' },
        { key: 'Cable nets', value: 'Mesh circumference no more than 16 cm.' },
        { key: 'Perforated sheet', value: 'Hole diameter no more than 4 cm.' },
        { key: 'Overhanging rail', value: 'Top edge of the railing overhanging inwards by at least 15 cm.' },
      ],
      cite: [0],
    },
    {
      kind: 'text',
      title: 'When chest rail and mid rail are enough.',
      paragraphs: [
        'Where the use means children are not usually to be expected, a chest rail with a mid rail is enough (point 4.2.5). The height stays the same. The explanatory notes expect children in any case in residential buildings, kindergartens, schools, public buildings, banks, offices and doctors’ practices. Their example of the exception is parts of business premises that neither visitors nor customers enter.',
      ],
      cite: [0, 1],
    },
    {
      kind: 'text',
      title: 'Glass and windows.',
      paragraphs: [
        'Glazing that protects against falling must be suitable laminated safety glass, with insulating glass at least one pane (point 4.2.6). Separately, glass along walkable areas up to 85 cm above the standing surface must be safety glass, glass doors up to 1.50 m, and in buildings where crowding is possible also glass along walkable areas up to 1.50 m (point 5.1.1). A guard against impact can be used instead (point 5.1.2).',
        'In kindergartens, schools and similar facilities for children up to ten, windows in rooms accessible to children need a child lock if the top of the window parapet is more than 2.00 m above the adjoining ground (point 4.1.2). The 2023 edition exempts windows that children cannot reach.',
      ],
      cite: [0, 1],
    },
    {
      kind: 'table',
      title: 'What the 2019 edition words differently.',
      intro: 'In Styria, Vorarlberg and Burgenland. Heights and the 12 cm are the same.',
      head: ['Rule', '2019 edition', '2023 edition'],
      rows: [
        ['Term', 'Fallhöhe', 'Absturzhöhe'],
        ['Climbing', 'climbing is made harder', 'climbing by children is made harder'],
        ['Child lock on windows', 'from a fall height over 2.00 m', 'top of parapet more than 2.00 m above ground'],
        ['Elements in outdoor areas', 'no rule of their own', 'point 4.2.7'],
      ],
      cite: [0, 3],
    },
    {
      kind: 'text',
      title: 'Existing buildings, states and workplaces.',
      paragraphs: [
        'In alterations of existing buildings, existing building parts may deviate if the original level of requirements of the lawful stock is not made worse (point 9). The authority decides this case by case.',
        '[Lower Austria](state/niederoesterreich) requires at least 1.25 m in kindergartens and schools where children and young people have access to a fall.',
        'For workplaces the Workplace Ordinance has its own rule: raised areas with a fall of more than 1 m need a guard at least 1 m high with a middle rail, or a parapet, and above 2 m also toe boards (§ 11(3)).',
      ],
      cite: [0, 4, 5],
    },
  ],
  product:
    'Whether a place must be guarded and how high depends on use, building and edition. {name} answers questions about it for your project with point and passage to open, and says when it is its own assessment.',
  faq: [
    {
      q: 'How high must a balcony railing be in Austria?',
      a: 'At least 1.00 m from the standing surface, 1.10 m with a fall of more than 12 m (OIB guideline 4, point 4.2.1). With a parapet 20 cm deep or more half the depth may be subtracted, but not below 85 cm.',
    },
    {
      q: 'From what height do you need a railing?',
      a: 'In any case from a fall of 1.00 m, and from 60 cm where the risk of falling is high.',
    },
    {
      q: 'How far apart may balusters be?',
      a: 'No more than 12 cm in at least one direction. Below the railing no more than a cube with 12 cm edges may pass if the railing stands above the standing surface.',
    },
    {
      q: 'Does balcony glass need to be laminated safety glass?',
      a: 'If the glazing protects against falling, yes (point 4.2.6). With insulating glass at least one pane.',
    },
    {
      q: 'Does a window parapet need a railing?',
      a: 'The parapet itself can be the guard. It is measured from the standing surface: 1.00 m, 1.10 m with a fall of more than 12 m, half the depth less with a parapet at least 20 cm deep, never below 85 cm. If it is lower, an additional guard is needed.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: [
    'glossary/stiege',
    'glossary/barrierefreiheit',
    'glossary/aufenthaltsraum',
    'glossary/rohbaulichte',
    'state/niederoesterreich',
  ],
  sources: [
    {
      title: 'OIB-Richtlinie 4',
      passage: 'Punkte 4, 5.1 und 9',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 4, Erläuterungen',
      passage: 'zu Punkt 4',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinien, Begriffsbestimmungen',
      passage: 'Standfläche',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 4 als Anlage zur Steiermärkischen Bautechnikverordnung 2020',
      passage: 'Punkt 4',
      edition: 'Ausgabe April 2019',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrStmk&Gesetzesnummer=20001611',
    },
    {
      title: 'NÖ Bautechnikverordnung 2014',
      passage: '§ 6',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001081',
    },
    {
      title: 'Arbeitsstättenverordnung (AStV)',
      passage: '§ 11 Abs. 3',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10009098',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
