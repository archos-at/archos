import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Brandabschnitt: Größe und Brandschutz nach OIB',
  description:
    'Brandschutz im Grundriss: was ein Brandabschnitt ist, wie groß er nach OIB-Richtlinie 2 sein darf, wann Trennwände genügen und was für Brandwände gilt.',
  name: 'Brandabschnitt',
  heading: 'Wie groß darf ein Brandabschnitt sein?',
  answer:
    'Ein Brandabschnitt ist der Teil eines Gebäudes, den brandabschnittsbildende Wände oder Decken vom Rest trennen. Nach der OIB-Richtlinie 2 darf er bei Wohnnutzung höchstens 60 m lang sein, bei Büronutzung höchstens 1.600 m² und bei anderen Nutzungen höchstens 1.200 m² Netto-Grundfläche haben, jeweils auch höchstens 60 m lang und vier oberirdische Geschoße hoch. Für manche Gebäude, etwa Schulen und Beherbergungsstätten, gelten eigene Werte.',
  drawing:
    'Schnitt durch ein Wohnhaus: Rot umrandet ist ein Brandabschnitt. Er umfasst die oberirdischen Geschoße beiderseits von Stiege und Aufzug, von der brandabschnittsbildenden Wand zum Nachbarn an der Grundgrenze bis zur Außenwand zum Hof. Stiegenhaus, Aufzugsschacht und Keller liegen außerhalb, die Decken zwischen den Wohnungen innerhalb.',
  blocks: [
    {
      kind: 'passage',
      title: 'Die Definition im Wortlaut.',
      intro: 'Gleich in den Ausgaben April 2019, Mai 2023 und September 2025 der OIB-Begriffsbestimmungen.',
      quote: 'Bereich, der durch brandabschnittsbildende Wände bzw. Decken von Teilen eines Gebäudes getrennt ist.',
      quoteLang: 'de',
      cite: [0],
    },
    {
      kind: 'table',
      title: 'Größen nach OIB-Richtlinie 2, Punkt 3.1.',
      intro: 'Gilt für oberirdische Geschoße, Flächen sind Netto-Grundflächen.',
      head: ['Nutzung', 'Fläche', 'Länge', 'Oberirdische Geschoße'],
      rows: [
        ['Wohnen', 'keine Grenze', '60 m', 'keine Grenze'],
        ['Büro und büroähnlich', '1.600 m²', '60 m', '4'],
        ['andere Nutzung', '1.200 m²', '60 m', '4'],
      ],
      note: 'In unterirdischen Geschoßen höchstens 800 m² (Punkt 3.1.2). Wohnen ist von anderen Nutzungen durch brandabschnittsbildende Bauteile zu trennen, wenn alle Nutzungen zusammen 1.200 m² oder die anderen Nutzungen zusammen 400 m² Netto-Grundfläche überschreiten.',
      cite: [1],
    },
    {
      kind: 'table',
      title: 'Besondere Gebäude haben eigene Werte.',
      head: ['Gebäude', 'Je Brandabschnitt höchstens', 'Fundstelle'],
      rows: [
        ['Schulen und Kindergärten', '1.600 m²', 'Richtlinie 2, 7.2.5'],
        ['Beherbergung und Studentenheime', '1.600 m²', 'Richtlinie 2, 7.3.2 und 7.3.11'],
        ['Altersheime', '1.600 m²', 'Richtlinie 2, 7.5.2'],
        ['Pflegeheime und Bettenbereiche in Krankenhäusern', '1.200 m² und 60 m, geschoßweise', 'Richtlinie 2, Tabelle 5'],
        ['Versammlungsstätten', '1.600 m²', 'Richtlinie 2, 7.8.7'],
        ['Verkaufsflächen über 600 m²', 'bis 3.000 m², je nach Geschoßen und Brandschutzeinrichtungen', 'Richtlinie 2, Tabelle 4'],
        ['Fluchtniveau über 22 m', '1.200 m² in den untersten vier oberirdischen Geschoßen, sonst 800 m². Mit Sprinkleranlage bis 32 m Fluchtniveau oberirdisch 1.200 m²', 'Richtlinie 2.3, 2.4.1'],
      ],
      note: 'Betriebsbauten haben eine eigene Richtlinie (2.1), Garagen und Parkdecks auch (2.2).',
      cite: [1, 2],
    },
    {
      kind: 'rows',
      title: 'Brandabschnittsbildende Wände und Decken ausführen.',
      intro: 'Die Punkte gehören zur OIB-Richtlinie 2.',
      rows: [
        { key: 'Über Dach (3.1.5)', value: 'Mindestens 15 cm über Dach. Bis zur Dacheindeckung genügt, wenn die Brandübertragung auf andere Weise wirksam eingeschränkt wird.' },
        { key: 'Öffnungen (3.1.6)', value: 'Abschlüsse mit derselben Feuerwiderstandsdauer, in der Regel selbstschließend. Bis 10 m² Gesamtfläche aller Öffnungen ist EI2 30-C oder EI 30 zulässig.' },
        { key: 'Übereinander (3.1.7)', value: 'Wo Decken Brandabschnitte übereinander trennen, etwa zwischen einem Geschäft und den Wohnungen darüber, braucht es einen deckenübergreifenden Außenwandstreifen von mindestens 1,20 m in EI 90 oder einen mindestens 80 cm auskragenden Bauteil. Innerhalb der Wohnnutzung trifft der Punkt nach den Erläuterungen nicht zu.' },
        { key: 'Abstand zur Öffnung (3.1.8)', value: 'Mindestens 50 cm von der Mitte der Wand, sofern keine gleichwertige Maßnahme die Übertragung begrenzt. Bilden die Außenwände an der Wand einen Winkel unter 135°, mindestens 3,00 m zwischen den Öffnungen.' },
        { key: 'Dachöffnungen (3.1.9)', value: 'Waagrecht gemessen mindestens 1,00 m von der Mitte der Wand.' },
        { key: 'An der Grundgrenze (4.1)', value: 'Steht ein Bauwerk weniger als 2,00 m von der Nachbargrundgrenze, ist die Seite dorthin als brandabschnittsbildende Wand auszuführen. Ausnahmen regelt Punkt 4.2, etwa gegenüber Verkehrsflächen und öffentlichen Parks.' },
      ],
      cite: [1],
    },
    {
      kind: 'table',
      title: 'Feuerwiderstand nach Gebäudeklasse.',
      intro: 'Tabelle 1b, Punkte 3.1 und 3.2.',
      head: ['Bauteil', 'GK 1', 'GK 2', 'GK 3 und 4', 'GK 5'],
      rows: [
        ['An der Grundgrenze', 'REI 60 / EI 60', 'REI 90 / EI 90', 'REI 90 und A2', 'REI 90 und A2'],
        ['Sonst im Gebäude', 'nicht zutreffend', 'REI 90 / EI 90', 'REI 90 / EI 90', 'REI 90 / EI 90, über sechs Geschoße REI 90 und A2'],
      ],
      note: 'Bei Reihenhäusern der GK 2 genügt zwischen den Einheiten auch an der Grundgrenze REI 60 bzw. EI 60.',
      cite: [1],
    },
    {
      kind: 'text',
      title: 'Brandabschnitt, Trennwand, Rauchabschnitt.',
      paragraphs: [
        'Wohnungen sind keine eigenen Brandabschnitte. Sie werden durch Trennwände und Trenndecken begrenzt, so sagen es die Erläuterungen. Verlangt ist diese Trennung in allen Gebäudeklassen außer GK 1 (Punkt 3.2.1), die Anforderungen stehen in Tabelle 1b.',
        'Den Rauchabschnitt definieren die OIB-Begriffsbestimmungen nicht. Für Gänge gilt eine einfache Regel: Sie sind, offene Laubengänge ausgenommen, mindestens alle 40 m durch Türen in E 30-C zu unterteilen (Punkt 5.3.3). Mit dem Brandabschnitt hat das nichts zu tun.',
        'Eine „Brandwand“ ist nach der Definition eine brandabschnittsbildende Wand mit erhöhten Anforderungen. Laut den Erläuterungen zur OIB-Richtlinie 2.1 verwendet nur diese Richtlinie für Betriebsbauten den Begriff, sonst heißt es „brandabschnittsbildende Wand“.',
      ],
      cite: [1, 3, 0, 4],
    },
  ],
  product:
    '{name} beantwortet Brandschutzfragen zu Ihrem Projekt mit Fundstellen aus den OIB-Richtlinien und dem Landesrecht, die im Original aufgehen. Die Planung ersetzt das nicht, und die Genehmigung bleibt bei der Behörde.',
  faq: [
    {
      q: 'Wie groß darf ein Brandabschnitt sein?',
      a: 'In Wohngebäuden höchstens 60 m Länge. Büros bis 1.600 m², andere Nutzungen bis 1.200 m² Netto-Grundfläche, beide auch mit höchstens 60 m Länge und vier oberirdischen Geschoßen. Unterirdisch höchstens 800 m². Für manche Gebäude, etwa Schulen und Beherbergungsstätten, gelten eigene Werte.',
    },
    {
      q: 'Ist jede Wohnung ein eigener Brandabschnitt?',
      a: 'Nein. Wohnungen werden durch Trennwände und Trenndecken voneinander getrennt. Ein Brandabschnitt kann viele Wohnungen enthalten.',
    },
    {
      q: 'Was ist eine Brandwand?',
      a: 'Eine brandabschnittsbildende Wand mit erhöhten Anforderungen. In der OIB-Richtlinie 2 für Wohn- und Bürogebäude heißt das Bauteil brandabschnittsbildende Wand.',
    },
    {
      q: 'Wann muss Wohnen von Geschäft getrennt werden?',
      a: 'Sobald alle Nutzungen zusammen mehr als 1.200 m² Netto-Grundfläche haben oder die anderen Nutzungen mehr als 400 m². Darunter genügen Trennwände und Trenndecken.',
    },
    {
      q: 'Was ist der Unterschied zwischen Brandabschnitt und Rauchabschnitt?',
      a: 'Der Brandabschnitt ist in den OIB-Begriffsbestimmungen definiert und durch brandabschnittsbildende Bauteile begrenzt. Für den Rauchabschnitt gibt es dort keine Definition.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Fire compartment (Brandabschnitt) in Austria',
  description:
    'Fire safety in plan: what a fire compartment (Brandabschnitt) is, how large it may be under OIB Guideline 2, and when separating walls are enough.',
  name: 'Fire compartment',
  heading: 'How large may a fire compartment be?',
  answer:
    'A fire compartment (Brandabschnitt) is the part of a building that compartment walls or floors separate from the rest. Under Austrian OIB Guideline 2 it may be at most 60 m long for residential use, at most 1,600 m² net floor area for offices and 1,200 m² for other uses, the last two also no longer than 60 m and four storeys above ground. Some buildings, such as schools and accommodation, have values of their own.',
  drawing:
    'Section through a residential building: one fire compartment is outlined in red. It takes in the storeys above ground on both sides of the stair and the lift, from the compartment wall to the neighbour at the plot boundary to the outer wall facing the courtyard. Stairwell, lift shaft and cellar lie outside it, the floors between the flats inside.',
  blocks: [
    {
      kind: 'passage',
      title: 'The definition in its wording.',
      intro: 'Our translation of the German definition. It is the same in the April 2019, May 2023 and September 2025 editions of the OIB definitions.',
      quote: 'An area separated from parts of a building by walls or floors that form fire compartments.',
      quoteLang: 'en',
      cite: [0],
    },
    {
      kind: 'table',
      title: 'Sizes under OIB Guideline 2, point 3.1.',
      intro: 'For storeys above ground. Areas are net floor areas.',
      head: ['Use', 'Area', 'Length', 'Storeys above ground'],
      rows: [
        ['Residential', 'no limit', '60 m', 'no limit'],
        ['Office and similar', '1,600 m²', '60 m', '4'],
        ['Other use', '1,200 m²', '60 m', '4'],
      ],
      note: 'Below ground at most 800 m² (point 3.1.2). Residential use must be separated from other uses by compartment-forming elements once all uses together exceed 1,200 m² or the other uses together exceed 400 m² net floor area.',
      cite: [1],
    },
    {
      kind: 'table',
      title: 'Special buildings have their own values.',
      head: ['Building', 'At most per compartment', 'Where'],
      rows: [
        ['Schools and kindergartens', '1,600 m²', 'Guideline 2, 7.2.5'],
        ['Accommodation and student halls', '1,600 m²', 'Guideline 2, 7.3.2 and 7.3.11'],
        ['Homes for the elderly', '1,600 m²', 'Guideline 2, 7.5.2'],
        ['Nursing homes and hospital ward areas', '1,200 m² and 60 m, storey by storey', 'Guideline 2, Table 5'],
        ['Places of assembly', '1,600 m²', 'Guideline 2, 7.8.7'],
        ['Sales areas over 600 m²', 'up to 3,000 m², depending on storeys and fire protection equipment', 'Guideline 2, Table 4'],
        ['Escape level over 22 m', '1,200 m² in the lowest four storeys above ground, otherwise 800 m². With sprinklers, 1,200 m² above ground up to an escape level of 32 m', 'Guideline 2.3, 2.4.1'],
      ],
      note: 'Industrial buildings have a guideline of their own (2.1), as do garages and parking decks (2.2).',
      cite: [1, 2],
    },
    {
      kind: 'rows',
      title: 'Building compartment walls and floors.',
      intro: 'The points belong to OIB Guideline 2.',
      rows: [
        { key: 'Above the roof (3.1.5)', value: 'At least 15 cm above the roof. Up to the roof covering is enough if fire spread is effectively limited in another way.' },
        { key: 'Openings (3.1.6)', value: 'Closures with the same fire resistance period, normally self-closing. Up to 10 m² of total opening area EI2 30-C or EI 30 is allowed.' },
        { key: 'Stacked compartments (3.1.7)', value: 'Where floors separate compartments one above the other, for instance between a shop and the flats above, an external wall strip of at least 1.20 m spanning the floor in EI 90, or a projecting element of at least 80 cm. Within residential use the point does not apply, according to the explanatory notes.' },
        { key: 'Distance to openings (3.1.8)', value: 'At least 50 cm from the middle of the wall unless an equivalent measure limits fire spread. Where the outer walls meet at less than 135°, at least 3.00 m between openings.' },
        { key: 'Roof openings (3.1.9)', value: 'At least 1.00 m from the middle of the wall, measured horizontally.' },
        { key: 'At the plot boundary (4.1)', value: 'A structure closer than 2.00 m to the neighbouring boundary needs a compartment wall on that side. Point 4.2 gives exceptions, for example towards roads and public parks.' },
      ],
      cite: [1],
    },
    {
      kind: 'table',
      title: 'Fire resistance by building class.',
      intro: 'Table 1b, points 3.1 and 3.2.',
      head: ['Element', 'GK 1', 'GK 2', 'GK 3 and 4', 'GK 5'],
      rows: [
        ['At the plot boundary', 'REI 60 / EI 60', 'REI 90 / EI 90', 'REI 90 and A2', 'REI 90 and A2'],
        ['Elsewhere in the building', 'not applicable', 'REI 90 / EI 90', 'REI 90 / EI 90', 'REI 90 / EI 90, above six storeys REI 90 and A2'],
      ],
      note: 'In terraced houses of GK 2, REI 60 or EI 60 is enough between units, even at a plot boundary.',
      cite: [1],
    },
    {
      kind: 'text',
      title: 'Compartment, separating wall, smoke section.',
      paragraphs: [
        'Flats are not fire compartments of their own. Separating walls and floors bound them, as the explanatory notes say. The separation is required in every building class except GK 1 (point 3.2.1), and Table 1b sets the requirements.',
        'The OIB definitions do not define a smoke section. Corridors follow a simple rule. Except for open access galleries, they must be subdivided at least every 40 m by doors rated E 30-C (point 5.3.3). That has nothing to do with the fire compartment.',
        'A fire wall (Brandwand) is by definition a compartment-forming wall with increased requirements. According to the explanatory notes to OIB Guideline 2.1, only that guideline for industrial buildings uses the term. Elsewhere the guidelines say compartment-forming wall.',
      ],
      cite: [1, 3, 0, 4],
    },
  ],
  product:
    '{name} answers fire safety questions on your project with citations from the OIB guidelines and state law that open in the original. It does not replace your design work, and approval stays with the authority.',
  faq: [
    {
      q: 'How large may a fire compartment be?',
      a: 'In residential buildings at most 60 m long. Offices up to 1,600 m², other uses up to 1,200 m² net floor area, both also no longer than 60 m and no more than four storeys above ground. Below ground at most 800 m². Some buildings, such as schools and accommodation, have values of their own.',
    },
    {
      q: 'Is every flat a fire compartment of its own?',
      a: 'No. Separating walls and floors divide flats from one another. One fire compartment can contain many flats.',
    },
    {
      q: 'What is a fire wall (Brandwand)?',
      a: 'A compartment-forming wall with increased requirements. OIB Guideline 2 calls the element in residential and office buildings a compartment-forming wall.',
    },
    {
      q: 'When must flats be separated from shops?',
      a: 'Once all uses together exceed 1,200 m² net floor area or the other uses exceed 400 m². Below that, separating walls and floors are enough.',
    },
    {
      q: 'What is the difference between a fire compartment and a smoke section?',
      a: 'The fire compartment is defined in the OIB definitions and bounded by compartment-forming elements. They give no definition of a smoke section.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['glossary/fluchtweg', 'glossary/gebaeudeklasse', 'glossary/reihenhaus', 'glossary/fluchtniveau', 'glossary/oberirdisches-geschoss'],
  sources: [
    {
      title: 'OIB-Richtlinien: Begriffsbestimmungen',
      passage: 'Brandabschnitt, Brandwand, Trennwand, Trenndecke',
      edition: 'Ausgaben April 2019, Mai 2023 und September 2025',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 2',
      passage: 'Punkte 3.1, 3.2, 4, 5.3.3, 7 und Tabellen 1b, 4 und 5',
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
      title: 'OIB-Richtlinie 2, Erläuternde Bemerkungen',
      passage: 'Zu den Punkten 3.1.7 und 3.1.8',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 2.1, Erläuternde Bemerkungen',
      passage: 'Zu Punkt 1',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
