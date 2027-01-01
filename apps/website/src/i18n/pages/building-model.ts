const de = {
  title: 'KI-Agent für Archicad und BIM-Modelle',
  shortTitle: 'KI im BIM-Modell',
  description:
    '{name} baut den KI-Agenten für Archicad und BIM-Modelle, dem Büros vertrauen können: mit Prüfungen für Baurecht, Geometrie und Bürostandard nach jedem Schritt.',
  hero: {
    title: 'KI, der Sie Ihr Modell\nanvertrauen können.',
    text: 'KI-Agenten bearbeiten inzwischen Gebäudemodelle, auch in Archicad. Verlassen kann man sich darauf noch nicht. Wir bauen die Prüfungen, die das ändern.',
  },
  flow: {
    drawing: 'Viele Linien laufen von links durch fünf Prüfungen. Die roten bleiben an einer Prüfung hängen, die übrigen kommen rechts geordnet an',
    from: 'Was die KI ändern will',
    to: 'Was in Ihr Modell kommt',
    gates: ['Zulassen', 'Prüfen', 'Nachmessen', 'Festhalten', 'Sie entscheiden'],
  },
  problem: {
    title: 'Was richtig aussieht,\nist im Modell oft falsch.',
    lead: 'Und niemand sagt es der KI.',
    text: 'Wer eine KI programmieren lässt, hat Prüfungen, die sofort melden, was nicht zusammenpasst. Sie liest die Meldung und korrigiert sich. In der Architektur merken Menschen, ob ein Plan stimmt, oft erst Wochen später: die Projektleitung, die Fachplaner:innen, die Behörde.',
    postLink: 'Im Blog: Drei KIs ändern dasselbe Haus',
    figures: [
      {
        value: '3,4 %',
        text: 'der Änderungen an Gebäudemodellen löste das beste von sieben KI-Modellen vollständig richtig.',
        source: { text: 'Benchmark BIM-Edit, Juni 2026', href: 'https://arxiv.org/abs/2606.20146' },
      },
      {
        value: '79 → 87 %',
        text: 'So stieg die Quote eines anderen KI-Modells, als es gegen vier feste Prüfungen lernte, gemessen an eigenen Aufgaben der Forschungsgruppe.',
        source: { text: 'IfcGym, November 2026', href: 'https://arxiv.org/abs/2611.22307' },
      },
    ],
  },
  stages: {
    title: 'Fünf Stufen für jede Änderung:\ndaran bauen wir.',
    text: 'Heute zeigt Ihnen {name} in Archicad jede Änderung, bevor sie geschieht, ändert erst auf Ihr Ja und misst am Modell nach. Die übrigen Prüfungen kommen dazu. Je früher eine Stufe einen Fehler abfängt, desto weniger bleibt für Sie zu prüfen.',
    by: 'Es prüft',
    items: [
      {
        title: 'Falsches gar nicht erst zulassen.',
        text: '{name} kann nur, was Ihr Büro erlaubt. Tragende Wände sind gesperrt, und neue Wände bekommen einen Aufbau aus Ihrem Katalog.',
        by: 'Code',
      },
      {
        title: 'Bei jedem Schritt prüfen.',
        text: 'Geändert wird zuerst eine Kopie. Nach jedem Schritt laufen dort Prüfungen für Baurecht, Geometrie und Bürostandard, und {name} korrigiert sich, bis alles passt.',
        by: 'Code',
      },
      {
        title: 'Das Ergebnis nachmessen.',
        text: 'Waren 14 Wände angekündigt, dürfen sich nur diese 14 geändert haben. Alles andere wird zurückgenommen. Nach dem Übernehmen misst {name} noch einmal am echten Modell.',
        by: 'Code',
      },
      {
        title: 'Hinweise festhalten.',
        text: 'Die Bauherrschaft will keine Sichtbetondecken. So etwas lässt sich nicht messen. Es bleibt als Notiz am Projekt und zählt nie als Prüfergebnis.',
        by: 'KI, nur als Hinweis',
      },
      {
        title: 'Sie entscheiden.',
        text: 'Sie lesen in Worten, was sich ändert und warum. Sie nehmen alles an, lassen einzelne Bauteile aus oder verwerfen es.',
        by: 'Sie',
      },
    ],
  },
  rule: {
    title: 'Aus Ihrer Korrektur\nwird eine Prüfung.',
    lead: 'Trennwände enden am Pfeiler, nie im Fenster.',
    text: 'Korrigieren Sie immer wieder dasselbe, schlägt {name} die Regel dazu vor. Sie bestätigen sie, und ab dann prüft der Code. So lernt das System mit jedem Projekt dazu, und das Wissen bleibt im Büro.',
  },
  autonomy: {
    title: 'Autonomie kommt mit Vertrauen.',
    text: 'Dass ein Mensch jede Änderung freigibt, ist der Anfang. Wie selbstständig {name} arbeitet, richtet sich bei jeder Aufgabe danach, was dort nachweislich gelingt. Ein Fehler stuft die Aufgabe zurück, wie bei neuen Kolleg:innen im Büro.',
    levels: [
      { title: 'Fragen beantworten', agent: '{name} liest das Modell und antwortet mit Quellen.', person: 'Sie fragen.' },
      { title: 'Vorschlagen', agent: '{name} legt eine geprüfte Änderung vor.', person: 'Sie geben jede Änderung frei.' },
      { title: 'Ausführen und berichten', agent: '{name} führt geprüfte Änderungen selbst aus.', person: 'Sie lesen den Bericht und können jede zurücknehmen.' },
      { title: 'Mitarbeiten', agent: 'Sie zeichnen, {name} führt Beschriftung und Bemaßung nach und meldet Abweichungen.', person: 'Sie sehen eine Zusammenfassung.' },
    ],
  },
  checks: {
    title: 'Das Vertrauen steckt in den Prüfungen.',
    lead: 'Sie sind Code. Dasselbe Modell ergibt jedes Mal dasselbe Ergebnis.',
    text: 'Kommt ein besseres KI-Modell, arbeitet es darin sofort besser. Die Prüfungen und das Wissen Ihres Büros bleiben.',
    law: { key: 'Baurecht', value: 'Bauordnung und OIB-Richtlinien in der Ausgabe, die am Standort gilt.' },
    geometry: { key: 'Geometrie', value: 'Fenster bleiben in ihrer Wand, Anschlüsse verbunden, Räume geschlossen.' },
    standard: { key: 'Bürostandard', value: 'Aufbautenkatalog, Nummern, Raumstempel, Ebenen und Schriften.' },
    decisions: { key: 'Entscheidungen', value: 'Hat die Bauphysik einen Aufbau freigegeben und ändert ihn später jemand, meldet sich {name}.' },
  },
  orders: {
    title: 'Was Sie {name} anvertrauen.',
    text: 'Jeder Auftrag bringt mit, was Büro und Projekt schon wissen, und nimmt denselben Weg durch die fünf Stufen.',
    columns: { say: 'Ihr Auftrag', takes: '{name} nimmt dazu', checks: 'Geprüft wird' },
    rows: [
      { say: 'Führ im Einreichplan Raumstempel und Bemaßung nach.', takes: 'Das aktuelle Modell und die Planvorlage Ihres Büros', checks: 'Text gegen Modellwert, Überdeckungen, Schriften und Ebenen' },
      { say: 'Kennzeichne Abbruch und Neubau für den Auswechslungsplan.', takes: 'Den bewilligten Stand und den aktuellen', checks: 'Jedes Bauteil ist Bestand, Abbruch oder Neubau' },
      { say: 'Stell die Fluchttüren auf die Breite, die hier gilt.', takes: 'OIB-Richtlinie 4 und das Brandschutzkonzept', checks: 'Nutzbare Breite jeder Tür am Fluchtweg' },
      { say: 'Leg das Modell für den Wettbewerb an.', takes: 'Raumprogramm, Grundstück und Ihre Bürovorlage', checks: 'Flächen gegen das Raumprogramm, Räume geschlossen' },
    ],
  },
  faqTitle: 'Häufige Fragen.',
  faq: [
    {
      q: 'Kann KI ein BIM-Modell ändern?',
      a: 'Ja. CAD-Programme wie Archicad lassen sich von außen steuern, und KI-Modelle können IFC-Dateien bearbeiten. Im Benchmark BIM-Edit vom Juni 2026 löste aber keines von sieben KI-Modellen mehr als 3,4 Prozent der Aufgaben vollständig. Entscheidend ist deshalb, wie eine Änderung geprüft wird.',
    },
    {
      q: 'Wie prüft {name} eine Änderung am Modell?',
      a: 'Heute zeigt {name} jede Änderung mit den Werten vorher und nachher, soweit Archicad sie vorab ausprobieren kann, und liest das Ergebnis nach dem Übernehmen aus dem Modell zurück. Wir bauen das zu fünf Stufen aus: {name} kann nur wählen, was das Büro erlaubt. Auf einer Kopie laufen nach jedem Schritt Prüfungen für Baurecht, Geometrie und Bürostandard. Danach wird das Ergebnis mit dem angekündigten Umfang verglichen. Was sich nicht prüfen lässt, steht als Hinweis dabei. Zuletzt entscheidet ein Mensch.',
    },
    {
      q: 'Warum prüft die KI sich nicht einfach selbst?',
      a: 'Ein KI-Modell, das seine eigene Arbeit bewertet, kann sich irren, und es irrt sich nicht jedes Mal gleich. Deshalb sind die Prüfungen in {name} Code. Das KI-Modell liest die Befunde und korrigiert sich, das Prüfergebnis liefert es nie.',
    },
    {
      q: 'Ändert {name} das Modell ohne mich?',
      a: 'Am Anfang nie. Jede Änderung liegt geprüft vor, und Sie geben sie frei. Hat sich {name} bei einer Aufgabe bewährt, kann Ihr Büro sie zum selbstständigen Ausführen freischalten. Sie bekommen dann einen Bericht und können jede Änderung zurücknehmen.',
    },
    {
      q: 'Mit welchen Programmen arbeitet {name} zusammen?',
      a: 'Im CAD beginnen wir mit Archicad. IFC-Modelle liest {name} aus jedem Programm, das IFC exportiert, etwa Archicad, Revit, Allplan und Vectorworks.',
    },
    {
      q: 'Wann kann unser Büro damit arbeiten?',
      a: 'Wir bauen die Arbeit im Modell gerade und holen Büros dazu, die sie mit uns an echten Aufgaben schärfen. In der Demo sehen Sie, wo wir stehen. Projektwissen, Planvergleich und Modellprüfung nutzen Büros schon heute in {name}.',
    },
  ],
  cta: {
    title: 'Bauen Sie mit.',
    text: 'Bringen Sie ein Modell mit und die Änderung, die Sie heute keiner KI anvertrauen würden.',
  },
  trademarks: 'Archicad, Revit, Allplan und Vectorworks sind Marken ihrer jeweiligen Inhaber.',
};

const en: typeof de = {
  title: 'AI agent for Archicad and BIM models',
  shortTitle: 'AI in the BIM model',
  description:
    '{name} is building the AI agent for Archicad and BIM models that offices can trust, with checks for building law, geometry and office standard after every step.',
  hero: {
    title: 'AI you can trust\nwith your model.',
    text: 'AI agents can already edit building models, in Archicad too. You cannot rely on them yet. We are building the checks that change that.',
  },
  flow: {
    drawing: 'Many lines run from the left through five checks. The red ones stop at a check, the others arrive in order on the right',
    from: 'What the AI wants to change',
    to: 'What goes into your model',
    gates: ['Allow', 'Check', 'Measure', 'Note', 'You decide'],
  },
  problem: {
    title: 'What looks right\nis often wrong in the model.',
    lead: 'And nobody tells the AI.',
    text: 'If you let an AI write software, there are checks that report at once what does not fit together. It reads the report and corrects itself. In architecture it is people who notice whether a drawing is right, often weeks later: the project lead, the consultants, the authority.',
    postLink: 'On the blog: three AIs change the same house',
    figures: [
      {
        value: '3.4%',
        text: 'of the changes to building models were solved completely by the best of seven AI models.',
        source: { text: 'BIM-Edit benchmark, June 2026', href: 'https://arxiv.org/abs/2606.20146' },
      },
      {
        value: '79 → 87%',
        text: 'This is how the rate of another AI model rose once it learned against four fixed checks, measured on the research group’s own tasks.',
        source: { text: 'IfcGym, November 2026', href: 'https://arxiv.org/abs/2611.22307' },
      },
    ],
  },
  stages: {
    title: 'Five stages for every change:\nthat is what we are building.',
    text: 'Today, {name} in Archicad shows you every change before it happens, changes the model only on your yes and measures the result in it. The remaining checks are on their way. The earlier a stage catches a mistake, the less is left for you to check.',
    by: 'Checked by',
    items: [
      {
        title: 'Rule out what is wrong.',
        text: '{name} can only do what your office allows. Load-bearing walls are locked, and new walls get a build-up from your catalogue.',
        by: 'Code',
      },
      {
        title: 'Check at every step.',
        text: 'A copy is changed first. After every step, checks for building law, geometry and office standard run there, and {name} corrects itself until everything fits.',
        by: 'Code',
      },
      {
        title: 'Measure the result.',
        text: 'If 14 walls were announced, only those 14 may have changed. Everything else is taken back. Once the change is applied, {name} measures again in the real model.',
        by: 'Code',
      },
      {
        title: 'Keep the hints.',
        text: 'The client does not want exposed concrete ceilings. That cannot be measured. It stays as a note on the project and never counts as a check result.',
        by: 'AI, as a hint only',
      },
      {
        title: 'You decide.',
        text: 'You read in words what changes and why. You accept it all, leave out single elements or discard it.',
        by: 'You',
      },
    ],
  },
  rule: {
    title: 'Your correction\nbecomes a check.',
    lead: 'Partitions end at a pier, never in a window.',
    text: 'If you keep making the same correction, {name} proposes the rule for it. You confirm it, and from then on code checks it. The system learns with every project, and the knowledge stays in the office.',
  },
  autonomy: {
    title: 'Autonomy comes with trust.',
    text: 'A person approving every change is the beginning. How independently {name} works depends, for each task, on what has been shown to succeed there. A mistake moves the task back a step, as with a new colleague in the office.',
    levels: [
      { title: 'Answer questions', agent: '{name} reads the model and answers with sources.', person: 'You ask.' },
      { title: 'Propose', agent: '{name} presents a checked change.', person: 'You approve every change.' },
      { title: 'Carry out and report', agent: '{name} carries out checked changes itself.', person: 'You read the report and can take back any of them.' },
      { title: 'Work alongside', agent: 'You draw, {name} updates labels and dimensions and reports deviations.', person: 'You see a summary.' },
    ],
  },
  checks: {
    title: 'The trust is in the checks.',
    lead: 'They are code. The same model gives the same result every time.',
    text: 'When a better AI model comes along, it works better in them at once. The checks and the knowledge of your office stay.',
    law: { key: 'Building law', value: 'The building code and the OIB Guidelines in the edition that applies on site.' },
    geometry: { key: 'Geometry', value: 'Windows stay in their wall, junctions stay joined, rooms stay closed.' },
    standard: { key: 'Office standard', value: 'Catalogue of build-ups, numbering, room stamps, layers and fonts.' },
    decisions: { key: 'Decisions', value: 'If the building physicist has approved a build-up and someone changes it later, {name} speaks up.' },
  },
  orders: {
    title: 'What you entrust to {name}.',
    text: 'Every request brings along what the office and the project already know, and passes the same five stages.',
    columns: { say: 'Your request', takes: '{name} takes', checks: 'What is checked' },
    rows: [
      { say: 'Update room stamps and dimensions in the submission drawing.', takes: 'The current model and your office’s drawing template', checks: 'Text against the model, overlaps, fonts and layers' },
      { say: 'Mark demolition and new work for the amendment drawing.', takes: 'The approved state and the current one', checks: 'Every element is existing, demolished or new' },
      { say: 'Set the escape doors to the width that applies here.', takes: 'OIB Guideline 4 and the fire safety concept', checks: 'The clear width of every door on the escape route' },
      { say: 'Set up the model for the competition.', takes: 'The brief, the site and your office template', checks: 'Areas against the brief, rooms closed' },
    ],
  },
  faqTitle: 'Common questions.',
  faq: [
    {
      q: 'Can AI change a BIM model?',
      a: 'Yes. CAD programs such as Archicad can be controlled from outside, and AI models can edit IFC files. In the BIM-Edit benchmark of June 2026, however, none of seven AI models solved more than 3.4 percent of the tasks completely. What matters is how a change is checked.',
    },
    {
      q: 'How does {name} check a change to the model?',
      a: 'Today, {name} shows every change with the values before and after, as far as Archicad can try it out beforehand, and reads the result back from the model once it is applied. We are extending this to five stages: {name} can only choose what the office allows. On a copy, checks for building law, geometry and office standard run after every step. Then the result is compared with the announced scope. What cannot be checked is added as a hint. In the end a person decides.',
    },
    {
      q: 'Why does the AI not simply check itself?',
      a: 'An AI model that judges its own work can be wrong, and it is not wrong the same way every time. That is why the checks in {name} are code. The AI model reads the findings and corrects itself, it never supplies the check result.',
    },
    {
      q: 'Does {name} change the model without me?',
      a: 'Never at the start. Every change is presented checked, and you approve it. Once {name} has proved itself at a task, your office can let it carry that task out on its own. You then get a report and can take back any change.',
    },
    {
      q: 'Which programs does {name} work with?',
      a: 'In CAD we are starting with Archicad. {name} reads IFC models from every program that exports IFC, such as Archicad, Revit, Allplan and Vectorworks.',
    },
    {
      q: 'When can our office work with it?',
      a: 'We are building the work in the model right now and are bringing in offices that sharpen it with us on real tasks. In the demo you see where we stand. Offices already use project knowledge, plan comparison and model checks in {name} today.',
    },
  ],
  cta: {
    title: 'Build it with us.',
    text: 'Bring a model and the change you would not trust to any AI today.',
  },
  trademarks: 'Archicad, Revit, Allplan and Vectorworks are trademarks of their respective owners.',
};

export default { de, en };
