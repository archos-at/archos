import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Abstandsflächen: Abstand zur Grundgrenze',
  description:
    'Abstandsflächen in Österreich: der Grundabstand zur Grundgrenze in allen neun Ländern mit Paragraf, Ausnahmen für Garagen und der Brandschutzabstand.',
  name: 'Abstandsflächen',
  heading: 'Abstandsflächen und Abstand zur Grundgrenze.',
  answer:
    'Österreich hat keine einheitliche Abstandsregel: jedes Bundesland legt in seiner Bauordnung fest, wie weit ein Gebäude von der Grundgrenze entfernt sein muss. Häufig sind Mindestabstände von 3 oder 4 m, in Wien bei offener Bauweise 6 m in den Bauklassen I und II, dazu eine mit der Höhe wachsende Forderung. Der Bebauungsplan kann anderes festlegen.',
  drawing: 'Schnitt durch ein Wohnhaus und die Nachbargrenze: rot der Streifen zwischen Gebäude und Grundgrenze.',
  blocks: [
    {
      kind: 'rows',
      title: 'Drei Begriffe, die leicht verwechselt werden.',
      rows: [
        { key: 'Mindestabstand', value: 'Die kürzeste zulässige Entfernung zwischen Gebäude und Grundgrenze oder zwischen zwei Gebäuden.' },
        {
          key: 'Abstandsfläche',
          value:
            'In Wien die Fläche zwischen der Nachbargrenze und der gedachten Abstandslinie. In Kärnten und Vorarlberg eine Fläche vor jeder Außenwand, deren Tiefe sich aus der Wandhöhe ergibt.',
        },
        { key: 'Bauwich', value: 'Der Ausdruck in Niederösterreich für den Mindestabstand zu den Grundgrenzen oder zur Straße.' },
      ],
      cite: [0, 1, 4, 7],
    },
    {
      kind: 'passage',
      title: 'Der Bauwich in Niederösterreich.',
      intro: 'Die Definition in § 4 der NÖ Bauordnung 2014.',
      quote:
        'Bauwich: der vorgeschriebene Mindestabstand zu den Grundstücksgrenzen (seitlicher und hinterer Bauwich) oder zur Straßenfluchtlinie (vorderer Bauwich), in welchem Hauptgebäude grundsätzlich nicht gebaut werden dürfen;',
      quoteLang: 'de',
      cite: [1],
    },
    {
      kind: 'table',
      title: 'Der Abstand zur Nachbargrundgrenze in den neun Ländern.',
      intro:
        'Die Werte gelten ohne abweichende Festlegung im Bebauungsplan und für die offene oder freie Bebauung. Beim Anbauen an die Grenze gelten andere Regeln.',
      head: ['Land und Stelle', 'Grundregel für den Abstand zur Nachbargrenze'],
      rows: [
        [
          '[Wien](state/wien), § 79 Abs. 3 Bauordnung',
          'Offene Bauweise: Bauklasse I und II 6 m, III 12 m, IV 14 m, V 16 m, VI 20 m. Heranrücken in Teilbereichen möglich.',
        ],
        [
          '[Niederösterreich](state/niederoesterreich), § 50 NÖ Bauordnung 2014',
          'Halbe Gebäudehöhe der zugewandten Front, mindestens 3 m. Bei mehr als 8 m Höhe gilt die Hälfte nur für Fronten von zusammen höchstens 15 m je Bauwich, sonst die volle Höhe.',
        ],
        [
          '[Oberösterreich](state/oberoesterreich), § 40 Oö. Bautechnikgesetz 2013',
          '3 m ab der fertigen Außenwand; bei Teilen über 9 m ein Drittel der Höhe. Fluchtniveau über 22 m oder Traufenhöhe über 25 m: die halbe Höhe.',
        ],
        [
          '[Steiermark](state/steiermark), § 13 Stmk. Baugesetz',
          'Zahl der Geschoße plus 2, in Metern. Zwischen zwei Gebäuden die Summe beider Geschoßzahlen plus 4.',
        ],
        [
          '[Kärnten](state/kaernten), §§ 4 und 5 Kärntner Bauvorschriften',
          'Abstandsfläche mit einer Tiefe von 6/10 der Entfernung zwischen Außenwand und Schattenpunkt bei 45 Grad, mindestens 3 m.',
        ],
        [
          '[Salzburg](state/salzburg), § 25 Abs. 3 Bebauungsgrundlagengesetz',
          'Drei Viertel der Höhe bis zum obersten Gesims oder zur obersten Traufe, mindestens 4 m. Gegen die Straße gilt die Bauflucht- oder Baulinie.',
        ],
        [
          '[Tirol](state/tirol), § 6 Tiroler Bauordnung 2022',
          'Wohngebiet: 0,6-facher senkrechter Abstand jedes Punktes zum Gelände, mindestens 4 m. Gewerbe-, Industrie- und Kerngebiet sowie Freiland: 0,4-fach, mindestens 3 m; gegen anderes Bauland, aus Gewerbe-, Industrie- und Kerngebiet auch gegen Freiland, 0,6-fach und 4 m.',
        ],
        [
          '[Vorarlberg](state/vorarlberg), §§ 5 und 6 Baugesetz',
          'Abstandsfläche auf eigenem Grund mit 6/10 der Entfernung zwischen Wand und Schattenpunkt bei 45 Grad; Mindestabstand 3 m für Gebäude, 2 m für andere Bauwerke.',
        ],
        [
          '[Burgenland](state/burgenland), § 5 Baugesetz 1997',
          'Ohne Bebauungsplan bei offener oder halboffener Bebauung seitlich mindestens 3 m. Hinten mindestens 3 m, wenn das Grundstück nicht an mehr als einer Seite an öffentliche Verkehrsflächen grenzt.',
        ],
      ],
      note: 'Höhe und Messweise sind je Land verschieden definiert. Die Tabelle ersetzt den Blick in den Paragrafen nicht.',
      cite: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    },
    {
      kind: 'rows',
      title: 'Was in den Abstand hinein darf.',
      intro: 'Die wichtigsten Ausnahmen für Nebenanlagen, Carports, Garagen und vorspringende Teile.',
      rows: [
        {
          key: 'Wien',
          value:
            'In Bauklasse I darf eine Front bis 15 m auf die halbe Gebäudehöhe, mindestens 3 m, an die Grenze rücken; in den anderen Bauklassen bis zur Hälfte des Abstands. Die über die Abstandslinie ragende bebaute Fläche ist je Front und je Bauplatz begrenzt. Fenster zum Nachbarn: mindestens 2 m.',
        },
        {
          key: 'Niederösterreich',
          value:
            'Im seitlichen und hinteren Bauwich Gebäude bis 150 m² insgesamt und 3 m Fronthöhe, wenn der Bebauungsplan es nicht verbietet. Bei offener Bauweise bleibt ein seitlicher Bauwich frei von Gebäuden, außer auf Eckbauplätzen.',
        },
        {
          key: 'Oberösterreich',
          value:
            'Schutzdächer halten 2 m ein. Gebäude und Schutzdächer können unter Bedingungen im Abstand stehen: nicht betrieblich genutzt, Traufe höchstens 3 m, Gesamthöhe höchstens 7 m, zum Nachbarn zusammen höchstens 15 m Länge. Balkone und übliche Dachvorsprünge dürfen 2 m hineinragen, aber nicht näher als 2 m an die Grenze.',
        },
        { key: 'Steiermark', value: 'Für Nebengebäude sind geringere Abstände möglich, an der Grenze mit Zustimmung des Nachbarn.' },
        {
          key: 'Kärnten',
          value:
            'Einzelgaragen und ähnliche Nebengebäude ohne Aufenthaltsräume und Feuerstätten sowie mindestens zweiseitig offene überdeckte Terrassen bis 25 m², jeweils bis 3,50 m Höhe und unter Bedingungen; Dachvorsprünge und Balkone bis 1,30 m Ausladung.',
        },
        {
          key: 'Salzburg',
          value:
            'Zu Wohnbauten gehörige Nebenanlagen, auch Carports und Garagen, im seitlichen Abstand: äußerste Teile mindestens 2 m zur Grenze (außer der Nachbar stimmt zu), Seite zum Nachbarn bei Garagen und Carports höchstens 10 m, sonst 4 m, Traufe 2,8 m, First 4 m, je Seite einmal.',
        },
        {
          key: 'Tirol',
          value:
            'Untergeordnete Bauteile bis 1,50 m. Bauliche Anlagen nur zum Schutz von Sachen oder Tieren bis 2,80 m mittlerer Wandhöhe (Gewerbe- und Industriegebiet 3,50 m) in den Flächen von 3 bzw. 4 m; höchstens 15 % des Bauplatzes und je Grenze die Hälfte frei.',
        },
        {
          key: 'Vorarlberg',
          value:
            'In der Abstandsfläche Bauwerke bis 3,5 m, die nicht dem längeren Aufenthalt dienen; Vordächer bis 1,3 m. Kleine Gebäude halten 2 m, Bauwerke bis 1,80 m nur 1 m. Die Behörde kann Abstandsnachsicht gewähren.',
        },
        {
          key: 'Burgenland',
          value: 'Im seitlichen und hinteren Abstand Nebengebäude mit höchstens 3 m Außenwandhöhe und 45 Grad Dachneigung.',
        },
      ],
      cite: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    },
    {
      kind: 'rows',
      title: 'Rechenbeispiele.',
      intro: 'Beispiele zur Erklärung, ohne Bebauungsplan und auf ebenem Gelände.',
      rows: [
        { key: 'Steiermark, zwei Geschoße', value: '2 + 2 = 4 m zur Grenze.' },
        { key: 'Salzburg, Traufe 6 m', value: 'Drei Viertel sind 4,5 m. Das ist mehr als das Mindestmaß von 4 m.' },
        { key: 'Tirol, Wohngebiet, Wandhöhe 7 m', value: '0,6 × 7 = 4,2 m, mehr als das Minimum von 4 m.' },
        { key: 'Oberösterreich, Höhe 12 m', value: 'Ein Drittel sind 4 m statt 3 m.' },
      ],
      cite: [2, 3, 5, 6],
    },
    {
      kind: 'passage',
      title: 'Der Brandschutzabstand ist eine eigene Regel.',
      intro:
        'Neben dem Baurecht verlangt die [OIB-Richtlinie](glossary/oib-richtlinien) 2 in Punkt 4.1 Schutz, wenn ein Bauwerk näher als 2 m an der Grenze steht. Ausnahmen (Punkt 4.2) gibt es für unbebaubare Nachbarflächen und unter Bedingungen für kleine, eingeschoßige Nebenbauten bis 50 m². Für Garagen und überdachte Stellplätze bis 50 m² gilt stattdessen die OIB-Richtlinie 2.2, Punkt 2: Näher als 2 m an der Grenze muss die Wand zum Nachbarn REI 30 bzw. EI 30 erfüllen, bei Carports mit Ausnahmen.',
      quote:
        'Beträgt der Abstand eines Bauwerks von der Nachbargrundstücks- bzw. Bauplatzgrenze weniger als 2,00 m, so ist die zur Nachbargrundstücks- bzw. Bauplatzgrenze gerichtete Seite des Bauwerks mit einer brandabschnittsbildenden Wand gemäß Tabelle 1b abzuschließen.',
      quoteLang: 'de',
      cite: [9, 10],
    },
  ],
  product:
    '{name} nimmt Bundesland und Nutzungen aus dem Projekt und beantwortet Fragen zu Abständen mit Fundstellen, die im Original aufgehen. Vermessen und bewilligen bleibt bei Planverfasser:innen und Behörde.',
  faq: [
    {
      q: 'Wie weit muss ein Haus von der Grundgrenze entfernt sein?',
      a: 'Das hängt vom Bundesland ab. Häufig sind es mindestens 3 m, in Salzburg und im Tiroler Wohngebiet mindestens 4 m, in Wien bei offener Bauweise in den Bauklassen I und II mindestens 6 m. Die Höhe des Gebäudes und der Bebauungsplan können mehr verlangen.',
    },
    {
      q: 'Was ist der Unterschied zwischen Bauwich und Abstandsfläche?',
      a: 'Bauwich ist der niederösterreichische Ausdruck für den Mindestabstand zur Grundgrenze oder zur Straße. Abstandsfläche heißt die Fläche, die aus einem solchen Abstand entsteht; Wien, Kärnten und Vorarlberg berechnen sie jeweils anders.',
    },
    {
      q: 'Darf eine Garage direkt an die Grundgrenze?',
      a: 'Manchmal. Die Länder erlauben Nebengebäude und Garagen im Abstand unter Bedingungen an Höhe, Länge und Zustimmung. Näher als 2 m an der Grenze verlangt die OIB-Richtlinie 2.2 bei Garagen bis 50 m² außerdem eine Wand mit REI 30 bzw. EI 30 zum Nachbarn.',
    },
    {
      q: 'Wer entscheidet, ob ein Abstand unterschritten werden darf?',
      a: 'Die Behörde, wo das Gesetz eine Ausnahme vorsieht, etwa die Abstandsnachsicht in Vorarlberg oder die Unterschreitung nach § 25 Abs. 8 in Salzburg. Ohne eine solche Grundlage gilt der Abstand.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Boundary distances in Austria',
  description:
    'Boundary distances (Abstandsflächen) in Austria: the basic distance to the plot boundary in all nine states with its clause, exceptions and fire distance.',
  name: 'Boundary distances',
  heading: 'Boundary distances and distance areas.',
  answer:
    'Austria has no single rule: each federal state sets in its building code how far a building must be from the plot boundary. Minimum distances of 3 or 4 m are common, 6 m in Vienna with open building in classes I and II, plus a requirement that grows with height. A zoning plan can set something else.',
  drawing: 'Section through a residential building and the neighbouring boundary, in red the strip between building and plot boundary.',
  blocks: [
    {
      kind: 'rows',
      title: 'Three terms that are easy to confuse.',
      rows: [
        { key: 'Minimum distance (Mindestabstand)', value: 'The shortest permitted distance between a building and the plot boundary or between two buildings.' },
        {
          key: 'Distance area (Abstandsfläche)',
          value:
            'In Vienna the area between the neighbouring boundary and the imaginary distance line. In Carinthia and Vorarlberg an area in front of each external wall whose depth follows from the wall height.',
        },
        { key: 'Bauwich', value: 'The Lower Austrian word for the minimum distance to the plot boundaries or to the street.' },
      ],
      cite: [0, 1, 4, 7],
    },
    {
      kind: 'passage',
      title: 'The Bauwich in Lower Austria.',
      intro: 'Our translation of the definition in section 4 of the Lower Austrian Building Code 2014.',
      quote:
        'Bauwich: the prescribed minimum distance to the plot boundaries (side and rear Bauwich) or to the street alignment (front Bauwich), in which main buildings may in principle not be built;',
      quoteLang: 'en',
      cite: [1],
    },
    {
      kind: 'table',
      title: 'The distance to the neighbouring boundary in the nine states.',
      intro:
        'The values apply where the zoning plan sets nothing else, for open or detached building. Different rules apply to building on the boundary.',
      head: ['State and clause', 'Basic rule for the distance to the neighbouring boundary'],
      rows: [
        ['[Vienna](state/wien), section 79(3) Building Code', 'Open building: building classes I and II 6 m, III 12 m, IV 14 m, V 16 m, VI 20 m. Parts may come closer.'],
        [
          '[Lower Austria](state/niederoesterreich), section 50 Building Code 2014',
          'Half the building height of the facing front, at least 3 m. Above 8 m height the half applies only to fronts totalling at most 15 m per Bauwich, otherwise the full height.',
        ],
        [
          '[Upper Austria](state/oberoesterreich), section 40 Building Technology Act 2013',
          '3 m from the finished external wall; for parts above 9 m one third of their height. Escape level above 22 m or eaves above 25 m: half the height.',
        ],
        ['[Styria](state/steiermark), section 13 Building Act', 'Number of storeys plus 2, in metres. Between two buildings the sum of both numbers of storeys plus 4.'],
        [
          '[Carinthia](state/kaernten), sections 4 and 5 Building Regulations',
          'Distance area with a depth of 6/10 of the distance between external wall and shadow point at 45 degrees, at least 3 m.',
        ],
        [
          '[Salzburg](state/salzburg), section 25(3) Development Basics Act',
          'Three quarters of the height to the top cornice or eaves, at least 4 m. Towards the street the building line applies.',
        ],
        [
          '[Tyrol](state/tirol), section 6 Building Code 2022',
          'Residential areas: 0.6 times the vertical height of each point above ground, at least 4 m. Commercial, industrial and core areas and open land: 0.4 times, at least 3 m; towards other building land, and from commercial, industrial and core areas also towards open land, 0.6 times and 4 m.',
        ],
        [
          '[Vorarlberg](state/vorarlberg), sections 5 and 6 Building Act',
          'Distance area on the own plot with 6/10 of the distance between wall and shadow point at 45 degrees; minimum distance 3 m for buildings, 2 m for other structures.',
        ],
        [
          '[Burgenland](state/burgenland), section 5 Building Act 1997',
          'Without a zoning plan, with open or semi-open building at least 3 m to the side. At the rear at least 3 m, unless public traffic areas border the plot on more than one side.',
        ],
      ],
      note: 'Each state defines height and measurement differently. The table does not replace reading the clause.',
      cite: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    },
    {
      kind: 'rows',
      title: 'What may enter the distance.',
      intro: 'The main exceptions for ancillary structures, carports, garages and projecting parts.',
      rows: [
        {
          key: 'Vienna',
          value:
            'In building class I a front of up to 15 m may come to half the building height, at least 3 m, from the boundary; in the other classes up to half the distance. The built area beyond the distance line is limited per front and per plot. Windows towards the neighbour: at least 2 m.',
        },
        {
          key: 'Lower Austria',
          value:
            'In the side and rear Bauwich buildings of up to 150 m² in total and 3 m front height, unless the zoning plan forbids it. With open building one side Bauwich stays free of buildings, except on corner plots.',
        },
        {
          key: 'Upper Austria',
          value:
            'Canopy roofs (Schutzdächer) keep 2 m. Buildings and canopy roofs may stand in the distance under conditions: not used for business, eaves at most 3 m, total height at most 7 m, at most 15 m length facing the neighbour in total. Balconies and usual eaves may reach 2 m into the distance but not closer than 2 m to the boundary.',
        },
        { key: 'Styria', value: 'Smaller distances are possible for ancillary buildings, on the boundary with the neighbour’s consent.' },
        {
          key: 'Carinthia',
          value: 'Single garages and similar outbuildings without habitable rooms or fireplaces, and covered terraces open on at least two sides up to 25 m², each up to 3.50 m high and under conditions; eaves and balconies with up to 1.30 m projection.',
        },
        {
          key: 'Salzburg',
          value:
            'Ancillary structures of residential buildings, including carports and garages, in the side distance: outermost parts at least 2 m from the boundary (unless the neighbour consents), side towards the neighbour at most 10 m for garages and carports, otherwise 4 m, eaves 2.8 m, ridge 4 m, once per side.',
        },
        {
          key: 'Tyrol',
          value:
            'Minor building parts up to 1.50 m. Structures only for the protection of things or animals up to 2.80 m mean wall height (commercial and industrial areas 3.50 m) in the 3 or 4 m areas; at most 15 % of the plot, and half of each boundary stays free.',
        },
        {
          key: 'Vorarlberg',
          value:
            'In the distance area structures up to 3.5 m not meant for longer stays; eaves up to 1.3 m. Small buildings keep 2 m, structures up to 1.80 m only 1 m. The authority can grant a distance waiver.',
        },
        { key: 'Burgenland', value: 'In the side and rear distance ancillary buildings with at most 3 m external wall height and a 45 degree roof pitch.' },
      ],
      cite: [0, 1, 2, 3, 4, 5, 6, 7, 8],
    },
    {
      kind: 'rows',
      title: 'Worked examples.',
      intro: 'Examples to explain the rules, without a zoning plan and on flat ground.',
      rows: [
        { key: 'Styria, two storeys', value: '2 + 2 = 4 m to the boundary.' },
        { key: 'Salzburg, eaves at 6 m', value: 'Three quarters are 4.5 m. That is more than the minimum of 4 m.' },
        { key: 'Tyrol, residential area, wall 7 m', value: '0.6 × 7 = 4.2 m, more than the minimum of 4 m.' },
        { key: 'Upper Austria, height 12 m', value: 'One third is 4 m instead of 3 m.' },
      ],
      cite: [2, 3, 5, 6],
    },
    {
      kind: 'passage',
      title: 'The fire separation distance is a separate rule.',
      intro:
        'Alongside building law, [OIB Guideline](glossary/oib-richtlinien) 2, clause 4.1, requires protection if a structure stands closer than 2 m to the boundary. Exceptions (clause 4.2) exist for neighbouring areas that cannot be built on and, under conditions, for small single-storey outbuildings up to 50 m². Garages and covered parking spaces up to 50 m² fall under OIB Guideline 2.2, clause 2, instead: closer than 2 m to the boundary, the wall facing the neighbour must be REI 30 or EI 30, with exceptions for carports. Our translation.',
      quote:
        'If the distance of a structure to the neighbouring plot or building site boundary is less than 2.00 m, the side of the structure facing that boundary must be closed with a fire compartment wall according to table 1b.',
      quoteLang: 'en',
      cite: [9, 10],
    },
  ],
  product:
    '{name} takes the state and uses from the project and answers questions on distances with citations that open in the original. Surveying and permitting remain with the planner and the authority.',
  faq: [
    {
      q: 'How far must a house be from the plot boundary?',
      a: 'It depends on the state. At least 3 m is common, at least 4 m in Salzburg and in Tyrolean residential areas, at least 6 m in Vienna with open building in classes I and II. Building height and the zoning plan can require more.',
    },
    {
      q: 'What is the difference between Bauwich and distance area?',
      a: 'Bauwich is the Lower Austrian word for the minimum distance to the plot boundary or street. A distance area is the area that results from such a distance; Vienna, Carinthia and Vorarlberg calculate it differently.',
    },
    {
      q: 'May a garage stand right on the boundary?',
      a: 'Sometimes. The states allow ancillary buildings and garages in the distance on conditions about height, length and consent. Closer than 2 m to the boundary, OIB Guideline 2.2 also requires a wall rated REI 30 or EI 30 towards the neighbour for garages up to 50 m².',
    },
    {
      q: 'Who decides whether a distance may be undercut?',
      a: 'The authority, where the act provides an exception, for example the distance waiver in Vorarlberg or an exemption under section 25(8) in Salzburg. Without such a basis the distance applies.',
    },
  ],
};

const ris = (abfrage: string, number: string) =>
  `https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=${abfrage}&Gesetzesnummer=${number}`;
const fassung = 'Fassung vom 25.12.2026';
const oib = 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/';

export default {
  checked: '2026-12-25',
  related: ['glossary/flugdach', 'glossary/bebauungsplan', 'glossary/bauklasse', 'glossary/reihenhaus', 'state/wien', 'state/steiermark', 'state/tirol'],
  sources: [
    { title: 'Bauordnung für Wien', passage: '§§ 79, 82', edition: fassung, url: ris('LrW', '20000006') },
    { title: 'NÖ Bauordnung 2014', passage: '§§ 4, 50, 51', edition: fassung, url: ris('LrNO', '20001079') },
    { title: 'Oö. Bautechnikgesetz 2013', passage: '§§ 40, 41', edition: fassung, url: ris('LrOO', '20000726') },
    { title: 'Steiermärkisches Baugesetz', passage: '§ 13', edition: fassung, url: ris('LrStmk', '20000070') },
    { title: 'Kärntner Bauvorschriften', passage: '§§ 4, 5, 6', edition: fassung, url: ris('LrK', '10000103') },
    { title: 'Salzburger Bebauungsgrundlagengesetz', passage: '§ 25', edition: fassung, url: ris('LrSbg', '10000162') },
    { title: 'Tiroler Bauordnung 2022', passage: '§ 6', edition: fassung, url: ris('LrT', '20000911') },
    { title: 'Vorarlberger Baugesetz', passage: '§§ 5, 6, 7', edition: fassung, url: ris('LrVbg', '20000734') },
    { title: 'Burgenländisches Baugesetz 1997', passage: '§ 5', edition: fassung, url: ris('LrBgld', '10000504') },
    { title: 'OIB-Richtlinie 2', passage: 'Punkt 4', edition: 'Ausgaben April 2019 und Mai 2023', url: oib },
    { title: 'OIB-Richtlinie 2.2', passage: 'Punkt 2', edition: 'Ausgaben April 2019 und Mai 2023', url: oib },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
