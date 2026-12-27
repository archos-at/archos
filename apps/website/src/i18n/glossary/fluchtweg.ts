import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Fluchtweg: 40 m, Breiten und Türen nach OIB',
  description:
    'Fluchtweg nach OIB: 40 m bis ins Freie oder zum Treppenhaus, wann ein zweiter Weg nötig ist, welche Breiten gelten und was die AStV verlangt.',
  name: 'Fluchtweg',
  heading: 'Wie lang darf ein Fluchtweg sein?',
  answer:
    'Nach der OIB-Richtlinie 2 muss von jeder Stelle jedes Raumes, ausgenommen nicht ausgebaute Dachräume, nach höchstens 40 m Gehweglänge ein sicherer Ort im Freien erreichbar sein oder ein Treppenhaus oder eine Außentreppe mit Ausgang dorthin. In Verkaufs- und Versammlungsstätten sind unter Bedingungen bis 70 m möglich. Am Arbeitsplatz gilt zusätzlich die Arbeitsstättenverordnung.',
  drawing:
    'Schnitt durch ein Wohnhaus: eine rote Linie vom entferntesten Punkt einer Wohnung durch das Treppenhaus bis ins Freie an der Straße.',
  blocks: [
    {
      kind: 'passage',
      title: 'Was ein Fluchtweg ist.',
      intro: 'Gleich in den Ausgaben April 2019, Mai 2023 und September 2025 der OIB-Begriffsbestimmungen.',
      quote:
        'Weg, der den Benützern eines Bauwerkes im Gefahrenfall grundsätzlich ohne fremde Hilfe das Erreichen eines sicheren Ortes des angrenzenden Geländes im Freien – in der Regel eine Verkehrsfläche – ermöglicht.',
      quoteLang: 'de',
      cite: [0],
    },
    {
      kind: 'passage',
      title: 'Die 40-Meter-Regel im Wortlaut.',
      intro: 'OIB-Richtlinie 2, Punkt 5.1.1. Die Ausgabe 2019 hat denselben Text wie die Ausgabe 2023.',
      quote:
        'Von jeder Stelle jedes Raumes – ausgenommen nicht ausgebaute Dachräume – muss in höchstens 40 m Gehweglänge erreichbar sein: a) ein direkter Ausgang zu einem sicheren Ort des angrenzenden Geländes im Freien, oder b) ein Treppenhaus oder eine Außentreppe gemäß Tabelle 2a bzw. 2b mit jeweils einem Ausgang zu einem sicheren Ort des angrenzenden Geländes im Freien, oder c) ein Treppenhaus oder eine Außentreppe gemäß Tabelle 3 mit jeweils einem Ausgang zu einem sicheren Ort des angrenzenden Geländes im Freien, wobei zusätzlich Punkt 5.1.4 gilt.',
      quoteLang: 'de',
      cite: [1],
    },
    {
      kind: 'rows',
      title: 'So lesen Sie die Regel.',
      rows: [
        {
          key: 'Wohnungen',
          value: 'In den Fällen b) und c) messen Sie ab der Wohnungseingangstür. Das gilt für Wohnungen über höchstens zwei Geschoße (5.1.2).',
        },
        {
          key: 'Sicherer Ort im Freien',
          value: 'Er ist laut Erläuterungen vor allem dann sicher, wenn man das Areal ohne Problem verlassen kann, direkt über eine öffentliche Straße oder zumindest über einen Privatweg. Ein nur durch das Gebäude zugänglicher Innenhof kommt in der Regel nicht in Betracht.',
        },
        {
          key: 'Gänge',
          value: 'Gänge, offene Laubengänge ausgenommen, sind mindestens alle 40 m durch Türen in E 30-C zu unterteilen (5.3.3). Das ist eine zweite, eigene 40-m-Regel.',
        },
        {
          key: 'Sonderbauten',
          value: 'Schulen, Beherbergungsstätten, Verkaufsstätten, Alten- und Pflegeheime, Krankenhäuser und Versammlungsstätten haben in Punkt 7 eigene Regeln. In Verkaufs- und Versammlungsstätten darf der Gehweg unter Bedingungen bis 70 m lang sein (7.4.3 und 7.8.12).',
        },
      ],
      cite: [1, 2],
    },
    {
      kind: 'table',
      title: 'Ein Fluchtweg oder zwei?',
      intro: 'Die Lösung für die Treppe entscheidet, ob ein zweiter Weg nötig ist.',
      head: ['Lösung', 'Bedingung'],
      rows: [
        ['Ausgang direkt ins Freie', 'höchstens 40 m'],
        ['Treppenhaus oder Außentreppe nach Tabelle 2a oder 2b', 'höchstens 40 m'],
        ['Treppenhaus oder Außentreppe nach Tabelle 3', 'höchstens 40 m, dazu in jedem Geschoß mit Aufenthaltsräumen ein Rettungsweg, ein zweiter unabhängiger Fluchtweg zu einer weiteren Treppe oder ein Weg in den benachbarten [Brandabschnitt](glossary/brandabschnitt) mit eigenem Ausgang oder eigener Treppe (5.1.4)'],
      ],
      note: 'Bei der Variante mit zweitem Weg dürfen beide ein Stück gemeinsam verlaufen: bei Wohnungen höchstens 25 m oder höchstens 15 m ab der Wohnungstür, bei Betriebseinheiten höchstens 25 m (5.1.5 und 5.1.6).',
      cite: [1],
    },
    {
      kind: 'rows',
      title: 'Rettungsweg mit Geräten der Feuerwehr.',
      intro: 'Der Rettungsweg setzt in der Regel fremde Hilfe voraus, typischerweise die Leiter oder das Hubrettungsfahrzeug. Zulässig ist er nach Punkt 5.2.1, wenn alle Bedingungen erfüllt sind.',
      rows: [
        { key: 'Erreichbarkeit', value: 'Jede Wohnung oder Betriebseinheit in jedem Geschoß über die Fassade. Bei Wohnungen über höchstens zwei Geschoße genügt eine Ebene.' },
        { key: 'Öffnungen', value: 'Geeignete Gebäudeöffnungen müssen vorhanden sein.' },
        { key: 'Anfahrt', value: 'Die Feuerwehr hat höchstens 10 km Anfahrtsweg.' },
        { key: 'Flächen', value: 'Zugänge, Zufahrten, Aufstell- und Bewegungsflächen für die Rettungsgeräte sind herzustellen.' },
      ],
      cite: [1, 0],
    },
    {
      kind: 'table',
      title: 'Breiten und Türen nach OIB-Richtlinie 4.',
      intro: 'Lichte Maße, Ausgaben 2019 und 2023 gleich.',
      head: ['Bauteil', 'Mindestmaß'],
      rows: [
        ['Hauptgang', '1,20 m. 1,00 m genügt etwa bei höchstens drei Wohnungen, bei Reihenhäusern und bei Nebengängen'],
        ['Haupttreppe, ausgenommen Wohnungstreppe', '1,20 m'],
        ['Wohnungstreppe', '0,90 m'],
        ['Tür im Fluchtweg bis 40 Personen', '80 cm'],
        ['Tür bis 80 Personen', '90 cm'],
        ['Tür bis 120 Personen', '1,00 m'],
        ['Mehr als 120 Personen, Gänge, Treppen und Türen', 'je angefangene 10 weitere Personen 10 cm mehr'],
      ],
      note: 'Sind mehr als 15 Personen gleichzeitig auf eine Tür angewiesen, muss sie in Fluchtrichtung aufgehen. In Wohngebäuden muss sie das bei höchstens 40 Personen nicht.',
      cite: [3],
    },
    {
      kind: 'rows',
      title: 'Am Arbeitsplatz gilt zusätzlich die AStV.',
      intro: 'Die Arbeitsstättenverordnung ist Bundesrecht und gilt für Arbeitsstätten neben den Bauvorschriften. Planen Sie nach dem jeweils strengeren Wert.',
      rows: [
        { key: 'Länge (§ 17 Abs. 1)', value: 'Nach höchstens 10 m muss ein Verkehrsweg erreicht sein, der bis zum Endausgang ein Fluchtweg ist. Nach höchstens 40 m müssen die Bereiche, durch die er führt, gesicherte Fluchtbereiche sein.' },
        { key: 'Verlängerung (§ 17 Abs. 1a)', value: '50 oder 70 m sind nur unter Bedingungen möglich, etwa bei großer Raumhöhe oder Brandmeldeanlage, mit einem weiteren, möglichst entgegengesetzten Ausgang und ohne andere Gefährdungen als durch Brand.' },
        { key: 'Zwei Ausgänge (§ 17 Abs. 2)', value: 'Bei Arbeitsräumen über 200 m² mit mehr als 20 Arbeitnehmer:innen und bei allen über 500 m².' },
        { key: 'Breite (§ 18 Abs. 1)', value: 'Bis 20 Personen 1,0 m, bis 120 Personen 1,2 m, darüber je weitere 10 Personen 0,1 m mehr.' },
        { key: 'Notausgänge (§ 18 Abs. 2)', value: 'Bis 40 Personen 0,8 m, bis 80 Personen 0,9 m, bis 120 Personen 1,0 m.' },
        { key: 'Türrichtung (§ 20 Abs. 3)', value: 'Sind mehr als 15 Personen auf den Notausgang angewiesen, muss sich die Tür in Fluchtrichtung öffnen lassen.' },
      ],
      cite: [4],
    },
  ],
  product:
    '{name} beantwortet Fragen zu Fluchtwegen mit Fundstellen aus OIB-Richtlinien und Landesrecht, die im Original aufgehen. Wegelängen in Ihrem Plan misst es nicht.',
  faq: [
    {
      q: 'Wie lang darf ein Fluchtweg sein?',
      a: 'Nach der OIB-Richtlinie 2 höchstens 40 m Gehweglänge bis zu einem sicheren Ort im Freien, einem Treppenhaus oder einer Außentreppe. In Verkaufs- und Versammlungsstätten sind unter Bedingungen bis 70 m möglich. In Wohnungen mit Treppenlösung messen Sie ab der Wohnungseingangstür.',
    },
    {
      q: 'Braucht jedes Gebäude zwei Fluchtwege?',
      a: 'Nein. Mit einem Treppenhaus nach Tabelle 2a oder 2b oder einem direkten Ausgang reicht ein Weg. Ein zweiter Weg oder ein Rettungsweg wird verlangt, wenn die Treppe nur Tabelle 3 entspricht. Für Sonderbauten wie Schulen, Pflegeheime und Krankenhäuser gelten eigene Regeln.',
    },
    {
      q: 'Was ist der Unterschied zwischen Fluchtweg und Rettungsweg?',
      a: 'Den Fluchtweg gehen Personen grundsätzlich ohne fremde Hilfe. Der Rettungsweg führt in der Regel nur mit fremder Hilfe ins Freie, etwa mit den Geräten der Feuerwehr.',
    },
    {
      q: 'Wie breit muss ein Fluchtweg sein?',
      a: 'Nach der OIB-Richtlinie 4 ist der Hauptgang mindestens 1,20 m breit, in kleinen Wohnhäusern und Reihenhäusern genügt 1,00 m. Am Arbeitsplatz sind es nach der AStV mindestens 1,0 m bis 20 Personen und 1,2 m bis 120.',
    },
    {
      q: 'Müssen Fluchttüren in Fluchtrichtung aufgehen?',
      a: 'Sobald mehr als 15 Personen gleichzeitig darauf angewiesen sind, ja. In Wohngebäuden verlangt die OIB-Richtlinie 4 das erst bei mehr als 40 Personen.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Escape route (Fluchtweg): 40 m, widths, doors',
  description:
    'Escape routes (Fluchtweg) in Austria: the 40 m rule of OIB Guideline 2, when a second route is needed, clear widths and doors, and workplace law.',
  name: 'Escape route',
  heading: 'How long may an escape route be?',
  answer:
    'Under Austrian OIB Guideline 2, from every point of every room except unconverted roof spaces, you must reach within at most 40 m of walking distance a safe place outside, or a stairwell or external stair with an exit to one. In shops and places of assembly up to 70 m are possible under conditions. At workplaces the Workplace Ordinance (Arbeitsstättenverordnung) applies on top.',
  drawing:
    'Section through a residential building, a red line from the farthest point of a flat through the stairwell to the open air at the street.',
  blocks: [
    {
      kind: 'passage',
      title: 'What an escape route is.',
      intro: 'Our translation of the German definition. It is the same in the April 2019, May 2023 and September 2025 editions of the OIB definitions.',
      quote:
        'A route that enables the users of a structure, in an emergency and as a rule without outside help, to reach a safe place on the adjoining ground in the open air, usually a public traffic area.',
      quoteLang: 'en',
      cite: [0],
    },
    {
      kind: 'passage',
      title: 'The 40 metre rule in its wording.',
      intro: 'Our translation of OIB Guideline 2, point 5.1.1. The 2019 edition has the same text as the 2023 edition.',
      quote:
        'From every point of every room, except unconverted roof spaces, it must be possible to reach within at most 40 m of walking distance: a) a direct exit to a safe place on the adjoining ground in the open air, or b) a stairwell or external stair under Table 2a or 2b, each with an exit to a safe place in the open air, or c) a stairwell or external stair under Table 3, each with an exit to a safe place in the open air, in which case point 5.1.4 also applies.',
      quoteLang: 'en',
      cite: [1],
    },
    {
      kind: 'rows',
      title: 'Reading the rule.',
      rows: [
        {
          key: 'Flats',
          value: 'In cases b) and c) measure from the flat entrance door. This applies to flats over at most two storeys (5.1.2).',
        },
        {
          key: 'Safe place outside',
          value: 'According to the explanatory notes it is safe above all if you can leave the grounds without trouble, directly over a public road or at least over a private path. A courtyard that can only be reached through the building usually does not qualify.',
        },
        {
          key: 'Corridors',
          value: 'Corridors, except open access galleries, must be subdivided at least every 40 m by doors rated E 30-C (5.3.3). That is a second, separate 40 m rule.',
        },
        {
          key: 'Special buildings',
          value: 'Schools, accommodation, shops, homes for the elderly, nursing homes, hospitals and places of assembly have rules of their own in point 7. In shops and places of assembly the walking distance may be up to 70 m under conditions (7.4.3 and 7.8.12).',
        },
      ],
      cite: [1, 2],
    },
    {
      kind: 'table',
      title: 'One escape route or two?',
      intro: 'The solution chosen for the stair decides whether a second route is needed.',
      head: ['Solution', 'Condition'],
      rows: [
        ['Exit straight to the open air', 'at most 40 m'],
        ['Stairwell or external stair under Table 2a or 2b', 'at most 40 m'],
        ['Stairwell or external stair under Table 3', 'at most 40 m, plus on every storey with habitable rooms a rescue route, a second independent escape route to a further stair, or a route into the neighbouring [fire compartment](glossary/brandabschnitt) that has its own exit or stair (5.1.4)'],
      ],
      note: 'In the variant with a second route the two may run together for a stretch: in flats at most 25 m, or at most 15 m from the flat door, in business units at most 25 m (5.1.5 and 5.1.6).',
      cite: [1],
    },
    {
      kind: 'rows',
      title: 'Rescue route with fire brigade equipment.',
      intro: 'A rescue route (Rettungsweg) usually needs outside help, typically the ladder or aerial platform. Point 5.2.1 allows it only if all conditions are met.',
      rows: [
        { key: 'Reach', value: 'Every dwelling or business unit on every storey over the façade. For flats over at most two storeys one level is enough.' },
        { key: 'Openings', value: 'Suitable openings in the building must exist.' },
        { key: 'Travel', value: 'The fire brigade has at most 10 km to drive.' },
        { key: 'Ground', value: 'Access, driveways, set-up and working areas for the rescue equipment have to be built.' },
      ],
      cite: [1, 0],
    },
    {
      kind: 'table',
      title: 'Widths and doors under OIB Guideline 4.',
      intro: 'Clear dimensions, the same in the 2019 and 2023 editions.',
      head: ['Element', 'Minimum'],
      rows: [
        ['Main corridor', '1.20 m. 1.00 m is enough for instance with at most three flats, in terraced houses and for side corridors'],
        ['Main stair other than a stair inside a flat', '1.20 m'],
        ['Stair inside a flat', '0.90 m'],
        ['Escape door for up to 40 people', '80 cm'],
        ['Door for up to 80 people', '90 cm'],
        ['Door for up to 120 people', '1.00 m'],
        ['More than 120 people, corridors, stairs and doors', '10 cm more for each further 10 people begun'],
      ],
      note: 'If more than 15 people depend on a door at once, it must open in the escape direction. In residential buildings it does not have to with up to 40 people.',
      cite: [3],
    },
    {
      kind: 'rows',
      title: 'At the workplace the AStV applies too.',
      intro: 'The Workplace Ordinance is federal law and applies to workplaces alongside the building rules. Design to the stricter value.',
      rows: [
        { key: 'Length (section 17(1))', value: 'After at most 10 m you must reach a traffic route that is an escape route up to the final exit. After at most 40 m the areas it passes through must be protected escape areas.' },
        { key: 'Extension (section 17(1a))', value: '50 or 70 m are possible only under conditions, such as a high room or a fire alarm system, with a further exit, on the opposite side if possible, and no hazard other than fire.' },
        { key: 'Two exits (section 17(2))', value: 'For work rooms over 200 m² with more than 20 employees, and for all over 500 m².' },
        { key: 'Width (section 18(1))', value: 'Up to 20 people 1.0 m, up to 120 people 1.2 m, above that 0.1 m more for each further 10.' },
        { key: 'Emergency exits (section 18(2))', value: 'Up to 40 people 0.8 m, up to 80 people 0.9 m, up to 120 people 1.0 m.' },
        { key: 'Door direction (section 20(3))', value: 'If more than 15 people depend on the emergency exit, the door must open in the escape direction.' },
      ],
      cite: [4],
    },
  ],
  product:
    '{name} answers questions on escape routes with citations from the OIB guidelines and state law that open in the original. It does not measure the route lengths in your drawing.',
  faq: [
    {
      q: 'How long may an escape route be?',
      a: 'Under OIB Guideline 2 at most 40 m of walking distance to a safe place in the open air, a stairwell or an external stair. Shops and places of assembly may go up to 70 m under conditions. In flats using a stair solution, measure from the flat entrance door.',
    },
    {
      q: 'Does every building need two escape routes?',
      a: 'No. With a stairwell under Table 2a or 2b, or a direct exit, one route is enough. A second route or a rescue route is required when the stair only meets Table 3. Special buildings such as schools, nursing homes and hospitals have rules of their own.',
    },
    {
      q: 'What is the difference between an escape route and a rescue route?',
      a: 'People walk an escape route as a rule without help. A rescue route usually leads outside only with help, for example with the fire brigade\'s equipment.',
    },
    {
      q: 'How wide must an escape route be?',
      a: 'Under OIB Guideline 4 the main corridor is at least 1.20 m wide, and 1.00 m is enough in small residential buildings and terraced houses. At workplaces the AStV asks at least 1.0 m for up to 20 people and 1.2 m for up to 120.',
    },
    {
      q: 'Do escape doors have to open outwards?',
      a: 'Once more than 15 people depend on a door at the same time, it must open in the escape direction. In residential buildings OIB Guideline 4 requires this only above 40 people.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['glossary/brandabschnitt', 'glossary/gebaeudeklasse', 'glossary/stiege', 'glossary/barrierefreiheit', 'glossary/fluchtniveau'],
  sources: [
    {
      title: 'OIB-Richtlinien: Begriffsbestimmungen',
      passage: 'Fluchtweg, Rettungsweg',
      edition: 'Ausgaben April 2019, Mai 2023 und September 2025',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 2',
      passage: 'Punkte 5.1, 5.2, 5.3.3 und 7',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 2, Erläuternde Bemerkungen',
      passage: 'Zu Punkt 1',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 4',
      passage: 'Punkte 2.4 und 2.8',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'Arbeitsstättenverordnung (AStV)',
      passage: '§§ 17, 18 und 20',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10009098',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
