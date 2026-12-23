const de = {
  title: 'Claude und ChatGPT im Architekturbüro',
  description:
    '{name} ist der MCP-Server für Architekturbüros. Verbinden Sie Claude, ChatGPT oder Cursor, und Ihr Assistent arbeitet mit Projekten, Plänen und Entscheidungen.',
  hero: {
    title: 'Ihr Büro in Claude\nund ChatGPT.',
    text: 'Der Assistent, den Sie schon nutzen, bekommt dasselbe Werkzeug wie Sie. Er sieht, was Sie sehen, und nennt die Stelle, an der es steht.',
  },
  toolbox: {
    title: 'Der Werkzeugkasten\nsteht offen.',
    text: 'Was {name} für ein Projekt kann, kann Ihr Assistent auch. Jede Linie steht für eine Funktion. Es sind mehr als 350 davon, erreichbar über MCP, den offenen Standard dafür.',
    from: 'Ihr Assistent',
    tools: {
      plans: 'Planstände vergleichen',
      notebook: 'Entscheidungen merken',
      model: 'Bauteile finden',
      loupe: 'Alles finden',
      compass: 'Flächen messen',
      envelope: 'Projektmails lesen',
      clips: 'Unterlagen ablegen',
      stamp: 'Freigaben einholen',
      square: 'Modellprüfung lesen',
      roll: 'Frühere Projekte nutzen',
      ruler: 'Maße nehmen',
      pencil: 'Anmerkungen setzen',
    },
  },
  echo: { question: 'Warum ist die Loggia so tief?', answer: 'Damit der Esstisch hineinpasst. Das hat sich die Bauherrschaft gewünscht.', place: 'Protokoll vom 12. März, Punkt 4' },
  connect: {
    title: 'Einmal verbinden.',
    text: 'Ihr Assistent braucht nur diese Adresse. Dann melden Sie sich mit Ihrem {name}-Konto an.',
    address: 'Adresse des MCP-Servers',
    copy: 'Adresse kopieren',
    copied: 'Kopiert',
    failed: 'Das hat nicht geklappt. Bitte markieren und kopieren.',
    clients: [
      {
        name: 'Claude',
        steps: ['Öffnen Sie die Connectors und fügen Sie einen eigenen hinzu.', 'Setzen Sie die Adresse ein und melden Sie sich an.'],
        plan: 'In jedem Tarif, im kostenlosen mit einem eigenen Connector. In Team und Enterprise legt ihn zuerst ein Owner an.',
        source: { text: 'Anleitung von Anthropic', href: 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp' },
      },
      {
        name: 'ChatGPT',
        steps: ['Öffnen Sie chatgpt.com/plugins und fügen Sie einen eigenen MCP-Server hinzu.', 'Setzen Sie die Adresse ein und melden Sie sich an.'],
        plan: 'In Business, Enterprise und Edu, im Browser. Anlegen dürfen ihn Admins.',
        source: { text: 'Anleitung von OpenAI', href: 'https://help.openai.com/en/articles/12584461-developer-mode-and-full-mcp-connectors-in-chatgpt-beta' },
      },
      { name: 'Claude Code', steps: ['Fügen Sie den Server im Terminal hinzu.', 'Starten Sie Claude Code und melden Sie sich mit /mcp an.'] },
      { name: 'Cursor', steps: ['Tragen Sie den Server in ~/.cursor/mcp.json ein.', 'Beim ersten Zugriff öffnet sich die Anmeldung.'] },
    ],
    others: 'Jeder andere Assistent passt auch, wenn er entfernte MCP-Server mit OAuth-Anmeldung unterstützt.',
  },
  model: {
    title: 'Das Modell im CAD.\nDas Büro in {name}.\nEin Gespräch.',
    text: 'Graphisoft und Autodesk öffnen ihre Programme für KI-Assistenten. Verbinden Sie {name} dazu, und der Assistent, der Ihr Modell liest, weiß auch, was mit der Bauherrschaft vereinbart ist.',
    link: 'Wie Sie Änderungen am Modell vertrauen können',
    overview: 'Was sich heute verbinden lässt.',
    columns: { server: 'MCP-Server', opens: 'Ihr Assistent arbeitet mit', status: 'Verfügbar' },
    rows: [
      { server: '{name}', opens: 'dem Büro: Projekten, Plänen, Protokollen, Entscheidungen und Aufgaben', status: 'Für jedes Büro mit {name}' },
      { server: 'Archicad', opens: 'dem geöffneten Modell, lesend und ändernd', status: 'Beta, mit Archicad Collaborate oder Max', source: { text: 'Graphisoft', href: 'https://help.graphisoft.com/AC/30/GER/Topics/001_GettingHelp/AI_Assistant/public_mcp_connection.html' } },
      { server: 'Revit', opens: 'dem geöffneten Modell, lesend oder ändernd', status: 'Technische Vorschau, ab Revit 2027.2', source: { text: 'Autodesk', href: 'https://help.autodesk.com/cloudhelp/ENU/ADSKMCP-RevitMcp/files/ADSKMCP_RevitMcp_revit_mcp_server_html.html' } },
      { server: 'PlanRadar', opens: 'der Baustelle: Tickets, Plänen und Berichten', status: 'Beta, mit AI Plus', source: { text: 'PlanRadar', href: 'https://help.planradar.com/en/connect-your-ai-app-to-planradar/' } },
    ],
    asOf: 'Stand: 23. Dezember 2026, nach den Angaben der Hersteller.',
  },
  trust: {
    title: 'Ihr Assistent darf,\nwas Sie dürfen.',
    items: [
      { key: 'Ihre Rechte', value: 'Er sieht, was Sie sehen. {name} prüft das bei jedem Zugriff neu.' },
      { key: 'Ihre Zustimmung', value: '{name} kennzeichnet, was etwas ändert oder löscht, damit Ihr Assistent Sie vorher fragt.' },
      { key: 'Zum Nachlesen', value: 'Was Ihr Assistent {name} fragt, steht samt Antwort in einem privaten Gespräch bei Ihnen.' },
      { key: 'Ihr Anbieter', value: 'Was der Assistent liest, verarbeitet sein Anbieter, nach Ihrem Vertrag mit ihm. Wählen Sie einen Tarif, der Training mit Ihren Daten ausschließt.' },
      { key: 'Trennen', value: 'Sie entfernen den Connector in Ihrem Assistenten, jederzeit. Auf Wunsch schalten wir den Zugang für das ganze Büro ab.' },
    ],
  },
  details: {
    title: 'Für alle, die es genau wissen wollen.',
    items: [
      { key: 'Protokoll', value: 'MCP über Streamable HTTP, in der Fassung vom 28. Juli 2026 und für ältere Clients.' },
      { key: 'Anmeldung', value: 'OAuth mit Ihrem {name}-Konto, gebunden an ein Büro.' },
      { key: 'Ansichten', value: 'Planvergleich, Belegstellen, Gebäudemodell, Messungen, Lageplan und offene Punkte als MCP Apps, in Clients, die sie anzeigen.' },
      { key: 'Abläufe', value: 'Die Skills Ihres Büros als MCP Skills, mit ihren Vorlagen und Skripten.' },
      { key: 'Viele Schritte', value: 'Ein Skript arbeitet viele Projekte oder Dokumente in einem Aufruf durch. Zurück kommt nur das Ergebnis.' },
      { key: 'Andere Agenten', value: 'Agent2Agent (A2A) für Agenten, die kein MCP sprechen.' },
    ],
  },
  faqTitle: 'Häufige Fragen.',
  faq: [
    {
      q: 'Was kann mein Assistent in {name}?',
      a: 'Er durchsucht Pläne, Dokumente, Protokolle und Projektmails und prüft Zitate wörtlich gegen das Dokument. Er vergleicht Planstände, nimmt Maße in PDF, DXF und IFC, liest Räume und Bauteile aus und setzt Anmerkungen. Er legt Dateien ab, gibt Fassungen zur Freigabe, schreibt Protokolle und legt Aufgaben an. Er sucht in früheren Projekten, schlägt Baurecht nach und nutzt die Abläufe Ihres Büros. Bei Ihnen bleiben die KI-Einstellungen, die Kosten und was Sie im Posteingang als gelesen abhaken.',
    },
    {
      q: 'Was ist ein MCP-Server?',
      a: 'MCP steht für Model Context Protocol, einen offenen Standard, über den KI-Assistenten auf andere Programme zugreifen. Ein MCP-Server ist die Gegenstelle im Programm. {name} ist der MCP-Server für das Wissen eines Architekturbüros: Projekte, Pläne, Modelle, Protokolle, Entscheidungen und Aufgaben.',
    },
    {
      q: 'Gibt es einen MCP-Server für Archicad und Revit?',
      a: 'Ja. Graphisoft bietet einen für Archicad an, als Beta und mit Archicad Collaborate oder Max. Autodesk hat einen für Revit ab Version 2027.2, als technische Vorschau. Beide öffnen das Modell. Was dazu besprochen, geändert und entschieden wurde, kommt aus {name}. Im selben Assistenten lassen sich beide verbinden.',
    },
    {
      q: 'Welchen Tarif brauche ich bei Claude oder ChatGPT?',
      a: 'Bei Claude geht es in jedem Tarif, im kostenlosen mit einem eigenen Connector. Bei ChatGPT nennt OpenAI derzeit Business, Enterprise und Edu. Dazu brauchen Sie ein {name}-Konto Ihres Büros.',
    },
    {
      q: 'Warum nicht einfach die Pläne in ChatGPT hochladen?',
      a: 'Eine hochgeladene Datei ist eine Kopie von diesem Tag. Über {name} liest Ihr Assistent die Fassung, die gerade gilt, und findet auch das Protokoll und die E-Mail dazu. Wer etwas nicht sehen darf, bekommt es auch über den Assistenten nicht.',
    },
    {
      q: 'Wozu brauchen wir {name} dann noch selbst?',
      a: 'In {name} arbeitet das Team gemeinsam an Plänen, Anmerkungen, Freigaben und Modellen. Der Assistent ist ein zweiter Weg zu denselben Projekten. Was dort entsteht, sehen in {name} alle, die am Projekt arbeiten.',
    },
    {
      q: 'Liegt damit unser ganzes Büro bei Anthropic oder OpenAI?',
      a: 'Nein. Der Assistent holt für eine Frage, was er dafür braucht, etwa eine Seite oder eine Liste. Dieser Teil geht an seinen Anbieter und wird dort nach Ihrem Vertrag mit ihm verarbeitet. Ihre Projekte bleiben in {name}.',
    },
  ],
  cta: {
    title: 'Fragen Sie Claude\nnach Ihrem Projekt.',
    text: 'In der Demo zeigen wir Ihnen die Verbindung an einem echten Projekt.',
  },
  trademarks: 'Claude, ChatGPT, Cursor, Archicad, Revit und PlanRadar sind Marken ihrer jeweiligen Inhaber.',
}

const en: typeof de = {
  title: 'Claude and ChatGPT for architecture firms',
  description:
    '{name} is the MCP server for architecture firms. Connect Claude, ChatGPT or Cursor, and your assistant works with your projects, plans and decisions.',
  hero: {
    title: 'Your firm in Claude\nand ChatGPT.',
    text: 'The assistant you already use gets the same tools as you. It sees what you see, and names the place it found it.',
  },
  toolbox: {
    title: 'The toolbox\nis open.',
    text: 'What {name} can do for a project, your assistant can do too. Every line stands for one function. There are more than 350 of them, reachable through MCP, the open standard for this.',
    from: 'Your assistant',
    tools: {
      plans: 'Compare plan revisions',
      notebook: 'Remember decisions',
      model: 'Find building elements',
      loupe: 'Find anything',
      compass: 'Measure areas',
      envelope: 'Read project mail',
      clips: 'File documents',
      stamp: 'Request approvals',
      square: 'Read model checks',
      roll: 'Use past projects',
      ruler: 'Take measurements',
      pencil: 'Mark up',
    },
  },
  echo: { question: 'Why is the loggia so deep?', answer: 'So that the dining table fits. The client asked for it.', place: 'Minutes of 12 March, item 4' },
  connect: {
    title: 'Connect once.',
    text: 'Your assistant only needs this address. Then you sign in with your {name} account.',
    address: 'Address of the MCP server',
    copy: 'Copy address',
    copied: 'Copied',
    failed: 'That did not work. Please select and copy it.',
    clients: [
      {
        name: 'Claude',
        steps: ['Open Connectors and add a custom one.', 'Paste the address and sign in.'],
        plan: 'On every plan, with one custom connector on the free one. On Team and Enterprise an owner adds it first.',
        source: { text: 'Instructions from Anthropic', href: 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp' },
      },
      {
        name: 'ChatGPT',
        steps: ['Open chatgpt.com/plugins and add a custom MCP server.', 'Paste the address and sign in.'],
        plan: 'On Business, Enterprise and Edu, in the browser. Admins add it.',
        source: { text: 'Instructions from OpenAI', href: 'https://help.openai.com/en/articles/12584461-developer-mode-and-full-mcp-connectors-in-chatgpt-beta' },
      },
      { name: 'Claude Code', steps: ['Add the server in the terminal.', 'Start Claude Code and sign in with /mcp.'] },
      { name: 'Cursor', steps: ['Add the server to ~/.cursor/mcp.json.', 'The sign-in opens the first time Cursor uses it.'] },
    ],
    others: 'Any other assistant works too, as long as it supports remote MCP servers with OAuth sign-in.',
  },
  model: {
    title: 'The model in CAD.\nThe firm in {name}.\nOne conversation.',
    text: 'Graphisoft and Autodesk are opening their programs to AI assistants. Connect {name} as well, and the assistant that reads your model also knows what was agreed with the client.',
    link: 'How you can trust changes to the model',
    overview: 'What you can connect today.',
    columns: { server: 'MCP server', opens: 'Your assistant works with', status: 'Availability' },
    rows: [
      { server: '{name}', opens: 'the firm: projects, plans, minutes, decisions and tasks', status: 'For every firm with {name}' },
      { server: 'Archicad', opens: 'the open model, reading and changing', status: 'Beta, with Archicad Collaborate or Max', source: { text: 'Graphisoft', href: 'https://help.graphisoft.com/AC/30/INT/Topics/001_GettingHelp/AI_Assistant/public_mcp_connection.html' } },
      { server: 'Revit', opens: 'the open model, reading or changing', status: 'Technical preview, from Revit 2027.2', source: { text: 'Autodesk', href: 'https://help.autodesk.com/cloudhelp/ENU/ADSKMCP-RevitMcp/files/ADSKMCP_RevitMcp_revit_mcp_server_html.html' } },
      { server: 'PlanRadar', opens: 'the building site: tickets, plans and reports', status: 'Beta, with AI Plus', source: { text: 'PlanRadar', href: 'https://help.planradar.com/en/connect-your-ai-app-to-planradar/' } },
    ],
    asOf: 'As of 23 December 2026, according to the makers.',
  },
  trust: {
    title: 'Your assistant may do\nwhat you may do.',
    items: [
      { key: 'Your permissions', value: 'It sees what you see. {name} checks that again on every access.' },
      { key: 'Your consent', value: '{name} marks whatever changes or deletes something, so that your assistant asks you first.' },
      { key: 'On record', value: 'What your assistant asks {name} is kept with the answer in a private conversation of yours.' },
      { key: 'Your provider', value: 'What the assistant reads is processed by its provider, under your contract with them. Choose a plan that rules out training on your data.' },
      { key: 'Disconnecting', value: 'You remove the connector in your assistant at any time. On request we switch access off for the whole firm.' },
    ],
  },
  details: {
    title: 'For everyone who wants the details.',
    items: [
      { key: 'Protocol', value: 'MCP over Streamable HTTP, in the version of 28 July 2026 and for older clients.' },
      { key: 'Sign-in', value: 'OAuth with your {name} account, bound to one firm.' },
      { key: 'Views', value: 'Plan comparison, cited passages, building model, measurements, site plan and open points as MCP Apps, in clients that show them.' },
      { key: 'Procedures', value: 'Your firm’s skills as MCP Skills, with their templates and scripts.' },
      { key: 'Many steps', value: 'One script works through many projects or documents in a single call. Only the result comes back.' },
      { key: 'Other agents', value: 'Agent2Agent (A2A) for agents that do not speak MCP.' },
    ],
  },
  faqTitle: 'Frequently asked questions.',
  faq: [
    {
      q: 'What can my assistant do in {name}?',
      a: 'It searches plans, documents, minutes and project mail, and checks quotes word for word against the document. It compares plan revisions, takes measurements in PDF, DXF and IFC, reads rooms and building elements, and marks up. It files documents, sends versions for approval, writes minutes and creates tasks. It searches past projects, looks up building law and uses your firm’s workflows. The AI settings, the costs and what you tick off as read in your inbox stay with you.',
    },
    {
      q: 'What is an MCP server?',
      a: 'MCP stands for Model Context Protocol, an open standard that lets AI assistants use other programs. An MCP server is the program’s side of that connection. {name} is the MCP server for the knowledge of an architecture firm: projects, plans, models, minutes, decisions and tasks.',
    },
    {
      q: 'Is there an MCP server for Archicad and Revit?',
      a: 'Yes. Graphisoft offers one for Archicad, as a beta and with Archicad Collaborate or Max. Autodesk has one for Revit from version 2027.2, as a technical preview. Both open the model. What was discussed, changed and decided about it comes from {name}. You can connect both in the same assistant.',
    },
    {
      q: 'Which Claude or ChatGPT plan do I need?',
      a: 'Claude supports it on every plan, with one custom connector on the free one. For ChatGPT, OpenAI currently names Business, Enterprise and Edu. You also need an account of your firm in {name}.',
    },
    {
      q: 'Why not simply upload the plans to ChatGPT?',
      a: 'An uploaded file is a copy from that day. Through {name} your assistant reads the revision that currently applies, and also finds the minutes and the email that go with it. Anyone who may not see something does not get it through the assistant either.',
    },
    {
      q: 'Why do we still need {name} itself?',
      a: 'In {name} the team works together on plans, annotations, approvals and models. The assistant is a second way to the same projects. What is created there can be seen in {name} by everyone who works on the project.',
    },
    {
      q: 'Does this put our whole firm on Anthropic’s or OpenAI’s servers?',
      a: 'No. For a question, the assistant fetches what it needs, such as a page or a list. That part goes to its provider and is processed there under your contract with them. Your projects stay in {name}.',
    },
  ],
  cta: {
    title: 'Ask Claude\nabout your project.',
    text: 'In the demo we show you the connection on a real project.',
  },
  trademarks: 'Claude, ChatGPT, Cursor, Archicad, Revit and PlanRadar are trademarks of their respective owners.',
}

export default { de, en }
