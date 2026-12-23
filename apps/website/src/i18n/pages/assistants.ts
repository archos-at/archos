const de = {
  title: 'MCP-Server für Architekturbüros: Claude und ChatGPT',
  description:
    '{name} ist der MCP-Server für Architekturbüros. Verbinden Sie Claude, ChatGPT oder Cursor, und Ihr Assistent arbeitet mit Projekten, Plänen und Entscheidungen.',
  hero: {
    title: 'Ihr Büro in Claude\nund ChatGPT.',
    text: '{name} ist der MCP-Server für Architekturbüros. Der Assistent, den Sie schon nutzen, bekommt dasselbe Werkzeug wie Sie.',
  },
  toolbox: {
    title: 'Der Werkzeugkasten\nsteht offen.',
    text: 'Jede Linie ist ein Werkzeug. Was {name} für ein Projekt kann, kann Ihr Assistent auch.',
    from: 'Ihr Assistent',
    tools: {
      plans: 'Planstände vergleichen',
      notebook: 'Entscheidungen merken',
      loupe: 'Alles finden',
      envelope: 'Projektmails lesen',
      stamp: 'Freigaben einholen',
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
    ways: [
      {
        name: 'Claude',
        how: 'Fügen Sie einen eigenen Connector hinzu und setzen Sie die Adresse ein.',
        source: { text: 'Anleitung von Anthropic', href: 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp' },
      },
      {
        name: 'ChatGPT',
        how: 'Fügen Sie einen eigenen MCP-Server hinzu und setzen Sie die Adresse ein.',
        source: { text: 'Anleitung von OpenAI', href: 'https://help.openai.com/en/articles/12584461-developer-mode-and-full-mcp-connectors-in-chatgpt-beta' },
      },
    ],
  },
  technical: {
    label: 'Claude Code, Cursor und technische Details',
    items: [
      { key: 'Protokoll', value: 'MCP über Streamable HTTP. Agent2Agent (A2A) für Agenten, die kein MCP sprechen.' },
      { key: 'Anmeldung', value: 'OAuth mit Ihrem {name}-Konto, gebunden an ein Büro.' },
      { key: 'Ansichten', value: 'Planvergleich, Belegstellen, Gebäudemodell, Messungen, Lageplan und offene Punkte als MCP Apps, in Clients, die sie anzeigen.' },
      { key: 'Abläufe', value: 'Die Skills Ihres Büros als MCP Skills. Ein Skript arbeitet viele Projekte oder Dokumente in einem Aufruf durch.' },
    ],
  },
  model: {
    title: 'Ein Satz im Chat.\nEine Wand in Archicad.',
    text: 'Darauf bauen wir hin. Ihr Assistent weiß, was mit der Bauherrschaft vereinbart ist, und jede Änderung am Modell ist geprüft, bevor Sie entscheiden.',
    link: 'Wie Sie Änderungen am Modell vertrauen können',
  },
  trust: {
    title: 'Ihr Assistent darf,\nwas Sie dürfen.',
    items: [
      { key: 'Ihre Rechte', value: 'Er sieht, was Sie sehen. {name} prüft das bei jedem Zugriff neu.' },
      { key: 'Ihre Zustimmung', value: '{name} kennzeichnet, was etwas ändert oder löscht, damit Ihr Assistent Sie vorher fragt.' },
      { key: 'Ihr Anbieter', value: 'Was der Assistent liest, verarbeitet sein Anbieter, nach Ihrem Vertrag mit ihm. Wählen Sie einen Tarif, der Training mit Ihren Daten ausschließt.' },
    ],
  },
  faqTitle: 'Häufige Fragen.',
  faq: [
    {
      q: 'Was kann mein Assistent in {name}?',
      a: 'Mehr als 350 Funktionen stehen ihm offen. Er durchsucht Pläne, Protokolle und Projektmails, vergleicht Planstände, nimmt Maße, setzt Anmerkungen, schreibt Protokolle und legt Aufgaben an. Bei Ihnen bleiben die KI-Einstellungen, die Kosten und was Sie im Posteingang als gelesen abhaken.',
    },
    {
      q: 'Was ist ein MCP-Server?',
      a: 'MCP steht für Model Context Protocol, einen offenen Standard, über den KI-Assistenten auf andere Programme zugreifen. Ein MCP-Server ist die Gegenstelle im Programm. {name} ist der MCP-Server für das Wissen eines Architekturbüros: Projekte, Pläne, Modelle, Protokolle, Entscheidungen und Aufgaben.',
    },
    {
      q: 'Arbeitet der MCP-Server auch mit Archicad?',
      a: 'Modelle aus Archicad liest Ihr Assistent über {name} als IFC, mit Räumen, Bauteilen und Maßen. Als Nächstes arbeitet er direkt in Archicad. {name} prüft dabei jede Änderung, bevor Sie entscheiden.',
    },
    {
      q: 'Welche Assistenten kann ich verbinden?',
      a: 'Claude, ChatGPT, Cursor und jeden anderen, der eigene MCP-Server mit Anmeldung unterstützt. Welcher Tarif das erlaubt, steht in der Anleitung des Anbieters. Dazu brauchen Sie ein {name}-Konto Ihres Büros.',
    },
    {
      q: 'Warum nicht einfach die Pläne in ChatGPT hochladen?',
      a: 'Eine hochgeladene Datei ist eine Kopie von diesem Tag. Über {name} liest Ihr Assistent die Fassung, die gerade gilt, und findet auch das Protokoll und die E-Mail dazu.',
    },
    {
      q: 'Liegt damit unser ganzes Büro bei Anthropic oder OpenAI?',
      a: 'Nein. Der Assistent holt für eine Frage, was er dafür braucht, etwa eine Seite oder eine Liste. Dieser Teil geht an seinen Anbieter. Ihre Projekte bleiben in {name}, dort steht auch jede Frage samt Antwort in einem privaten Gespräch. Den Connector entfernen Sie jederzeit.',
    },
  ],
  cta: {
    title: 'Fragen Sie Claude\nnach Ihrem Projekt.',
    text: 'In der Demo zeigen wir Ihnen die Verbindung an einem echten Projekt.',
  },
  trademarks: 'Claude, ChatGPT, Cursor und Archicad sind Marken ihrer jeweiligen Inhaber.',
}

const en: typeof de = {
  title: 'MCP server for architecture firms: Claude and ChatGPT',
  description:
    '{name} is the MCP server for architecture firms. Connect Claude, ChatGPT or Cursor, and your assistant works with your projects, plans and decisions.',
  hero: {
    title: 'Your firm in Claude\nand ChatGPT.',
    text: '{name} is the MCP server for architecture firms. The assistant you already use gets the same tools as you.',
  },
  toolbox: {
    title: 'The toolbox\nis open.',
    text: 'Every line is a tool. What {name} can do for a project, your assistant can do too.',
    from: 'Your assistant',
    tools: {
      plans: 'Compare plan revisions',
      notebook: 'Remember decisions',
      loupe: 'Find anything',
      envelope: 'Read project mail',
      stamp: 'Request approvals',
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
    ways: [
      {
        name: 'Claude',
        how: 'Add a custom connector and paste the address.',
        source: { text: 'Instructions from Anthropic', href: 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp' },
      },
      {
        name: 'ChatGPT',
        how: 'Add a custom MCP server and paste the address.',
        source: { text: 'Instructions from OpenAI', href: 'https://help.openai.com/en/articles/12584461-developer-mode-and-full-mcp-connectors-in-chatgpt-beta' },
      },
    ],
  },
  technical: {
    label: 'Claude Code, Cursor and technical details',
    items: [
      { key: 'Protocol', value: 'MCP over Streamable HTTP. Agent2Agent (A2A) for agents that do not speak MCP.' },
      { key: 'Sign-in', value: 'OAuth with your {name} account, bound to one firm.' },
      { key: 'Views', value: 'Plan comparison, cited passages, building model, measurements, site plan and open points as MCP Apps, in clients that show them.' },
      { key: 'Procedures', value: 'Your firm’s skills as MCP Skills. One script works through many projects or documents in a single call.' },
    ],
  },
  model: {
    title: 'A sentence in the chat.\nA wall in Archicad.',
    text: 'This is what we are building towards. Your assistant knows what was agreed with the client, and every change to the model is checked before you decide.',
    link: 'How you can trust changes to the model',
  },
  trust: {
    title: 'Your assistant may do\nwhat you may do.',
    items: [
      { key: 'Your permissions', value: 'It sees what you see. {name} checks that again on every access.' },
      { key: 'Your consent', value: '{name} marks whatever changes or deletes something, so that your assistant asks you first.' },
      { key: 'Your provider', value: 'What the assistant reads is processed by its provider, under your contract with them. Choose a plan that rules out training on your data.' },
    ],
  },
  faqTitle: 'Frequently asked questions.',
  faq: [
    {
      q: 'What can my assistant do in {name}?',
      a: 'More than 350 functions are open to it. It searches plans, minutes and project mail, compares plan revisions, takes measurements, marks up, writes minutes and creates tasks. The AI settings, the costs and what you tick off as read in your inbox stay with you.',
    },
    {
      q: 'What is an MCP server?',
      a: 'MCP stands for Model Context Protocol, an open standard that lets AI assistants use other programs. An MCP server is the program’s side of that connection. {name} is the MCP server for the knowledge of an architecture firm: projects, plans, models, minutes, decisions and tasks.',
    },
    {
      q: 'Does the MCP server work with Archicad too?',
      a: 'Your assistant reads models from Archicad through {name} as IFC, with rooms, building elements and dimensions. Next, it works directly in Archicad. {name} checks every change before you decide.',
    },
    {
      q: 'Which assistants can I connect?',
      a: 'Claude, ChatGPT, Cursor and any other that supports custom MCP servers with sign-in. The provider’s instructions say which plan allows it. You also need an account of your firm in {name}.',
    },
    {
      q: 'Why not simply upload the plans to ChatGPT?',
      a: 'An uploaded file is a copy from that day. Through {name} your assistant reads the revision that currently applies, and also finds the minutes and the email that go with it.',
    },
    {
      q: 'Does this put our whole firm on Anthropic’s or OpenAI’s servers?',
      a: 'No. For a question, the assistant fetches what it needs, such as a page or a list. That part goes to its provider. Your projects stay in {name}, where every question is also kept with its answer in a private conversation. You can remove the connector at any time.',
    },
  ],
  cta: {
    title: 'Ask Claude\nabout your project.',
    text: 'In the demo we show you the connection on a real project.',
  },
  trademarks: 'Claude, ChatGPT, Cursor and Archicad are trademarks of their respective owners.',
}

export default { de, en }
