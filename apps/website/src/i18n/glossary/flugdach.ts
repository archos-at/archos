import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Flugdach und Carport: Definition, Bewilligung',
  description:
    'Flugdach und Carport in Österreich: was die Gesetze darunter verstehen, bis zu welcher Größe keine Bewilligung nötig ist, Abstände und Brandschutz.',
  name: 'Flugdach',
  heading: 'Flugdach, Schutzdach und Carport.',
  answer:
    'Ein Flugdach ist ein Dach auf Stützen oder wenigen Wänden, das an den Seiten offen ist, etwa ein Carport oder ein Vordach ohne Raum darunter. Jedes Bundesland entscheidet, bis zu welcher Größe dafür keine Bewilligung nötig ist. Die Schwellen reichen von 12 m² in Salzburg bis zu 50 m² in Oberösterreich, meist mit Anzeige.',
  drawing: 'Schnitt durch ein Wohnhaus mit Hof: rot das Dach des Carports im Hof.',
  blocks: [
    {
      kind: 'passage',
      title: 'Wie Wien das Flugdach definiert.',
      intro: '§ 87 Abs. 17 der Bauordnung für Wien.',
      quote:
        'Flugdächer sind Dachbauwerke, die auf Stützen aufliegen und eine geschlossene oder eine durch Lamellen gebildete schließbare Dachfläche aufweisen. Ein Flugdach liegt auch dann vor, wenn es teilweise auf einer Wand oder mehreren kurzen Wänden aufliegt.',
      quoteLang: 'de',
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'Die Bezeichnung wechselt mit dem Land.',
      rows: [
        {
          key: 'Oberösterreich',
          value:
            'Schutzdach heißt ein überdachtes, betretbares, nicht allseits umschlossenes Bauwerk, das vor allem vor Witterung schützt, wie offene Ständerbauten, Flugdächer und Pavillons, soweit es kein Gebäude ist (§ 2 Oö. Bautechnikgesetz 2013).',
        },
        { key: 'Steiermark', value: 'Das Baugesetz spricht von Schutzdächern (Flugdächern).' },
        { key: 'Niederösterreich', value: 'Ein Carport ist in § 4 der Bauordnung als bauliche Anlage zum Abstellen von Fahrzeugen genannt.' },
        {
          key: 'OIB-Richtlinien',
          value:
            'Überdachter Stellplatz: eine überdachte Fläche zum Abstellen von Kraftfahrzeugen, die an höchstens zwei Seiten durch Wände oder sonstige Bauteile umschlossen ist. Eine Garage ist ein Gebäude oder ein Teil davon.',
        },
      ],
      cite: [2, 3, 4, 10],
    },
    {
      kind: 'table',
      title: 'Bis zu welcher Größe es ohne Bewilligung geht.',
      intro:
        'Die Schwellen gelten für das Bauwerk allein. Abstände, Widmung, Bebauungsplan und Schutzzonen bleiben zu prüfen, auch wenn keine Bewilligung nötig ist.',
      head: ['Land und Stelle', 'Regel für Flugdächer und Carports'],
      rows: [
        [
          '[Wien](state/wien), § 62a Abs. 1 Z 13 Bauordnung',
          'Bis 25 m² bebaute Fläche und 2,50 m Höhe auf unmittelbar bebaubaren Flächen bewilligungsfrei, außer in Schutzzonen und Gebieten mit Bausperre.',
        ],
        [
          '[Niederösterreich](state/niederoesterreich), § 15 NÖ Bauordnung 2014',
          'Keine freie Schwelle: freistehende Bauwerke bis 10 m² und 3 m sowie bauliche Anlagen, die wie ein Gebäude genutzt werden, bis 50 m² und 3 m brauchen eine Baubewilligung im vereinfachten Verfahren.',
        ],
        [
          '[Oberösterreich](state/oberoesterreich), § 25 Abs. 1 Z 9b Oö. Bauordnung 1994',
          'Freistehende und angebaute Schutzdächer bis 50 m², auch als Stellplatz: Bauanzeige.',
        ],
        [
          '[Steiermark](state/steiermark), §§ 20 und 21 Stmk. Baugesetz',
          'Schutzdächer bis 40 m² insgesamt: meldepflichtig. Darüber: Bewilligung im vereinfachten Verfahren.',
        ],
        [
          '[Kärnten](state/kaernten), § 7 Kärntner Bauordnung 1996',
          'Mitteilungspflichtig: je Wohnhaus ein überdachter Stellplatz bis 40 m² und 3,50 m; Terrassendächer bis 40 m² und 3,50 m.',
        ],
        [
          '[Salzburg](state/salzburg), § 2 Abs. 2 Z 1 Baupolizeigesetz 1997',
          'Bewilligungsfrei: eingeschoßige Nebenanlagen von Wohnbauten (ohne Garagen) bis 12 m² überdachte Fläche, 4 m Seitenlänge und 2,50 m Höhe, einmal je Wohnbau.',
        ],
        [
          '[Tirol](state/tirol), § 28 Abs. 2 Tiroler Bauordnung 2022',
          'Flugdächer und Terrassendächer bis 15 m² sind jedenfalls anzeigepflichtig. Größere brauchen eine Bewilligung, wenn bautechnische Anforderungen wesentlich berührt sind, sonst genügt die Anzeige.',
        ],
        [
          '[Vorarlberg](state/vorarlberg), §§ 18 und 19 Baugesetz',
          'Bei eingehaltenen Abständen anzeigepflichtig: Nebengebäude zu Wohngebäuden bis 25 m² und 3,5 m in Bauflächen sowie Bauwerke, die keine Gebäude sind, mit Ausnahmen nach § 18.',
        ],
        [
          '[Burgenland](state/burgenland), § 16 Baugesetz 1997',
          'Freistehende Bauten bis 20 m² Brutto-Grundfläche im Bauland oder in Hausgärten: schriftliche Mitteilung spätestens 14 Tage vor Baubeginn, kein Bauverfahren, sofern baupolizeiliche Interessen nicht wesentlich beeinträchtigt werden.',
        ],
      ],
      note: 'Bewilligungsfrei, anzeige- oder meldepflichtig heißt nicht rechtsfrei: auch ein Flugdach muss die Bauvorschriften einhalten.',
      cite: [0, 1, 3, 5, 6, 7, 8, 9, 11, 12],
    },
    {
      kind: 'rows',
      title: 'Abstand zur Grundgrenze.',
      intro: 'Die Grundregeln stehen bei den [Abstandsflächen](glossary/abstandsflaechen).',
      rows: [
        {
          key: 'Wien',
          value: 'Ab einer bebauten Fläche von mehr als 25 m² oder mehr als 2,50 m Höhe gilt ein Flugdach als Gebäude. Für Flugdächer jeder Größe gelten die Regeln des § 82 Abs. 2 bis 5, außer für solche mit Photovoltaik über Stellplätzen.',
        },
        {
          key: 'Oberösterreich',
          value: 'Schutzdächer halten grundsätzlich mindestens 2 m, gemessen vom am weitesten vorspringenden Teil des Daches (§ 40 Z 2 Bautechnikgesetz). Näher an der Grenze sind sie unter Bedingungen erlaubt, etwa höchstens 3 m Traufenhöhe und zusammen 15 m Länge zum Nachbarn (§ 41 Abs. 1 Z 5).',
        },
        {
          key: 'Salzburg',
          value: 'Im seitlichen Abstand mindestens 2 m zur Grenze, außer die Nachbarn stimmen zu; höchstens 10 m Länge zum Nachbarn, Traufe 2,8 m, First 4 m (§ 25 Abs. 7a).',
        },
        { key: 'Vorarlberg', value: 'Zur Nachbargrenze gilt ein Mindestabstand von 2 m (§ 6 Baugesetz). Flugdächer über 3,5 m Höhe brauchen zusätzlich eine Abstandsfläche (§ 5).' },
      ],
      cite: [0, 3, 8, 9],
    },
    {
      kind: 'table',
      title: 'Brandschutz: Carport und Garage bis 50 m².',
      intro:
        'Die OIB-Richtlinie 2.2 regelt überdachte Stellplätze und Garagen getrennt. Bis 15 m² Nutzfläche, für die Feuerwehr vom eigenen Grund oder von Verkehrsflächen zugänglich, stellt sie keine Anforderungen. Über 50 bis 250 m² gelten die Werte ihrer Tabelle 1, darüber eigene Punkte.',
      head: ['Frage', 'Überdachter Stellplatz', 'Garage'],
      rows: [
        ['Weniger als 2 m zur Nachbargrenze', 'Wand REI 30 oder EI 30, außer eine Brandübertragung ist nicht zu erwarten oder die Nachbarfläche wird nicht bebaut', 'Wand REI 30 oder EI 30'],
        ['Weniger als 4 m zu Gebäuden am eigenen Grund', 'keine eigene Vorgabe in Punkt 2.1', 'Wand REI 30 oder EI 30'],
        ['Baustoffe der Wände und des Daches', 'keine eigene Vorgabe in Punkt 2.1', 'Klasse D'],
        ['Tür ins Gebäude', 'nicht geregelt', 'EI2 30-C; bei Gebäudeklasse 1 und Reihenhäusern der Gebäudeklasse 2 genügt EI2 30'],
      ],
      note: 'Ein Stellplatz, der an mehr als zwei Seiten umschlossen ist, aber zumindest an einer Seite offen bleibt, wird wie ein überdachter Stellplatz behandelt.',
      cite: [13],
    },
    {
      kind: 'text',
      title: 'Schnee und Statik.',
      paragraphs: [
        'Auch ein kleines Dach muss die Einwirkungen aufnehmen, denen es ausgesetzt ist, darunter Schnee und Wind. Das verlangt die [OIB-Richtlinie](glossary/oib-richtlinien) 1 für Tragwerke. [Tirol](state/tirol) stellt für Schutzdächer bis 15 m² Brutto-Grundfläche keine Anforderung an die Standsicherheit. Die Bemessung nach der örtlichen Schneelast ist Aufgabe der Tragwerksplanung.',
      ],
      cite: [14, 15],
    },
  ],
  product:
    '{name} nimmt Bundesland und Nutzungen aus dem Projekt und beantwortet Fragen zu Flugdächern und Carports mit Fundstellen, die im Original aufgehen. Die Statik rechnet die Tragwerksplanung.',
  faq: [
    {
      q: 'Braucht ein Carport eine Baubewilligung?',
      a: 'Das hängt vom Bundesland und von der Größe ab. Wien erlaubt bis 25 m² und 2,50 m auf unmittelbar bebaubaren Flächen ohne Verfahren, außer in Schutzzonen und Gebieten mit Bausperre, Oberösterreich verlangt bis 50 m² eine Anzeige, Niederösterreich kennt keine freie Schwelle.',
    },
    {
      q: 'Was ist der Unterschied zwischen Carport und Garage?',
      a: 'Ein Carport ist ein überdachter Stellplatz, der höchstens auf zwei Seiten geschlossen ist. Eine Garage ist ein Gebäude oder ein Gebäudeteil und hat eigene, strengere Brandschutzregeln.',
    },
    {
      q: 'Wie nah darf ein Carport an die Grundgrenze?',
      a: 'Je nach Land ist es verschieden. Oberösterreich verlangt grundsätzlich 2 m, erlaubt unter Bedingungen aber auch weniger. Liegt ein überdachter Stellplatz näher als 2 m an der Grenze, verlangt die OIB-Richtlinie 2.2 eine Wand in REI 30 oder EI 30, außer eine Brandübertragung ist nicht zu erwarten oder die Nachbarfläche bleibt unbebaut.',
    },
    {
      q: 'Zählt ein Flugdach als Gebäude?',
      a: 'In Wien ab mehr als 25 m² bebauter Fläche oder mehr als 2,50 m Höhe. Die OIB-Begriffsbestimmungen verlangen für ein Gebäude, dass es überdeckt und allseits oder überwiegend umschlossen ist.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Flugdach and carport: rules in Austria',
  description:
    'Canopy roofs (Flugdach) and carports in Austria: how the laws define them, the size below which no permit is needed, boundary distance and fire rules.',
  name: 'Canopy roof (Flugdach)',
  heading: 'Flugdach, canopy roof and carport.',
  answer:
    'A Flugdach is a roof on columns or a few walls that is open at the sides, such as a carport or a canopy with no room beneath. Each federal state decides up to which size no permit is needed. The thresholds run from 12 m² in Salzburg to 50 m² in Upper Austria, mostly with a notice.',
  drawing: 'Section through a residential building with its courtyard, in red the roof of the carport in the courtyard.',
  blocks: [
    {
      kind: 'passage',
      title: 'How Vienna defines a Flugdach.',
      intro: 'Our translation of section 87(17) of the Vienna Building Code.',
      quote:
        'Flugdächer are roof structures that rest on columns and have a closed roof surface or one formed by slats that can be closed. A Flugdach also exists where it rests partly on one wall or several short walls.',
      quoteLang: 'en',
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'The name changes with the state.',
      rows: [
        {
          key: 'Upper Austria',
          value:
            'A Schutzdach is a roofed, accessible structure not enclosed on all sides that mainly protects against weather, such as open post structures, Flugdächer and pavilions, unless it is a building (section 2 Building Technology Act 2013).',
        },
        { key: 'Styria', value: 'The Building Act speaks of Schutzdächer (Flugdächer).' },
        { key: 'Lower Austria', value: 'Section 4 of the Building Code names a carport as a structure for parking vehicles.' },
        {
          key: 'OIB Guidelines',
          value:
            'Covered parking space: a roofed area for parking motor vehicles enclosed on at most two sides by walls or other components. A garage is a building or part of one.',
        },
      ],
      cite: [2, 3, 4, 10],
    },
    {
      kind: 'table',
      title: 'Up to which size no permit is needed.',
      intro:
        'The thresholds apply to the structure itself. Distances, zoning, the zoning plan and protection zones still have to be checked, even where no permit is needed.',
      head: ['State and clause', 'Rule for canopy roofs and carports'],
      rows: [
        [
          '[Vienna](state/wien), section 62a(1) no. 13 Building Code',
          'Up to 25 m² built area and 2.50 m height on directly buildable areas, no permit, except in protection zones and areas under a building freeze.',
        ],
        [
          '[Lower Austria](state/niederoesterreich), section 15 Building Code 2014',
          'No free threshold: detached structures up to 10 m² and 3 m, and structures used like a building up to 50 m² and 3 m, need a permit in the simplified procedure.',
        ],
        ['[Upper Austria](state/oberoesterreich), section 25(1) no. 9b Building Code 1994', 'Detached and attached canopy roofs up to 50 m², also as parking: notice to the authority.'],
        ['[Styria](state/steiermark), sections 20 and 21 Building Act', 'Canopy roofs up to 40 m² in total: notice. Above that: permit in the simplified procedure.'],
        [
          '[Carinthia](state/kaernten), section 7 Building Code 1996',
          'Notice: one covered parking space per residential building up to 40 m² and 3.50 m; terrace roofs up to 40 m² and 3.50 m.',
        ],
        [
          '[Salzburg](state/salzburg), section 2(2) no. 1 Building Police Act 1997',
          'No permit: single-storey ancillary structures of residential buildings (garages excluded) up to 12 m² roofed area, 4 m side length and 2.50 m height, once per residential building.',
        ],
        [
          '[Tyrol](state/tirol), section 28(2) Building Code 2022',
          'Canopy roofs and terrace roofs up to 15 m² require at least a notice. Larger ones need a permit if technical requirements are materially affected, otherwise a notice is enough.',
        ],
        [
          '[Vorarlberg](state/vorarlberg), sections 18 and 19 Building Act',
          'With distances observed, notice for ancillary buildings of residential buildings up to 25 m² and 3.5 m in building areas and for structures that are not buildings, with exceptions under section 18.',
        ],
        [
          '[Burgenland](state/burgenland), section 16 Building Act 1997',
          'Free-standing structures up to 20 m² gross floor area on building land or in house gardens: written notification at least 14 days before work starts, no building procedure, unless building-police interests are materially affected.',
        ],
      ],
      note: 'No permit, a notice or a report does not mean no rules: a canopy roof must still comply with the building regulations.',
      cite: [0, 1, 3, 5, 6, 7, 8, 9, 11, 12],
    },
    {
      kind: 'rows',
      title: 'Distance to the plot boundary.',
      intro: 'The basic rules are under [boundary distances](glossary/abstandsflaechen).',
      rows: [
        {
          key: 'Vienna',
          value: 'A Flugdach with more than 25 m² built area or more than 2.50 m height counts as a building. Flugdächer of any size follow section 82(2) to (5), except those with photovoltaics over parking spaces.',
        },
        { key: 'Upper Austria', value: 'Canopy roofs keep at least 2 m as a rule, measured from the furthest projecting part of the roof (section 40 no. 2). They may stand closer under conditions, such as eaves of at most 3 m and at most 15 m of total length facing the neighbour (section 41(1) no. 5).' },
        {
          key: 'Salzburg',
          value: 'In the side distance at least 2 m from the boundary unless the neighbours consent; at most 10 m length facing the neighbour, eaves 2.8 m, ridge 4 m (section 25(7a)).',
        },
        { key: 'Vorarlberg', value: 'A minimum distance of 2 m to the neighbouring boundary applies (section 6 Building Act). Flugdächer higher than 3.5 m also need a distance area (section 5).' },
      ],
      cite: [0, 3, 8, 9],
    },
    {
      kind: 'table',
      title: 'Fire protection: carport and garage up to 50 m².',
      intro:
        'OIB Guideline 2.2 treats covered parking and garages separately. Up to 15 m² usable area, accessible to the fire brigade from the own plot or from traffic areas, it sets no requirements. Above 50 and up to 250 m² its table 1 applies; larger ones have their own clauses.',
      head: ['Question', 'Covered parking space', 'Garage'],
      rows: [
        ['Less than 2 m to the neighbouring boundary', 'Wall REI 30 or EI 30, unless no fire transfer is expected or the neighbouring area will not be built on', 'Wall REI 30 or EI 30'],
        ['Less than 4 m to buildings on the own plot', 'no separate requirement in clause 2.1', 'Wall REI 30 or EI 30'],
        ['Materials of walls and roof', 'no separate requirement in clause 2.1', 'Class D'],
        ['Door into the building', 'not regulated', 'EI2 30-C; EI2 30 is enough for building class 1 and terraced houses of building class 2'],
      ],
      note: 'A parking space enclosed on more than two sides but open on at least one is treated as covered parking.',
      cite: [13],
    },
    {
      kind: 'text',
      title: 'Snow and structure.',
      paragraphs: [
        'Even a small roof must carry the actions it is exposed to, including snow and wind. [OIB Guideline](glossary/oib-richtlinien) 1 requires this of load-bearing structures. [Tyrol](state/tirol) sets no stability requirement for canopy roofs up to 15 m² gross floor area. Designing for the local snow load is the job of structural engineering.',
      ],
      cite: [14, 15],
    },
  ],
  product:
    '{name} takes the state and uses from the project and answers questions on canopy roofs and carports with citations that open in the original. The structural design is the work of the engineer.',
  faq: [
    {
      q: 'Does a carport need a building permit?',
      a: 'It depends on the state and the size. Vienna allows up to 25 m² and 2.50 m on directly buildable areas without a procedure, except in protection zones and areas under a building freeze, Upper Austria requires a notice up to 50 m², Lower Austria has no free threshold.',
    },
    {
      q: 'What is the difference between a carport and a garage?',
      a: 'A carport is a covered parking space closed on at most two sides. A garage is a building or part of a building and has its own, stricter fire rules.',
    },
    {
      q: 'How close to the boundary may a carport stand?',
      a: 'It differs by state. Upper Austria requires 2 m as a rule but allows less under conditions. If covered parking stands closer than 2 m, OIB Guideline 2.2 requires a wall in REI 30 or EI 30, unless no fire transfer is expected or the neighbouring area stays unbuilt.',
    },
    {
      q: 'Does a Flugdach count as a building?',
      a: 'In Vienna from more than 25 m² built area or more than 2.50 m height. Under the OIB definitions a building is covered and enclosed on all or most sides.',
    },
  ],
};

const ris = (abfrage: string, number: string) =>
  `https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=${abfrage}&Gesetzesnummer=${number}`;
const fassung = 'Fassung vom 25.12.2026';
const oib = 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/';

export default {
  checked: '2026-12-25',
  related: ['glossary/abstandsflaechen', 'glossary/brutto-grundflaeche', 'glossary/brandabschnitt', 'state/wien', 'state/oberoesterreich', 'state/steiermark', 'state/salzburg'],
  sources: [
    { title: 'Bauordnung für Wien', passage: '§§ 60, 62a, 82, 87', edition: fassung, url: ris('LrW', '20000006') },
    { title: 'NÖ Bauordnung 2014', passage: '§§ 4, 14, 15', edition: fassung, url: ris('LrNO', '20001079') },
    { title: 'Oö. Bautechnikgesetz 2013', passage: '§ 2', edition: fassung, url: ris('LrOO', '20000726') },
    { title: 'Oö. Bautechnikgesetz 2013', passage: '§§ 40, 41', edition: fassung, url: ris('LrOO', '20000726') },
    { title: 'NÖ Bauordnung 2014', passage: '§ 4', edition: fassung, url: ris('LrNO', '20001079') },
    { title: 'Oö. Bauordnung 1994', passage: '§§ 25, 26', edition: fassung, url: ris('LrOO', '10000411') },
    { title: 'Steiermärkisches Baugesetz', passage: '§§ 20, 21', edition: fassung, url: ris('LrStmk', '20000070') },
    { title: 'Kärntner Bauordnung 1996', passage: '§ 7', edition: fassung, url: ris('LrK', '10000201') },
    { title: 'Salzburger Baupolizeigesetz 1997 und Bebauungsgrundlagengesetz', passage: '§ 2 BauPolG, § 25 BGG', edition: fassung, url: ris('LrSbg', '10001005') },
    { title: 'Vorarlberger Baugesetz', passage: '§§ 5, 6, 18, 19', edition: fassung, url: ris('LrVbg', '20000734') },
    { title: 'OIB-Richtlinien: Begriffsbestimmungen', passage: 'Stellplatz, überdacht; Garage; Gebäude', edition: 'Ausgaben 2019, 2023 und 2025', url: oib },
    { title: 'Tiroler Bauordnung 2022', passage: '§ 28', edition: fassung, url: ris('LrT', '20000911') },
    { title: 'Burgenländisches Baugesetz 1997', passage: '§ 16', edition: fassung, url: ris('LrBgld', '10000504') },
    { title: 'OIB-Richtlinie 2.2', passage: 'Punkte 0, 2', edition: 'Ausgaben April 2019 und Mai 2023', url: oib },
    { title: 'OIB-Richtlinie 1', passage: 'Punkt 2', edition: 'Ausgabe April 2019', url: oib },
    { title: 'Technische Bauvorschriften 2026 (Tirol)', passage: '§ 43 Abs. 1 lit. a', edition: fassung, url: ris('LrT', '20000634') },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
