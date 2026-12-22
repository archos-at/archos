const de = {
  title: 'OIB-Richtlinien: welche Ausgabe gilt in welchem Bundesland?',
  shortTitle: 'OIB-Richtlinien je Bundesland',
  description:
    'Welche Ausgabe der OIB-Richtlinien 1 bis 6 heute in Wien, Niederösterreich und den anderen Bundesländern gilt, seit wann, mit welcher Abweichung und mit Link ins RIS. Auch für einen früheren Stichtag.',
  hero: {
    title: 'OIB-Richtlinien: neun Länder, vier Ausgaben.',
    text: 'Welche OIB-Richtlinie wo gilt, seit wann und aufgrund welcher Bestimmung.',
  },
  answer: {
    title: 'Der heutige Stand.',
    checked: 'Am {date} im RIS nachgelesen.',
    family: 'OIB-Richtlinien 1 bis 5',
    energy: 'OIB-Richtlinie 6, Energieeinsparung und Wärmeschutz',
    edition: 'Ausgabe {edition}',
  },
  map: {
    label: 'Karte: {guidelines} nach Ausgabe am {date}',
    unknown: 'nicht erfasst',
  },
  table: {
    title: 'Alle Bundesländer.',
    text: 'Für ein Verfahren, das schon länger läuft, kann eine frühere Ausgabe maßgeblich sein. Stellen Sie dafür den Stichtag ein.',
    date: 'Stichtag',
    today: 'Heute',
    columns: { territory: 'Bundesland', guidelines: 'Richtlinien', edition: 'Ausgabe', since: 'Gilt seit', provision: 'Bestimmung' },
    to: 'bis',
    source: 'Quelle',
    before: 'Vor dem {date} haben wir den Stand nicht erfasst.',
  },
  deviations: {
    title: 'Abweichungen je Bundesland.',
    text: 'Ein Bundesland kann eine Richtlinie für verbindlich erklären und trotzdem einzelne Punkte ändern. Diese Bestimmungen gehen der Richtlinie vor.',
    current: 'Gilt heute',
    history: 'Davor',
    none: 'In den Verordnungen, die wir gelesen haben, steht keine Abweichung.',
    deviates: 'Abweichend geregelt',
    guideline: 'OIB-Richtlinie {numbers}',
    guidelines: 'OIB-Richtlinien {numbers}',
    period: '{from} bis {to}',
    transition: 'Für Verfahren, die beim Inkrafttreten der Bautechnikverordnung schon anhängig waren, gilt die bisherige Rechtslage (§ 5 Abs. 2 WBTV 2023).',
  },
  names: {
    burgenland: 'Burgenland',
    kaernten: 'Kärnten',
    niederoesterreich: 'Niederösterreich',
    oberoesterreich: 'Oberösterreich',
    salzburg: 'Salzburg',
    steiermark: 'Steiermark',
    tirol: 'Tirol',
    vorarlberg: 'Vorarlberg',
    wien: 'Wien',
  } as Record<string, string>,
  guidelines: {
    title: 'Die Richtlinien.',
    titles: {
      'oib-rl-1': 'Mechanische Festigkeit und Standsicherheit',
      'oib-rl-2': 'Brandschutz',
      'oib-rl-2-1': 'Brandschutz bei Betriebsbauten',
      'oib-rl-2-2': 'Brandschutz bei Garagen, überdachten Stellplätzen und Parkdecks',
      'oib-rl-2-3': 'Brandschutz bei Gebäuden mit einem Fluchtniveau von mehr als 22 m',
      'oib-rl-3': 'Hygiene, Gesundheit und Umweltschutz',
      'oib-rl-4': 'Nutzungssicherheit und Barrierefreiheit',
      'oib-rl-5': 'Schallschutz',
      'oib-rl-6': 'Energieeinsparung und Wärmeschutz',
    } as Record<string, string>,
  },
  reuse: {
    title: 'Diese Daten stehen Ihnen offen.',
    text: 'Verwenden Sie die Tabelle gerne in Ihrem Büro, in der Lehre oder in Ihrer Software. Wir bitten nur um einen Link auf diese Seite.',
    download: 'Als JSON laden',
    note: 'Rechtsverbindlich ist allein das Landesgesetzblatt. Entdecken Sie einen Fehler, schreiben Sie uns, wir korrigieren ihn.',
  },
  faqTitle: 'Häufige Fragen.',
  faqEdition: {
    q: 'Welche OIB-Richtlinien gelten in {name}?',
    a: 'In {name} gelten {groups}. Stand {date}.',
    group: 'die OIB-Richtlinien {numbers} in der Ausgabe {edition} seit {since}',
    groupOne: 'die OIB-Richtlinie {numbers} in der Ausgabe {edition} seit {since}',
  },
  faq: [
    {
      q: 'Sind die OIB-Richtlinien verbindlich?',
      a: 'Erst wenn ein Bundesland sie für verbindlich erklärt. Das Österreichische Institut für Bautechnik gibt sie heraus, und jedes Bundesland übernimmt sie in seiner Verordnung, zu seinem eigenen Zeitpunkt und oft mit Abweichungen. Eine neue Ausgabe gilt deshalb nicht automatisch.',
    },
    {
      q: 'Gilt die Ausgabe 2023 oder schon die Ausgabe 2025?',
      a: 'Das hängt vom Bundesland und von der Richtlinie ab. Mehrere Bundesländer haben aus der Ausgabe September 2025 nur die OIB-Richtlinie 6 übernommen und wenden die Richtlinien 1 bis 5 weiter in einer älteren Ausgabe an. Die Tabelle auf dieser Seite zeigt beides getrennt.',
    },
    {
      q: 'Welche Ausgabe gilt für ein laufendes Verfahren?',
      a: 'Das regeln die Übergangsbestimmungen der jeweiligen Verordnung. In Wien gilt für Verfahren, die beim Inkrafttreten schon anhängig waren, die bisherige Rechtslage. Mit dem Stichtag über der Tabelle sehen Sie, welche Ausgabe an einem früheren Tag in Kraft war.',
    },
    {
      q: 'Darf man von einer OIB-Richtlinie abweichen?',
      a: 'Ja, soweit das Landesrecht es zulässt. Die OIB-Richtlinie 2 verlangt dafür den Nachweis, dass das gleiche Schutzniveau erreicht wird wie bei Anwendung der Richtlinie.',
    },
  ],
  cta: {
    title: 'Ihr Projekt gibt die Ausgabe vor.',
    text: '{name} leitet sie aus dem Standort ab und zitiert den Punkt, der zu Ihrer Frage gehört.',
  },
};

const en: typeof de = {
  title: 'OIB guidelines: which edition applies in which Austrian state?',
  shortTitle: 'OIB guidelines by state',
  description:
    'Which edition of OIB guidelines 1 to 6 applies today in Vienna, Lower Austria and the other Austrian states, since when, with which deviation, and with a link to the law. For earlier dates too.',
  hero: {
    title: 'OIB Guidelines: nine states, four editions.',
    text: 'Which OIB guideline applies where, since when, and under which provision.',
  },
  answer: {
    title: 'As it stands today.',
    checked: 'Read in the Austrian legal information system (RIS) on {date}.',
    family: 'OIB guidelines 1 to 5',
    energy: 'OIB guideline 6, energy saving and thermal insulation',
    edition: '{edition} edition',
  },
  map: {
    label: 'Map: {guidelines} by edition on {date}',
    unknown: 'not recorded',
  },
  table: {
    title: 'All states.',
    text: 'For proceedings that began a while ago, an earlier edition can be the one that counts. Set the date to see it.',
    date: 'Date',
    today: 'Today',
    columns: { territory: 'State', guidelines: 'Guidelines', edition: 'Edition', since: 'Applies since', provision: 'Provision' },
    to: 'to',
    source: 'Source',
    before: 'We have no record for the time before {date}.',
  },
  deviations: {
    title: 'Deviations by state.',
    text: 'A state can make a guideline binding and still change individual points. These provisions take precedence over the guideline.',
    current: 'Applies today',
    history: 'Before that',
    none: 'The regulations we read contain no deviation.',
    deviates: 'Different rules in',
    guideline: 'OIB guideline {numbers}',
    guidelines: 'OIB guidelines {numbers}',
    period: '{from} to {to}',
    transition: 'Proceedings already pending when the building technology regulation came into force follow the previous law (§ 5 (2) WBTV 2023).',
  },
  names: {
    burgenland: 'Burgenland',
    kaernten: 'Carinthia',
    niederoesterreich: 'Lower Austria',
    oberoesterreich: 'Upper Austria',
    salzburg: 'Salzburg',
    steiermark: 'Styria',
    tirol: 'Tyrol',
    vorarlberg: 'Vorarlberg',
    wien: 'Vienna',
  },
  guidelines: {
    title: 'The guidelines.',
    titles: {
      'oib-rl-1': 'Mechanical strength and stability',
      'oib-rl-2': 'Fire safety',
      'oib-rl-2-1': 'Fire safety in commercial and industrial buildings',
      'oib-rl-2-2': 'Fire safety in garages, covered parking spaces and parking decks',
      'oib-rl-2-3': 'Fire safety in buildings with an escape level above 22 m',
      'oib-rl-3': 'Hygiene, health and environmental protection',
      'oib-rl-4': 'Safety in use and accessibility',
      'oib-rl-5': 'Sound insulation',
      'oib-rl-6': 'Energy saving and thermal insulation',
    },
  },
  reuse: {
    title: 'This data is open to you.',
    text: 'Use the table in your office, in teaching or in your software. All we ask for is a link to this page.',
    download: 'Load as JSON',
    note: 'Only the provincial law gazette is legally binding. If you find a mistake, write to us and we will correct it.',
  },
  faqTitle: 'Common questions.',
  faqEdition: {
    q: 'Which OIB guidelines apply in {name}?',
    a: 'In {name}, {groups}. As of {date}.',
    group: 'OIB guidelines {numbers} apply in the {edition} edition since {since}',
    groupOne: 'OIB guideline {numbers} applies in the {edition} edition since {since}',
  },
  faq: [
    {
      q: 'Are the OIB guidelines binding?',
      a: 'Only once a state makes them binding. The Austrian Institute of Construction Engineering (OIB) publishes them, and each state adopts them in its own regulation, at its own time and often with deviations. A new edition therefore does not apply automatically.',
    },
    {
      q: 'Does the 2023 edition apply, or already the 2025 edition?',
      a: 'That depends on the state and on the guideline. Several states have adopted only OIB guideline 6 from the September 2025 edition and still apply an older edition of guidelines 1 to 5. The table on this page shows both separately.',
    },
    {
      q: 'Which edition applies to pending proceedings?',
      a: 'The transitional provisions of each regulation decide. In Vienna, proceedings already pending when the regulation came into force follow the previous law. The date above the table shows which edition was in force on an earlier day.',
    },
    {
      q: 'Is it possible to deviate from an OIB guideline?',
      a: 'Yes, as far as state law allows it. OIB guideline 2 asks for proof that the same level of protection is reached as when the guideline is applied.',
    },
  ],
  cta: {
    title: 'Your project sets the edition.',
    text: '{name} derives it from the site and cites the point that answers your question.',
  },
};

export default { de, en };
