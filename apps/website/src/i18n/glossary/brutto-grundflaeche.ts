import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Brutto-Grundfläche (BGF): Was zählt wozu',
  description:
    'Brutto-Grundfläche (BGF) in Österreich: Definition nach ÖNORM B 1800, Schwellen der Gebäudeklassen, Unterschied zu Nutzfläche und Geschoßfläche.',
  name: 'Brutto-Grundfläche',
  heading: 'Brutto-Grundfläche, Netto-Grundfläche und Nutzfläche.',
  answer:
    'Die Brutto-Grundfläche (BGF) ist die Fläche eines Geschoßes einschließlich der Flächen unter den Wänden, gemessen nach der ÖNORM B 1800. Die OIB-Richtlinien verwenden sie unter anderem für die Gebäudeklasse und den Energieausweis. Sie ist größer als die Netto-Grundfläche und die Nutzfläche, die die Wände abziehen.',
  drawing: 'Grundriss eines Geschoßes mit seinen Außenwänden: rot der Umriss, der zählt.',
  blocks: [
    {
      kind: 'passage',
      title: 'Die OIB-Definition verweist auf die Norm.',
      intro: 'So steht es in den Begriffsbestimmungen der Ausgaben 2019, 2023 und 2025.',
      quote: 'Brutto-Grundfläche bzw. Netto-Grundfläche entsprechend der Definition in der ÖNORM B 1800.',
      quoteLang: 'de',
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'Wände und Dämmung: wie das Land sie zählt.',
      intro:
        'Die Norm ist kostenpflichtig, ihre Messregeln stehen hier nicht. Die OIB führt sie in der Ausgabe 2013-08-01 an. Die Länder definieren teils selbst.',
      rows: [
        {
          key: 'Steiermark, Baugesetz',
          value: 'Bruttogeschoßfläche ist die Fläche je Geschoß, die von den Außenwänden umschlossen wird, einschließlich der Außenwände (§ 4 Z 21).',
        },
        {
          key: 'Steiermark, Bebauungsdichte',
          value:
            'Außenwände über 30 cm werden mit 30 cm gerechnet. Nachträgliche Wärmedämmung und Solaranlagen an den Außenwänden zählen nicht (§ 1 Abs. 5 und 6 Bebauungsdichteverordnung 1993).',
        },
        {
          key: 'Niederösterreich, Raumordnung',
          value:
            'Die Bruttogeschoßfläche ist von den äußeren Begrenzungen der Umfassungswände zu berechnen, ohne die Garagen, nur oberirdische Geschoße (§ 1 NÖ ROG 2014).',
        },
        {
          key: 'Niederösterreich, Bauordnung',
          value: 'Netto- und Brutto-Grundfläche nach ÖNORM B 1800, Ausgabe 2013-08-01 (§ 4 Z 25).',
        },
      ],
      cite: [1, 2, 3, 4],
    },
    {
      kind: 'rows',
      title: 'Wofür die BGF gebraucht wird.',
      rows: [
        {
          key: 'Gebäudeklasse 1',
          value:
            'Eine der [Gebäudeklassen](glossary/gebaeudeklasse): freistehend, höchstens drei oberirdische Geschoße, Fluchtniveau höchstens 7,00 m und insgesamt höchstens 400 m² BGF der oberirdischen Geschoße, höchstens zwei Wohnungen oder eine Betriebseinheit.',
        },
        {
          key: 'Gebäudeklasse 2',
          value:
            'Höchstens drei oberirdische Geschoße und Fluchtniveau bis 7,00 m, dazu bis 400 m² BGF der oberirdischen Geschoße; Reihenhäuser mit Einheiten bis 400 m²; freistehende reine Wohngebäude bis 800 m².',
        },
        {
          key: 'Energieausweis',
          value: 'Der Ausweis gibt die Werte pro Quadratmeter beheizter BGF an; dafür zählt die konditionierte BGF.',
        },
        {
          key: 'Blitzschutz',
          value: 'Gebäude bis 400 m² BGF der oberirdischen Geschoße sind von der Pflicht zu einer Blitzschutzanlage ausgenommen (OIB-Richtlinie 4, Punkt 6.2). Nach der Ausgabe 2023 gilt das nicht für Schulen, Kindergärten und andere in Punkt 6.3 genannte Gebäude.',
        },
        {
          key: 'Nicht für Brandabschnitte',
          value:
            'Die Größe eines [Brandabschnitts](glossary/brandabschnitt) rechnet die OIB-Richtlinie 2 mit der Netto-Grundfläche, etwa 1.600 m² bei Büros.',
        },
      ],
      cite: [0, 5, 6, 7],
    },
    {
      kind: 'table',
      title: 'Vier Flächenbegriffe im Vergleich.',
      head: ['Begriff', 'Was abgezogen wird', 'Wo er steht'],
      rows: [
        ['Brutto-Grundfläche', 'Wände zählen mit', 'ÖNORM B 1800; OIB'],
        ['Netto-Grundfläche', 'ohne die Wände; die Einzelheiten regelt die Norm. Zur Zuordnung von Gebäudekategorien erlaubt die OIB-Richtlinie 6 ab der Ausgabe 2023 NGF = 0,80 × BGF', 'ÖNORM B 1800; OIB'],
        ['Nutzfläche (Wohnrecht)', 'Wandstärken und Durchbrechungen; Treppen, offene Balkone, Terrassen und manche Keller- und Dachräume zählen nicht', 'WEG § 2 Abs. 7, MRG § 17, WGG § 16'],
        ['Wohnnutzfläche (Wien)', 'Wandstärken, Treppen und Freiräume wie Loggien und Balkone', '§ 87 Abs. 15 Bauordnung für Wien'],
      ],
      cite: [4, 8, 9, 10, 11],
    },
    {
      kind: 'passage',
      title: 'Die Nutzfläche im Wohnungseigentum.',
      intro: '§ 2 Abs. 7 des Wohnungseigentumsgesetzes 2002.',
      quote:
        'Die Nutzfläche ist die gesamte Bodenfläche eines Wohnungseigentumsobjekts abzüglich der Wandstärken sowie der im Verlauf der Wände befindlichen Durchbrechungen und Ausnehmungen. Treppen, offene Balkone und Terrassen sowie Zubehörobjekte im Sinne des Abs. 3 sind bei der Berechnung der Nutzfläche nicht zu berücksichtigen; für Keller- und Dachbodenräume gilt dies jedoch nur, soweit sie ihrer Ausstattung nach nicht für Wohn- oder Geschäftszwecke geeignet sind.',
      quoteLang: 'de',
      cite: [8],
    },
    {
      kind: 'rows',
      title: 'Die Dichte rechnet mit einer eigenen Fläche.',
      intro: 'Die [Geschoßflächenzahl](glossary/geschossflaechenzahl) folgt dem Raumordnungs- und Bebauungsrecht des Landes, nicht der BGF der Norm.',
      rows: [
        { key: 'Salzburg', value: 'Geschoßflächenzahl als Verhältnis der Gesamtgeschoßfläche zur Fläche des Bauplatzes (§ 56 Abs. 4 ROG 2009).' },
        {
          key: 'Vorarlberg',
          value:
            'Die Gesamtgeschoßfläche wird in 1,50 m Höhe über dem Fußboden gemessen. Außenwände, Dachkonstruktion samt Dachhaut und Balkone zählen nicht (§ 2 lit. j Baubemessungsverordnung).',
        },
      ],
      cite: [12, 13],
    },
    {
      kind: 'rows',
      title: 'Ein Rechenbeispiel.',
      intro: 'Beispiel: ein Haus 12,00 × 10,00 m außen, drei oberirdische Geschoße, Außenwände 45 cm.',
      rows: [
        { key: 'Brutto-Grundfläche', value: '12,00 × 10,00 = 120 m² je Geschoß, 360 m² oberirdisch, also unter 400 m².' },
        { key: 'Steiermark, Dichte (Wände mit 30 cm)', value: '11,70 × 9,70 = 113,49 m² je Geschoß.' },
        { key: 'Vorarlberg, ohne Außenwände', value: '11,10 × 9,10 = 101,01 m² je Geschoß.' },
      ],
      cite: [2, 13],
    },
  ],
  product:
    '{name} nimmt Bundesland, Gebäudeklasse und Nutzungen aus dem Projekt und beantwortet Fragen zu Flächenbegriffen mit Fundstellen, die im Original aufgehen. Messen und prüfen bleibt bei Ihnen.',
  faq: [
    {
      q: 'Was ist der Unterschied zwischen Brutto- und Netto-Grundfläche?',
      a: 'Die Brutto-Grundfläche zählt die Wände mit, die Netto-Grundfläche nicht. Die genauen Regeln stehen in der ÖNORM B 1800. Um ein Gebäude einer Kategorie zuzuordnen, darf man sie nach OIB-Richtlinie 6, ab der Ausgabe 2023, als 0,80 × BGF ermitteln.',
    },
    {
      q: 'Zählen Außenwände zur BGF?',
      a: 'Ja, die Brutto-Grundfläche umfasst die Wände. Die Steiermark sagt das im Baugesetz ausdrücklich, begrenzt für die Bebauungsdichte aber die Wandstärke auf 30 cm.',
    },
    {
      q: 'Zählen Balkone zur Nutzfläche?',
      a: 'Nach dem Wohnungseigentumsgesetz und dem Mietrechtsgesetz zählen offene Balkone, Terrassen und Treppen nicht zur Nutzfläche.',
    },
    {
      q: 'Wie viel BGF darf ein Gebäude der Gebäudeklasse 1 haben?',
      a: 'Höchstens 400 m² Brutto-Grundfläche der oberirdischen Geschoße, dazu kommen die weiteren Bedingungen: freistehend, höchstens drei oberirdische Geschoße, Fluchtniveau bis 7,00 m und höchstens zwei Wohnungen oder eine Betriebseinheit.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Gross floor area (BGF) in Austria',
  description:
    'Gross floor area (Brutto-Grundfläche, BGF) in Austria: definition under ÖNORM B 1800, building class limits, net floor area, usable area and density.',
  name: 'Gross floor area',
  heading: 'Gross floor area, net floor area and usable area.',
  answer:
    'The gross floor area (Brutto-Grundfläche, BGF) is the area of a storey including the areas under the walls, measured under ÖNORM B 1800. The Austrian OIB guidelines use it for the building class and the energy certificate, among other things. It is larger than the net floor area and the usable area, which leave the walls out.',
  drawing: 'Plan of one storey with its external walls, in red the outline that counts.',
  blocks: [
    {
      kind: 'passage',
      title: 'The OIB definition refers to the standard.',
      intro: 'Our translation of the definitions in the 2019, 2023 and 2025 editions.',
      quote: 'Gross floor area or net floor area according to the definition in ÖNORM B 1800.',
      quoteLang: 'en',
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'Walls and insulation: how the states count them.',
      intro:
        'The standard has to be bought, so its measuring rules are not reproduced here. OIB cites it in the edition of 1 August 2013. Some states define the area themselves.',
      rows: [
        {
          key: 'Styria, Building Act',
          value: 'Gross floor area is the area of each storey enclosed by the external walls, including the external walls (section 4 no. 21).',
        },
        {
          key: 'Styria, building density',
          value:
            'External walls thicker than 30 cm count as 30 cm. Later added insulation and solar installations on external walls do not count (section 1(5) and (6) Building Density Ordinance 1993).',
        },
        {
          key: 'Lower Austria, spatial planning',
          value:
            'Gross floor area is calculated from the outer edges of the enclosing walls, without garages, only for storeys above ground (section 1 Spatial Planning Act 2014).',
        },
        { key: 'Lower Austria, Building Code', value: 'Net and gross floor area under ÖNORM B 1800, edition 1 August 2013 (section 4 no. 25).' },
      ],
      cite: [1, 2, 3, 4],
    },
    {
      kind: 'rows',
      title: 'What the BGF is used for.',
      rows: [
        {
          key: 'Building class 1',
          value:
            'One of the [building classes](glossary/gebaeudeklasse): detached, at most three storeys above ground, escape level at most 7.00 m and at most 400 m² gross floor area of the storeys above ground, at most two flats or one business unit.',
        },
        {
          key: 'Building class 2',
          value: 'At most three storeys above ground and an escape level up to 7.00 m, with up to 400 m² gross floor area above ground; terraced houses with units up to 400 m²; detached purely residential buildings up to 800 m².',
        },
        { key: 'Energy certificate', value: 'The certificate gives values per square metre of heated gross floor area, using the conditioned BGF.' },
        {
          key: 'Lightning protection',
          value: 'Buildings up to 400 m² gross floor area above ground are exempt from the duty to have lightning protection (OIB Guideline 4, clause 6.2). Under the 2023 edition this does not apply to schools, kindergartens and other buildings listed in clause 6.3.',
        },
        {
          key: 'Not for fire compartments',
          value: 'OIB Guideline 2 sizes a [fire compartment](glossary/brandabschnitt) by net floor area, for example 1,600 m² for offices.',
        },
      ],
      cite: [0, 5, 6, 7],
    },
    {
      kind: 'table',
      title: 'Four area terms compared.',
      head: ['Term', 'What is deducted', 'Where it is defined'],
      rows: [
        ['Gross floor area', 'walls count', 'ÖNORM B 1800; OIB'],
        ['Net floor area', 'walls are left out; the standard sets the detail. for assigning building categories OIB Guideline 6, from the 2023 edition, allows net = 0.80 × gross area', 'ÖNORM B 1800; OIB'],
        ['Usable area (housing law)', 'wall thicknesses and openings; stairs, open balconies, terraces and some cellar and attic rooms do not count', 'WEG section 2(7), MRG section 17, WGG section 16'],
        ['Residential usable area (Vienna)', 'wall thicknesses, stairs and outdoor spaces such as loggias and balconies', 'section 87(15) Vienna Building Code'],
      ],
      cite: [4, 8, 9, 10, 11],
    },
    {
      kind: 'passage',
      title: 'Usable area in condominium law.',
      intro: 'Our translation of section 2(7) of the Condominium Act 2002 (Wohnungseigentumsgesetz).',
      quote:
        'The usable area is the entire floor area of a condominium unit less the wall thicknesses and the openings and recesses in the course of the walls. Stairs, open balconies and terraces and accessory objects within the meaning of subsection 3 are not taken into account in calculating the usable area; for cellar and attic rooms this applies only insofar as their fittings do not make them suitable for residential or business purposes.',
      quoteLang: 'en',
      cite: [8],
    },
    {
      kind: 'rows',
      title: 'Density uses an area of its own.',
      intro: 'The [floor area ratio](glossary/geschossflaechenzahl) follows the spatial planning and development law of the state, not the BGF of the standard.',
      rows: [
        { key: 'Salzburg', value: 'Floor area ratio as the ratio of total floor area to the area of the building plot (section 56(4) Spatial Planning Act 2009).' },
        {
          key: 'Vorarlberg',
          value:
            'Total floor area is measured 1.50 m above the floor. External walls, the roof structure with its covering and balconies do not count (section 2(j) Building Measurement Ordinance).',
        },
      ],
      cite: [12, 13],
    },
    {
      kind: 'rows',
      title: 'A worked example.',
      intro: 'Example: a house 12.00 × 10.00 m outside, three storeys above ground, external walls 45 cm.',
      rows: [
        { key: 'Gross floor area', value: '12.00 × 10.00 = 120 m² per storey, 360 m² above ground, so below 400 m².' },
        { key: 'Styria, density (walls as 30 cm)', value: '11.70 × 9.70 = 113.49 m² per storey.' },
        { key: 'Vorarlberg, without external walls', value: '11.10 × 9.10 = 101.01 m² per storey.' },
      ],
      cite: [2, 13],
    },
  ],
  product:
    '{name} takes the state, building class and uses from the project and answers questions on area terms with citations that open in the original. Measuring and checking remain with you.',
  faq: [
    {
      q: 'What is the difference between gross and net floor area?',
      a: 'Gross floor area counts the walls, net floor area does not. The exact rules are in ÖNORM B 1800. To assign a building to a category, OIB Guideline 6, from the 2023 edition, allows the approximation 0.80 × gross area.',
    },
    {
      q: 'Do external walls count towards the BGF?',
      a: 'Yes, the gross floor area includes the walls. Styria says so expressly in its Building Act, but limits the wall thickness to 30 cm for building density.',
    },
    {
      q: 'Do balconies count as usable area?',
      a: 'Under the Condominium Act and the Tenancy Act open balconies, terraces and stairs do not count as usable area.',
    },
    {
      q: 'How much gross floor area may a building of class 1 have?',
      a: 'At most 400 m² of the storeys above ground, together with the other conditions: detached, at most three storeys above ground, escape level up to 7.00 m and at most two flats or one business unit.',
    },
  ],
};

const ris = (abfrage: string, number: string) =>
  `https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=${abfrage}&Gesetzesnummer=${number}`;
const fassung = 'Fassung vom 25.12.2026';
const oib = 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/';

export default {
  checked: '2026-12-25',
  related: ['glossary/gebaeudeklasse', 'glossary/geschossflaechenzahl', 'glossary/brandabschnitt', 'glossary/waermeschutz', 'state/steiermark', 'state/vorarlberg'],
  sources: [
    { title: 'OIB-Richtlinien: Begriffsbestimmungen', passage: 'Grundfläche, Brutto-Grundfläche, Gebäudeklasse', edition: 'Ausgaben 2019, 2023 und 2025', url: oib },
    { title: 'Steiermärkisches Baugesetz', passage: '§ 4 Z 21', edition: fassung, url: ris('LrStmk', '20000070') },
    { title: 'Steiermärkische Bebauungsdichteverordnung 1993', passage: '§ 1', edition: fassung, url: ris('LrStmk', '20000819') },
    { title: 'NÖ Raumordnungsgesetz 2014', passage: '§ 1', edition: fassung, url: ris('LrNO', '20001080') },
    { title: 'NÖ Bauordnung 2014', passage: '§ 4', edition: fassung, url: ris('LrNO', '20001079') },
    { title: 'OIB-Richtlinie 6', passage: 'Energieausweis, Anhang', edition: 'Ausgaben Mai 2023 und September 2025', url: oib },
    { title: 'OIB-Richtlinie 4', passage: 'Punkte 6, 6.2, 6.3', edition: 'Ausgaben April 2019 und Mai 2023', url: oib },
    { title: 'OIB-Richtlinie 2', passage: 'Punkt 3.1', edition: 'Ausgabe Mai 2023', url: oib },
    { title: 'Wohnungseigentumsgesetz 2002', passage: '§ 2', edition: fassung, url: ris('Bundesnormen', '20001921') },
    { title: 'Mietrechtsgesetz', passage: '§ 17', edition: fassung, url: ris('Bundesnormen', '10002531') },
    { title: 'Wohnungsgemeinnützigkeitsgesetz', passage: '§ 16', edition: fassung, url: ris('Bundesnormen', '10011509') },
    { title: 'Bauordnung für Wien', passage: '§ 87 Abs. 15', edition: fassung, url: ris('LrW', '20000006') },
    { title: 'Salzburger Raumordnungsgesetz 2009', passage: '§ 56', edition: fassung, url: ris('LrSbg', '20000615') },
    { title: 'Vorarlberger Baubemessungsverordnung', passage: '§ 2', edition: fassung, url: ris('LrVbg', '20000656') },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
