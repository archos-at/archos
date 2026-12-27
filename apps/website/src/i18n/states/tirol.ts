import type { KnowledgeCopy, KnowledgeEntry, Source } from '../../lib/knowledge';

const ris = (abfrage: string, number: number) => `https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=${abfrage}&Gesetzesnummer=${number}`;
const edition = 'Fassung vom 25.12.2026';

const sources: Source[] = [
  { title: 'Tiroler Bauordnung 2022 (TBO 2022)', passage: '§§ 6, 28 bis 38, 44, 45, 62, 63 und 65', edition, url: ris('LrT', 20000911) },
  { title: 'Technische Bauvorschriften 2026 (TBV 2026)', passage: '§§ 24, 29, 33, 43 und 46', edition, url: ris('LrT', 20000634) },
  { title: 'Tiroler Raumordnungsgesetz 2022 (TROG 2022)', passage: '§§ 31, 35 und 54', edition, url: ris('LrT', 20000910) },
  { title: 'Bauunterlagenverordnung 2026', passage: '§§ 1 und 2', edition, url: ris('LrT', 20001064) },
  { title: 'LGBl. Nr. 51/2026', passage: 'Art. I und X', edition: 'kundgemacht am 6. Juli 2026', url: 'https://www.ris.bka.gv.at/eli/lgbl/TI/2026/51/20260706' },
  { title: 'LGBl. Nr. 59/2026', passage: 'Änderung der Technischen Bauvorschriften', edition: 'kundgemacht am 15. Juli 2026', url: 'https://www.ris.bka.gv.at/eli/lgbl/TI/2026/59/20260715' },
  { title: 'Allgemeines Verwaltungsverfahrensgesetz 1991', passage: '§ 42', edition, url: 'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10005768&Paragraf=42' },
  { title: 'tirisMaps, Kartendienst des Landes Tirol', url: 'https://maps.tirol.gv.at' },
  { title: 'Übertragungsverordnung Baupolizei', passage: '§§ 1 bis 4', edition: 'zuletzt geändert durch LGBl. Nr. 80/2026', url: ris('LrT', 20000750) },
];

const de: KnowledgeCopy = {
  title: 'Tiroler Bauordnung 2022 (TBO) und TBV 2026',
  description: 'TBO 2022 und TBV 2026: was eine Bewilligung braucht, wofür eine Bauanzeige reicht und welche OIB-Richtlinien in Tirol seit 16. Juli 2026 gelten.',
  name: 'Tirol',
  heading: 'Bauen in Tirol nach TBO 2022 und TBV 2026.',
  answer:
    'In Tirol regelt die Tiroler Bauordnung 2022 (TBO) Bewilligung und Verfahren, die Technischen Bauvorschriften 2026 (TBV) regeln die Ausführung. Seit 16. Juli 2026 macht § 43 TBV die OIB-Richtlinien 1 bis 5 in der Ausgabe Mai 2023 und die Richtlinie 6 in der Ausgabe September 2025 verbindlich, mit eigenen Ausnahmen. Verfahren, die am 7. Juli 2026 anhängig waren, laufen nach den alten Bauvorschriften weiter.',
  drawing: 'Karte Österreichs, in der das Land Tirol hervorgehoben ist.',
  blocks: [
    {
      kind: 'rows',
      title: 'Welche Gesetze das Baurecht in Tirol ausmachen.',
      cite: [0, 1, 3, 2],
      rows: [
        { key: 'Tiroler Bauordnung 2022', value: 'Bewilligung und Bauanzeige, Abstände, Verfahren, Baubeginn, Fertigstellung und Benützung.' },
        {
          key: 'Technische Bauvorschriften 2026',
          value: 'Die technischen Anforderungen samt den verbindlichen [OIB-Richtlinien](glossary/oib-richtlinien). Die Verordnung hieß bis 15. Juli 2026 Technische Bauvorschriften 2016.',
        },
        { key: 'Bauunterlagenverordnung 2026', value: 'Inhalt und Form der Pläne und Beschreibungen für Ansuchen und Anzeige.' },
        {
          key: 'Tiroler Raumordnungsgesetz 2022',
          value: 'Örtliches Raumordnungskonzept, Flächenwidmungsplan und [Bebauungsplan](glossary/bebauungsplan) der Gemeinden.',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'Was sich zuletzt geändert hat.',
      cite: [5, 4, 0],
      rows: [
        {
          key: '1. Jänner 2027',
          value: 'Neue Nichtwohngebäude mit mehr als 250 m² Gesamtnutzfläche brauchen Solaranlagen, soweit das technisch geeignet und wirtschaftlich machbar ist. Bauverfahren, die am 31. Dezember 2026 anhängig sind, sind ausgenommen. Weitere Stufen folgen 2028 und 2030 (§ 18a Abs. 2 TBO, Ausnahmen in Abs. 3).',
        },
        {
          key: '16. Juli 2026',
          value: 'LGBl. Nr. 59/2026 benennt die Verordnung in TBV 2026 um und setzt in § 43 die neuen Ausgaben der OIB-Richtlinien in Kraft.',
        },
        {
          key: '7. Juli 2026',
          value: 'LGBl. Nr. 51/2026 ändert die TBO 2022 und weitere Gesetze, unter anderem bei Fahrradabstellplätzen, Elektromobilität, Solarenergie und Gesamtenergieeffizienz. Für damals anhängige Verfahren gelten die neuen §§ 10 Abs. 1, 11 Abs. 1, 18a Abs. 1, 21 Abs. 1 und 3, 34 Abs. 4 lit. g und 44 Abs. 2 lit. c nicht (Art. X Abs. 3).',
        },
      ],
    },
    {
      kind: 'passage',
      title: 'Anhängige Verfahren behalten die alten Bauvorschriften.',
      cite: [1],
      intro: '§ 46 Abs. 4 TBV 2026. Stichtag ist das Inkrafttreten der Novelle zur Bauordnung am 7. Juli 2026, nicht jenes der neuen Richtlinien neun Tage später:',
      quote:
        'Auf die im Zeitpunkt des Inkrafttretens des Gesetzes LGBl. Nr. 51/2026 anhängigen Baubewilligungsverfahren und Verfahren aufgrund von Bauanzeigen sowie auf die diesen Verfahren zugrunde liegenden Bauvorhaben sind die Technischen Bauvorschriften 2016 in der Fassung der Verordnung LGBl. Nr. 102/2022 weiter anzuwenden.',
      quoteLang: 'de',
    },
    {
      kind: 'table',
      title: 'Bewilligung, Bauanzeige oder weder noch.',
      cite: [0],
      head: ['Weg', 'Klausel', 'Typische Fälle'],
      rows: [
        [
          'Baubewilligung',
          '§\u00a028\u00a0Abs.\u00a01 TBO',
          'Neubau, Zubau und Umbau von Gebäuden; andere Änderungen und sonstige bauliche Anlagen, wenn allgemeine bautechnische Erfordernisse wesentlich berührt werden; Änderung des Verwendungszwecks mit Einfluss auf die Zulässigkeit; Nutzung als Freizeitwohnsitz',
        ],
        [
          'Bauanzeige',
          '§\u00a028\u00a0Abs.\u00a02 TBO',
          'Balkonverglasungen an Bestehendem; Stützmauern und Einfriedungen bis 2 m, soweit nicht frei; Terrassen und Pergolen; [Flugdächer](glossary/flugdach) und Terrassendächer bis 15 m²; Parkplätze bis insgesamt 200 m²; größere und umfassende Renovierungen außerhalb eines bewilligungspflichtigen Vorhabens',
        ],
        [
          'Weder noch',
          '§\u00a028\u00a0Abs.\u00a03 TBO',
          'Arbeiten im Inneren und Instandsetzung ohne wesentliche Folgen für bautechnische Erfordernisse; Fenster- und Balkontürentausch ohne wesentliche Änderung der äußeren Gestaltung; Einfriedungen bis 1,50 m und Stützmauern bis 1 m, außer gegenüber Verkehrsflächen; Geräte- und Holzschuppen bis 15 m² und 2,80 m Höhe, an mindestens drei Seiten von außen zugänglich',
        ],
      ],
      note: 'Andere Änderungen an Gebäuden und sonstige bauliche Anlagen sind anzuzeigen, wenn sie weder eine Bewilligung brauchen noch in § 28 Abs. 3 freigestellt sind.',
    },
    {
      kind: 'rows',
      title: 'Wie das Verfahren läuft.',
      cite: [0, 3, 6, 8],
      rows: [
        { key: 'Behörde', value: 'Außerhalb Innsbrucks die Bürgermeisterin oder der Bürgermeister, in Innsbruck der Stadtmagistrat (§§ 62 und 63). Reicht ein Vorhaben über mehrere Gemeinden, ist die Bezirksverwaltungsbehörde oder die Landesregierung zuständig. In manchen Gemeinden entscheidet für Bauten, die auch eine gewerbe- oder wasserrechtliche Bewilligung brauchen, die Bezirkshauptmannschaft.' },
        {
          key: 'Unterlagen',
          value: 'Beim Neu- und Zubau Lageplan, Grundrisse, Ansichten, Schnitte, Baubeschreibung und gegebenenfalls der Nachweis, dass der Energieausweis registriert ist (§ 1 Bauunterlagenverordnung). Dazu Eigentums- oder Zustimmungsnachweis, gesicherte Zufahrt, Wasser, Energie und Abwasser, soweit erforderlich, und die Liste der angrenzenden Grundstücke (§ 29). Mehr zum [Einreichplan](glossary/einreichplan) im Glossar.',
        },
        {
          key: 'Bauanzeige',
          value: 'Stellt die Behörde nicht binnen zwei Monaten ab vollständiger Anzeige fest, dass eine Bewilligung nötig ist, und untersagt sie die Ausführung nicht, darf gebaut werden (§§ 30 und 37 Abs. 2). Fertig sein muss das Vorhaben binnen zwei Jahren, bei größeren Renovierungen binnen drei (§ 44 Abs. 3).',
        },
        {
          key: 'Nachbar:innen',
          value: 'Partei sind Eigentümer:innen von Grundstücken, die angrenzen oder höchstens 15 m von der Bauplatzgrenze liegen und zugleich höchstens 50 m vom Bauvorhaben. Wer angrenzt oder innerhalb von 5 m liegt, kann neben Widmung und Brandschutz auch Abstände, Baufluchtlinien und Bauhöhen geltend machen (§ 33).',
        },
        {
          key: 'Verhandlung',
          value: 'Die Behörde kann verhandeln, muss aber nicht (§ 32). Ist die Verhandlung ordentlich kundgemacht, verliert die Parteistellung, wer nicht bis zum Tag davor während der Amtsstunden oder in der Verhandlung Einwendungen erhebt (§ 42 AVG). Ein Jahr nach der Fertigstellungsanzeige ist die Bewilligung auch gegenüber übergangenen Parteien rechtskräftig, die sich bis dahin nicht gemeldet haben (§ 33 Abs. 9).',
        },
        { key: 'Entscheidung', value: 'Schriftlich. Ohne Bauverhandlung spätestens drei Monate nach Einlangen des Ansuchens (§ 34 Abs. 1).' },
        {
          key: 'Gültigkeit',
          value: 'Baubeginn binnen zwei Jahren ab Rechtskraft (bei umfangreichen Vorhaben kann die Bewilligung bis zu fünf Jahre festlegen), Vollendung binnen vier Jahren ab Baubeginn. Beide Fristen lassen sich auf Antrag einmal um zwei Jahre erstrecken, wenn die Vorschriften das Vorhaben noch zulassen (§ 35).',
        },
        {
          key: 'Baubeginn',
          value: 'Eine Beschwerde hat grundsätzlich keine aufschiebende Wirkung. Hat die Behörde sie auf Antrag zuerkannt, beginnen Sie erst ab Rechtskraft. Den Baubeginn unverzüglich schriftlich anzeigen (§§ 37 und 65).',
        },
        {
          key: 'Im Rohbau',
          value: 'Nach der Bodenplatte die Wandfluchten einmessen lassen, vorher kein aufgehendes Mauerwerk. Nach den Außenwänden die Bauhöhen bestätigen lassen, vorher kein Dachstuhl (§ 38 Abs. 2 und 3).',
        },
        {
          key: 'Fertigstellung',
          value: 'Unverzüglich schriftlich anzeigen, danach darf benützt werden, wenn Zufahrt, Ver- und Entsorgung und Stellplätze vorhanden sind (§ 44). Öffentliche und bestimmte betrieblich genutzte Gebäude sowie Wohnanlagen mit mehr als sechs Wohnungen brauchen eine Benützungsbewilligung (§ 45).',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'Wo Tirol von den OIB-Richtlinien abweicht.',
      cite: [1],
      intro: '§ 43 Abs. 1 TBV 2026 nennt die Ausnahmen bei der jeweiligen Richtlinie.',
      rows: [
        {
          key: 'Richtlinie 1',
          value: 'Keine Anforderung an die Standsicherheit bei eingeschoßigen Gebäuden ohne Aufenthaltsräume und bei Schutzdächern mit jeweils höchstens 15 m² Brutto-Grundfläche.',
        },
        {
          key: 'Richtlinie 2, Brandschutz',
          value: 'Freistehende Wohngebäude der [Gebäudeklasse 5](glossary/gebaeudeklasse) mit höchstens sechs oberirdischen Geschoßen, an mindestens drei Seiten für die Brandbekämpfung zugänglich, kommen mit 60 Minuten aus (abweichend von Tabelle 1b, Zeilen 1.2, 2.2, 4.3 und Fußnote 5).',
        },
        {
          key: 'PV und Pflegeheime',
          value: 'Derselbe Punkt nennt 3.5.14 und 3.13, Photovoltaik an Fassaden und Dächern, und lässt für Pflegeheime bei Punkt 7.6.3 die Tabelle 5 nur mit Zellenstruktur gelten. Der Satz steht so auch im Landesgesetzblatt, sagt aber nicht klar, was für 3.5.14 und 3.13 gilt. Klären Sie das bei einer PV-Anlage mit der Behörde.',
        },
        {
          key: 'Richtlinie 2.2, Garagen',
          value: 'Abweichend von Punkt 5.5.2 muss auch der zusätzliche Fluchtweg nicht unabhängig sein, beide Fluchtwege dürfen gemeinsam verlaufen.',
        },
        {
          key: 'Richtlinie 4',
          value: 'Die Punkte 2.1.1 und 2.1.5 zum stufenlosen Eingang und zu Rampen und Aufzügen gelten nicht. Tirol regelt [Barrierefreiheit](glossary/barrierefreiheit) und Erschließung in den §§ 24 und 29 TBV selbst. Für Hebeanlagen nach § 2 Abs. 3 des Tiroler Aufzugs- und Hebeanlagengesetzes 2012 gibt es keine Vorgabe zur Grundfläche.',
        },
        { key: 'Richtlinie 5', value: 'Punkt 5, Schallimmissionen von Anlagen zur Konditionierung von Gebäuden, gilt nicht.' },
        {
          key: 'Richtlinie 6',
          value: 'Die Punkte 2.2 (Gebäude ohne Anforderungen) und 2.3.1 (geschützte Gebäude) gelten nicht. Werden durch Neu-, Um- oder Zubau weniger als 50 m² konditionierte Netto-Grundfläche neu geschaffen, sind die Werte nach Punkt 4.5.1 um mindestens 24 % zu unterschreiten, ebenso bei bewilligungspflichtigen Änderungen der Gebäudehülle mit wesentlicher Wirkung auf die Energieeffizienz (§ 33 TBV).',
        },
      ],
    },
    {
      kind: 'text',
      title: 'Wo Sie die Widmung nachsehen.',
      cite: [2, 7],
      paragraphs: [
        'Flächenwidmung und örtliches Raumordnungskonzept zeigt tirisMaps, der Kartendienst des Landes. Die Gemeinde legt im Flächenwidmungsplan für jede Fläche Bauland, Freiland, Sonderfläche oder Vorbehaltsfläche fest (§ 35 TROG). Ob es einen Bebauungsplan mit Baufluchtlinien, Bauweise und Bauhöhen gibt, klären Sie bei der Gemeinde (§§ 54 ff TROG).',
      ],
    },
  ],
  product:
    '{name} nimmt Bundesland, Gebäudeklasse und Nutzungen aus Ihrem Projekt und beantwortet Fragen zum Tiroler Baurecht und zu den OIB-Richtlinien mit Fundstellen, die sich im Original öffnen.',
  faq: [
    {
      q: 'Welche OIB-Richtlinien gelten in Tirol?',
      a: 'Seit 16. Juli 2026 die Richtlinien 1 bis 5 in der Ausgabe Mai 2023 und die Richtlinie 6 in der Ausgabe September 2025, mit den Ausnahmen in § 43 TBV 2026. Für Verfahren, die am 7. Juli 2026 anhängig waren, gelten die Technischen Bauvorschriften 2016 weiter.',
    },
    {
      q: 'Wie weit muss ein Gebäude in Tirol von der Grundgrenze entfernt sein?',
      a: 'Ohne andere Festlegung im Bebauungsplan jeder Punkt der Außenhaut mindestens das 0,6-Fache seiner Höhe über dem Gelände und mindestens 4 m. Im Gewerbe- und Industriegebiet, im Kerngebiet, im Freiland und auf bestimmten Sonderflächen genügen das 0,4-Fache und 3 m. Zu manchen anderen Widmungen hin, etwa zum Wohngebiet, gelten aber 0,6 und 4 m (§ 6 Abs. 1 TBO). Mehr zu Abstandsflächen im Glossar.',
    },
    {
      q: 'Darf ein Carport oder Schuppen in den Mindestabstand?',
      a: 'Ja, wenn er nur dem Schutz von Sachen oder Tieren dient, zur Grenze hin im Mittel höchstens 2,80 m hoch ist, im Gewerbe- und Industriegebiet 3,50 m, und in der Abstandsfläche keine Fangmündung hat. Ein Tierunterstand darf dort auch keine anderen Öffnungen ins Freie haben, und wo der Bebauungsplan eine Baugrenzlinie festlegt, gilt die Ausnahme nicht. Höchstens 15 % der Bauplatzfläche dürfen die Abstandsflächen so verbaut werden, und die halbe gemeinsame Grenze je Nachbargrundstück und Seite bleibt frei, außer die Nachbar:in stimmt zu (§ 6 Abs. 4, 5 und 7 TBO).',
    },
    {
      q: 'Braucht ein Gartenschuppen eine Bewilligung?',
      a: 'Nicht bis 15 m² überdeckte Fläche und 2,80 m Höhe, wenn er vom Bauplatz oder einer Verkehrsfläche aus an mindestens drei Seiten zugänglich ist (§ 28 Abs. 3 lit. f TBO). Die Abstände nach § 6 und die Widmung gelten trotzdem.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Tyrol building code 2022 and technical rules 2026',
  description: 'Tyrol’s building code and technical rules: what needs a permit, what only a notification, and which OIB guidelines have applied since 16 July 2026.',
  name: 'Tyrol',
  heading: 'Building in Tyrol under the 2022 code and 2026 rules.',
  answer:
    'In Tyrol the Tyrolean Building Code 2022 (Tiroler Bauordnung, TBO) governs permits and procedure, and the Technical Building Rules 2026 (Technische Bauvorschriften, TBV) govern how you build. Since 16 July 2026, § 43 TBV has made OIB guidelines 1 to 5 binding in their May 2023 edition and guideline 6 in the September 2025 edition, with exceptions of its own. Procedures pending on 7 July 2026 continue under the old technical rules.',
  drawing: 'Map of Austria with the state of Tyrol highlighted.',
  blocks: [
    {
      kind: 'rows',
      title: 'Which acts make up building law in Tyrol.',
      cite: [0, 1, 3, 2],
      rows: [
        { key: 'Tyrolean Building Code 2022', value: 'Permits and notifications, boundary distances, procedure, start of work, completion and use.' },
        {
          key: 'Technical Building Rules 2026',
          value: 'The technical requirements, including the binding [OIB guidelines](glossary/oib-richtlinien). Until 15 July 2026 the ordinance was called Technical Building Rules 2016.',
        },
        { key: 'Building Documents Ordinance 2026', value: 'Content and form of the plans and descriptions for applications and notifications.' },
        {
          key: 'Tyrolean Spatial Planning Act 2022',
          value: 'The municipal spatial planning concept, zoning plan (Flächenwidmungsplan) and [development plan](glossary/bebauungsplan).',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'What changed last.',
      cite: [5, 4, 0],
      rows: [
        {
          key: '1 January 2027',
          value: 'New non-residential buildings with more than 250 m² total floor area need solar systems, where technically suitable and economically feasible. Building procedures pending on 31 December 2026 are exempt. Further stages follow in 2028 and 2030 (§ 18a(2) TBO, exceptions in (3)).',
        },
        {
          key: '16 July 2026',
          value: 'LGBl. No. 59/2026 renamed the ordinance to TBV 2026 and brought the new OIB guideline editions into force in § 43.',
        },
        {
          key: '7 July 2026',
          value: 'LGBl. No. 51/2026 amended the Building Code 2022 and other acts, among other things on bicycle parking, electric mobility, solar energy and energy performance. For procedures pending then, the new §§ 10(1), 11(1), 18a(1), 21(1) and (3), 34(4)(g) and 44(2)(c) do not apply (Art. X(3)).',
        },
      ],
    },
    {
      kind: 'passage',
      title: 'Pending procedures keep the old technical rules.',
      cite: [1],
      intro: '§ 46(4) TBV 2026. The cut-off is the day the building code amendment took effect, 7 July 2026, nine days before the new guidelines. In short, procedures pending then stay under the 2016 rules as amended by LGBl. No. 102/2022.',
      quote:
        'Auf die im Zeitpunkt des Inkrafttretens des Gesetzes LGBl. Nr. 51/2026 anhängigen Baubewilligungsverfahren und Verfahren aufgrund von Bauanzeigen sowie auf die diesen Verfahren zugrunde liegenden Bauvorhaben sind die Technischen Bauvorschriften 2016 in der Fassung der Verordnung LGBl. Nr. 102/2022 weiter anzuwenden.',
      quoteLang: 'de',
    },
    {
      kind: 'table',
      title: 'Permit, notification or neither.',
      cite: [0],
      head: ['Route', 'Clause', 'Typical cases'],
      rows: [
        [
          'Permit (Baubewilligung)',
          '§\u00a028(1) TBO',
          'New buildings, extensions and conversions; other alterations and other structures where general technical requirements are materially affected; change of use that bears on permissibility; use as a second home (Freizeitwohnsitz)',
        ],
        [
          'Notification (Bauanzeige)',
          '§\u00a028(2) TBO',
          'Balcony glazing on existing buildings; retaining walls and fences up to 2 m, where not exempt; terraces and pergolas; [canopies](glossary/flugdach) and terrace roofs up to 15 m²; parking up to 200 m² in total; major and comprehensive renovation outside a project that needs a permit',
        ],
        [
          'Neither',
          '§\u00a028(3) TBO',
          'Interior work and repairs without a material effect on technical requirements; replacing windows and balcony doors without materially changing the exterior; fences up to 1.50 m and retaining walls up to 1 m, except towards traffic areas; tool and wood sheds up to 15 m² and 2.80 m high, accessible from outside on at least three sides',
        ],
      ],
      note: 'Other alterations to buildings and other structures must be notified if they neither need a permit nor are exempt under § 28(3).',
    },
    {
      kind: 'rows',
      title: 'How the procedure runs.',
      cite: [0, 3, 6, 8],
      rows: [
        { key: 'Authority', value: 'Outside Innsbruck the mayor, in Innsbruck the city administration (§§ 62 and 63). Projects spanning several municipalities go to the district authority or the state government. In some municipalities the district authority also decides on buildings that need a trade or water law permit.' },
        {
          key: 'Documents',
          value: 'For new buildings and extensions a site plan, floor plans, elevations, sections, a building description and, where required, proof that the energy certificate is registered (§ 1 Building Documents Ordinance). Plus proof of ownership or consent, secured access, water, energy and sewage where needed, and a list of adjoining plots (§ 29). More on the [submission plan](glossary/einreichplan) in the glossary.',
        },
        {
          key: 'Notification',
          value: 'If within two months of a complete notification the authority neither finds that a permit is needed nor prohibits the work, you may build (§§ 30 and 37(2)). The work must be finished within two years, three for major renovations (§ 44(3)).',
        },
        {
          key: 'Neighbours',
          value: 'Owners are parties if their land adjoins or lies within 15 m of the plot boundary and also within 50 m of the project. Those adjoining or within 5 m may raise boundary distances, building lines and heights as well as zoning and fire safety (§ 33).',
        },
        {
          key: 'Hearing',
          value: 'The authority may hold a hearing but need not (§ 32). If it is properly announced, a neighbour loses party status by not objecting at the authority during office hours up to the day before, or at the hearing (§ 42 of the federal administrative procedure act). One year after the completion notice the permit is final even against overlooked parties who have not come forward (§ 33(9)).',
        },
        { key: 'Decision', value: 'In writing. Without a hearing, no later than three months after the application arrives (§ 34(1)).' },
        {
          key: 'Validity',
          value: 'Start within two years of the permit becoming final (for large projects the permit may set up to five) and finish within four years of starting. Each period can be extended once by two years on application, if the law still allows the project (§ 35).',
        },
        {
          key: 'Start of work',
          value: 'An appeal as a rule does not suspend the permit. If the authority has granted suspensive effect on request, wait until it is final. Notify the start in writing without delay (§§ 37 and 65).',
        },
        {
          key: 'During the shell',
          value: 'After the base slab, have the wall lines set out and confirmed before raising walls. After the external walls, have the heights confirmed before the roof structure (§ 38(2) and (3)).',
        },
        {
          key: 'Completion',
          value: 'Notify in writing without delay. You may then use the building if access, utilities and parking are in place (§ 44). Public buildings, certain commercial buildings and residential complexes of more than six flats need a use permit (§ 45).',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'Where Tyrol departs from the OIB guidelines.',
      cite: [1],
      intro: '§ 43(1) TBV 2026 names the exceptions with each guideline.',
      rows: [
        {
          key: 'Guideline 1',
          value: 'No structural stability requirement for single-storey buildings without habitable rooms and for protective roofs, each up to 15 m² gross floor area.',
        },
        {
          key: 'Guideline 2, fire safety',
          value: 'Free-standing residential buildings of [building class 5](glossary/gebaeudeklasse) with up to six storeys above ground, accessible for firefighting on at least three sides, need only 60 minutes (departing from Table 1b, rows 1.2, 2.2, 4.3 and footnote 5).',
        },
        {
          key: 'Solar PV and care homes',
          value: 'The same item names points 3.5.14 and 3.13, photovoltaics on facades and roofs, and for care homes under point 7.6.3 allows Table 5 only with a cellular structure. The gazette prints the sentence the same way, but it does not clearly say what applies to 3.5.14 and 3.13. Clear this with the authority before planning a PV system.',
        },
        {
          key: 'Guideline 2.2, garages',
          value: 'Departing from point 5.5.2, the additional escape route need not be independent either, and both escape routes may run together.',
        },
        {
          key: 'Guideline 4',
          value: 'Points 2.1.1 and 2.1.5 on the step-free entrance and on ramps and lifts do not apply. Tyrol covers [accessibility](glossary/barrierefreiheit) and access in §§ 24 and 29 TBV. Lifting platforms under § 2(3) of the Tyrolean Lifts Act 2012 carry no floor area requirement.',
        },
        { key: 'Guideline 5', value: 'Point 5, noise from plant that conditions buildings, does not apply.' },
        {
          key: 'Guideline 6',
          value: 'Points 2.2 (buildings without requirements) and 2.3.1 (protected buildings) do not apply. Where new work, conversion or extension creates less than 50 m² of conditioned net floor area, the values of point 4.5.1 must be bettered by at least 24 %, as they must for permit-bound envelope changes that materially affect energy performance (§ 33 TBV).',
        },
      ],
    },
    {
      kind: 'text',
      title: 'Where to look up the zoning.',
      cite: [2, 7],
      paragraphs: [
        'The state’s map service tirisMaps shows the zoning and the spatial planning concept. In the zoning plan the municipality designates each area as building land, open land, special area or reserved area (§ 35 TROG). Ask the municipality whether a development plan sets building lines, building type and heights (§ 54 onwards TROG).',
      ],
    },
  ],
  product:
    '{name} takes the state, building class and uses from your project and answers questions on Tyrolean building law and the OIB guidelines with citations that open in the original.',
  faq: [
    {
      q: 'Which OIB guidelines apply in Tyrol?',
      a: 'Since 16 July 2026, guidelines 1 to 5 in the May 2023 edition and guideline 6 in the September 2025 edition, with the exceptions in § 43 TBV 2026. Procedures pending on 7 July 2026 keep the 2016 technical building rules.',
    },
    {
      q: 'How far from the boundary must a building stand in Tyrol?',
      a: 'Unless the development plan says otherwise, every point of the outer skin keeps at least 0.6 times its height above ground, and at least 4 m. In commercial, industrial and core zones, on open land and on certain special areas 0.4 times and 3 m are enough. Towards some other zonings, for example residential land, 0.6 and 4 m still apply (§ 6(1) TBO). More on setback areas in the glossary.',
    },
    {
      q: 'May a carport or shed stand inside the setback?',
      a: 'Yes, if it only shelters things or animals, averages no more than 2.80 m in height on the boundary side, 3.50 m in commercial and industrial zones, and has no flue outlet inside the setback. An animal shelter may have no other openings to the outside there either, and the exception does not apply where the development plan sets a building limit line. Such structures may cover at most 15 % of the plot area within the setbacks, and half of each shared boundary on each side stays free unless the neighbour agrees (§ 6(4), (5) and (7) TBO).',
    },
    {
      q: 'Does a garden shed need a permit?',
      a: 'Not up to 15 m² of roofed area and 2.80 m height, if it is accessible from the plot or a traffic area on at least three sides (§ 28(3)(f) TBO). The distances in § 6 and the zoning still apply.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['state/salzburg', 'state/vorarlberg', 'state/kaernten', 'glossary/bebauungsplan', 'glossary/abstandsflaechen', 'glossary/einreichplan'],
  sources,
  de,
  en,
} satisfies KnowledgeEntry;
