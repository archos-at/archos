import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Fluchtniveau berechnen: Definition und Grenzen',
  description:
    'Fluchtniveau nach OIB: So messen Sie vom Gelände zum Fußboden des höchsten Geschoßes. Mit den Grenzen 7, 11 und 22 m und den häufigsten Fehlern.',
  name: 'Fluchtniveau',
  heading: 'Fluchtniveau berechnen.',
  answer:
    'Das Fluchtniveau ist die Höhendifferenz zwischen der Fußbodenoberkante des höchstgelegenen oberirdischen Geschoßes und dem an das Gebäude angrenzenden Gelände nach Fertigstellung, im Mittel genommen. Die OIB-Richtlinien nutzen es mit Grenzen bei 7, 11 und 22 m, um Gebäudeklasse und Brandschutzanforderungen festzulegen. Es ist nicht die Gebäudehöhe.',
  drawing:
    'Schnitt durch ein Wohnhaus: rot die Höhe vom fertigen Gelände am Gebäude bis zum Fußboden des höchsten oberirdischen Geschoßes.',
  blocks: [
    {
      kind: 'passage',
      title: 'Die Definition im Wortlaut.',
      intro: 'Gleich in den Ausgaben April 2019, Mai 2023 und September 2025 der OIB-Begriffsbestimmungen.',
      quote:
        'Höhendifferenz zwischen der Fußbodenoberkante des höchstgelegenen oberirdischen Geschoßes und der an das Gebäude angrenzenden Geländeoberfläche nach Fertigstellung im Mittel.',
      quoteLang: 'de',
      cite: [0],
    },
    {
      kind: 'steps',
      title: 'So berechnen Sie das Fluchtniveau.',
      steps: [
        {
          title: 'Das höchste oberirdische Geschoß finden.',
          text: 'Maßgebend ist das höchste [oberirdische Geschoß](glossary/oberirdisches-geschoss). Ein ausgebautes Dachgeschoß zählt, ein nicht ausgebauter Dachraum oder ein Triebwerksraum nicht.',
        },
        {
          title: 'Dessen Fußbodenoberkante nehmen.',
          text: 'Gemessen wird bis zum fertigen Fußboden. Decke, Traufe und First spielen keine Rolle.',
        },
        {
          title: 'Das Gelände nach Fertigstellung ansetzen.',
          text: 'Es gilt die Geländeoberfläche, die am fertigen Gebäude anschließt, nicht der Bestand vor dem Aushub.',
        },
        {
          title: 'Das Gelände mitteln.',
          text: 'Die Definition verlangt den Wert „im Mittel“. Ein Verfahren dafür schreibt sie nicht vor, auch die Erläuterungen zur OIB-Richtlinie 2 nennen keines. Halten Sie Ihre Rechnung auf dem Plan fest und klären Sie einen knappen Fall mit der Baubehörde.',
        },
        {
          title: 'Die Differenz bilden.',
          text: 'Fußbodenoberkante des höchsten Geschoßes minus mittlere Geländehöhe ergibt das Fluchtniveau.',
        },
      ],
      cite: [0, 1],
    },
    {
      kind: 'table',
      title: 'Die Grenzen 7, 11 und 22 Meter.',
      head: ['Fluchtniveau', 'Gebäudeklasse', 'Bedingung oder Folge'],
      rows: [
        ['höchstens 7 m', 'GK 1, 2 oder 3', 'nur mit höchstens drei oberirdischen Geschoßen'],
        ['höchstens 11 m', 'GK 4', 'höchstens vier oberirdische Geschoße, dazu die Bedingungen für die Einheiten'],
        ['höchstens 22 m', 'GK 5', 'alles, was nicht in GK 1 bis 4 fällt'],
        ['mehr als 22 m', 'Richtlinie 2.3 für den Brandschutz', 'in den untersten vier oberirdischen Geschoßen Brandabschnitte bis 1.200 m², sonst bis 800 m². Mit Sprinkleranlage sind bis 32 m Fluchtniveau oberirdisch überall 1.200 m² zulässig (Punkt 2.4.1)'],
      ],
      note: 'Die Klasse hängt nicht allein am Fluchtniveau. Geschoßzahl, Flächen und Einheiten zählen mit, siehe Gebäudeklasse.',
      cite: [0, 2],
    },
    {
      kind: 'rows',
      title: 'Häufige Fehler.',
      rows: [
        {
          key: 'Gebäudehöhe statt Fluchtniveau',
          value: 'Die Wiener Gebäudehöhe beginnt bei Häusern an der Baulinie bei der festgesetzten Höhenlage der Verkehrsfläche und endet an der obersten Schnittlinie der zulässigen Außenwandfläche mit dem Dach (§ 81 Abs. 1 Bauordnung für Wien, bis 15 m Gebäudetiefe). Das Fluchtniveau endet an einem Fußboden.',
        },
        {
          key: 'Altes Gelände verwendet',
          value: 'Aufschüttung oder Abgrabung verschieben den Wert. Entscheidend ist der Zustand nach Fertigstellung.',
        },
        {
          key: 'Dachausbau übersehen',
          value: 'Wird der Dachboden zur Wohnung, ist er das neue höchste Geschoß. Das Fluchtniveau steigt um die Höhe dieses Geschoßes, und die [Gebäudeklasse](glossary/gebaeudeklasse) kann sich ändern.',
        },
        {
          key: 'Maisonette falsch gemessen',
          value: 'Eine Galerie innerhalb eines Raumes zählt nicht. Laut Erläuterungen gilt das, wenn der offene Luftraum im Grundriss mindestens so groß ist wie die Galerie und keine weiteren Räume anschließen. Man misst dann zur unteren Ebene. Hat die obere Ebene weitere Räume, ist sie ein Geschoß und zählt.',
        },
        {
          key: 'Reihenhaus als ein Gebäude gemessen',
          value: 'Für die Einstufung in eine Gebäudeklasse wird beim [Reihenhaus](glossary/reihenhaus) das Fluchtniveau jeder Einheit gesondert betrachtet.',
        },
      ],
      cite: [0, 1, 3],
    },
    {
      kind: 'text',
      title: 'Warum gerade der Fußboden.',
      paragraphs: [
        'Die Erläuterungen begründen das Maß so: Sicherheitstechnisch zählt vor allem die Höhe, in der sich Personen bestimmungsgemäß in Räumen aufhalten können. Das Fluchtniveau dient in der Einstufung hauptsächlich der Rettung von Personen und der Brandbekämpfung. Ein hohes Dach ändert daran nichts, ein zusätzlicher Wohnraum darunter schon.',
      ],
      cite: [1],
    },
  ],
  product:
    '{name} nimmt Gebäudeklasse und Nutzungen aus dem Projekt und beantwortet Fragen zu Fluchtniveau und Brandschutz mit Fundstellen, die im Original aufgehen. Messen oder genehmigen kann es nicht.',
  faq: [
    {
      q: 'Wie berechnet man das Fluchtniveau?',
      a: 'Sie ziehen die mittlere Höhe des fertigen Geländes am Gebäude von der Fußbodenoberkante des höchsten oberirdischen Geschoßes ab. Geschoße ohne Wohnungen oder Betriebseinheiten, etwa ein nicht ausgebauter Dachraum, zählen nicht.',
    },
    {
      q: 'Ist das Fluchtniveau dasselbe wie die Gebäudehöhe?',
      a: 'Nein. Das Fluchtniveau endet am Fußboden des höchsten oberirdischen Geschoßes. Die Gebäudehöhe, in Wien etwa nach § 81 der Bauordnung, ist ein Maß aus Bauordnung und Bebauungsplan und wird anders gemessen.',
    },
    {
      q: 'Welche Grenzen gelten beim Fluchtniveau?',
      a: 'Bis 7 m kommen die Gebäudeklassen 1 bis 3 in Frage, bis 11 m die Gebäudeklasse 4 und bis 22 m die Gebäudeklasse 5, jeweils mit weiteren Bedingungen. Über 22 m gilt für den Brandschutz zusätzlich die OIB-Richtlinie 2.3.',
    },
    {
      q: 'Was bedeutet „im Mittel“?',
      a: 'Bei einem Gelände, das rund um das Haus verschieden hoch liegt, zählt ein Durchschnittswert. Die OIB-Begriffsbestimmungen legen nicht fest, wie man ihn bildet. Bei knappen Werten klären Sie das Verfahren mit der Baubehörde.',
    },
    {
      q: 'Zählt der Dachboden beim Fluchtniveau?',
      a: 'Ein nicht ausgebauter Dachraum zählt nicht. Ein ausgebautes Dachgeschoß mit Wohnung oder Teilen davon ist ein oberirdisches Geschoß, und das Fluchtniveau reicht bis zu seinem Fußboden.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Escape level (Fluchtniveau) in Austria',
  description:
    'Escape level (Fluchtniveau) under the OIB definitions: how to measure it from the ground to the highest floor, the 7, 11 and 22 m limits and common errors.',
  name: 'Escape level',
  heading: 'How to calculate the escape level.',
  answer:
    'The escape level (Fluchtniveau) is the difference in height between the finished floor of the highest storey above ground and the ground adjoining the building after completion, taken as an average. The Austrian OIB guidelines use it with limits at 7, 11 and 22 m to set the building class and fire safety requirements. It is not the building height.',
  drawing:
    'Section through a residential building, in red the height from the finished ground at the building to the floor of the highest storey above ground.',
  blocks: [
    {
      kind: 'passage',
      title: 'The definition in its wording.',
      intro: 'Our translation of the German definition. It is the same in the April 2019, May 2023 and September 2025 editions of the OIB definitions.',
      quote:
        'Difference in height between the top of the floor of the highest storey above ground and the ground surface adjoining the building after completion, taken as an average.',
      quoteLang: 'en',
      cite: [0],
    },
    {
      kind: 'steps',
      title: 'Calculating the escape level.',
      steps: [
        {
          title: 'Find the highest storey above ground.',
          text: 'What matters is the highest [storey above ground](glossary/oberirdisches-geschoss). A fitted-out attic counts, an unconverted roof space or a plant room does not.',
        },
        {
          title: 'Take the top of its floor.',
          text: 'Measure to the finished floor. Ceiling, eaves and ridge play no part.',
        },
        {
          title: 'Use the ground after completion.',
          text: 'The ground surface that adjoins the finished building counts, not the existing ground before excavation.',
        },
        {
          title: 'Average the ground.',
          text: 'The definition asks for the value "on average". It prescribes no method, and the explanatory notes to OIB Guideline 2 give none either. Record your calculation on the drawing and settle a close case with the building authority.',
        },
        {
          title: 'Subtract.',
          text: 'Floor level of the highest storey minus mean ground level gives the escape level.',
        },
      ],
      cite: [0, 1],
    },
    {
      kind: 'table',
      title: 'The limits of 7, 11 and 22 metres.',
      head: ['Escape level', 'Building class', 'Condition or consequence'],
      rows: [
        ['up to 7 m', 'GK 1, 2 or 3', 'only with at most three storeys above ground'],
        ['up to 11 m', 'GK 4', 'at most four storeys above ground, plus the conditions on units'],
        ['up to 22 m', 'GK 5', 'everything that does not fall in GK 1 to 4'],
        ['above 22 m', 'Guideline 2.3 for fire safety', 'fire compartments up to 1,200 m² in the lowest four storeys above ground, otherwise up to 800 m². With sprinklers, 1,200 m² applies in all storeys above ground up to an escape level of 32 m (point 2.4.1)'],
      ],
      note: 'The class does not depend on the escape level alone. Storeys, areas and units count too, see building class.',
      cite: [0, 2],
    },
    {
      kind: 'rows',
      title: 'Common mistakes.',
      rows: [
        {
          key: 'Building height instead of escape level',
          value: 'The Vienna building height, for houses on the building line, starts at the fixed level of the street and ends at the highest line where the permitted outer wall meets the roof (section 81(1), Vienna Building Code, up to 15 m building depth). The escape level ends at a floor.',
        },
        {
          key: 'Old ground used',
          value: 'Filling or excavation moves the figure. What counts is the state after completion.',
        },
        {
          key: 'Attic conversion missed',
          value: 'Once the roof space becomes a flat, it is the new highest storey. The escape level rises by the height of that storey and the [building class](glossary/gebaeudeklasse) can change.',
        },
        {
          key: 'Maisonette measured wrongly',
          value: 'A gallery inside a room does not count. According to the explanatory notes this holds if the open air space seen in plan is at least as large as the gallery and no further rooms open off it. You then measure to the lower level. If the upper level has further rooms, it is a storey and counts.',
        },
        {
          key: 'Terrace measured as one building',
          value: 'For classification, the escape level of a [terraced house](glossary/reihenhaus) is looked at for each unit separately.',
        },
      ],
      cite: [0, 1, 3],
    },
    {
      kind: 'text',
      title: 'Why the floor, of all things.',
      paragraphs: [
        'The explanatory notes give the reason. For safety, what matters above all is the height at which people can be in rooms as intended. In the classification the escape level mainly serves rescue of people and firefighting. A tall roof changes nothing, an extra room beneath it does.',
      ],
      cite: [1],
    },
  ],
  product:
    '{name} takes the building class and uses from the project and answers questions on escape level and fire safety with citations that open in the original. It does not measure or approve.',
  faq: [
    {
      q: 'How is the escape level calculated?',
      a: 'Subtract the average level of the finished ground at the building from the floor level of the highest storey above ground. Storeys without dwellings or business units, such as an unconverted roof space, do not count.',
    },
    {
      q: 'Is the escape level the same as the building height?',
      a: 'No. The escape level ends at the floor of the highest storey above ground. The building height, in Vienna under section 81 of the Building Code, comes from the building code and the zoning plan and is measured differently.',
    },
    {
      q: 'Which limits apply to the escape level?',
      a: 'Up to 7 m, building classes 1 to 3 are possible, up to 11 m class 4 and up to 22 m class 5, each with further conditions. Above 22 m, OIB Guideline 2.3 applies to fire safety as well.',
    },
    {
      q: 'What does "on average" mean?',
      a: 'Where the ground around the house sits at different heights, an average counts. The OIB definitions do not say how to form it. If the figure is close to a limit, settle the method with the building authority.',
    },
    {
      q: 'Does the attic count for the escape level?',
      a: 'An unconverted roof space does not. A fitted-out attic with a flat or part of one is a storey above ground, and the escape level runs up to its floor.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['glossary/gebaeudeklasse', 'glossary/oberirdisches-geschoss', 'glossary/reihenhaus', 'glossary/fluchtweg'],
  sources: [
    {
      title: 'OIB-Richtlinien: Begriffsbestimmungen',
      passage: 'Fluchtniveau, Geschoß, Gebäudeklassen, Reihenhaus',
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
      title: 'OIB-Richtlinie 2.3',
      passage: 'Punkt 2.4.1',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'Bauordnung für Wien',
      passage: '§ 81 Abs. 1',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
