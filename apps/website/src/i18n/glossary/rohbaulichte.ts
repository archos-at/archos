import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const architekturlichte =
  'Fertigmaß der Öffnung für Belichtungselemente in Wänden oder Dächern, gemessen in der Fassadenebene bzw. in der Ebene der Dachhaut.';

const nutzbareBreite =
  'Die nutzbare Breite der Durchgangslichte stellt die geringste lichte Breite der Öffnung des Türstockes bzw. der Zarge dar. Wenn Türblätter bei 90° geöffnetem Zustand um nicht mehr als je 5 cm in die Durchgangslichte hineinragen, bleiben diese bei der Ermittlung der nutzbaren Breite unberücksichtigt. Türdrücker, Notausgangsverschlüsse und Paniktürverschlüsse bleiben bei der Ermittlung der nutzbaren Breite ebenfalls unberücksichtigt.';

const de: KnowledgeCopy = {
  title: 'Rohbaulichte (RBL): Abkürzung und Maße',
  description:
    'RBL heißt Rohbaulichte, das lichte Maß der Öffnung vor dem Einbau. Unterschied zu Architekturlichte, Stocklichte und Durchgangslichte mit Beispiel.',
  name: 'Rohbaulichte',
  heading: 'Was heißt Rohbaulichte, abgekürzt RBL?',
  answer:
    'Rohbaulichte, abgekürzt RBL, ist das lichte Maß der Öffnung in der Rohbauwand, bevor Fenster oder Tür eingebaut sind. Die OIB-Richtlinien rechnen nicht damit: Für die Belichtung zählt die Architekturlichte (AL), für Türen die nutzbare Durchgangslichte (DL).',
  drawing:
    'Schnitt durch ein Fenster in der Wand: Rot markiert ist die Rohbaulichte vor dem Einbau des Stocks, daneben die kleinere lichte Öffnung des Stocks.',
  blocks: [
    {
      kind: 'table',
      title: 'Die Abkürzungen auf dem Plan.',
      intro:
        'Die Abkürzungen kommen aus der Planungspraxis. Diese Liste folgt einem Vorlesungsskriptum zur Plandarstellung nach ÖNORM A 6240-2. Die Norm selbst ist kostenpflichtig, und auf Ihrem Plan gilt dessen Legende.',
      head: ['Abkürzung', 'Bedeutung'],
      rows: [
        ['RBL', 'Rohbaulichte'],
        ['BR', 'Baurichtmaß'],
        ['STAM', 'Stockaußenmaß'],
        ['STL', 'Stocklichte'],
        ['AL', 'Architekturlichte'],
        ['DL', 'Durchgangslichte, nutzbare'],
        ['STUK', 'Sturzunterkante, ein Rohbaumaß'],
        ['RPH', 'Rohbauparapethöhe'],
        ['FPH', 'fertige Parapethöhe'],
        ['RH', 'lichte Raumhöhe'],
        ['GH', 'Geschoßhöhe'],
      ],
      cite: [0],
    },
    {
      kind: 'text',
      title: 'Rohbaulichte, Baurichtmaß und Stockaußenmaß.',
      paragraphs: [
        'Ein Fensterstock braucht rundum Luft zum Einbauen, die Einbaufuge. Deshalb ist er kleiner als die Öffnung. Die Leistungsbeschreibung Hochbau des Bundes schreibt für Alufenster: "Die Maße sind als Baurichtmaß (Rohbaulichte) angegeben (Stockaußenmaß = Baurichtmaß - 2 x Einbaufuge)." Wer im Leistungsverzeichnis nur ein Maß nennt, muss dazusagen, welches.',
        'Die Stocklichte ist die freie Öffnung innerhalb des Stocks und damit noch kleiner. Die Glasfläche ist ein weiteres, eigenes Maß.',
      ],
      cite: [1],
    },
    {
      kind: 'steps',
      title: 'Ein Fenster, vier Maße.',
      intro:
        'Ein Zahlenbeispiel zur Veranschaulichung, mit den Maßen der Zeichnung. Ihre Maße hängen von Fenstersystem und Anschlussdetail ab.',
      steps: [
        { title: 'Rohbaulichte.', text: 'Die Öffnung in der Rohbauwand misst 136 × 146 cm, also 1,99 m².' },
        {
          title: 'Stockaußenmaß.',
          text: 'Bei 2 cm Einbaufuge je Seite ist das Fenster außen 132 × 142 cm groß.',
        },
        {
          title: 'Stocklichte.',
          text: 'Bei 7 cm Stockbreite je Seite bleiben 118 × 128 cm freie Öffnung.',
        },
        {
          title: 'Architekturlichte.',
          text: 'Mit 1,5 cm Putz je Seite misst die fertige Öffnung in der Fassadenebene 133 × 143 cm, also 1,90 m². Mit diesem Wert wird die Belichtung nachgewiesen.',
        },
      ],
      cite: [1],
    },
    {
      kind: 'passage',
      title: 'Womit die Richtlinie die Belichtung rechnet.',
      intro:
        'Die Lichteintrittsfläche muss mindestens 12 % der Bodenfläche betragen, gemessen als Architekturlichte (OIB-Richtlinie 3, Punkt 9.1.1). Die Definition lautet:',
      quote: architekturlichte,
      quoteLang: 'de',
      cite: [2],
    },
    {
      kind: 'text',
      title: 'Was der Unterschied in Quadratmetern ausmacht.',
      paragraphs: [
        'Im Beispiel reicht die Architekturlichte von 1,90 m² für einen Raum bis rund 15,8 m². Wer mit der Rohbaulichte von 1,99 m² rechnet, glaubt rund 16,5 m² belichtet zu haben. Siehe [Belichtungsfläche](glossary/belichtungsflaeche).',
      ],
      cite: [2, 5],
    },
    {
      kind: 'passage',
      title: 'Türen: nutzbare Durchgangslichte.',
      intro:
        'Für Türen zählt, was nach dem Einbau tatsächlich frei bleibt. OIB-Richtlinien, Begriffsbestimmungen, Ausgabe Mai 2023:',
      quote: nutzbareBreite,
      quoteLang: 'de',
      cite: [2],
    },
    {
      kind: 'table',
      title: 'Mindestmaße für Türen.',
      intro: 'OIB-Richtlinie 4, Punkte 2.7 und 2.8. Nachgewiesen wird die nutzbare Durchgangslichte, nicht die Rohbaulichte und nicht das Türblattmaß.',
      head: ['Tür', 'Mindestens', 'Punkt'],
      rows: [
        ['jede Tür, nutzbare Breite', '80 cm', '2.7.1'],
        ['jede Tür, nutzbare Höhe', '2,00 m', '2.7.2'],
        ['Tür im Fluchtweg bis 40 Personen', '80 cm', '2.8.1'],
        ['Tür im Fluchtweg bis 80 Personen', '90 cm', '2.8.1'],
        ['Tür im Fluchtweg bis 120 Personen', '1,00 m', '2.8.1'],
      ],
      note: 'Vorarlberg lässt in nicht barrierefreien Wohnungen bei Türen zu Abstellräumen bis 3 m² eine nutzbare Breite von 60 cm zu (§ 35 Abs. 3 Bautechnikverordnung).',
      cite: [3, 4],
    },
  ],
  product:
    'Ob ein Fenster oder eine Tür die Vorgaben erfüllt, hängt von Maßen ab, die in Ihren Plänen stehen. In {name} fragen Sie zum Projekt nach der Anforderung, mit Punkt und Fundstelle. Das Aufmaß ersetzt das nicht.',
  faq: [
    {
      q: 'Was ist die Abkürzung für Rohbaulichte?',
      a: 'RBL. Auf Plänen und in Skripten steht daneben AL für Architekturlichte, STL für Stocklichte und STAM für Stockaußenmaß.',
    },
    {
      q: 'Was ist der Unterschied zwischen Rohbaulichte und Architekturlichte?',
      a: 'Die Rohbaulichte misst die Öffnung in der Rohbauwand. Die Architekturlichte ist das Fertigmaß der Öffnung in der Fassadenebene, und damit rechnet die OIB-Richtlinie 3 bei der Belichtung.',
    },
    {
      q: 'Was bedeutet STUK?',
      a: 'Sturzunterkante, ein Rohbaumaß. Die Sturzhöhe STH wird von der STUK bis zur Deckenunterkante gemessen.',
    },
    {
      q: 'Was bedeutet FPH?',
      a: 'Fertige Parapethöhe, gemessen ab Oberkante des fertigen Fußbodens. RPH ist die Rohbauparapethöhe.',
    },
    {
      q: 'Kommt die Rohbaulichte in den OIB-Richtlinien vor?',
      a: 'Nein. Die Richtlinien arbeiten mit Fertigmaßen nach Vollendung der Bauführung, bei Fenstern mit der Architekturlichte, bei Türen mit der nutzbaren Durchgangslichte.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Raw opening (Rohbaulichte, RBL)',
  description:
    'RBL stands for Rohbaulichte, the clear size of the opening before anything is fitted. How it differs from finished and clear door openings, with an example.',
  name: 'Raw opening',
  heading: 'What is the raw opening (Rohbaulichte, RBL)?',
  answer:
    'Rohbaulichte, abbreviated RBL, is the clear dimension of the opening in the shell wall before a window or door is fitted. The OIB guidelines do not calculate with it: daylight uses the finished opening (Architekturlichte, AL), doors the usable clear passage (Durchgangslichte, DL).',
  drawing:
    'Section through a window in a wall: the raw opening before the frame is fitted is marked red, next to it the smaller clear opening of the frame.',
  blocks: [
    {
      kind: 'table',
      title: 'The abbreviations on the drawing.',
      intro:
        'These abbreviations come from design practice. The list follows lecture notes on drawing standard ÖNORM A 6240-2. The standard itself has to be bought, and on your drawing its legend decides.',
      head: ['Abbreviation', 'Meaning'],
      rows: [
        ['RBL', 'raw opening (Rohbaulichte)'],
        ['BR', 'nominal building dimension (Baurichtmaß)'],
        ['STAM', 'outer frame size (Stockaußenmaß)'],
        ['STL', 'clear frame opening (Stocklichte)'],
        ['AL', 'finished opening (Architekturlichte)'],
        ['DL', 'usable clear passage (Durchgangslichte)'],
        ['STUK', 'underside of lintel (Sturzunterkante), a shell dimension'],
        ['RPH', 'shell sill height (Rohbauparapethöhe)'],
        ['FPH', 'finished sill height (fertige Parapethöhe)'],
        ['RH', 'clear room height (lichte Raumhöhe)'],
        ['GH', 'storey height (Geschoßhöhe)'],
      ],
      cite: [0],
    },
    {
      kind: 'text',
      title: 'Raw opening, nominal size and outer frame size.',
      paragraphs: [
        'A window frame needs space all round to be fitted, the installation gap. It is therefore smaller than the opening. The federal standard specification (Leistungsbeschreibung Hochbau) says of aluminium windows, in our translation: sizes are given as nominal building dimension (raw opening), outer frame size equals nominal dimension minus 2 times the installation gap. If a bill of quantities gives one size only, it must say which.',
        'The clear frame opening (Stocklichte) is the free opening inside the frame and so smaller again. The glass area is a further, separate dimension.',
      ],
      cite: [1],
    },
    {
      kind: 'steps',
      title: 'One window, four sizes.',
      intro: 'A numerical example for illustration, with the sizes of the drawing. Yours depend on your window system and connection detail.',
      steps: [
        { title: 'Raw opening.', text: 'The opening in the shell wall measures 136 × 146 cm, 1.99 m².' },
        { title: 'Outer frame size.', text: 'With a 2 cm gap on each side the window is 132 × 142 cm outside.' },
        { title: 'Clear frame opening.', text: 'With a 7 cm frame on each side, 118 × 128 cm of opening remain.' },
        {
          title: 'Finished opening.',
          text: 'With 1.5 cm of plaster on each side the finished opening in the facade plane is 133 × 143 cm, 1.90 m². The daylight proof uses this figure.',
        },
      ],
      cite: [1],
    },
    {
      kind: 'passage',
      title: 'What the guideline uses for daylight.',
      intro:
        'The light opening must be at least 12 % of the floor area, measured as finished opening (OIB guideline 3, point 9.1.1). The definition, in our translation:',
      quote:
        'Finished dimension of the opening for daylight elements in walls or roofs, measured in the facade plane or in the plane of the roof covering.',
      quoteLang: 'en',
      cite: [2],
    },
    {
      kind: 'text',
      title: 'What the difference means in square metres.',
      paragraphs: [
        'In the example the finished opening of 1.90 m² serves a room of up to about 15.8 m². Calculating with the raw opening of 1.99 m² you would think you had lit about 16.5 m². See [daylight opening](glossary/belichtungsflaeche).',
      ],
      cite: [2, 5],
    },
    {
      kind: 'passage',
      title: 'Doors: usable clear passage.',
      intro:
        'For doors what counts is what is actually free after fitting. OIB definitions, May 2023 edition, our translation:',
      quote:
        'The usable clear passage width is the smallest clear width of the opening of the door frame or lining. Door leaves protruding into the clear passage by no more than 5 cm each when opened to 90° are disregarded. Door handles, emergency exit devices and panic exit devices are also disregarded.',
      quoteLang: 'en',
      cite: [2],
    },
    {
      kind: 'table',
      title: 'Minimum sizes for doors.',
      intro: 'OIB guideline 4, points 2.7 and 2.8. The usable clear passage is what you prove, not the raw opening and not the door leaf size.',
      head: ['Door', 'At least', 'Point'],
      rows: [
        ['any door, usable width', '80 cm', '2.7.1'],
        ['any door, usable height', '2.00 m', '2.7.2'],
        ['escape door for up to 40 persons', '80 cm', '2.8.1'],
        ['escape door for up to 80 persons', '90 cm', '2.8.1'],
        ['escape door for up to 120 persons', '1.00 m', '2.8.1'],
      ],
      note: 'Vorarlberg allows a usable width of 60 cm for doors to store rooms of up to 3 m² in dwellings that need not be barrier-free (§ 35(3) of the building technology ordinance).',
      cite: [3, 4],
    },
  ],
  product:
    'Whether a window or door meets the requirements depends on dimensions on your drawings. In {name} you ask about the requirement for your project, with point and source. It does not replace measuring.',
  faq: [
    {
      q: 'What is the abbreviation for Rohbaulichte?',
      a: 'RBL. Drawings and lecture notes also use AL for the finished opening, STL for the clear frame opening and STAM for the outer frame size.',
    },
    {
      q: 'What is the difference between RBL and AL?',
      a: 'The raw opening measures the hole in the shell wall. The finished opening (Architekturlichte) is the size in the facade plane after completion, and OIB guideline 3 uses it for daylight.',
    },
    {
      q: 'What does STUK mean?',
      a: 'Sturzunterkante, the underside of the lintel, a shell dimension. The lintel height STH is measured from STUK to the underside of the floor slab.',
    },
    {
      q: 'What does FPH mean?',
      a: 'Finished sill height (fertige Parapethöhe), measured from the top of the finished floor. RPH is the shell sill height.',
    },
    {
      q: 'Do the OIB guidelines use the term Rohbaulichte?',
      a: 'No. They work with finished dimensions after completion: the finished opening for windows, the usable clear passage for doors.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: [
    'glossary/belichtungsflaeche',
    'glossary/raumhoehe',
    'glossary/aufenthaltsraum',
    'glossary/barrierefreiheit',
    'glossary/fluchtweg',
  ],
  sources: [
    {
      title: 'Plandarstellung gemäß ÖNORM A 6240-2, Vorlesungsskriptum',
      passage: 'Abkürzungen',
      edition: 'Version 9, 2009/10',
      url: 'https://www.bauberufe.eu/images/doks/Plandarstellung_Oenorm_A_6240.pdf',
    },
    {
      title: 'Leistungsbeschreibung Hochbau, LG 72 Fenster aus Aluminium (BMWET)',
      edition: 'Ausdruck vom 24.11.2025',
      url: 'https://www.bmwet.gv.at/dam/jcr:19572594-59ca-4b9d-9a36-887d8bf94b83/HB-023-LG72%20-%20Fenster%20aus%20Aluminium.pdf',
    },
    {
      title: 'OIB-Richtlinien, Begriffsbestimmungen',
      passage: 'Architekturlichte und Durchgangslichte',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 4',
      passage: 'Punkte 2.7 und 2.8',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'Vorarlberger Bautechnikverordnung',
      passage: '§ 35 Abs. 3',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrVbg&Gesetzesnummer=20000735',
    },
    {
      title: 'OIB-Richtlinie 3',
      passage: 'Punkt 9.1.1',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
