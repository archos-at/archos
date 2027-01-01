const de = {
  title: 'KI für Architekturbüros: Agent und Company Brain',
  description:
    '{name} ist Company Brain und KI-Agent für Architekturbüros. Es arbeitet mit Ihren Projekten, Plänen, Modellen und Entscheidungen, dort, wo Sie gerade sind.',
  hero: {
    title: 'KI für Architekturbüros.\nMit Ihrem Bürowissen.',
    text: '{name} ist das Company Brain Ihres Büros und der KI-Agent, der damit an Ihren Projekten arbeitet, dort, wo Sie gerade sind.',
  },
  landscape: {
    label: 'Das Gedächtnis eines Büros als Landschaft aus Höhenlinien. Pläne, Modelle, Entscheidungen, Protokolle und E-Mails sind Erhebungen darin, die ineinander übergehen.',
    places: ['Pläne', 'Modelle', 'Entscheidungen', 'Protokolle', 'E-Mails'],
  },
  morning: {
    title: 'Ein Vormittag im Büro.',
    moments: [
      { happens: 'Die Statik schickt einen neuen Plan.', answer: '{name} legt ihn neben den letzten und zeigt, was anders ist.', drawing: ['Neuer Stand', 'Letzter Stand', 'Anders'] },
      { happens: 'Jemand fragt, warum die Loggia so tief ist.', answer: 'Die Bauherrschaft wollte es so. Es steht im Protokoll vom 12. März.', drawing: ['Protokoll, 12. März'] },
      { happens: 'Sie brauchen den Anschluss an die Fassade.', answer: 'Ihr Büro hat ihn schon einmal gelöst. Hier ist das Blatt.', drawing: ['Fassadenanschluss'] },
      { happens: 'Am Freitag wird eingereicht.', answer: 'Was nicht passt, ist im Plan markiert.', drawing: ['Passt nicht'] },
    ],
    close: 'Gesucht hat an diesem Vormittag niemand.',
  },
  growth: {
    title: 'Mit jedem Projekt\nweiß Ihr Büro mehr.',
    text: 'Was einmal geklärt ist, bleibt geklärt. Wer neu ins Projekt kommt, fragt {name} und ist im Bild.',
    first: 'Erstes Projekt',
    latest: 'Heute',
  },
  meaning: {
    title: 'Was ist ein Company Brain?',
    text: 'Ein Company Brain ist das gemeinsame Gedächtnis eines Büros, mit dem eine KI arbeiten kann. Es entsteht aus der Arbeit an den Projekten, aus Plänen, Modellen, Protokollen, E-Mails und Entscheidungen, und gehört dem ganzen Team.',
    items: [
      { key: 'Büroserver', value: 'Findet, was jemand am Dateinamen erkennt.' },
      { key: 'Wiki', value: 'Stimmt, solange es jemand pflegt.' },
      { key: 'Chat-Assistent', value: 'Bleibt beim Gespräch mit einer Person.' },
      { key: 'Company Brain', value: 'Wächst mit, weil das Büro darin arbeitet.' },
    ],
  },
  trust: {
    title: 'Ein Gedächtnis, dem Sie trauen können.',
    postLink: 'Im Blog: Sechs Fragen an jedes Werkzeug',
    items: [
      { title: 'Belegt, nicht behauptet', text: 'Jede Antwort nennt Protokoll, Seite oder Blatt. Was {name} nicht belegen kann, gibt es nicht als Tatsache aus.' },
      { title: 'Nichts ohne Sie', text: 'Was {name} vorschlägt, ändert im Projekt nichts, bis eine Person es bestätigt.' },
      { title: 'Ihr Wissen bleibt Ihres', text: 'Kein anderes Büro sieht Ihre Unterlagen, und kein KI-Modell wird damit trainiert.' },
    ],
  },
  offices: {
    title: 'Für Büros, die vorne mitplanen.',
    text: '{name} entsteht gemeinsam mit Architektur- und Planungsbüros, die es im Projektalltag einsetzen.',
    logosLabel: 'Pilotbüros',
  },
  faqTitle: 'Häufige Fragen.',
  faq: [
    {
      q: 'Was macht ein KI-Agent im Architekturbüro?',
      a: 'Er beantwortet Fragen und erledigt Aufgaben. {name} sucht die Unterlagen dazu heraus, vergleicht Planstände, schreibt Protokolle und Berichte, auch als Word-, Excel-, PowerPoint- oder PDF-Datei, zeichnet Skizzen und Diagramme und legt Aufgaben an. Die Quellen stehen dabei, die Entscheidung bleibt bei Ihnen.',
    },
    {
      q: 'Müssen wir unsere Ablage umstellen?',
      a: 'Nein. Sie laden Ordner so hoch, wie sie auf Ihrem Server liegen, samt Unterordnern. {name} findet nach dem, was in den Unterlagen steht, und braucht dafür keine neue Struktur.',
    },
    {
      q: 'Was unterscheidet {name} von ChatGPT?',
      a: 'ChatGPT ist ein allgemeiner Assistent. {name} ist der gemeinsame Workspace eines Architekturbüros. Es liest Pläne und IFC-Modelle, arbeitet mit der aktuellen Fassung jedes Dokuments und antwortet allen im Projekt aus denselben Unterlagen. Wer lieber in ChatGPT oder Claude bleibt, verbindet {name} dort als MCP-Server.',
    },
    {
      q: 'Erzeugt {name} Entwürfe?',
      a: 'Nein. Entwurf, Haltung und Gestaltung bleiben bei Ihnen. {name} übernimmt die Arbeit rund um die Planung: suchen, vergleichen, prüfen und vorbereiten.',
    },
    {
      q: 'Welche Unterlagen kann {name} lesen?',
      a: 'PDF, Word, Excel und PowerPoint, DXF-Zeichnungen sowie IFC-Modelle, einzeln, als Ordner oder als ZIP-Archiv. Auch ein Outlook-Archiv lässt sich importieren, sobald es für Ihr Büro freigeschaltet ist.',
    },
    {
      q: 'Kann {name} in Plänen und Modellen messen?',
      a: 'Ja. Auf einem PDF-Plan findet {name} die Räume und misst Abstände und Flächen, sobald Sie den Maßstab bestätigt haben. Diese Messung schalten wir je Büro frei. Im IFC-Modell misst es Bauteile und Raumhöhen, im DXF-Lageplan die Abstände zur Grundgrenze. Was Sie einreichen, prüfen Sie nach.',
    },
    {
      q: 'Wird mit unseren Daten ein KI-Modell trainiert?',
      a: 'Nein. Weder Fragen noch Antworten noch hochgeladene Unterlagen werden zum Training von KI-Modellen verwendet. Einzelheiten stehen auf der Seite Datensicherheit.',
    },
    {
      q: 'In welchen Ländern funktioniert {name}?',
      a: 'Pläne, Modelle, Unterlagen und Bürowissen nutzt {name} in jedem Land. Die Rechtstexte decken heute Österreich ab.',
    },
  ],
  cta: {
    title: '{name} an Ihrem Projekt sehen.',
    text: 'Bringen Sie die Frage mit, für die im Büro sonst immer dieselbe Person angerufen wird.',
  },
};

const en: typeof de = {
  title: 'AI for architecture firms: agent and company brain',
  description:
    '{name} is the company brain and AI agent for architecture firms. It works with your projects, plans, models and decisions, wherever you are working.',
  hero: {
    title: 'AI for architecture firms.\nWith your knowledge.',
    text: '{name} is the company brain of your firm and the AI agent that uses it to work on your projects, wherever you are.',
  },
  landscape: {
    label: 'The memory of a firm as a landscape of contour lines. Plans, models, decisions, minutes and emails are hills in it that run into each other.',
    places: ['Plans', 'Models', 'Decisions', 'Minutes', 'Emails'],
  },
  morning: {
    title: 'A morning at the office.',
    moments: [
      { happens: 'The structural engineer sends a new plan.', answer: '{name} lays it next to the last one and shows what is different.', drawing: ['New revision', 'Last revision', 'Different'] },
      { happens: 'Someone asks why the loggia is so deep.', answer: 'The client wanted it that way. It is in the minutes of 12 March.', drawing: ['Minutes, 12 March'] },
      { happens: 'You need the junction with the facade.', answer: 'Your firm has solved it before. Here is the sheet.', drawing: ['Facade junction'] },
      { happens: 'The submission is due on Friday.', answer: 'What does not fit is marked on the plan.', drawing: ['Does not fit'] },
    ],
    close: 'Nobody searched for anything that morning.',
  },
  growth: {
    title: 'With every project\nyour firm knows more.',
    text: 'What has been settled once stays settled. Anyone who joins the project asks {name} and is up to date.',
    first: 'First project',
    latest: 'Today',
  },
  meaning: {
    title: 'What is a company brain?',
    text: 'A company brain is the shared memory of a firm that an AI can work with. It grows out of the work on projects, from plans, models, minutes, emails and decisions, and belongs to the whole team.',
    items: [
      { key: 'File server', value: 'Finds what someone recognises by its file name.' },
      { key: 'Wiki', value: 'Is right as long as someone maintains it.' },
      { key: 'Chat assistant', value: 'Stays with the conversation of one person.' },
      { key: 'Company brain', value: 'Grows with the firm, because the firm works in it.' },
    ],
  },
  trust: {
    title: 'A memory you can trust.',
    postLink: 'On the blog: six questions for any tool',
    items: [
      { title: 'Cited, not claimed', text: 'Every answer names the minutes, page or sheet. What {name} cannot back up, it does not present as fact.' },
      { title: 'Nothing without you', text: 'What {name} suggests changes nothing in the project until a person confirms it.' },
      { title: 'Your knowledge stays yours', text: 'No other firm sees your documents, and no AI model is trained on them.' },
    ],
  },
  offices: {
    title: 'For firms that plan ahead.',
    text: '{name} is built together with architecture and planning firms that use it in their daily project work.',
    logosLabel: 'Pilot firms',
  },
  faqTitle: 'Frequently asked questions.',
  faq: [
    {
      q: 'What does an AI agent do in an architecture firm?',
      a: 'It answers questions and gets tasks done. {name} finds the documents, compares drawing revisions, writes minutes and reports, also as Word, Excel, PowerPoint or PDF files, draws sketches and diagrams, and creates tasks. It names its sources, and the decision stays with you.',
    },
    {
      q: 'Do we have to reorganise our files?',
      a: 'No. You upload folders as they sit on your server, subfolders included. {name} finds things by what the documents say and needs no new structure for it.',
    },
    {
      q: 'How is {name} different from ChatGPT?',
      a: 'ChatGPT is a general assistant. {name} is the shared workspace of an architecture firm. It reads plans and IFC models, works with the current revision of every document and answers everyone on the project from the same documents. If you prefer to stay in ChatGPT or Claude, connect {name} there as an MCP server.',
    },
    {
      q: 'Does {name} generate designs?',
      a: 'No. Design, judgement and form stay with you. {name} takes over the work around planning: searching, comparing, checking and preparing.',
    },
    {
      q: 'Which documents can {name} read?',
      a: 'PDF, Word, Excel and PowerPoint files, DXF drawings and IFC models, one by one, as folders or as ZIP archives. An Outlook archive can be imported, too, once it is switched on for your firm.',
    },
    {
      q: 'Can {name} measure in plans and models?',
      a: 'Yes. On a PDF plan, {name} finds the rooms and measures distances and areas once you have confirmed the scale. We switch this on for each firm. In an IFC model it measures elements and room heights, in a DXF site plan the distances to the boundary. What you submit, you check yourself.',
    },
    {
      q: 'Is an AI model trained on our data?',
      a: 'No. Neither questions, answers nor uploaded documents are used to train AI models. The details are on the data security page.',
    },
    {
      q: 'In which countries does {name} work?',
      a: '{name} works with plans, models, documents and office knowledge in any country. The legal texts cover Austria today.',
    },
  ],
  cta: {
    title: 'See {name} on your project.',
    text: 'Bring the question for which everyone at the office calls the same person.',
  },
};

export default { de, en };
