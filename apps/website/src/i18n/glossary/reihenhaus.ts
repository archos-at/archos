import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Reihenhaus: Definition, Brand- und Schallschutz',
  description:
    'Reihenhaus nach OIB: mehr als zwei Einheiten mit eigenem Eingang. Gebäudeklasse, Trennwände, 60 dB Luftschallschutz und der Unterschied zum Doppelhaus.',
  name: 'Reihenhaus',
  heading: 'Was ist ein Reihenhaus?',
  answer:
    'Nach den OIB-Begriffsbestimmungen ist ein Reihenhaus ein Gebäude mit mehr als zwei nebeneinander angeordneten, selbstständigen Wohnungen oder Betriebseinheiten. Vertikale Wände trennen sie, jede hat einen eigenen Eingang aus dem Freien und höchstens 400 m² Brutto-Grundfläche in den oberirdischen Geschoßen.',
  drawing: 'Hinter einem Wohnhaus im Schnitt drei aneinandergebaute Reihenhäuser, das mittlere samt den Wänden zu den Nachbarn rot umrandet.',
  blocks: [
    {
      kind: 'passage',
      title: 'Die Definition im Wortlaut.',
      intro: 'Gleich in den Ausgaben April 2019, Mai 2023 und September 2025 der OIB-Begriffsbestimmungen.',
      quote:
        'Gebäude mit mehr als zwei unmittelbar aneinander gebauten, nicht übereinander angeordneten, durch mindestens eine vertikale Wand voneinander getrennten selbstständigen Wohnungen bzw. Betriebseinheiten von jeweils nicht mehr als 400 m² Brutto-Grundfläche der oberirdischen Geschoße und mit jeweils einem eigenen Eingang aus dem Freien für jede Wohnung bzw. Betriebseinheit. Für die Einstufung in eine Gebäudeklasse gemäß der OIB-Richtlinie 2 ist jede Wohnung bzw. Betriebseinheit hinsichtlich des Fluchtniveaus gesondert zu betrachten.',
      quoteLang: 'de',
      cite: [0],
    },
    {
      kind: 'text',
      title: 'Ein Gebäude oder mehrere Häuser?',
      paragraphs: [
        'Die Definition nennt die Reihe ein Gebäude mit mehreren Einheiten. Ob jede Einheit auf eigenem Grund steht, ist laut den Erläuterungen für den Brandschutz unerheblich. Stehen sie auf eigenen Liegenschaften, entstehen an den Trennwänden fiktive Grundgrenzen. Liegen alle auf einem Grundstück, dürfen die Eckwohnungen sogar bis an die Grundgrenze reichen, soweit das Landesrecht das zulässt.',
        'Die Erläuterungen halten auch fest, dass der Begriff nur für den Brandschutz gebildet ist. Raumplanung und Bauordnung der Länder können Reihenhäuser anders fassen. Die Wiener Bauordnung definiert fast wortgleich, begrenzt aber jede Einheit auf 400 m² Grundfläche und nennt die oberirdischen Geschoße nicht.',
      ],
      cite: [1, 2],
    },
    {
      kind: 'table',
      title: 'Gebäudeklasse, Fluchtniveau und Feuerwiderstand.',
      intro: 'Reihenhäuser gibt es nach den Erläuterungen nur in [GK 2 und GK 4](glossary/gebaeudeklasse). Das [Fluchtniveau](glossary/fluchtniveau) wird für jede Einheit gesondert betrachtet.',
      head: ['Merkmal (Tabelle 1b, 2023)', 'GK 2', 'GK 4'],
      rows: [
        ['Oberirdische Geschoße', 'höchstens 3', 'höchstens 4'],
        ['Fluchtniveau je Einheit', 'höchstens 7 m', 'höchstens 11 m'],
        ['Trennwände zwischen den Einheiten (2.4)', 'REI 60 / EI 60', 'REI 60 / EI 60'],
        ['Brandabschnittsbildende Wand an der Grundgrenze (3.1)', 'REI 60 / EI 60 zwischen den Einheiten', 'REI 90 und A2'],
        ['Decke über unterirdischen Geschoßen (4.5)', 'R 60', 'REI 90 und A2'],
      ],
      note: 'Die Erleichterungen an der Grundgrenze und über dem Keller stehen als Fußnoten nur in der Spalte GK 2.',
      cite: [3],
    },
    {
      kind: 'table',
      title: 'Schallschutz zwischen den Einheiten.',
      intro: 'Zwischen Reihenhäusern verlangt die OIB-Richtlinie 5 mehr als zwischen Wohnungen im Mehrfamilienhaus. Werte für Aufenthaltsräume, ohne Verbindung durch Türen oder Öffnungen.',
      head: ['Kennwert', 'Reihenhäuser und angrenzende Gebäude (2.7)', 'Wohnungen im selben Haus (2.3, 2.5)'],
      rows: [
        ['Luftschall DnT,w, mindestens', '60 dB', '55 dB'],
        ['Trittschall L\'nT,w, höchstens', '43 dB', '48 dB'],
      ],
      note: 'Zu Nebenräumen darf der Luftschallschutz um 5 dB niedriger und der Trittschallpegel um 5 dB höher liegen. Die 60 und 43 dB stehen in den Ausgaben 2019 und 2023 gleich.',
      cite: [4, 5],
    },
    {
      kind: 'rows',
      title: 'Reihenhaus, Doppelhaus, gekuppelte Bauweise.',
      rows: [
        {
          key: 'Doppelhaus',
          value: 'Die OIB-Begriffsbestimmungen definieren den Begriff nicht. Mit zwei Einheiten ist es kein Reihenhaus im Sinn des Brandschutzes.',
        },
        {
          key: 'Doppelhaus im Schallschutz',
          value: 'Gebäude mit zwei Nutzungseinheiten gelten schalltechnisch schon als Reihenhäuser. Auch zwischen zwei aneinandergebauten Gebäuden gelten die 60 und 43 dB.',
        },
        {
          key: 'Gekuppelte Bauweise',
          value: 'Ein Begriff der Bebauung, nicht des Gebäudes. In Wien heißt das, die Gebäude auf zwei benachbarten Bauplätzen sind an der gemeinsamen Grenze aneinandergebaut und sonst freistehend (§ 76 Abs. 3 Bauordnung für Wien).',
        },
        {
          key: 'Gruppenbauweise',
          value: 'In Wien die Variante mit mehreren benachbarten Bauplätzen, an deren gemeinsamen Grenzen gebaut wird (§ 76 Abs. 5). Welche Bauweise gilt, steht im [Bebauungsplan](glossary/bebauungsplan).',
        },
      ],
      cite: [0, 5, 2],
    },
  ],
  product:
    '{name} beantwortet Fragen zu Reihenhäusern mit Fundstellen aus dem Baurecht Ihres Bundeslands und den OIB-Richtlinien, die im Original aufgehen. Ob Ihr Entwurf genehmigungsfähig ist, entscheidet die Behörde.',
  faq: [
    {
      q: 'Ab wie vielen Einheiten ist es ein Reihenhaus?',
      a: 'Ab drei. Die Definition verlangt mehr als zwei selbstständige Wohnungen oder Betriebseinheiten. Für den Schallschutz genügen nach der OIB-Richtlinie 5 schon zwei.',
    },
    {
      q: 'Welche Gebäudeklasse hat ein Reihenhaus?',
      a: 'GK 2 bei höchstens drei oberirdischen Geschoßen und 7 m Fluchtniveau, GK 4 bei höchstens vier Geschoßen und 11 m. Das Fluchtniveau zählt je Einheit.',
    },
    {
      q: 'Welcher Schallschutz gilt zwischen Reihenhäusern?',
      a: 'Die Wände müssen eine Standard-Schallpegeldifferenz DnT,w von mindestens 60 dB erreichen, der Trittschallpegel L\'nT,w darf höchstens 43 dB betragen. Zu Nebenräumen sind die Werte um 5 dB gemildert.',
    },
    {
      q: 'Was ist der Unterschied zwischen Reihenhaus und Doppelhaus?',
      a: 'Ein Reihenhaus hat nach der OIB-Definition mehr als zwei Einheiten, ein Doppelhaus hat zwei. Der erhöhte Schallschutz der Reihenhäuser gilt trotzdem auch für zwei Einheiten.',
    },
    {
      q: 'Braucht jedes Reihenhaus ein eigenes Grundstück?',
      a: 'Nach der OIB-Definition nicht. Die Reihe kann auf einem Grundstück liegen oder auf mehreren, für den Brandschutz ist das unerheblich. Die Bebauungsregeln des Landes können anderes verlangen.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Terraced house (Reihenhaus) in Austrian law',
  description:
    'Terraced house (Reihenhaus) under the OIB definitions: three or more units with their own entrance, building class, walls, 60 dB and the Doppelhaus.',
  name: 'Terraced house',
  heading: 'What is a terraced house?',
  answer:
    'Under the Austrian OIB definitions a terraced house (Reihenhaus) is a building with more than two self-contained dwellings or business units side by side. Vertical walls separate them, each has its own entrance from outside and no more than 400 m² of gross floor area in the storeys above ground.',
  drawing: 'Behind a residential building in section, three terraced houses side by side, the middle one outlined in red with its walls to the neighbours.',
  blocks: [
    {
      kind: 'passage',
      title: 'The definition in its wording.',
      intro: 'Our translation of the German definition. It is the same in the April 2019, May 2023 and September 2025 editions of the OIB definitions.',
      quote:
        'A building with more than two dwellings or business units built directly against one another, not arranged one above another, separated from each other by at least one vertical wall, self-contained, each with no more than 400 m² gross floor area in the storeys above ground and each with its own entrance from outside for every dwelling or business unit. For classification into a building class under OIB Guideline 2, each dwelling or business unit is to be considered separately as to the escape level.',
      quoteLang: 'en',
      cite: [0],
    },
    {
      kind: 'text',
      title: 'One building or several houses?',
      paragraphs: [
        'The definition calls the row one building with several units. Whether each unit stands on its own land is irrelevant for fire safety according to the explanatory notes. Where they sit on separate properties, notional plot boundaries arise at the separating walls. Where all are on one plot, the end units may even reach the boundary, as far as state law permits.',
        'The notes also say that the term was drawn up for fire safety only. State planning and building law may define terraced houses differently. The Vienna Building Code uses almost the same words but caps each unit at 400 m² of floor area (Grundfläche) and does not mention storeys above ground.',
      ],
      cite: [1, 2],
    },
    {
      kind: 'table',
      title: 'Building class, escape level and fire resistance.',
      intro: 'According to the explanatory notes terraced houses exist only in [GK 2 and GK 4](glossary/gebaeudeklasse). The [escape level](glossary/fluchtniveau) is considered for each unit on its own.',
      head: ['Feature (Table 1b, 2023)', 'GK 2', 'GK 4'],
      rows: [
        ['Storeys above ground', 'at most 3', 'at most 4'],
        ['Escape level per unit', 'at most 7 m', 'at most 11 m'],
        ['Separating walls between units (2.4)', 'REI 60 / EI 60', 'REI 60 / EI 60'],
        ['Compartment wall at the plot boundary (3.1)', 'REI 60 / EI 60 between units', 'REI 90 and A2'],
        ['Floor over storeys below ground (4.5)', 'R 60', 'REI 90 and A2'],
      ],
      note: 'The reliefs at the plot boundary and above the basement are footnotes in the GK 2 column only.',
      cite: [3],
    },
    {
      kind: 'table',
      title: 'Sound insulation between the units.',
      intro: 'OIB Guideline 5 asks more between terraced houses than between flats in a block. Values for habitable rooms, without a connection through doors or openings.',
      head: ['Value', 'Terraced houses and adjoining buildings (2.7)', 'Flats in one building (2.3, 2.5)'],
      rows: [
        ['Airborne sound DnT,w, at least', '60 dB', '55 dB'],
        ['Impact sound L\'nT,w, at most', '43 dB', '48 dB'],
      ],
      note: 'Towards ancillary rooms the airborne value may be 5 dB lower and the impact level 5 dB higher. The 60 and 43 dB are the same in the 2019 and 2023 editions.',
      cite: [4, 5],
    },
    {
      kind: 'rows',
      title: 'Terraced, semi-detached and coupled.',
      rows: [
        {
          key: 'Semi-detached house (Doppelhaus)',
          value: 'The OIB definitions do not define the term. With two units it is not a terraced house for fire safety.',
        },
        {
          key: 'Semi-detached house and sound',
          value: 'Buildings with two units already count as terraced houses for sound. The 60 and 43 dB also apply between two buildings built against each other.',
        },
        {
          key: 'Coupled building method (gekuppelte Bauweise)',
          value: 'A zoning term, not a building type. In Vienna it means that buildings on two neighbouring building plots are built together at the shared boundary and are detached otherwise (section 76(3), Vienna Building Code).',
        },
        {
          key: 'Group building method (Gruppenbauweise)',
          value: 'In Vienna the variant with several neighbouring building plots built together at their shared boundaries (section 76(5)). Which method applies is set in the [zoning plan](glossary/bebauungsplan).',
        },
      ],
      cite: [0, 5, 2],
    },
  ],
  product:
    '{name} answers questions on terraced houses with citations from your state\'s building law and the OIB guidelines that open in the original. Whether your design can be approved is for the authority to decide.',
  faq: [
    {
      q: 'From how many units is it a terraced house?',
      a: 'From three. The definition requires more than two self-contained dwellings or business units. For sound insulation, OIB Guideline 5 counts two units already.',
    },
    {
      q: 'What building class is a terraced house?',
      a: 'GK 2 with at most three storeys above ground and a 7 m escape level, GK 4 with at most four storeys and 11 m. The escape level counts per unit.',
    },
    {
      q: 'What sound insulation applies between terraced houses?',
      a: 'The walls must reach a standardised level difference DnT,w of at least 60 dB and the impact sound level L\'nT,w may be at most 43 dB. Towards ancillary rooms the values are relaxed by 5 dB.',
    },
    {
      q: 'What is the difference between a terraced and a semi-detached house?',
      a: 'Under the OIB definition a terraced house has more than two units, a semi-detached one has two. The stricter sound rules for terraced houses still apply to two units.',
    },
    {
      q: 'Does each terraced house need its own plot?',
      a: 'Not under the OIB definition. The row can sit on one plot or on several, which is irrelevant for fire safety. State zoning rules may require something else.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['glossary/gebaeudeklasse', 'glossary/fluchtniveau', 'glossary/brandabschnitt', 'glossary/bebauungsplan'],
  sources: [
    {
      title: 'OIB-Richtlinien: Begriffsbestimmungen',
      passage: 'Reihenhaus, Gebäudeklassen',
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
      passage: '§§ 76 und 87 Abs. 14',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006',
    },
    {
      title: 'OIB-Richtlinie 2',
      passage: 'Tabelle 1b',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 5',
      passage: 'Punkte 2.3 bis 2.7',
      edition: 'Ausgabe April 2019',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 5',
      passage: 'Punkte 2.3 bis 2.7',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
