import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Bauklasse: Gebäudehöhe in Wien und NÖ',
  description:
    'Bauklasse I bis VI in Wien mit Gebäudehöhen nach § 75 BO und der Regel zur Straßenbreite, die neun Bauklassen in NÖ und der Unterschied zur Gebäudeklasse.',
  name: 'Bauklasse',
  heading: 'Was ist eine Bauklasse?',
  answer:
    'Die Bauklasse ist eine Festlegung im Bebauungsplan, die sagt, wie hoch ein Gebäude sein darf. In Wien gibt es die Bauklassen I bis VI, von 2,5 m Mindesthöhe in Bauklasse I bis über 21 m in Bauklasse VI (§ 75 Bauordnung für Wien). Niederösterreich kennt neun Bauklassen mit anderen Höhen.',
  drawing: 'Eine Straßenfront mit den Höhenstufen der Bauklassen als waagrechte Linien, die Stufe dieses Gebäudes rot.',
  blocks: [
    {
      kind: 'table',
      title: 'Die Bauklassen in Wien.',
      cite: [0],
      head: ['Bauklasse', 'Gebäudehöhe mindestens', 'Gebäudehöhe höchstens', 'Abstand zum Nachbarn, offene Bauweise'],
      rows: [
        ['I', '2,5 m', '9 m', '6 m'],
        ['II', '2,5 m', '12 m', '6 m'],
        ['III', '9 m', '16 m', '12 m'],
        ['IV', '12 m', '21 m', '14 m'],
        ['V', '16 m', '26 m', '16 m'],
        ['VI', '21 m', 'zwei Grenzmaße aus dem Bebauungsplan', '20 m'],
      ],
      note: 'Höhen nach § 75 Abs. 2 und 3, soweit sich aus § 75 Abs. 4 bis 6, § 81 oder dem Bebauungsplan nichts anderes ergibt. Abstände nach § 79 Abs. 3, dort mit Regeln, wann in sie hineingebaut werden darf.',
    },
    {
      kind: 'rows',
      title: 'Kann die Straßenbreite die Höhe verringern?',
      intro:
        'Ja. An der Baulinie, Straßenfluchtlinie, Verkehrsfluchtlinie und an der nächstgelegenen Baufluchtlinie darf die Höhe den Abstand dieser Linien zur anderen Straßenseite nur um ein bestimmtes Maß übersteigen (§ 75 Abs. 4). Ausnahmen davon nennen die Abs. 4a bis 6.',
      cite: [0],
      rows: [
        { key: 'Bauklasse I und II', value: 'Abstand der Fluchtlinien plus 2 m.' },
        { key: 'Bauklasse III', value: 'Abstand plus 3 m.' },
        { key: 'Bauklasse IV', value: 'Bei bis zu 15 m Abstand plus 3 m, bei mehr als 15 m plus 4 m.' },
        { key: 'Bauklasse V und VI', value: 'Das Doppelte des Abstands.' },
        { key: 'Rechenbeispiel', value: 'Bauklasse III in einer Gasse mit 11 m zwischen den Fluchtlinien ergibt 14 m statt 16 m.' },
        { key: 'Schutzzonen', value: 'Dort gilt die Höhe aus Bebauungsplan oder Bauklasse, unabhängig vom Abstand der Fluchtlinien (§ 75 Abs. 6).' },
      ],
    },
    {
      kind: 'text',
      title: 'Wie wird die Höhe in Wien gemessen?',
      cite: [0],
      paragraphs: [
        'Bei einem Gebäude an der Straße zählt bis 15 m Gebäudetiefe der lotrechte Abstand von der festgesetzten Höhenlage der Verkehrsfläche bis zur obersten Schnittlinie der zulässigen Außenwand mit dem Dach. Für Teile dahinter und für Gebäude abseits dieser Linien wird über die Flächen aller Fronten gerechnet (§ 81 Abs. 1 und 2).',
        'Das Dach darf über diese Höhe hinausgehen, aber nur in einem Umriss, der von der Oberkante der Front mit 45° nach innen ansteigt, im Gartensiedlungsgebiet mit 25°, sofern der Bebauungsplan keine andere Neigung festsetzt. Der höchste Punkt liegt in Wohngebieten der Bauklasse I in offener oder gekuppelter Bauweise höchstens 4,5 m über der zulässigen Gebäudehöhe, sonst höchstens 7,5 m, ebenfalls sofern der Bebauungsplan nichts anderes bestimmt (§ 81 Abs. 1 bis 4). Die Bauklasse begrenzt also die Wand, nicht den First.',
      ],
    },
    {
      kind: 'rows',
      title: 'Was hängt in Wien sonst an der Bauklasse?',
      cite: [0],
      rows: [
        {
          key: 'Bebaute Fläche',
          value:
            'In Wohn- und gemischten Baugebieten in offener, gekuppelter und Gruppenbauweise höchstens ein Drittel des Bauplatzes, in Bauklasse I nicht über 350 m², in Bauklasse II nicht über 700 m². Geschäftsviertel und Betriebsbaugebiete sind ausgenommen (§ 76 Abs. 10).',
        },
        { key: 'Abstand auf eigenem Grund', value: 'In offener, gekuppelter und Gruppenbauweise zwischen Gebäuden auf demselben Bauplatz mindestens 3 m in den Bauklassen I und II, sonst 6 m (§ 76 Abs. 9).' },
        { key: 'Abstand zum Nachbarn', value: 'In der offenen Bauweise von 6 m bis 20 m, siehe Tabelle (§ 79 Abs. 3).' },
      ],
    },
    {
      kind: 'table',
      title: 'Niederösterreich hat neun Bauklassen.',
      intro: 'Sie regeln die Höhe der Hauptgebäude (§ 31 Abs. 2 NÖ Raumordnungsgesetz 2014).',
      cite: [1],
      head: ['Bauklasse', 'Höhe'],
      rows: [
        ['I', 'bis 5 m'],
        ['II', 'über 5 m bis 8 m'],
        ['III', 'über 8 m bis 11 m'],
        ['IV', 'über 11 m bis 14 m'],
        ['V', 'über 14 m bis 17 m'],
        ['VI', 'über 17 m bis 20 m'],
        ['VII', 'über 20 m bis 23 m'],
        ['VIII', 'über 23 m bis 25 m'],
        ['IX (Hochhaus)', 'über 25 m'],
      ],
    },
    {
      kind: 'rows',
      title: 'Niederösterreich misst und rechnet anders als Wien.',
      cite: [1, 2],
      rows: [
        { key: 'Messung', value: 'Die Gebäudehöhe ist die mittlere Höhe einer Front, also ihre Fläche geteilt durch ihre größte Breite (§ 53 Abs. 1 NÖ BO).' },
        { key: 'Spielraum', value: 'Bei Fronten außerhalb des Bauwichs darf die Bebauungshöhe in Teilbereichen um bis zu 1 m überschritten werden (§ 53a Abs. 1 NÖ BO). Bei Dachneigungen bis 10° sind stattdessen bis zu 1,5 m möglich, wenn kein Punkt höher als 3 m über der Bebauungshöhe liegt (Abs. 1a).' },
        { key: 'Zwei Klassen', value: 'Der Bebauungsplan darf die Höhe mit zwei aufeinanderfolgenden Bauklassen festlegen.' },
        { key: 'Ohne Bebauungsplan', value: 'Auf Bauland außerhalb der Industriegebiete gelten grundsätzlich die Bauklassen I und II (§ 54 NÖ BO).' },
        {
          key: 'Aufschließungsabgabe',
          value:
            'Die Bauklasse geht in die Abgabe ein. Der Bauklassenkoeffizient ist in Bauklasse I 1,00 und steigt mit jeder weiteren zulässigen Klasse um 0,25. Ohne Bebauungsplan beträgt er mindestens 1,25 (§ 38 Abs. 5 NÖ BO).',
        },
      ],
    },
    {
      kind: 'text',
      title: 'Bauklasse und Gebäudeklasse sind zweierlei.',
      cite: [0, 1],
      paragraphs: [
        'Die Bauklasse sagt, wie hoch auf diesem Grundstück gebaut werden darf. Die [Gebäudeklasse](glossary/gebaeudeklasse) sagt, welche Brandschutzanforderungen das geplante Gebäude erfüllen muss. Ein Haus in Bauklasse III kann je nach Geschoßen und Nutzungseinheiten in Gebäudeklasse 4 oder 5 fallen.',
        'In den Bau- und Raumordnungsgesetzen der anderen sieben Länder kommt das Wort Bauklasse nicht vor. Dort legt der Bebauungsplan die Höhe auf anderem Weg fest.',
      ],
    },
  ],
  product:
    '{name} beantwortet Fragen zur Bauordnung im Bundesland Ihres Projekts und öffnet die Fundstelle im Original. Welche Bauklasse für Ihr Grundstück gilt, steht im Bebauungsplan. {name} liest sie nicht aus der Adresse ab.',
  faq: [
    {
      q: 'Wie hoch darf man in Bauklasse I bauen?',
      a: 'In Wien beträgt die Gebäudehöhe in Bauklasse I mindestens 2,5 m und höchstens 9 m, der Bebauungsplan kann sie weiter beschränken. In Niederösterreich reicht Bauklasse I bis 5 m.',
    },
    {
      q: 'Wie hoch ist Bauklasse II?',
      a: 'In Wien 2,5 bis 12 m Gebäudehöhe, in Niederösterreich über 5 bis 8 m. Die Zahlen sind nicht übertragbar, weil beide Länder die Höhe auch verschieden messen.',
    },
    {
      q: 'Wie hoch ist Bauklasse III?',
      a: 'In Wien 9 bis 16 m Gebäudehöhe, in schmalen Straßen unter Umständen weniger. In Niederösterreich über 8 bis 11 m.',
    },
    {
      q: 'Ist die Bauklasse dasselbe wie die Gebäudeklasse?',
      a: 'Nein. Die Bauklasse gehört zu den Bebauungsbestimmungen eines Grundstücks. Die Gebäudeklasse ergibt sich aus dem geplanten Gebäude und steuert vor allem den Brandschutz.',
    },
    {
      q: 'Wo erfahre ich die Bauklasse meines Grundstücks?',
      a: 'Im Bebauungsplan. In Wien zeigt ihn der Stadtplan „Flächenwidmungs- und Bebauungsplan“, in Niederösterreich gibt ihn die Gemeinde.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Bauklasse: building heights in Austria',
  description:
    'Vienna’s Bauklasse I to VI with the permitted heights and the street width rule, Lower Austria’s nine classes, and how they differ from building classes.',
  name: 'Bauklasse',
  heading: 'What is a Bauklasse?',
  answer:
    'A Bauklasse is a setting in the development plan that says how high a building may be. Vienna has the Bauklassen I to VI, from a minimum of 2.5 m in Bauklasse I to 21 m and more in Bauklasse VI (§ 75 Building Code for Vienna). Lower Austria has nine Bauklassen with different heights.',
  drawing: 'A street front with the height steps of the Bauklassen as horizontal lines, the step of this building in red.',
  blocks: [
    {
      kind: 'table',
      title: 'The Bauklassen in Vienna.',
      cite: [0],
      head: ['Bauklasse', 'Building height at least', 'Building height at most', 'Distance to neighbour, detached layout'],
      rows: [
        ['I', '2.5 m', '9 m', '6 m'],
        ['II', '2.5 m', '12 m', '6 m'],
        ['III', '9 m', '16 m', '12 m'],
        ['IV', '12 m', '21 m', '14 m'],
        ['V', '16 m', '26 m', '16 m'],
        ['VI', '21 m', 'two limits set by the development plan', '20 m'],
      ],
      note: 'Heights under § 75(2) and (3), unless § 75(4) to (6), § 81 or the development plan lead to another. Distances under § 79(3), which also says when a building may reach into them.',
    },
    {
      kind: 'rows',
      title: 'Can the width of the street reduce the height?',
      intro:
        'Yes. On the building line towards a public area and on the nearest building limit line, the height may exceed the distance to the line across the street only by a set amount (§ 75(4)). Paragraphs (4a) to (6) set out exceptions.',
      cite: [0],
      rows: [
        { key: 'Bauklasse I and II', value: 'Distance between the lines plus 2 m.' },
        { key: 'Bauklasse III', value: 'Distance plus 3 m.' },
        { key: 'Bauklasse IV', value: 'Up to 15 m apart plus 3 m, more than 15 m apart plus 4 m.' },
        { key: 'Bauklasse V and VI', value: 'Twice the distance.' },
        { key: 'Worked example', value: 'Bauklasse III in a lane with 11 m between the lines gives 14 m instead of 16 m.' },
        { key: 'Protection zones', value: 'There the height from development plan or Bauklasse applies whatever the distance between the lines (§ 75(6)).' },
      ],
    },
    {
      kind: 'text',
      title: 'How is the height measured in Vienna?',
      cite: [0],
      paragraphs: [
        'For a building on the street, down to 15 m of depth, what counts is the vertical distance from the set level of the street to the top line where the permitted outer wall meets the roof. Further back and for buildings off the street lines, the areas of all fronts are used (§ 81(1) and (2)).',
        'The roof may rise above that height, but only within an outline sloping inwards at 45° from the top of the front, 25° in garden settlement areas, unless the development plan sets another pitch. The highest point is at most 4.5 m above the permitted height in residential areas of Bauklasse I with detached or semi-detached layout, and at most 7.5 m otherwise, again unless the development plan says otherwise (§ 81(1) to (4)). So the Bauklasse limits the wall, not the ridge.',
      ],
    },
    {
      kind: 'rows',
      title: 'What else depends on the Bauklasse in Vienna?',
      cite: [0],
      rows: [
        {
          key: 'Built area',
          value:
            'In residential and mixed building areas with detached, semi-detached or grouped layout at most a third of the plot, no more than 350 m² in Bauklasse I and 700 m² in Bauklasse II. Business quarters and business building areas are excepted (§ 76(10)).',
        },
        { key: 'Distance on your own plot', value: 'In detached, semi-detached and grouped layouts, between buildings on one plot at least 3 m in Bauklassen I and II, otherwise 6 m (§ 76(9)).' },
        { key: 'Distance to the neighbour', value: 'From 6 m to 20 m in the detached layout, see the table (§ 79(3)).' },
      ],
    },
    {
      kind: 'table',
      title: 'Lower Austria has nine Bauklassen.',
      intro: 'They regulate the height of main buildings (§ 31(2) NÖ Raumordnungsgesetz 2014).',
      cite: [1],
      head: ['Bauklasse', 'Height'],
      rows: [
        ['I', 'up to 5 m'],
        ['II', 'over 5 m to 8 m'],
        ['III', 'over 8 m to 11 m'],
        ['IV', 'over 11 m to 14 m'],
        ['V', 'over 14 m to 17 m'],
        ['VI', 'over 17 m to 20 m'],
        ['VII', 'over 20 m to 23 m'],
        ['VIII', 'over 23 m to 25 m'],
        ['IX (high-rise)', 'over 25 m'],
      ],
    },
    {
      kind: 'rows',
      title: 'Lower Austria measures and charges differently from Vienna.',
      cite: [1, 2],
      rows: [
        { key: 'Measurement', value: 'Building height is the mean height of a front, its area divided by its greatest width (§ 53(1) NÖ BO).' },
        { key: 'Leeway', value: 'On fronts outside the side setback (Bauwich), parts may exceed the permitted height by up to 1 m (§ 53a(1) NÖ BO). With roof pitches of up to 10°, up to 1.5 m is possible instead, if no point is more than 3 m above the permitted height (paragraph (1a)).' },
        { key: 'Two classes', value: 'The development plan may set the height with two consecutive Bauklassen.' },
        { key: 'No development plan', value: 'On building land outside industrial areas, Bauklassen I and II apply as a rule (§ 54 NÖ BO).' },
        {
          key: 'Development charge',
          value:
            'The Bauklasse enters the charge (Aufschließungsabgabe). Its coefficient is 1.00 in Bauklasse I and rises by 0.25 for each further permitted class. Without a development plan it is at least 1.25 (§ 38(5) NÖ BO).',
        },
      ],
    },
    {
      kind: 'text',
      title: 'Bauklasse and building class are two things.',
      cite: [0, 1],
      paragraphs: [
        'The Bauklasse says how high you may build on a plot. The [building class](glossary/gebaeudeklasse) (Gebäudeklasse) says which fire safety requirements the designed building must meet. A house in Bauklasse III may fall into building class 4 or 5, depending on storeys and units.',
        'The word Bauklasse does not appear in the building and spatial planning acts of the other seven states. Their development plans set height in other ways.',
      ],
    },
  ],
  product:
    '{name} answers questions on the building code of your project’s state and opens the passage in the original. Which Bauklasse applies to your plot is in the development plan. {name} does not derive it from the address.',
  faq: [
    {
      q: 'How high can you build in Bauklasse I?',
      a: 'In Vienna the building height in Bauklasse I is at least 2.5 m and at most 9 m, and the development plan may limit it further. In Lower Austria Bauklasse I reaches up to 5 m.',
    },
    {
      q: 'How high is Bauklasse II?',
      a: 'In Vienna a building height of 2.5 to 12 m, in Lower Austria over 5 to 8 m. The figures do not transfer, because the two states also measure height differently.',
    },
    {
      q: 'How high is Bauklasse III?',
      a: 'In Vienna a building height of 9 to 16 m, possibly less in narrow streets. In Lower Austria over 8 to 11 m.',
    },
    {
      q: 'Is a Bauklasse the same as a building class?',
      a: 'No. The Bauklasse belongs to the development rules of a plot. The building class follows from the designed building and mainly governs fire safety.',
    },
    {
      q: 'Where do I find the Bauklasse of my plot?',
      a: 'In the development plan. In Vienna the city map “Flächenwidmungs- und Bebauungsplan” shows it, in Lower Austria the municipality provides it.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: [
    'glossary/bebauungsplan',
    'glossary/gebaeudeklasse',
    'glossary/geschossflaechenzahl',
    'glossary/abstandsflaechen',
    'glossary/einreichplan',
    'state/wien',
    'state/niederoesterreich',
  ],
  sources: [
    {
      title: 'Bauordnung für Wien',
      passage: '§§ 75, 76, 79, 81',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006',
    },
    {
      title: 'NÖ Raumordnungsgesetz 2014',
      passage: '§ 31',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001080',
    },
    {
      title: 'NÖ Bauordnung 2014',
      passage: '§§ 38, 53, 53a, 54',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001079',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
