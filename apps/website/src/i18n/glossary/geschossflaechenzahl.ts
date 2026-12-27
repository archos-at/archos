import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Geschoßflächenzahl (GFZ) berechnen',
  description:
    'GFZ berechnen: Formel, Rechenbeispiel und welche Flächen in Steiermark, NÖ, Salzburg, Tirol und Vorarlberg zählen, samt Bebauungsdichte und Baunutzungszahl.',
  name: 'Geschoßflächenzahl',
  heading: 'Wie berechnet man die GFZ?',
  answer:
    'Die Geschoßflächenzahl ist die anrechenbare Geschoßfläche geteilt durch die Fläche des Bauplatzes. Ein Haus mit 600 m² Geschoßfläche auf 500 m² Grund hat eine GFZ von 1,2. Welche Flächen zählen, regelt jedes Bundesland selbst, und manche nennen die Kennzahl Bebauungsdichte oder Baunutzungszahl.',
  drawing: 'Die Geschoße als Platten neben dem Grundstück, auf dem sie stehen, die Platten rot, das Grundstück ohne Farbe.',
  blocks: [
    {
      kind: 'rows',
      title: 'Die Formel und ein Beispiel.',
      intro: 'Das Beispiel ist erfunden und lässt die Anrechnungsregeln der Länder weg.',
      rows: [
        { key: 'Formel', value: 'GFZ = anrechenbare Geschoßfläche ÷ Fläche des Bauplatzes.' },
        { key: 'Beispiel', value: 'Bauplatz 800 m², drei oberirdische Geschoße zu je 240 m², zusammen 720 m². GFZ = 720 ÷ 800 = 0,9.' },
        { key: 'Umgekehrt', value: 'Erlaubt der Plan eine GFZ von 0,8, sind auf denselben 800 m² höchstens 640 m² Geschoßfläche möglich.' },
      ],
    },
    {
      kind: 'table',
      title: 'So heißt die Kennzahl je nach Land.',
      cite: [0, 2, 3, 5, 6, 7, 8],
      head: ['Bundesland', 'Kennzahl', 'Verhältnis', 'Fundstelle'],
      rows: [
        ['Steiermark', 'Bebauungsdichte', 'Gesamtfläche der Geschoße zu Bauplatzfläche', 'Bebauungsdichteverordnung § 1'],
        ['Niederösterreich', 'Geschoßflächenzahl', 'Grundrissflächen aller oberirdischen Geschoße zu Bauplatz', 'NÖ BO 2014 § 4 Z 17'],
        ['Oberösterreich', 'Geschoßflächenzahl', 'Gesamtgeschoßfläche zu Bauplatz', 'Oö. ROG § 32 Abs. 6'],
        ['Salzburg', 'Geschoßflächenzahl', 'Gesamtgeschoßfläche zu Bauplatz', 'Sbg. ROG § 56 Abs. 4'],
        ['Kärnten', 'Geschoßflächenzahl', 'Bruttogeschoßflächen zu Baugrundstück', 'K-ROG 2021 § 47 Abs. 9'],
        ['Tirol', 'Nutzflächendichte', 'Nutzfläche zu Bauplatz', 'TROG 2022 § 61 Abs. 5'],
        ['Vorarlberg', 'Baunutzungszahl', '100 × zulässige Gesamtgeschossfläche zu Nettogrundfläche', 'Baubemessungsverordnung § 4'],
      ],
      note: 'Die Vorarlberger Zahl ist ein Prozentwert. Eine Baunutzungszahl von 60 entspricht einem Verhältnis von 0,6. Wien rechnet ohne eine solche Zahl. Für das Burgenland nennen Baugesetz, Bauverordnung und Raumplanungsgesetz keine.',
    },
    {
      kind: 'rows',
      title: 'Welche Flächen zählen?',
      intro: 'Hier gehen die Länder am weitesten auseinander. Niederösterreich zählt die Grundrissflächen der oberirdischen Geschoße, Oberösterreich und Kärnten nennen in der Definition nur das Verhältnis. In Oberösterreich muss der Bebauungsplan die Art der Berechnung darstellen.',
      cite: [0, 2, 3, 5, 6, 7, 8],
      rows: [
        {
          key: 'Steiermark',
          value:
            'Bruttogeschoßflächen der überwiegend über Gelände liegenden Geschoße mit bewilligungsfähiger Raumhöhe, im Keller die Aufenthaltsräume samt Erschließung, im abgeschrägten Dachraum die Fläche über 1,50 m lichter Höhe. Treppen, Gänge, Laubengänge und Aufzüge zählen mit, nicht aber zweite Fluchtwege und Außenanlagen ohne Gebäudeeigenschaft. Außenwände werden mit höchstens 30 cm gerechnet, Balkone bis 2,0 m Auskragung bleiben außen vor (§ 1 Abs. 4 und 5).',
        },
        {
          key: 'Salzburg',
          value:
            'Die oberirdischen Geschoße, das sind jene, die auf mindestens der halben Fläche mehr als 1 m über das Gelände ragen. Balkone bis 3 m, Vordächer bis 2 m und Terrassen zählen nicht. Das oberste Geschoß zählt nicht, wenn es sich nicht zum Aufenthalt eignet oder unter einer 45°-Umrisslinie bleibt, die höchstens 1,60 m über der Decke darunter ansetzt (§ 56 Abs. 2 und 4).',
        },
        {
          key: 'Tirol',
          value:
            'Die Nutzfläche ohne Wände. Nicht gezählt werden unter anderem offene Balkone und Terrassen, Kellerabstellräume, Heiz- und Tankräume, Garagen, Stiegenhäuser und Wohnungszugänge sowie Flächen unter 1,50 m lichter Höhe im Dachgeschoß (§ 61 Abs. 5).',
        },
        {
          key: 'Vorarlberg',
          value:
            'Geschossflächen über Gelände ohne Außenwände und Dachkonstruktion, ohne Balkone, Loggien und Laubengänge, ohne die innere Erschließung in Häusern mit mehr als drei Wohnungen und ohne Fahrradräume über Gelände (§ 2 lit. j). Bei Geschoßen über 4,50 m oder mehreren über 3,60 m gilt statt der Baunutzungszahl die Baumassenzahl (§ 4 Abs. 2).',
        },
      ],
    },
    {
      kind: 'passage',
      title: 'So kurz kann die Definition sein.',
      intro: 'Salzburger Raumordnungsgesetz 2009, § 56 Abs. 4, erster Satz.',
      cite: [5],
      quote: 'Die Geschoßflächenzahl ist das Verhältnis der Gesamtgeschoßfläche zur Fläche des Bauplatzes.',
      quoteLang: 'de',
    },
    {
      kind: 'rows',
      title: 'GFZ, GRZ, BMZ und Bebauungsdichte sind nicht dasselbe.',
      cite: [0, 2, 5, 7],
      rows: [
        { key: 'Grundflächenzahl', value: 'Überbaute Grundfläche zu Bauplatz. Sie sagt, wie viel vom Grund verstellt ist, nicht wie viele Geschoße darauf stehen (§ 56 Abs. 2 Sbg. ROG).' },
        { key: 'Baumassenzahl', value: 'Oberirdisch umbauter Raum zu Bauplatz (§ 56 Abs. 3 Sbg. ROG).' },
        {
          key: 'Bebauungsdichte, Steiermark',
          value: 'Geschoßfläche zu Bauplatz, also eine Geschoßflächenzahl.',
        },
        {
          key: 'Bebauungsdichte, NÖ und Tirol',
          value: 'Bebaute Fläche zum Grundstück, also eine Grundflächenzahl (§ 4 Z 10 NÖ BO, § 61 Abs. 4 TROG). Wer den Wert aus einem Land ins andere überträgt, rechnet falsch.',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'Wie hoch darf die Dichte sein?',
      intro: 'Den Wert für ein Grundstück setzen Flächenwidmungs- oder Bebauungsplan. Zwei Länder geben zusätzlich einen Rahmen im Landesrecht vor.',
      cite: [1, 4, 9],
      rows: [
        {
          key: 'Steiermark',
          value:
            'Mindest- und Höchstwerte je Baugebiet, etwa 0,2 bis 0,8 im reinen Wohngebiet, 0,2 bis 1,5 im allgemeinen Wohngebiet und 0,5 bis 2,5 im Kerngebiet (§ 2). Ein Bebauungsplan kann die Höchstwerte aus städtebaulichen Gründen oder wegen des Ortsbilds überschreiten (§ 3).',
        },
        {
          key: 'Niederösterreich',
          value: 'Im Wohngebiet und im Kerngebiet darf die Geschoßflächenzahl nicht über 1 liegen. Darüber geht es in den Widmungen „für nachhaltige Bebauung“, für ältere Bebauungspläne gelten Übergangsregeln (§§ 16 Abs. 1 und 53 NÖ ROG).',
        },
        {
          key: 'Niederösterreich, Eckbauplatz',
          value: 'Bei geschlossener Bebauungsweise darf die im Bebauungsplan festgelegte Dichte dort um bis zu 50 % überschritten werden (§ 49 Abs. 4 NÖ BO).',
        },
      ],
    },
    {
      kind: 'text',
      title: 'Was gilt in Wien?',
      cite: [10],
      paragraphs: [
        'Die Bauordnung für Wien arbeitet nicht mit einer Geschoßflächenzahl. Wie viel auf einem Grundstück Platz hat, ergibt sich aus [Bauklasse](glossary/bauklasse), Bauweise, Fluchtlinien und bebaubarer Fläche. Der Bebauungsplan kann die Ausnützbarkeit zusätzlich nach Fläche oder Volumen beschränken (§ 5 Abs. 4 lit. d).',
      ],
    },
    {
      kind: 'steps',
      title: 'So rechnen Sie im Entwurf.',
      cite: [0, 7, 11],
      steps: [
        { title: 'Kennzahl im Plan lesen.', text: 'Steht dort GFZ, Bebauungsdichte, Nutzflächendichte oder Baunutzungszahl? Davon hängt ab, was Sie zählen.' },
        { title: 'Definition aus dem Land nehmen.', text: 'Maßgeblich ist die Fassung, die für Ihr Projekt und Ihren Stichtag gilt. [So finden Sie sie im RIS](glossary/ris).' },
        { title: 'Bauplatz bestimmen.', text: 'In der Steiermark zählt die Fläche nach Abzug der Grundabtretungen für Verkehrsflächen, in Tirol bleiben Verkehrsflächen bei der Bebauungsdichte außen vor.' },
        { title: 'Geschoß für Geschoß rechnen.', text: 'Keller, Dachgeschoß, Stiegen und Balkone einzeln prüfen, sie machen den Unterschied.' },
        { title: 'Rechnung beilegen.', text: 'Salzburg verlangt die Zahl in der technischen Beschreibung samt Nachweis und planlicher Darstellung.' },
      ],
    },
  ],
  product:
    '{name} beantwortet Fragen zur Bauordnung und zum Baurecht im Bundesland Ihres Projekts und öffnet die Fundstelle im Original. Es liest die Unterlagen des Projekts. Ihre Flächenermittlung ersetzt es nicht.',
  faq: [
    {
      q: 'Wie berechnet man die GFZ?',
      a: 'Sie teilen die anrechenbare Geschoßfläche durch die Fläche des Bauplatzes. Was anrechenbar ist und was zum Bauplatz zählt, steht im Recht des Bundeslands.',
    },
    {
      q: 'Zählt das Dachgeschoß zur Geschoßfläche?',
      a: 'Das kommt auf das Land an. In der Steiermark zählt bei schrägen Decken die Fläche mit mehr als 1,50 m lichter Höhe, in Salzburg bleibt das oberste Geschoß unter bestimmten Bedingungen außen vor.',
    },
    {
      q: 'Zählt der Keller zur GFZ?',
      a: 'In Niederösterreich zählen nur oberirdische Geschoße. In der Steiermark zählen im Keller die Aufenthaltsräume und ihre Erschließung mit.',
    },
    {
      q: 'Was ist der Unterschied zwischen GFZ und GRZ?',
      a: 'Die Geschoßflächenzahl misst alle anrechenbaren Geschoße, die Grundflächenzahl nur die überbaute Fläche. Ein hohes, schlankes Haus kann eine kleine GRZ und eine große GFZ haben.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Floor area ratio in Austria: how to calculate',
  description:
    'Calculate the Austrian floor area ratio (Geschoßflächenzahl): formula, example and which areas count in Styria, Lower Austria, Salzburg, Tyrol and Vorarlberg.',
  name: 'Floor area ratio',
  heading: 'How do you calculate the floor area ratio?',
  answer:
    'The floor area ratio (Geschoßflächenzahl) is the countable floor area divided by the area of the building plot. A building with 600 m² of floor area on a 500 m² plot has a ratio of 1.2. Each state decides which areas count, and some call the figure Bebauungsdichte or Baunutzungszahl.',
  drawing: 'The storeys as slabs beside the plot they stand on, the slabs in red, the plot plain.',
  blocks: [
    {
      kind: 'rows',
      title: 'The formula and an example.',
      intro: 'The example is invented and leaves out the counting rules of the states.',
      rows: [
        { key: 'Formula', value: 'Ratio = countable floor area ÷ area of the building plot.' },
        { key: 'Example', value: 'A plot of 800 m², three storeys above ground of 240 m² each, 720 m² together. Ratio = 720 ÷ 800 = 0.9.' },
        { key: 'The other way', value: 'If the plan allows 0.8, the same 800 m² take at most 640 m² of floor area.' },
      ],
    },
    {
      kind: 'table',
      title: 'What the figure is called in each state.',
      cite: [0, 2, 3, 5, 6, 7, 8],
      head: ['State', 'Figure', 'Ratio of', 'Source'],
      rows: [
        ['Styria', 'Bebauungsdichte', 'total floor area to plot area', 'Bebauungsdichteverordnung § 1'],
        ['Lower Austria', 'Geschoßflächenzahl', 'plan areas of all storeys above ground to plot', 'NÖ BO 2014 § 4 no. 17'],
        ['Upper Austria', 'Geschoßflächenzahl', 'total floor area to plot', 'Oö. ROG § 32(6)'],
        ['Salzburg', 'Geschoßflächenzahl', 'total floor area to plot', 'Sbg. ROG § 56(4)'],
        ['Carinthia', 'Geschoßflächenzahl', 'gross floor areas to building land parcel', 'K-ROG 2021 § 47(9)'],
        ['Tyrol', 'Nutzflächendichte', 'usable area to plot', 'TROG 2022 § 61(5)'],
        ['Vorarlberg', 'Baunutzungszahl', '100 × permitted total floor area to net plot area', 'Baubemessungsverordnung § 4'],
      ],
      note: 'The Vorarlberg figure is a percentage. A Baunutzungszahl of 60 is a ratio of 0.6. Vienna works without such a figure. Burgenland’s building act, building ordinance and spatial planning act name none.',
    },
    {
      kind: 'rows',
      title: 'Which areas count?',
      intro: 'This is where the states differ most. Lower Austria counts the plan areas of the storeys above ground, the definitions of Upper Austria and Carinthia name only the ratio. In Upper Austria the development plan has to set out how it is calculated.',
      cite: [0, 2, 3, 5, 6, 7, 8],
      rows: [
        {
          key: 'Styria',
          value:
            'Gross floor areas of storeys mainly above ground with a room height fit for a permit, in cellars the habitable rooms with their access, under sloping ceilings the area with more than 1.50 m clear height. Stairs, corridors, access decks and lifts count, though not second escape routes or outdoor works that do not count as a building. External walls count with at most 30 cm, balconies projecting up to 2.0 m are left out (§ 1(4) and (5)).',
        },
        {
          key: 'Salzburg',
          value:
            'Storeys above ground, meaning those that rise more than 1 m above the terrain over at least half their area. Balconies up to 3 m, canopies up to 2 m and terraces do not count. The top storey is left out if it is unfit to stay in, or stays within a 45° outline starting at most 1.60 m above the slab below (§ 56(2) and (4)).',
        },
        {
          key: 'Tyrol',
          value:
            'Usable area without walls. Among others open balconies and terraces, cellar storage, boiler and tank rooms, garages, staircases and access to flats and areas under 1.50 m clear height in attic storeys are not counted (§ 61(5)).',
        },
        {
          key: 'Vorarlberg',
          value:
            'Floor areas above ground without external walls and roof structure, balconies, loggias and access decks, internal access in buildings with more than three dwellings, and bicycle rooms above ground (§ 2(j)). With a storey over 4.50 m or several over 3.60 m, the building mass figure applies instead (§ 4(2)).',
        },
      ],
    },
    {
      kind: 'passage',
      title: 'A definition can be this short.',
      intro: 'Salzburg Spatial Planning Act 2009, § 56(4), first sentence. Our translation; only the German text is binding.',
      cite: [5],
      quote: 'The floor area ratio is the ratio of the total floor area to the area of the building plot.',
      quoteLang: 'en',
    },
    {
      kind: 'rows',
      title: 'Floor area, site coverage, building mass and density differ.',
      cite: [0, 2, 5, 7],
      rows: [
        { key: 'Grundflächenzahl', value: 'Built-over area to plot, the site coverage. It says how much ground is taken, not how many storeys stand on it (§ 56(2) Sbg. ROG).' },
        { key: 'Baumassenzahl', value: 'Enclosed volume above ground to plot (§ 56(3) Sbg. ROG).' },
        { key: 'Bebauungsdichte, Styria', value: 'Floor area to plot, so a floor area ratio.' },
        {
          key: 'Bebauungsdichte, Lower Austria and Tyrol',
          value: 'Built-on area to plot, so a site coverage (§ 4 no. 10 NÖ BO, § 61(4) TROG). Carrying the figure from one state to another gives a wrong result.',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'How dense may you build?',
      intro: 'The zoning or development plan sets the figure for a plot. Two states also set a frame in state law.',
      cite: [1, 4, 9],
      rows: [
        {
          key: 'Styria',
          value:
            'Minimum and maximum values per building area, such as 0.2 to 0.8 in pure residential, 0.2 to 1.5 in general residential and 0.5 to 2.5 in core areas (§ 2). A development plan may exceed the maximum for urban design or townscape reasons (§ 3).',
        },
        {
          key: 'Lower Austria',
          value: 'In residential and core areas the floor area ratio may not exceed 1. More is possible in the designations “for sustainable development”, and transitional rules apply to older development plans (§§ 16(1) and 53 NÖ ROG).',
        },
        {
          key: 'Lower Austria, corner plot',
          value: 'With continuous street frontage the density set in the development plan may be exceeded by up to 50% there (§ 49(4) NÖ BO).',
        },
      ],
    },
    {
      kind: 'text',
      title: 'What applies in Vienna?',
      cite: [10],
      paragraphs: [
        'The Building Code for Vienna does not work with a floor area ratio. What fits on a plot follows from [Bauklasse](glossary/bauklasse), building layout, building lines and buildable area. The development plan may also limit the use by area or volume (§ 5(4)(d)).',
      ],
    },
    {
      kind: 'steps',
      title: 'How to calculate during design.',
      cite: [0, 7, 11],
      steps: [
        { title: 'Read the figure in the plan.', text: 'Does it say GFZ, Bebauungsdichte, Nutzflächendichte or Baunutzungszahl? That decides what you count.' },
        { title: 'Take the state’s definition.', text: 'What counts is the version that applies to your project and date. [How to find it in RIS](glossary/ris).' },
        { title: 'Fix the plot area.', text: 'Styria takes the area after deducting land ceded for traffic areas, Tyrol leaves traffic areas out of its density figure.' },
        { title: 'Go storey by storey.', text: 'Check cellar, attic, stairs and balconies one by one, they make the difference.' },
        { title: 'Enclose the calculation.', text: 'Salzburg asks for the figure in the technical description with its calculation and a drawing.' },
      ],
    },
  ],
  product:
    '{name} answers questions on the building code and building law of your project’s state and opens the passage in the original. It reads the project documents. It does not replace your area calculation.',
  faq: [
    {
      q: 'How do you calculate the floor area ratio?',
      a: 'Divide the countable floor area by the area of the building plot. What is countable and what belongs to the plot is set by state law.',
    },
    {
      q: 'Does the attic count towards the floor area?',
      a: 'That depends on the state. Styria counts the area under sloping ceilings with more than 1.50 m clear height, Salzburg leaves the top storey out under certain conditions.',
    },
    {
      q: 'Does the cellar count towards the floor area ratio?',
      a: 'Lower Austria counts only storeys above ground. Styria counts the habitable rooms in the cellar with their access.',
    },
    {
      q: 'What is the difference between floor area ratio and site coverage?',
      a: 'The floor area ratio measures all countable storeys, site coverage only the built-over ground. A tall, slim house can have low coverage and a high floor area ratio.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: [
    'glossary/bebauungsplan',
    'glossary/bauklasse',
    'glossary/brutto-grundflaeche',
    'glossary/einreichplan',
    'glossary/abstandsflaechen',
    'state/steiermark',
    'state/niederoesterreich',
  ],
  sources: [
    {
      title: 'Steiermark, Bebauungsdichteverordnung 1993',
      passage: '§ 1',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrStmk&Gesetzesnummer=20000819',
    },
    {
      title: 'Steiermark, Bebauungsdichteverordnung 1993',
      passage: '§§ 2, 3',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=LrStmk&Gesetzesnummer=20000819&Paragraf=2',
    },
    {
      title: 'NÖ Bauordnung 2014',
      passage: '§ 4',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=LrNO&Gesetzesnummer=20001079&Paragraf=4',
    },
    {
      title: 'Oö. Raumordnungsgesetz 1994',
      passage: '§ 32',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=LrOO&Gesetzesnummer=10000370&Paragraf=32',
    },
    {
      title: 'NÖ Bauordnung 2014',
      passage: '§ 49 Abs. 4',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=LrNO&Gesetzesnummer=20001079&Paragraf=49',
    },
    {
      title: 'Salzburger Raumordnungsgesetz 2009',
      passage: '§ 56',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=LrSbg&Gesetzesnummer=20000615&Paragraf=56',
    },
    {
      title: 'Kärntner Raumordnungsgesetz 2021',
      passage: '§ 47 Abs. 9',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=LrK&Gesetzesnummer=20000386&Paragraf=47',
    },
    {
      title: 'Tiroler Raumordnungsgesetz 2022',
      passage: '§ 61',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=LrT&Gesetzesnummer=20000910&Paragraf=61',
    },
    {
      title: 'Vorarlberger Baubemessungsverordnung',
      passage: '§§ 2, 4',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrVbg&Gesetzesnummer=20000656',
    },
    {
      title: 'NÖ Raumordnungsgesetz 2014',
      passage: '§§ 16, 53',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001080',
    },
    {
      title: 'Bauordnung für Wien',
      passage: '§ 5',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=LrW&Gesetzesnummer=20000006&Paragraf=5',
    },
    {
      title: 'Salzburger Baupolizeigesetz 1997',
      passage: '§ 5 Abs. 4',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=LrSbg&Gesetzesnummer=10001005&Paragraf=5',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
