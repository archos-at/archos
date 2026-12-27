import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Oberirdisches Geschoß: Definition nach OIB',
  description:
    'Oberirdisches Geschoß nach OIB: die Hälfte-Regel für die Außenflächen, was bei Dachboden und Galerie gilt und wo die Länder anders zählen.',
  name: 'Oberirdisches Geschoß',
  heading: 'Wann ist ein Geschoß oberirdisch?',
  answer:
    'Oberirdisch ist ein Geschoß, dessen äußere Begrenzungsflächen in Summe zu mehr als der Hälfte über dem anschließenden Gelände nach Fertigstellung liegen. Geschoße ohne Wohnungen, Betriebseinheiten oder Teile davon zählen nicht dazu, etwa ein nicht ausgebauter Dachraum. Die Zahl dieser Geschoße entscheidet über die Gebäudeklasse mit.',
  drawing:
    'Schnitt durch ein Wohnhaus: rot die Geschoße, die als oberirdisch zählen, der Keller mit der Garage ist nicht markiert.',
  blocks: [
    {
      kind: 'passage',
      title: 'Die Definition im Wortlaut.',
      intro: 'Gleich in den Ausgaben April 2019, Mai 2023 und September 2025 der OIB-Begriffsbestimmungen.',
      quote:
        'Geschoß, dessen äußere Begrenzungsflächen in Summe zu mehr als der Hälfte über dem anschließenden Gelände nach Fertigstellung liegen. Nicht zu den oberirdischen Geschoßen zählen solche, in denen sich keine Wohnungen, Betriebseinheiten oder Teile von solchen befinden (z.B. nicht ausgebaute Dachräume, Triebwerksräume, Räume für haustechnische Anlagen).',
      quoteLang: 'de',
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'Was zählt und was nicht.',
      rows: [
        {
          key: 'Erdgeschoß',
          value: 'Die Richtlinien sprechen nur von oberirdischen und unterirdischen Geschoßen. Das unterste oberirdische entspricht dem bisherigen Erdgeschoß, das oberste unterirdische dem ersten Kellergeschoß.',
        },
        {
          key: 'Ausgebautes Dachgeschoß',
          value: 'Zählt. Die Erläuterungen stellen Dachgeschoße den oberirdischen Geschoßen begrifflich gleich.',
        },
        {
          key: 'Nicht ausgebauter Dachraum',
          value: 'Zählt nicht. Aus ihm sind üblicherweise keine Personen zu retten.',
        },
        {
          key: 'Aufbauten für Technik',
          value: 'Triebwerksräume und Räume für haustechnische Anlagen zählen nicht, solange dort keine Wohnungen, Betriebseinheiten oder Teile davon liegen.',
        },
        {
          key: 'Galerie',
          value: 'Eine Galerie innerhalb eines Raumes gilt nicht als eigenes Geschoß. Gebäudeteile, die bis einschließlich der halben Geschoßhöhe gegeneinander versetzt sind, gelten als ein Geschoß.',
        },
        {
          key: 'Hanggeschoß und Souterrain',
          value: 'Zählt, wenn die Außenflächen in Summe zu mehr als der Hälfte frei liegen und sich darin Wohnungen oder Betriebseinheiten befinden.',
        },
        {
          key: 'Betriebsbau',
          value: 'Für Betriebsbauten gibt es eine eigene Definition mit derselben Hälfte-Regel. Die allgemeine Ausnahme für Räume ohne Wohnungen oder Betriebseinheiten steht dort nicht. Haustechnikräume über dem letzten oberirdischen Geschoß zählen im Betriebsbau trotzdem nicht als eigenes Geschoß.',
        },
      ],
      cite: [0, 1],
    },
    {
      kind: 'text',
      title: 'Die Hälfte richtig rechnen.',
      paragraphs: [
        'Es zählt die Summe aller äußeren Begrenzungsflächen, nicht jede Fassade für sich. Ein Beispiel mit den vier Außenwänden eines quadratischen Geschoßes mit 10 m Seitenlänge und 3 m Höhe: Die Vorderwand liegt ganz frei (30 m²), beide Seitenwände zur Hälfte (je 15 m²), die Rückwand ganz im Hang. Frei sind 60 von 120 m², also genau die Hälfte. Das reicht nicht, verlangt ist mehr als die Hälfte.',
        'Die OIB-Definition spricht von Begrenzungsflächen, Vorarlberg und das Tiroler Raumordnungsgesetz sprechen in ihren eigenen Regeln von Außenwänden. Bei einem Ergebnis knapp an der Hälfte legen Sie den Rechenweg offen und stimmen ihn vorab ab.',
      ],
      cite: [0, 4, 5],
    },
    {
      kind: 'table',
      title: 'Wo die Länder anders zählen.',
      intro: 'Die OIB-Definition gilt für die technischen Anforderungen. Bebauungspläne und Verfahrensregeln der Länder haben teils eigene Begriffe, auch das Wort Vollgeschoß, das in den OIB-Begriffsbestimmungen nicht vorkommt.',
      head: ['Land und Regel', 'Was dort gilt'],
      rows: [
        ['[Wien](state/wien), Bauordnung § 87 Abs. 8', 'Hauptgeschoße sind Geschoße, deren Fußbodenfläche mindestens zur Hälfte ihres Umfangs über dem Gelände liegt und die mit keinem Raumteil im zulässigen Dachumriss liegen.'],
        ['[Kärnten](state/kaernten), Bauordnung § 24 Abs. 1', 'Das vereinfachte Verfahren nennt „oberirdische Vollgeschoße sowie ein Dachgeschoß“ nebeneinander.'],
        ['[Tirol](state/tirol), Raumordnungsgesetz § 62 Abs. 4', 'Mehr als die Hälfte der Außenwandfläche ragt über das Gelände. Dachgeschoße zählen, wenn der Senkrechtabstand vom Fußboden zur Dachhaut über mehr als der halben Grundfläche des Geschoßes darunter mehr als 2,70 m beträgt.'],
        ['[Vorarlberg](state/vorarlberg), Baubemessungsverordnung § 6', 'Gezählt wird vom tiefsten Geländepunkt am Gebäude. Ein Dachgeschoß zählt halb, wenn sein ausbaubarer Teil 20 bis 50 % der Geschoßfläche darunter einnimmt, ganz bei mehr, gar nicht bei weniger.'],
        ['[Oberösterreich](state/oberoesterreich), Bautechnikgesetz 2013 § 2', 'Ein Dachgeschoß wird in die Gesamtgeschoßzahl eingerechnet, außer der Bebauungsplan legt etwas anderes fest.'],
      ],
      cite: [2, 3, 4, 5, 6],
    },
    {
      kind: 'text',
      title: 'Woran die Zahl hängt.',
      paragraphs: [
        'Die [Gebäudeklasse](glossary/gebaeudeklasse) verlangt bis GK 3 höchstens drei und für GK 4 höchstens vier oberirdische Geschoße. In GK 5 unterscheidet die Tabelle zum Feuerwiderstand zwischen höchstens sechs und mehr als sechs Geschoßen.',
        'Das [Fluchtniveau](glossary/fluchtniveau) misst zum Fußboden des höchsten oberirdischen Geschoßes. Ein [Brandabschnitt](glossary/brandabschnitt) darf sich bei Büronutzung über höchstens vier oberirdische Geschoße erstrecken. Unterirdisch gelten eigene, teils strengere Werte, etwa höchstens 800 m² je Brandabschnitt (OIB-Richtlinie 2, Punkt 3.1.2).',
      ],
      cite: [0, 7],
    },
  ],
  product:
    '{name} beantwortet Fragen zu Geschoßen, Gebäudeklasse und Bebauungsregeln Ihres Bundeslands mit Fundstellen, die im Original aufgehen. Wo die Antwort eine eigene Einschätzung enthält, steht das dabei.',
  faq: [
    {
      q: 'Was ist ein oberirdisches Geschoß?',
      a: 'Ein Geschoß, dessen äußere Begrenzungsflächen in Summe zu mehr als der Hälfte über dem fertigen Gelände liegen und in dem Wohnungen, Betriebseinheiten oder Teile davon sind.',
    },
    {
      q: 'Zählt das Dachgeschoß als oberirdisches Geschoß?',
      a: 'Ein ausgebautes Dachgeschoß mit Wohnung oder Betriebseinheit zählt, ein nicht ausgebauter Dachraum nicht. Manche Länder zählen Dachgeschoße in ihren Bebauungsregeln anders, etwa Tirol und Vorarlberg.',
    },
    {
      q: 'Dachgeschoß oder Vollgeschoß, was gilt?',
      a: 'In den OIB-Begriffsbestimmungen kommt das Wort Vollgeschoß nicht vor. Einzelne Landesregeln verwenden es, etwa die Kärntner Bauordnung. Maßgebend ist dann der Begriff des jeweiligen Gesetzes.',
    },
    {
      q: 'Zählt ein Souterrain als Geschoß?',
      a: 'Es ist oberirdisch, wenn mehr als die Hälfte seiner äußeren Begrenzungsflächen über dem fertigen Gelände liegt und dort eine Wohnung oder Betriebseinheit untergebracht ist. Sonst ist es unterirdisch.',
    },
    {
      q: 'Zählt eine Galerie als eigenes Geschoß?',
      a: 'Eine Galerie innerhalb eines Raumes nicht. Hat die obere Ebene dagegen weitere Räume, wertet sie die Erläuterung zur OIB-Richtlinie 2 als Geschoß.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Storey above ground: the Austrian definition',
  description:
    'Storey above ground (oberirdisches Geschoß) under the OIB definitions: the half rule for outer faces, attics and galleries, and state rules that differ.',
  name: 'Storey above ground',
  heading: 'When is a storey above ground?',
  answer:
    'A storey above ground (oberirdisches Geschoß) is one whose outer bounding faces, taken together, are more than half above the adjoining ground after completion. Storeys without dwellings, business units or parts of them are not counted, such as an unconverted roof space. The number of these storeys helps decide the building class.',
  drawing:
    'Section through a residential building, in red the storeys that count as above ground, the basement with the garage left unmarked.',
  blocks: [
    {
      kind: 'passage',
      title: 'The definition in its wording.',
      intro: 'Our translation of the German definition. It is the same in the April 2019, May 2023 and September 2025 editions of the OIB definitions.',
      quote:
        'A storey whose outer bounding faces, taken together, lie more than half above the adjoining ground after completion. Storeys that contain no dwellings, business units or parts of them are not counted as storeys above ground (for example unconverted roof spaces, motor rooms, rooms for building services).',
      quoteLang: 'en',
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'What counts and what does not.',
      rows: [
        {
          key: 'Ground floor',
          value: 'The guidelines speak only of storeys above and below ground. The lowest storey above ground matches what was called the ground floor, the highest below ground the first basement.',
        },
        {
          key: 'Fitted-out attic',
          value: 'Counts. The explanatory notes treat attic storeys as equal to storeys above ground.',
        },
        {
          key: 'Unconverted roof space',
          value: 'Does not count. Usually nobody needs rescuing from it.',
        },
        {
          key: 'Plant structures on the roof',
          value: 'Motor rooms and rooms for building services do not count while no dwellings, business units or parts of them are there.',
        },
        {
          key: 'Gallery',
          value: 'A gallery inside a room is not a storey of its own. Parts of a building offset against each other by up to and including half a storey height count as one storey.',
        },
        {
          key: 'Sloping-site storey and lower ground floor',
          value: 'Counts if more than half of its outer faces in total are free and it holds dwellings or business units.',
        },
        {
          key: 'Industrial building',
          value: 'Industrial buildings have their own definition with the same half rule. The general exception for rooms without dwellings or business units does not appear there. Building-services rooms above the top storey still do not count as a storey of their own in an industrial building.',
        },
      ],
      cite: [0, 1],
    },
    {
      kind: 'text',
      title: 'Getting the half right.',
      paragraphs: [
        'What counts is the sum of all outer bounding faces, not each façade on its own. An example with the four outer walls of a square storey 10 m on each side and 3 m high. The front wall is fully free (30 m²), both side walls half free (15 m² each), the rear wall fully in the slope. 60 of 120 m² are free, exactly half. That is not enough, because more than half is required.',
        'The OIB definition speaks of bounding faces, while Vorarlberg and the Tyrolean Spatial Planning Act speak of outer walls in their own rules. If your result is close to half, show the calculation and agree it beforehand.',
      ],
      cite: [0, 4, 5],
    },
    {
      kind: 'table',
      title: 'Where the states count differently.',
      intro: 'The OIB definition applies to the technical requirements. State zoning and procedure rules have some terms of their own, including the word Vollgeschoß (full storey), which the OIB definitions do not use.',
      head: ['State and rule', 'What applies there'],
      rows: [
        ['[Vienna](state/wien), Building Code section 87(8)', 'Main storeys are those whose floor area lies above the adjoining ground along at least half its perimeter and no part of which lies within the permitted roof outline.'],
        ['[Carinthia](state/kaernten), Building Code section 24(1)', 'The simplified procedure names "full storeys above ground and one attic storey" side by side.'],
        ['[Tyrol](state/tirol), Spatial Planning Act section 62(4)', 'More than half of the outer wall area rises above the ground. Attic storeys count if the vertical distance from floor to roof skin is more than 2.70 m over more than half the floor area of the storey below.'],
        ['[Vorarlberg](state/vorarlberg), Building Measurement Ordinance section 6', 'Counting starts at the lowest ground point on the building. An attic counts as half a storey if its usable part takes 20 to 50 % of the floor area below, as a whole storey above that, not at all below it.'],
        ['[Upper Austria](state/oberoesterreich), Building Engineering Act 2013 section 2', 'An attic storey is included in the total number of storeys unless the zoning plan says otherwise.'],
      ],
      cite: [2, 3, 4, 5, 6],
    },
    {
      kind: 'text',
      title: 'What depends on the number.',
      paragraphs: [
        'The [building class](glossary/gebaeudeklasse) requires at most three storeys above ground up to GK 3 and at most four for GK 4. In GK 5 the fire resistance table distinguishes between up to six storeys and more than six.',
        'The [escape level](glossary/fluchtniveau) runs to the floor of the highest storey above ground. In office use a [fire compartment](glossary/brandabschnitt) may span at most four storeys above ground. Below ground, separate and partly stricter values apply, such as at most 800 m² per fire compartment (OIB Guideline 2, point 3.1.2).',
      ],
      cite: [0, 7],
    },
  ],
  product:
    '{name} answers questions on storeys, building class and your state\'s zoning rules with citations that open in the original. Where an answer contains its own assessment, it says so.',
  faq: [
    {
      q: 'What is a storey above ground?',
      a: 'A storey whose outer bounding faces, taken together, lie more than half above the finished ground and which contains dwellings, business units or parts of them.',
    },
    {
      q: 'Does the attic count as a storey above ground?',
      a: 'A fitted-out attic with a dwelling or business unit counts, an unconverted roof space does not. Some states count attics differently in their zoning rules, for instance Tyrol and Vorarlberg.',
    },
    {
      q: 'Attic storey or full storey, which applies?',
      a: 'The OIB definitions do not use the word Vollgeschoß (full storey). Some state rules do, such as the Carinthian Building Code. The term of the relevant law then applies.',
    },
    {
      q: 'Does a lower ground floor count as a storey?',
      a: 'It is above ground if more than half of its outer bounding faces lie above the finished ground and it holds a dwelling or business unit. Otherwise it is below ground.',
    },
    {
      q: 'Is a gallery a storey of its own?',
      a: 'A gallery inside a room is not. If the upper level has further rooms, the explanatory notes to OIB Guideline 2 treat it as a storey.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['glossary/gebaeudeklasse', 'glossary/fluchtniveau', 'glossary/brandabschnitt', 'glossary/geschossflaechenzahl', 'glossary/brutto-grundflaeche'],
  sources: [
    {
      title: 'OIB-Richtlinien: Begriffsbestimmungen',
      passage: 'Geschoß, oberirdisches Geschoß, Gebäudeklassen',
      edition: 'Ausgaben April 2019, Mai 2023 und September 2025',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 2, Erläuternde Bemerkungen',
      passage: 'Zu Punkt 1',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'Bauordnung für Wien',
      passage: '§ 87 Abs. 8',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006',
    },
    {
      title: 'Kärntner Bauordnung 1996',
      passage: '§ 24 Abs. 1',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrK&Gesetzesnummer=10000201',
    },
    {
      title: 'Tiroler Raumordnungsgesetz 2022',
      passage: '§ 62 Abs. 4',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrT&Gesetzesnummer=20000910',
    },
    {
      title: 'Vorarlberger Baubemessungsverordnung',
      passage: '§§ 2 und 6',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrVbg&Gesetzesnummer=20000656',
    },
    {
      title: 'Oö. Bautechnikgesetz 2013',
      passage: '§ 2',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrOO&Gesetzesnummer=20000726',
    },
    {
      title: 'OIB-Richtlinie 2',
      passage: 'Punkt 3.1 und Tabelle 1b',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
