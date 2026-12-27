import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const wohnungstreppe =
  'Haupttreppen in Wohnungen sowie von Gebäuden oder Gebäudeteilen mit nicht mehr als drei Wohnungen und in Reihenhäusern.';

const de: KnowledgeCopy = {
  title: 'Stiege: Steigung, Auftritt und Breite (OIB)',
  description:
    'Wie hoch, tief und breit Stiegen in Österreich sein müssen: Haupt-, Wohnungs- und Nebentreppe, Schrittmaßregel, Podeste, Kopfhöhe und Handlauf.',
  name: 'Stiege',
  heading: 'Welche Maße muss eine Stiege haben?',
  answer:
    'Bei Haupttreppen, die keine Wohnungstreppen sind, darf die Stufe höchstens 18 cm hoch und muss mindestens 27 cm tief sein, die Breite mindestens 1,20 m. Wohnungstreppen: 20 cm, 24 cm, 0,90 m. Nebentreppen: 21 cm, 21 cm, 0,60 m (OIB-Richtlinie 4). Ab der Ausgabe 2023 gilt zusätzlich die Schrittmaßregel.',
  drawing: 'Schnitt durch das Stiegenhaus eines Wohnhauses, die Läufe rot: Stufen 17 cm hoch und 29 cm tief, zwischen zwei Läufen ein Podest.',
  blocks: [
    {
      kind: 'passage',
      title: 'Zuerst: Ist es eine Wohnungstreppe?',
      intro:
        'Die Antwort entscheidet über alle Maße. OIB-Richtlinien, Begriffsbestimmungen, Ausgabe Mai 2023. Wohnungstreppen sind:',
      quote: wohnungstreppe,
      quoteLang: 'de',
      cite: [0],
    },
    {
      kind: 'table',
      title: 'Stufe und Laufbreite.',
      intro:
        'OIB-Richtlinie 4, Ausgabe Mai 2023, Tabellen 1 und 3. Die Werte stehen gleich auch in der Ausgabe 2019. "Haupttreppe" führt zu Aufenthaltsräumen, allgemein zugänglichen Bereichen und Räumen der täglichen Nutzung.',
      head: ['Art der Stiege', 'Stufenhöhe höchstens', 'Auftritt mindestens', 'Lichte Laufbreite mindestens'],
      rows: [
        ['Haupttreppe, keine Wohnungstreppe', '18 cm', '27 cm', '1,20 m'],
        ['Wohnungstreppe', '20 cm', '24 cm', '0,90 m'],
        ['Nebentreppe', '21 cm', '21 cm', '0,60 m'],
      ],
      note: 'Die Laufbreiten gelten sinngemäß auch für Podeste. Treppen mit versetztem Stufenauftritt, etwa Samba- oder Spartreppen, gelten nicht als Treppen im Sinne der Richtlinie 4.',
      cite: [0, 1],
    },
    {
      kind: 'steps',
      title: 'Die Schrittmaßregel ist in Ausgabe 2023 Pflicht.',
      intro:
        'Punkt 3.2.1 verlangt für alle Stiegen: 2 × Stufenhöhe + Stufenauftritt = 62 cm ± 3 cm. Erlaubt ist also ein Ergebnis von 59 bis 65 cm, zusammen mit den Höchst- und Mindestwerten der Tabelle.',
      steps: [
        { title: '17,5 / 28.', text: '2 × 17,5 + 28 = 63 cm. Zulässig.' },
        {
          title: '18 / 30.',
          text: '2 × 18 + 30 = 66 cm. Nicht zulässig, obwohl beide Werte die Tabelle für Haupttreppen einhalten.',
        },
        {
          title: 'In jedem Lauf gleich.',
          text: 'Die Stufen eines Laufs sind durchgehend gleich hoch und in der Lauflinie gleich tief.',
        },
      ],
      cite: [1, 2],
    },
    {
      kind: 'rows',
      title: 'Podeste, Kopfhöhe und Einengungen.',
      intro: 'OIB-Richtlinie 4, Ausgabe Mai 2023.',
      rows: [
        {
          key: 'Podest (3.2.2)',
          value: 'Bei Haupttreppen nach höchstens 20 Stufen. Ändert das Podest die Richtung, ist es mindestens so tief wie der Lauf breit ist.',
        },
        {
          key: 'Lichte Höhe (2.4.8)',
          value: 'Mindestens 2,10 m, gemessen an der Stufenvorderkante. Bei Nebentreppen stellenweise bis 10 cm weniger, wenn es konstruktiv nötig ist (2.5.3).',
        },
        {
          key: 'Handläufe als Einengung (2.5.1)',
          value: 'Höchstens 10 cm je Seite bei Haupttreppen außer Wohnungstreppen. Treppenwangen dürfen bei Haupttreppen je Seite 10 cm in der Breite und 15 cm in der Höhe einengen.',
        },
        {
          key: 'Kopfbereich (2.5.2)',
          value: 'Beidseitig eine Schräge bis 25 cm hoch und 25 cm breit, wenn mindestens 50 cm Breite frei bleiben.',
        },
        {
          key: 'Fluchtwege (2.4.5 und 2.4.7)',
          value: 'Mehr als 120 Personen: je weitere angefangene 10 Personen 10 cm breiter. Mehr als 240 Personen und mehr als 2,40 m Breite: Zwischenhandläufe.',
        },
        {
          key: 'Unter Läufen und Podesten (2.6)',
          value: 'In allgemein zugänglichen Bereichen Flächen mit weniger als 2,10 m Durchgangshöhe gegen Unterlaufen sichern.',
        },
      ],
      cite: [1],
    },
    {
      kind: 'rows',
      title: 'Gewendelte Stiegen.',
      intro: 'Entscheidend ist der Auftritt an der schmalen Seite.',
      rows: [
        {
          key: 'Haupttreppen (3.2.3)',
          value: '20 cm von der inneren Begrenzung entfernt mindestens 15 cm Auftritt, bei Wohnungstreppen genügen 12 cm.',
        },
        {
          key: 'Barrierefrei (3.2.4)',
          value: 'Haupttreppen außer Wohnungstreppen sind geradläufig. Eine gekrümmte Lauflinie ist zulässig, wenn die Schrittmaßregel 40 cm von beiden seitlichen Begrenzungen aus eingehalten ist.',
        },
      ],
      cite: [1],
    },
    {
      kind: 'text',
      title: 'Handläufe und Absturzschutz.',
      paragraphs: [
        'Ab zwei Stufen braucht es auf beiden Seiten durchgängige, gut greifbare Handläufe. Ein Handlauf genügt in Gebäuden mit höchstens drei Wohnungen, in Reihenhäusern, bei Nebentreppen und bei Wohnungstreppen. Die Höhe liegt bei 85 bis 90 cm. Bildet der Handlauf den oberen Abschluss eines Geländers, darf er bis 1,10 m hoch sein (Punkt 3.2.6).',
        'Barrierefrei werden die Handläufe an Antritt und Austritt um 30 cm weitergeführt. Liegt der obere Handlauf höher als 1,00 m, kommt ein zweiter in 85 bis 90 cm dazu. Die An- und Austrittsstufe sind kontrastierend zu kennzeichnen (Punkt 3.2.5). Für die Höhe des Geländers gilt die [Absturzsicherung](glossary/absturzsicherung).',
      ],
      cite: [1],
    },
    {
      kind: 'table',
      title: 'Was die Ausgabe 2019 anders hat.',
      intro: 'Sie gilt in der Steiermark, in Vorarlberg und im Burgenland.',
      head: ['Regel', 'Ausgabe 2019', 'Ausgabe 2023'],
      rows: [
        ['Schrittmaßregel', 'nur bei gekrümmter Lauflinie in barrierefreien Gebäuden', 'bei allen Stiegen'],
        ['Einengung durch Treppenwangen', 'nicht vorgesehen', '10 cm breit, 15 cm hoch je Seite'],
        ['Schräge im Kopfbereich', 'nicht vorgesehen', 'bis 25 × 25 cm'],
        ['Kopfhöhe Nebentreppe', 'mindestens 2,10 m ohne Ausnahme', 'stellenweise 10 cm weniger'],
        ['Zwischenhandläufe auf Fluchtstiegen', 'ab mehr als 2,40 m Breite', 'ab mehr als 2,40 m Breite und mehr als 240 Personen'],
      ],
      cite: [1, 2],
    },
    {
      kind: 'text',
      title: 'Länderregeln und Arbeitsstätten.',
      paragraphs: [
        'In [Niederösterreich](state/niederoesterreich) sind in Kindergärten und Schulen in den für Kinder und Jugendliche zugänglichen Bereichen Stiegen mit höchstens 16 cm Steigung und mindestens 30 cm Auftritt auszuführen. [Vorarlberg](state/vorarlberg) erlaubt in Gebäuden mit Personenaufzug Haupttreppen mit mehr als 20 Stufen ohne Podest. In [Oberösterreich](state/oberoesterreich) genügt in Wohngebäuden mit Aufzug ein Handlauf.',
        'In Arbeitsstätten gilt § 4 der Arbeitsstättenverordnung: höchstens 18 cm Stufenhöhe, mindestens 26 cm Auftritt in der Gehlinie, bei gewendelten Stufen 13 bis 40 cm in der erforderlichen Breite, Podest nach höchstens 20 Stufen mit mindestens 1,20 m Länge, Handläufe ab mehr als vier Stufen.',
      ],
      cite: [3, 4, 5, 6],
    },
  ],
  product:
    'Ob Ihre Stiege eine Wohnungstreppe ist, hängt am Gebäude. {name} beantwortet Fragen dazu für Ihr Projekt und nennt Punkt und Ausgabe mit der Stelle zum Öffnen.',
  faq: [
    {
      q: 'Wie hoch darf eine Stufe höchstens sein?',
      a: '18 cm bei Haupttreppen, die keine Wohnungstreppen sind, 20 cm bei Wohnungstreppen, 21 cm bei Nebentreppen. In Arbeitsstätten 18 cm.',
    },
    {
      q: 'Wie breit muss eine Stiege mindestens sein?',
      a: '1,20 m bei Haupttreppen außerhalb von Wohnungen und kleinen Häusern, 0,90 m bei Wohnungstreppen und 0,60 m bei Nebentreppen. Bei Fluchtwegen für mehr als 120 Personen mehr.',
    },
    {
      q: 'Ist die Schrittmaßregel Vorschrift oder nur Faustregel?',
      a: 'In den Ländern mit Ausgabe 2023 ist sie Teil von Punkt 3.2.1 und damit verbindlich. In der Ausgabe 2019 verlangt die Richtlinie sie nur für gekrümmte Läufe in barrierefreien Gebäuden.',
    },
    {
      q: 'Wann braucht eine Stiege ein Podest?',
      a: 'Haupttreppen nach höchstens 20 Stufen. Bei einer Richtungsänderung muss das Podest so tief sein wie der Lauf breit ist.',
    },
    {
      q: 'Braucht die Stiege im Einfamilienhaus zwei Handläufe?',
      a: 'Nein. In Gebäuden mit höchstens drei Wohnungen genügt ein Handlauf. Ab zwei Stufen muss aber mindestens einer da sein.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Stairs in Austria: rise, going and width',
  description:
    'Rise, going and width of stairs under Austrian rules: main, dwelling and secondary stairs, the step formula, landings, headroom and handrails.',
  name: 'Stairs',
  heading: 'What dimensions must a stair have?',
  answer:
    'For main stairs (Haupttreppen) other than dwelling stairs the rise is at most 18 cm, the going at least 27 cm and the width at least 1.20 m. Dwelling stairs: 20 cm, 24 cm, 0.90 m. Secondary stairs: 21 cm, 21 cm, 0.60 m (OIB guideline 4). The 2023 edition adds the step formula.',
  drawing: 'Section through the stairwell of a residential building, the flights in red: steps 17 cm high and 29 cm deep, with a landing between two flights.',
  blocks: [
    {
      kind: 'passage',
      title: 'First: is it a dwelling stair?',
      intro:
        'The answer decides every dimension. OIB definitions, May 2023 edition, our translation. Dwelling stairs (Wohnungstreppen) are:',
      quote: 'Main stairs within dwellings and in buildings or parts of buildings with no more than three dwellings and in terraced houses.',
      quoteLang: 'en',
      cite: [0],
    },
    {
      kind: 'table',
      title: 'Step and flight width.',
      intro:
        'OIB guideline 4, May 2023 edition, tables 1 and 3. The same figures stand in the 2019 edition. A main stair leads to habitable rooms, generally accessible areas and rooms of daily use.',
      head: ['Type of stair', 'Rise at most', 'Going at least', 'Clear flight width at least'],
      rows: [
        ['Main stair, not a dwelling stair', '18 cm', '27 cm', '1.20 m'],
        ['Dwelling stair', '20 cm', '24 cm', '0.90 m'],
        ['Secondary stair (Nebentreppe)', '21 cm', '21 cm', '0.60 m'],
      ],
      note: 'The widths apply to landings correspondingly. Stairs with alternating treads, such as samba or space-saving stairs, do not count as stairs under guideline 4.',
      cite: [0, 1],
    },
    {
      kind: 'steps',
      title: 'The step formula is binding in the 2023 edition.',
      intro:
        'Point 3.2.1 requires of all stairs: 2 × rise + going = 62 cm ± 3 cm. A result from 59 to 65 cm is allowed, together with the table’s maximum and minimum values.',
      steps: [
        { title: '17.5 / 28.', text: '2 × 17.5 + 28 = 63 cm. Allowed.' },
        {
          title: '18 / 30.',
          text: '2 × 18 + 30 = 66 cm. Not allowed, although both values are within the table for main stairs.',
        },
        {
          title: 'Equal in every flight.',
          text: 'The steps of a flight are the same height throughout and the same depth on the walking line.',
        },
      ],
      cite: [1, 2],
    },
    {
      kind: 'rows',
      title: 'Landings, headroom and narrowing.',
      intro: 'OIB guideline 4, May 2023 edition.',
      rows: [
        {
          key: 'Landing (3.2.2)',
          value: 'On main stairs after at most 20 steps. Where the landing turns, it is at least as deep as the flight is wide.',
        },
        {
          key: 'Clear height (2.4.8)',
          value: 'At least 2.10 m, measured at the nosing. On secondary stairs up to 10 cm less locally where the construction requires it (2.5.3).',
        },
        {
          key: 'Handrails narrowing (2.5.1)',
          value: 'At most 10 cm each side on main stairs other than dwelling stairs. Stringers on main stairs may narrow each side by 10 cm in width and 15 cm in height.',
        },
        {
          key: 'Head area (2.5.2)',
          value: 'A slope up to 25 cm high and 25 cm wide on both sides, if at least 50 cm of width remains free.',
        },
        {
          key: 'Escape routes (2.4.5 and 2.4.7)',
          value: 'More than 120 persons: 10 cm more width for every further 10 persons started. More than 240 persons and more than 2.40 m width: intermediate handrails.',
        },
        {
          key: 'Below flights and landings (2.6)',
          value: 'In generally accessible areas, secure areas with less than 2.10 m headroom against being walked into.',
        },
      ],
      cite: [1],
    },
    {
      kind: 'rows',
      title: 'Winding stairs.',
      intro: 'What decides is the going on the narrow side.',
      rows: [
        {
          key: 'Main stairs (3.2.3)',
          value: 'At least 15 cm of going at 20 cm from the inner boundary; 12 cm is enough on dwelling stairs.',
        },
        {
          key: 'Barrier-free (3.2.4)',
          value: 'Main stairs other than dwelling stairs are straight. A curved walking line is allowed if the step formula is met 40 cm from both side boundaries.',
        },
      ],
      cite: [1],
    },
    {
      kind: 'text',
      title: 'Handrails and fall protection.',
      paragraphs: [
        'From two steps on, both sides need continuous handrails that are easy to grip. One handrail is enough in buildings with no more than three dwellings, in terraced houses, on secondary stairs and on dwelling stairs. The height is 85 to 90 cm. A handrail that forms the top of a guard may be up to 1.10 m high (point 3.2.6).',
        'In barrier-free buildings the handrails continue 30 cm past the top and bottom. If the upper handrail is higher than 1.00 m, a second one at 85 to 90 cm is added. The first and last step are marked in contrast (point 3.2.5). For the height of the guard see [fall protection](glossary/absturzsicherung).',
      ],
      cite: [1],
    },
    {
      kind: 'table',
      title: 'What the 2019 edition does differently.',
      intro: 'It applies in Styria, Vorarlberg and Burgenland.',
      head: ['Rule', '2019 edition', '2023 edition'],
      rows: [
        ['Step formula', 'only for curved walking lines in barrier-free buildings', 'all stairs'],
        ['Narrowing by stringers', 'not provided', '10 cm wide, 15 cm high each side'],
        ['Slope in the head area', 'not provided', 'up to 25 × 25 cm'],
        ['Headroom on secondary stairs', 'at least 2.10 m without exception', 'locally 10 cm less'],
        ['Intermediate handrails on escape stairs', 'above 2.40 m width', 'above 2.40 m width and more than 240 persons'],
      ],
      cite: [1, 2],
    },
    {
      kind: 'text',
      title: 'State rules and workplaces.',
      paragraphs: [
        'In [Lower Austria](state/niederoesterreich) stairs in areas of kindergartens and schools that children and young people can reach have a rise of at most 16 cm and a going of at least 30 cm. [Vorarlberg](state/vorarlberg) allows main stairs with more than 20 steps without a landing in buildings with a passenger lift. In [Upper Austria](state/oberoesterreich) one handrail is enough in residential buildings with a lift.',
        'Workplaces follow § 4 of the Workplace Ordinance: rise at most 18 cm, going at least 26 cm on the walking line, 13 to 40 cm for winders over the required width, a landing of at least 1.20 m after at most 20 steps, handrails from more than four steps.',
      ],
      cite: [3, 4, 5, 6],
    },
  ],
  product:
    'Whether your stair is a dwelling stair depends on the building. {name} answers questions about it for your project and names point and edition with the passage to open.',
  faq: [
    {
      q: 'How high may a step be?',
      a: '18 cm on main stairs that are not dwelling stairs, 20 cm on dwelling stairs, 21 cm on secondary stairs. In workplaces 18 cm.',
    },
    {
      q: 'How wide must a stair be?',
      a: '1.20 m on main stairs outside dwellings and small houses, 0.90 m on dwelling stairs and 0.60 m on secondary stairs. Escape routes for more than 120 persons need more.',
    },
    {
      q: 'Is the step formula law or only a rule of thumb?',
      a: 'In states on the 2023 edition it is part of point 3.2.1 and therefore binding. The 2019 edition requires it only for curved flights in barrier-free buildings.',
    },
    {
      q: 'When does a stair need a landing?',
      a: 'Main stairs after at most 20 steps. Where the direction changes, the landing must be as deep as the flight is wide.',
    },
    {
      q: 'Does the stair in a single-family house need two handrails?',
      a: 'No. One handrail is enough in buildings with no more than three dwellings. From two steps on there must be at least one.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: [
    'glossary/absturzsicherung',
    'glossary/fluchtweg',
    'glossary/barrierefreiheit',
    'glossary/gebaeudeklasse',
    'glossary/raumhoehe',
  ],
  sources: [
    {
      title: 'OIB-Richtlinien, Begriffsbestimmungen',
      passage: 'Haupttreppe, Nebentreppe, Wohnungstreppen',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 4',
      passage: 'Punkte 2.4 bis 2.6 und 3.2',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 4 als Anlage zur Steiermärkischen Bautechnikverordnung 2020',
      passage: 'Punkte 2.4, 2.5 und 3.2',
      edition: 'Ausgabe April 2019',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrStmk&Gesetzesnummer=20001611',
    },
    {
      title: 'NÖ Bautechnikverordnung 2014',
      passage: '§ 6',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001081',
    },
    {
      title: 'Vorarlberger Bautechnikverordnung',
      passage: '§ 35 Abs. 4',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrVbg&Gesetzesnummer=20000735',
    },
    {
      title: 'Oö. Bautechnikverordnung 2013',
      passage: '§ 4 Abs. 2',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrOO&Gesetzesnummer=20000727',
    },
    {
      title: 'Arbeitsstättenverordnung (AStV)',
      passage: '§ 4',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10009098',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
