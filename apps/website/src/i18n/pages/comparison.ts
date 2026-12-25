const CHATGPT_TRAINING = 'https://help.openai.com/en/articles/5722486-how-your-data-is-used-to-improve-model-performance';
const CLAUDE_TRAINING = 'https://privacy.claude.com/en/articles/10023580-is-my-data-used-for-model-training';
const CLAUDE_TRAINING_TEAMS = 'https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training';
const BAUKI_PRIVACY = 'https://bauki.eu/datenschutz.html';

const de = {
  title: 'KI-Tools für Architekturbüros: 13 im Vergleich',
  description:
    'Welche KI für welche Aufgabe im Architekturbüro? 13 Programme und neun Aufgaben, vom Baurecht bis zum Rendering, belegt mit den Angaben der Anbieter.',
  hero: {
    title: 'Kein Programm kann alles.\n{name} auch nicht.',
    text: 'Bei 13 Programmen haben wir nachgelesen, was der Anbieter selbst darüber schreibt, und neun Aufgaben aus dem Büro danebengelegt. Das breiteste deckt sechs davon ab, {name} fünf.',
  },
  drawing: {
    label: 'Dreizehn Programme und neun Aufgaben als Gewebe. Wo ein Programm eine Aufgabe übernimmt, liegt sein Faden oben. Kein Faden liegt überall oben. Der rote gehört {name}.',
    whole: 'Abgedeckt',
    partly: 'Zum Teil',
    note: 'Angaben der Anbieter, Stand 25.\u00a0Dezember 2026',
  },
  tasks: {
    title: 'Welches wofür.',
    lead: 'Beginnen Sie bei der Aufgabe, nicht beim Programm.',
    text: 'Jeder Name führt auf die Seite, auf der es der Anbieter selbst sagt.',
    partly: 'zum Teil',
    names: {
      'law-at': 'Baurecht Österreich',
      'law-de': 'Baurecht Deutschland',
      documents: 'Eigene Unterlagen',
      dwg: 'DWG',
      'model-check': 'Modelle prüfen',
      'plan-comparison': 'Pläne vergleichen',
      rendering: 'Visualisieren',
      tendering: 'Ausschreiben',
      writing: 'Schreiben',
    },
    advice: {
      'law-at':
        '{name} liest die Bauvorschriften aller neun Länder und die OIB-Richtlinien und zeigt die Stelle im Original. Genjus KI ist für juristische Arbeit gemacht und bringt Gerichtsentscheidungen und Kommentare mit.',
      'law-de':
        'Für ein Projekt in Deutschland nehmen Sie eines dieser fünf. Die deutschen Gesetze hat {name} noch nicht.',
      documents:
        'Fragen zu hochgeladenen Dateien beantworten die meisten. Arbeitet Ihr Büro ganz in SharePoint und Teams, liegt Microsoft Copilot nahe. {name} ordnet jede Datei einem Projekt zu und antwortet aus dem aktuellen Planstand.',
      dwg: 'BauKI liest DWG in seiner Windows-App. Solibri importiert daraus die 3D-Geometrie. {name} liest PDF, IFC und DXF, aber kein DWG.',
      'model-check':
        'Solibri ist dafür gemacht: vorgefertigte und eigene Regeln, Kollisionen, IDS. {name} prüft Modelle gegen die Vorgaben des Projekts und das Baurecht.',
      'plan-comparison':
        '{name} legt zwei Planstände übereinander und sagt in Worten, was sich geändert hat. Der Planprüfer von reiner.ai vergleicht Pläne nach Kriterien, die Sie vorgeben.',
      rendering:
        'Veras macht aus Skizze, Bild oder Modell ein Rendering, auch direkt in Archicad und Revit. BauKI macht aus Foto oder Skizze ein Bild und setzt ein IFC-Modell an die wirkliche Adresse. ChatGPT und Microsoft Copilot erzeugen Bilder aller Art. {name} macht keine Renderings.',
      tendering:
        'reiner.ai prüft Leistungsverzeichnisse, Angebote und Schlussrechnungen. BauKI bearbeitet Leistungsverzeichnisse im GAEB-Format. Bei {name} gehört das nicht dazu.',
      writing:
        'Für Texte aller Art und die Suche im Web sind ChatGPT, Claude und Microsoft Copilot gemacht. {name} schreibt, was aus dem Projekt kommt, etwa Protokolle und Aktenvermerke.',
    },
  },
  border: {
    title: 'Das Baurecht endet an der Grenze.\nDiese Programme auch.',
    lead: 'Wer in Salzburg und in Freilassing baut, fragt heute zwei.',
    counts: { 'law-at': 'decken laut Anbieter österreichisches Baurecht ab', 'law-de': 'decken laut Anbieter deutsches ab', both: 'beides' },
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
        text: 'Sie heißt nur, dass auf den gelesenen Seiten nichts dazu steht. Das Programm kann es vielleicht trotzdem.',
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
      a: 'Das hängt von der Aufgabe ab. Von 13 verglichenen Programmen deckt laut Anbieter keines alle neun Aufgaben ab. Österreichisches Baurecht decken {name} und Genjus KI ab, deutsches fünf andere Programme. Pläne vergleichen {name} und reiner.ai, Modelle prüfen {name} und Solibri, Renderings machen etwa Veras und BauKI. Texte aller Art schreiben ChatGPT, Claude und Microsoft Copilot (Stand 25.\u00a0Dezember 2026).',
    },
    {
      q: 'Welche Alternativen zu Veras gibt es?',
      a: 'Veras von Chaos macht aus Skizze, Bild oder Modell Renderings, Animationen und 3D-Szenen. In diesem Vergleich visualisiert außerdem BauKI, aus Foto, Skizze oder IFC-Modell. Ein IFC-Modell setzt es auch an die wirkliche Adresse. ChatGPT und Microsoft Copilot erzeugen Bilder allgemeiner Art. {name} ist dafür keine Alternative, es macht keine Renderings.',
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
    title: 'Fünf von neun.\nDie zeigen wir Ihnen.',
    text: 'An einem Projekt aus Ihrem Büro.',
  },
};

const en: typeof de = {
  title: 'AI tools for architects: 13 compared',
  description:
    'Which AI for which task in an architecture office? 13 programs and nine tasks, from building law to rendering, backed by what the vendors say themselves.',
  hero: {
    title: 'No program does it all.\nNot even {name}.',
    text: 'For 13 programs we read what the vendor itself says about them, and set nine tasks from the office beside it. The broadest covers six of them, {name} five.',
  },
  drawing: {
    label: 'Thirteen programs and nine tasks as a weave. Where a program takes on a task, its thread lies on top. No thread lies on top everywhere. The red one is {name}.',
    whole: 'Covered',
    partly: 'In part',
    note: 'As stated by the vendors, 25\u00a0December 2026',
  },
  tasks: {
    title: 'Which one for what.',
    lead: 'Start with the task, not the program.',
    text: 'Each name leads to the page where the vendor says so.',
    partly: 'in part',
    names: {
      'law-at': 'Austrian building law',
      'law-de': 'German building law',
      documents: 'Your own documents',
      dwg: 'DWG',
      'model-check': 'Checking models',
      'plan-comparison': 'Comparing plans',
      rendering: 'Visualising',
      tendering: 'Tendering',
      writing: 'Writing',
    },
    advice: {
      'law-at':
        '{name} reads the building regulations of all nine states and the OIB guidelines, and shows the passage in the original. Genjus KI is made for legal work and brings court decisions and commentaries.',
      'law-de': 'For a project in Germany, take one of these five. {name} does not have the German laws yet.',
      documents:
        'Most of them answer questions about files you upload. If your office lives in SharePoint and Teams, Microsoft Copilot is close at hand. {name} files every document under a project and answers from the current revision.',
      dwg: 'BauKI reads DWG in its Windows app. Solibri imports the 3D geometry from it. {name} reads PDF, IFC and DXF, but not DWG.',
      'model-check':
        'Solibri is built for this: predefined and custom rules, clashes, IDS. {name} checks models against the project’s requirements and building law.',
      'plan-comparison':
        '{name} lays two plan revisions over each other and says in words what has changed. The plan checker of reiner.ai compares plans by criteria you set.',
      rendering:
        'Veras turns a sketch, an image or a model into a rendering, also inside Archicad and Revit. BauKI turns a photo or a sketch into an image and places an IFC model at the real address. ChatGPT and Microsoft Copilot create images of any kind. {name} does not make renderings.',
      tendering:
        'reiner.ai checks bills of quantities, bids and final invoices. BauKI edits bills of quantities in the German GAEB format. {name} does not do this.',
      writing:
        'ChatGPT, Claude and Microsoft Copilot are made for text of any kind and for searching the web. {name} writes what comes out of the project, such as minutes and file notes.',
    },
  },
  border: {
    title: 'Building law ends at the border.\nSo do these programs.',
    lead: 'If you build in Salzburg and, just across the border, in Freilassing, you ask two today.',
    counts: { 'law-at': 'cover Austrian building law, says the vendor', 'law-de': 'cover German building law, says the vendor', both: 'both' },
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
        text: 'It only means that the pages we read say nothing about it. The program may still be able to do it.',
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
      a: 'It depends on the task. Of 13 programs compared, none covers all nine tasks, going by what the vendors say. {name} and Genjus KI cover Austrian building law, five others German building law. {name} and reiner.ai compare plans, {name} and Solibri check models, and Veras and BauKI, for example, make renderings. ChatGPT, Claude and Microsoft Copilot write text of any kind (as of 25\u00a0December 2026).',
    },
    {
      q: 'What are the alternatives to Veras?',
      a: 'Veras by Chaos turns a sketch, an image or a model into renderings, animations and 3D scenes. In this comparison, BauKI visualises too, from a photo, a sketch or an IFC model. It can also place an IFC model at the real address. ChatGPT and Microsoft Copilot create images of a general kind. {name} is not an alternative for this, as it does not make renderings.',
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
    title: 'Five out of nine.\nWe will show you those.',
    text: 'On a project from your office.',
  },
};

export default { de, en };
