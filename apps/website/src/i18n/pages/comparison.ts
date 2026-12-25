const CHATGPT_TRAINING = 'https://help.openai.com/en/articles/5722486-how-your-data-is-used-to-improve-model-performance';
const CLAUDE_TRAINING = 'https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training';
const CLAUDE_TRAINING_TEAMS = 'https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training';
const BAUKI_PRIVACY = 'https://bauki.eu/datenschutz.html';

const de = {
  title: 'KI-Tools für Architekturbüros: 13 im Vergleich',
  description:
    'Welche KI für welche Aufgabe im Architekturbüro? 13 Programme, zehn Aufgaben. Baurecht, eigene Daten, Räume, Modelle und Planstände zusammen deckt nur eines ab.',
  hero: {
    title: 'Sechs Aufgaben.\nEin Programm.',
    text: '{name} liest Ihr ganzes Projekt und misst in Plan und Modell. Von 13 verglichenen Programmen deckt nur {name} alle sechs roten Aufgaben ab. DWG kommt. Zwei Aufgaben übernimmt {name} nicht. Auch das steht hier.',
  },
  drawing: {
    label: 'Dreizehn Programme und zehn Aufgaben als Gewebe. Wo ein Programm eine Aufgabe übernimmt, liegt sein Faden oben. Der rote gehört {name}. Nur er liegt über den ersten sechs Aufgaben durchgehend oben.',
    together: 'Alle sechs: nur {name}',
    whole: 'Abgedeckt',
    partly: 'Zum Teil',
    coming: 'Kommt',
    note: 'Angaben der Anbieter, Stand 25.\u00a0Dezember 2026',
  },
  table: {
    open: 'Als Tabelle',
    caption: 'Welches der 13 Programme welche der zehn Aufgaben abdeckt. Jede Angabe führt zur Seite des Anbieters.',
    columns: ['Programm', 'Aufgabe', 'Angabe', 'Quelle', 'Stand'],
    unstated: 'Keine Angabe',
    no: 'Nein',
    downloads: 'Zum Weiterverwenden:',
  },
  tasks: {
    title: 'Welches wofür.',
    lead: 'Beginnen Sie bei der Aufgabe, nicht beim Programm.',
    text: 'Jeder Name führt auf die Seite, auf der es der Anbieter selbst sagt.',
    partly: 'zum Teil',
    coming: 'kommt',
    names: {
      'law-at': 'Baurecht Österreich',
      'law-de': 'Baurecht Deutschland',
      documents: 'Eigene Unterlagen',
      measuring: 'Räume und Maße',
      dwg: 'DWG',
      'model-check': 'Modelle prüfen',
      'plan-comparison': 'Pläne vergleichen',
      rendering: 'Visualisieren',
      tendering: 'Ausschreiben',
      writing: 'Schreiben',
    },
    advice: {
      'law-at':
        '{name} liest die Bauvorschriften aller neun Länder und die OIB-Richtlinien und zeigt die Stelle im Original, im selben Projekt wie Plan und Modell. Genjus KI ist für juristische Arbeit gemacht und bringt Gerichtsentscheidungen und Kommentare mit.',
      'law-de':
        'Für ein Projekt in Deutschland nehmen Sie eines dieser fünf. Die deutschen Gesetze hat {name} noch nicht.',
      documents:
        '{name} liest das ganze Projekt, nicht nur die Datei, die Sie gerade hochladen: Ordner, Pläne, Modelle, Office-Dateien und E-Mails. Es antwortet aus dem neuesten Planstand und zeigt zu jeder Antwort die Stelle. Fragen zu hochgeladenen Dateien beantworten die meisten anderen auch. Arbeitet Ihr Büro ganz in SharePoint und Teams, liegt Microsoft Copilot nahe.',
      measuring:
        '{name} findet auf dem Plan die Räume und misst Abstände und Flächen, sobald Sie den Maßstab bestätigt haben. Im IFC-Modell misst es Bauteile und Raumhöhen, im DXF-Lageplan die Abstände zur Grundgrenze. BauKI ermittelt Flächen und Mengen aus Plan oder Modell. Solibri misst im Modell.',
      dwg: 'BauKI liest DWG in seiner Windows-App. Solibri importiert daraus die 3D-Geometrie. {name} liest heute PDF, IFC und DXF. DWG kommt.',
      'model-check':
        '{name} prüft Modelle gegen die Vorgaben des Projekts und das Baurecht. Solibri ist das Fachprogramm dafür: vorgefertigte und eigene Regeln, Kollisionen, IDS.',
      'plan-comparison':
        '{name} legt zwei Planstände übereinander und sagt in Worten, was sich geändert hat. Der Planprüfer von reiner.ai vergleicht Pläne nach Kriterien, die Sie vorgeben.',
      rendering:
        '{name} zeigt Ihr Modell in 3D und zeichnet Skizzen und Diagramme, macht aber keine Renderings. Veras macht sie aus Skizze, Bild oder Modell, auch direkt in Archicad und Revit. BauKI macht aus Foto oder Skizze ein Bild und setzt ein IFC-Modell an die wirkliche Adresse. ChatGPT und Microsoft Copilot erzeugen Bilder aller Art. Claude und Gemini Notebook zeichnen Diagramme, Solibri zeigt Modelle in 3D.',
      tendering:
        'reiner.ai prüft Leistungsverzeichnisse, Angebote und Schlussrechnungen. BauKI bearbeitet Leistungsverzeichnisse im GAEB-Format. Bei {name} gehört das nicht dazu.',
      writing:
        '{name} schreibt Protokolle, Aktenvermerke und Berichte aus den Unterlagen des Projekts, auf Wunsch als Word-, Excel-, PowerPoint- oder PDF-Datei. Für Texte ohne Bezug zu einem Projekt sind ChatGPT, Claude und Microsoft Copilot gemacht.',
    },
  },
  together: {
    title: 'Ein Programm.\nOder drei.',
    lead: 'Ohne {name} brauchen Sie für dieselben sechs Aufgaben drei Programme aus diesem Vergleich: Genjus KI, Solibri und reiner.ai. Gemessen wird dann nur im Modell.',
    counts: {
      own: 'der sechs Aufgaben deckt {name} ab',
      next: 'die nächsten beiden, dazu deutsches statt österreichisches Baurecht',
      others: 'höchstens jedes andere',
    },
    outlook: 'Als Nächstes arbeitet {name} im Modell selbst, zuerst in Archicad.',
    outlookLink: 'Woran wir bauen',
  },
  data: {
    title: 'Ob Ihre Eingaben ins Training gehen,\nentscheidet oft der Tarif.',
    items: [
      {
        key: 'ChatGPT',
        text: 'In den Tarifen für Einzelpersonen, etwa Free, Plus und Pro, können Ihre Inhalte ins Training gehen, bis Sie es in den Einstellungen abschalten. Gespräche, zu denen Sie Feedback geben, können trotzdem genutzt werden. In Business und Enterprise ist das Training standardmäßig aus.',
        sources: [{ text: 'OpenAI', href: CHATGPT_TRAINING }],
      },
      {
        key: 'Claude',
        text: 'In den Tarifen für Einzelpersonen entscheiden Sie in den Einstellungen, ob Ihre Gespräche ins Training gehen. Davon ausgenommen sind etwa Feedback und Gespräche, die zur Sicherheitsprüfung markiert werden. In Team und Enterprise ist das Training standardmäßig aus.',
        sources: [
          { text: 'Anthropic, Einzelpersonen', href: CLAUDE_TRAINING },
          { text: 'Anthropic, Unternehmen', href: CLAUDE_TRAINING_TEAMS },
        ],
      },
      {
        key: 'BauKI',
        text: 'Speichert in Frankfurt, rechnet nach eigener Angabe nur in der EU und trainiert nicht mit Ihren Daten.',
        sources: [{ text: 'BauKI UG', href: BAUKI_PRIVACY }],
      },
    ],
    own: {
      key: '{name}',
      text: 'Speichert Workspace und Projektdaten in Wien und trainiert nicht mit Ihren Daten. Die Anmeldung und die Anfragen an die KI-Modelle können aber auch außerhalb der EU verarbeitet werden.',
      link: 'Datensicherheit',
    },
  },
  method: {
    title: 'So haben wir verglichen.',
    items: [
      {
        key: 'Grundlage',
        text: 'Die öffentlichen Seiten der Anbieter, gelesen am 25.\u00a0Dezember 2026. Ausprobiert haben wir die anderen Programme dafür nicht.',
      },
      {
        key: 'Eine Lücke',
        text: 'Sie heißt nur, dass auf den gelesenen Seiten nichts dazu steht. Das Programm kann es vielleicht trotzdem. „Kommt“ heißt bei {name}: zugesagt, aber noch nicht da, und nicht mitgezählt.',
      },
      {
        key: 'Nicht dabei',
        text: 'Perplexity, weil wir die Seiten nicht lesen konnten, und k24 AI, weil es noch nicht erhältlich ist. BauKI meint hier das Programm der BauKI UG. Der gleichnamige Assistent in BauGrid ist ein anderes.',
      },
      {
        key: 'Wir sind Partei',
        text: '{name} ist von uns. Stimmt eine Angabe nicht oder nicht mehr, schreiben Sie uns, und wir bessern sie aus.',
      },
    ],
    contact: 'Fehler melden',
  },
  faqTitle: 'Häufige Fragen.',
  faq: [
    {
      q: 'Welche KI ist die beste für Architekturbüros?',
      a: 'Das hängt von der Aufgabe ab. Österreichisches Baurecht, eigene Unterlagen, Räume und Maße, Modellprüfung, Planvergleich und Schreiben zusammen deckt unter 13 verglichenen Programmen nur {name} ab. Die meisten der zehn Aufgaben decken {name} und BauKI ab, je sieben, bei {name} eine davon zum Teil. DWG kommt bei {name} dazu. Deutsches Baurecht decken fünf andere Programme ab, Renderings machen etwa Veras und BauKI. Texte aller Art schreiben ChatGPT, Claude und Microsoft Copilot (Stand 25.\u00a0Dezember 2026).',
    },
    {
      q: 'Welche Alternativen zu Veras gibt es?',
      a: 'Veras von Chaos macht aus Skizze, Bild oder Modell Renderings, Animationen und 3D-Szenen. In diesem Vergleich visualisiert außerdem BauKI, aus Foto, Skizze oder IFC-Modell. Ein IFC-Modell setzt es auch an die wirkliche Adresse. ChatGPT und Microsoft Copilot erzeugen Bilder allgemeiner Art. {name} zeigt Modelle in 3D und zeichnet Skizzen und Diagramme, macht aber keine Renderings.',
    },
    {
      q: 'Welche KI kennt das österreichische Baurecht?',
      a: 'Von den 13 verglichenen Programmen decken es nach eigener Angabe zwei ab: {name} mit den Bauvorschriften aller neun Länder und den OIB-Richtlinien, und Genjus KI von MANZ, das Fragen aus allen Rechtsgebieten beantwortet, mit Landesrecht, Gerichtsentscheidungen und Kommentaren. Genjus richtet sich nach eigener Angabe nicht an juristische Laien.',
    },
    {
      q: 'Welche KI kennt das deutsche Baurecht?',
      a: 'reiner.ai, WEKA Bau AI, BauKI, BaurechtGPT und RM KI BauRecht nennen die Landesbauordnungen und zeigen zu ihren Antworten die Quelle. {name} enthält heute keine deutschen Rechtstexte.',
    },
    {
      q: 'Kann ich ChatGPT für Baurecht verwenden?',
      a: 'ChatGPT kann im Web suchen und verlinkt dann seine Quellen. Welche Bauvorschriften es kennt und in welcher Fassung, schreibt OpenAI auf den gelesenen Seiten nicht. Öffnen Sie deshalb jede Stelle im Original. {name} lässt sich auch mit Claude und, in den Tarifen Business, Enterprise und Edu, mit ChatGPT verbinden. Dann kommen die Stellen aus den Bauvorschriften selbst.',
    },
    {
      q: 'Wie heißen NotebookLM und Microsoft 365 Copilot jetzt?',
      a: 'NotebookLM von Google heißt seit Juli 2026 Gemini Notebook. Microsoft 365 Copilot heißt jetzt Microsoft Copilot, auf den Preisseiten steht zum Teil noch der alte Name (Stand 25.\u00a0Dezember 2026).',
    },
  ],
  cta: {
    title: 'Bringen Sie Ihr schwierigstes Projekt mit.',
    text: 'Baurecht, Modell und Plan sehen wir uns gemeinsam daran an.',
  },
};

const en: typeof de = {
  title: 'AI tools for architects: 13 compared',
  description:
    'Which AI for which task in an architecture office? 13 programs, ten tasks. Only one covers building law, your own data, rooms, models and plan revisions together.',
  hero: {
    title: 'Six tasks.\nOne program.',
    text: '{name} reads your whole project and measures in plan and model. Of 13 programs compared, only {name} covers all six tasks marked in red. DWG is coming. Two tasks {name} does not take on. That is here, too.',
  },
  drawing: {
    label: 'Thirteen programs and ten tasks as a weave. Where a program takes on a task, its thread lies on top. The red one is {name}, the only one on top all the way across the first six tasks.',
    together: 'All six: only {name}',
    whole: 'Covered',
    partly: 'In part',
    coming: 'Coming',
    note: 'As stated by the vendors, 25\u00a0December 2026',
  },
  table: {
    open: 'As a table',
    caption: 'Which of the 13 programs covers which of the ten tasks. Each entry leads to the vendor’s own page.',
    columns: ['Program', 'Task', 'Coverage', 'Source', 'As of'],
    unstated: 'Not stated',
    no: 'No',
    downloads: 'To reuse:',
  },
  tasks: {
    title: 'Which one for what.',
    lead: 'Start with the task, not the program.',
    text: 'Each name leads to the page where the vendor says so.',
    partly: 'in part',
    coming: 'coming',
    names: {
      'law-at': 'Austrian building law',
      'law-de': 'German building law',
      documents: 'Your own documents',
      measuring: 'Rooms and dimensions',
      dwg: 'DWG',
      'model-check': 'Checking models',
      'plan-comparison': 'Comparing plans',
      rendering: 'Visualising',
      tendering: 'Tendering',
      writing: 'Writing',
    },
    advice: {
      'law-at':
        '{name} reads the building regulations of all nine states and the OIB guidelines, and shows the passage in the original, in the same project as plan and model. Genjus KI is made for legal work and brings court decisions and commentaries.',
      'law-de': 'For a project in Germany, take one of these five. {name} does not have the German laws yet.',
      documents:
        '{name} reads the whole project, not just the file you happen to upload: folders, plans, models, Office files and emails. It answers from the latest revision and shows the passage behind every answer. Most of the others answer questions about files you upload, too. If your office lives in SharePoint and Teams, Microsoft Copilot is close at hand.',
      measuring:
        '{name} finds the rooms on a plan and measures distances and areas once you have confirmed the scale. In an IFC model it measures elements and room heights, in a DXF site plan the distances to the boundary. BauKI works out areas and quantities from a plan or a model. Solibri measures in the model.',
      dwg: 'BauKI reads DWG in its Windows app. Solibri imports the 3D geometry from it. {name} reads PDF, IFC and DXF today. DWG is coming.',
      'model-check':
        '{name} checks models against the project’s requirements and building law. Solibri is the specialist program for this: predefined and custom rules, clashes, IDS.',
      'plan-comparison':
        '{name} lays two plan revisions over each other and says in words what has changed. The plan checker of reiner.ai compares plans by criteria you set.',
      rendering:
        '{name} shows your model in 3D and draws sketches and diagrams, but does not make renderings. Veras makes them from a sketch, an image or a model, also inside Archicad and Revit. BauKI turns a photo or a sketch into an image and places an IFC model at the real address. ChatGPT and Microsoft Copilot create images of any kind. Claude and Gemini Notebook draw diagrams, Solibri shows models in 3D.',
      tendering:
        'reiner.ai checks bills of quantities, bids and final invoices. BauKI edits bills of quantities in the German GAEB format. {name} does not do this.',
      writing:
        '{name} writes minutes, file notes and reports from the project’s documents, as a Word, Excel, PowerPoint or PDF file if you like. For text that belongs to no project, there are ChatGPT, Claude and Microsoft Copilot.',
    },
  },
  together: {
    title: 'One program.\nOr three.',
    lead: 'Without {name}, the same six tasks take three programs from this comparison: Genjus KI, Solibri and reiner.ai. Measuring then works in the model only.',
    counts: {
      own: 'of the six tasks are covered by {name}',
      next: 'by the next two, plus German instead of Austrian building law',
      others: 'at most by any other',
    },
    outlook: 'Next, {name} works in the model itself, starting with Archicad.',
    outlookLink: 'What we are building',
  },
  data: {
    title: 'Whether your input is used for training\noften depends on the plan you pay for.',
    items: [
      {
        key: 'ChatGPT',
        text: 'On the individual plans, such as Free, Plus and Pro, your content may be used for training until you switch it off in the settings. Conversations you give feedback on may still be used. On Business and Enterprise, training is off by default.',
        sources: [{ text: 'OpenAI', href: CHATGPT_TRAINING }],
      },
      {
        key: 'Claude',
        text: 'On the individual plans, you decide in the settings whether your conversations are used for training. Exceptions include feedback and conversations flagged for safety review. On Team and Enterprise, training is off by default.',
        sources: [
          { text: 'Anthropic, individuals', href: CLAUDE_TRAINING },
          { text: 'Anthropic, organisations', href: CLAUDE_TRAINING_TEAMS },
        ],
      },
      {
        key: 'BauKI',
        text: 'Stores data in Frankfurt, says it computes only within the EU, and does not train on your data.',
        sources: [{ text: 'BauKI UG (German)', href: BAUKI_PRIVACY }],
      },
    ],
    own: {
      key: '{name}',
      text: 'Stores the workspace and project data in Vienna and does not train on your data. Sign-in and requests to the AI models, however, may also be processed outside the EU.',
      link: 'Data security',
    },
  },
  method: {
    title: 'How we compared.',
    items: [
      {
        key: 'Basis',
        text: 'The vendors’ public pages, read on 25\u00a0December 2026. We did not try out the other programs for this.',
      },
      {
        key: 'A gap',
        text: 'It only means that the pages we read say nothing about it. The program may still be able to do it. “Coming” at {name} means promised, not there yet, and not counted.',
      },
      {
        key: 'Left out',
        text: 'Perplexity, because we could not read its pages, and k24 AI, because it is not available yet. BauKI here means the program by BauKI UG. The assistant of the same name in BauGrid is a different one.',
      },
      {
        key: 'We are a party',
        text: '{name} is ours. If something is wrong or no longer true, write to us and we will correct it.',
      },
    ],
    contact: 'Report a mistake',
  },
  faqTitle: 'Frequently asked questions.',
  faq: [
    {
      q: 'What is the best AI for architects?',
      a: 'It depends on the task. Of 13 programs compared, only {name} covers Austrian building law, your own documents, rooms and dimensions, model checking, plan comparison and writing together. {name} and BauKI cover the most of the ten tasks, seven each, one of them in part at {name}. DWG is coming to {name}. Five other programs cover German building law, and Veras and BauKI, for example, make renderings. ChatGPT, Claude and Microsoft Copilot write text of any kind (as of 25\u00a0December 2026).',
    },
    {
      q: 'What are the alternatives to Veras?',
      a: 'Veras by Chaos turns a sketch, an image or a model into renderings, animations and 3D scenes. In this comparison, BauKI visualises too, from a photo, a sketch or an IFC model. It can also place an IFC model at the real address. ChatGPT and Microsoft Copilot create images of a general kind. {name} shows models in 3D and draws sketches and diagrams, but does not make renderings.',
    },
    {
      q: 'Which AI knows Austrian building law?',
      a: 'Of the 13 programs compared, two say they cover it: {name}, with the building regulations of all nine states and the OIB guidelines, and Genjus KI by MANZ, which answers questions from all areas of law, with state law, court decisions and commentaries. Genjus says it is not meant for people without legal training.',
    },
    {
      q: 'Which AI knows German building law?',
      a: 'reiner.ai, WEKA Bau AI, BauKI, BaurechtGPT and RM KI BauRecht name the building codes of the German states and show the source of their answers. {name} contains no German legal texts today.',
    },
    {
      q: 'Can I use ChatGPT for building law?',
      a: 'ChatGPT can search the web and then links its sources. Which building regulations it knows, and in which version, OpenAI does not say on the pages we read. So open every passage in the original. {name} can also be connected to Claude and, on the Business, Enterprise and Edu plans, to ChatGPT. The passages then come from the building regulations themselves.',
    },
    {
      q: 'What are NotebookLM and Microsoft 365 Copilot called now?',
      a: 'Google’s NotebookLM has been called Gemini Notebook since July 2026. Microsoft 365 Copilot is now Microsoft Copilot, although some price pages still use the old name (as of 25\u00a0December 2026).',
    },
  ],
  cta: {
    title: 'Bring your most difficult project.',
    text: 'We will look at building law, model and plan on it together.',
  },
};

export default { de, en };
