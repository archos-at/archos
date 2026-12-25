const INDEX = 'https://huggingface.co/datasets/Anthropic/EconomicIndex/tree/main/v1.0';
const ONET = 'https://www.onetonline.org/link/summary/17-1011.00';
const FIGURE_QUESTIONS = 'https://arxiv.org/abs/2608.09281';
const SHEET_QUESTIONS = 'https://arxiv.org/abs/2610.19571';
const RIBA = 'https://www.riba.org/media/3f2bcutw/riba-ai-report-2026-aug.pdf';
const IFO = 'https://www.dabonline.de/bueropraxis/ki-veraendert-das-architekturbuero';
const CHAMBERS = 'https://bak.de/wp-content/uploads/2025/11/2025_BAK_BpB_8_KI_Bericht.pdf';
const AI_ACT = 'https://eur-lex.europa.eu/eli/reg/2024/1689/2026-07-27';
const CHAMBER_GUIDE = 'https://www.arching.at/fileadmin/KI_Leitfaden/KI-Leitfaden_BKZT_25112025.pdf';
const BO_UPPER_AUSTRIA = 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrOO&Gesetzesnummer=10000411';

const de = {
  title: 'KI in der Architektur: was sie heute kann',
  description:
    'In neun von 24 Aufgaben des Berufs wird Claude messbar genutzt. Fragen zu Abbildungen lösen Fachleute zu 95 %, das beste getestete Modell zu 52 %.',
  hero: {
    title: 'KI in der Architektur.\nNeun von 24 Aufgaben.',
    text: 'Das US-Arbeitsministerium beschreibt den Beruf in 24 Aufgaben. In neun davon arbeiten Menschen messbar mit dem KI-Modell Claude. Baustelle, Vergabe und das Koordinieren der Fachplanung weist der Datensatz nicht aus.',
  },
  drawing: {
    label: 'Vierundzwanzig Aufgaben als Linien von April 2024 bis Oktober 2026. Eine Linie öffnet sich in den Monaten, in denen KI bei der Aufgabe messbar ist. Im Oktober 2026 sind es neun.',
    from: 'April 2024',
    to: 'Oktober 2026',
    source: { text: 'Eigene Auswertung des Anthropic Economic Index', href: INDEX },
  },
  tasks: {
    title: 'Sechs im April 2024.\nNeun im Oktober 2026.',
    lead: 'Dazugekommen sind das Zeichnen von Plänen, 3D-Modelle und der Raumbedarf der Bauherrschaft.',
    text: 'Grau sind die übrigen fünfzehn. Vierzehn davon weist der Datensatz in keinem Monat aus, weil zu wenige Gespräche darauf entfallen. Das Gewinnen neuer Aufträge kommt einmal vor, im Mai 2026.',
    measured: 'Mit KI messbar',
    unmeasured: 'Zurzeit nicht messbar',
    names: {
      130: 'Angaben zu Material, Kosten und Bauzeit aufbereiten',
      134: 'Vertragsunterlagen für Baufirmen vorbereiten',
      140: 'Studien, Berichte und Handbücher schreiben',
      19590: 'Energieeinsparung berechnen',
      20486: 'Grundrisse planen',
      136: 'Technik in den Entwurf einarbeiten',
      20488: '3D-Modelle bauen',
      20479: 'Pläne zeichnen',
      131: 'Raumbedarf mit der Bauherrschaft klären',
      138: 'Bauverträge abwickeln',
      139: 'Die Bauherrschaft bei der Vergabe vertreten',
      19591: 'Bestandsgebäude ökologisch aufwerten',
      19592: 'Nachhaltige Gebäude planen',
      19593: 'Gebäude nach Öko-Standards entwerfen',
      19594: 'Daten zur Nachhaltigkeit sammeln',
      19595: 'Machbarkeit untersuchen',
      19596: 'Gebäude nach den Vorschriften entwerfen',
      20480: 'Das Zeichenteam anleiten',
      20481: 'Pläne mit der Bauherrschaft besprechen',
      20482: 'Neue Aufträge gewinnen',
      20483: 'Ausführungspläne ausarbeiten',
      20484: 'Die Baustelle begehen',
      20485: 'Fachplaner:innen koordinieren',
      20487: 'Grundstücke begutachten',
    },
  },
  output: {
    title: 'Fast jedes zweite Mal\nentsteht ein Dokument.',
    lead: 'Vertragsunterlagen, Studien, Berichte.',
    text: 'In den deutschen Kammern ist es ähnlich. Wer dort KI verwendet, schreibt damit: 58 % tun das häufig oder sehr häufig. Für 3D-Modelle und Varianten sind es unter 10 %.',
    source: { text: 'Bundesarchitektenkammer, Befragung 2025', href: CHAMBERS },
    figures: [
      {
        value: '46 %',
        text: 'der Gespräche zu Architekturaufgaben enden mit einem Dokument oder Bericht. Über alle Gespräche sind es 16 %.',
        source: { text: 'Anthropic Economic Index, Oktober 2026', href: INDEX },
      },
      {
        value: '52 %',
        text: 'dieser Gespräche laufen über mehrere Runden: vorgeben, lesen, ändern. Über alle Gespräche sind es 29 %.',
        source: { text: 'Anthropic Economic Index, Oktober 2026', href: INDEX },
      },
    ],
  },
  reading: {
    title: 'Beim Hinsehen\nsind Sie noch weit voraus.',
    lead: 'Fachleute lösen 95 % der Fragen zu Abbildungen aus der Fachliteratur von Architektur und Bauwesen. Das beste getestete KI-Modell löst 52 %.',
    text: 'Am öftesten scheitert es beim Verbinden: Die einzelnen Werte stimmen, der Schluss daraus nicht. Der Abstand schrumpft. Zu großformatigen Architekturplänen beantwortet das beste Modell 49 % der Fragen, sein Vorgänger kam auf 18 %.',
    drawing: 'Zwei Schraffuren aus je 1.212 Strichen, ein Strich je Frage. Bei den Fachleuten fallen 66 Striche aus der Reihe, beim besten getesteten KI-Modell 585.',
    people: 'Fachleute',
    model: 'Bestes getestetes KI-Modell',
    wrong: 'falsch',
    unit: '1.212 Fragen, ein Strich je Frage',
    sources: [
      { text: 'MMArch, August 2026', href: FIGURE_QUESTIONS },
      { text: 'LED-Bench, Oktober 2026', href: SHEET_QUESTIONS },
    ],
  },
  office: {
    title: 'Drei KIs, ein Auftrag,\ndrei Häuser.',
    lead: 'Mit den Regeln des Büros und einer Prüfung wird daraus fast dasselbe Haus.',
    text: 'Drei Modelle eines Anbieters bekamen dasselbe Haus und dieselben zehn Änderungen. Von 58 Bauteilen und Räumen wurden 23 verschieden. Dann bekamen sie zwölf Regeln aus dem Büro und ein Programm, das nachmisst. Bei einem neuen Auftrag an zwei der Modelle fand es ohne die Regeln 24 Verstöße, mit den Regeln keinen.',
    link: 'Im Blog: Zehn Sätze, drei Häuser',
    unit: 'von 58 Teilen verschieden',
    steps: [
      { value: '23', text: 'mit dem Auftrag allein' },
      { value: '13', text: 'mit den Regeln des Büros' },
      { value: '1', text: 'nach der zweiten Prüfung' },
    ],
  },
  time: {
    title: 'Vielen bringt sie Zeit.\nKaum jemandem Honorar.',
    figures: [
      {
        value: '44 %',
        text: 'der Büros, die KI verwenden, haben dadurch mehr Zeit für kreative, hochwertige Arbeit. 19 % widersprechen.',
        source: { text: 'RIBA AI Report 2026', href: RIBA },
      },
      {
        value: '7 %',
        text: 'konnten deshalb höhere Honorare verlangen. 58 % widersprechen.',
        source: { text: 'RIBA AI Report 2026', href: RIBA },
      },
      {
        value: '86 %',
        text: 'der Büros, die KI verwenden, halten es für schwer oder unmöglich, fünf Jahre Berufserfahrung damit zu ersetzen.',
        source: { text: 'ifo Institut, Deutschland, Mai 2026', href: IFO },
      },
    ],
  },
  law: {
    title: 'Unterschreiben\nmüssen Sie.',
    items: [
      {
        key: 'Verantwortung',
        text: 'Wer einen Bauplan verfasst, ist für dessen Richtigkeit und Vollständigkeit verantwortlich. Die Bewilligung ändert daran nichts. So steht es etwa in Oberösterreich.',
        source: { text: '§\u00a029 Abs.\u00a07 Oö. Bauordnung', href: BO_UPPER_AUSTRIA },
      },
      {
        key: 'Verschwiegenheit',
        text: 'Pläne, Gutachten und Personendaten gehören in keinen frei zugänglichen Online-Dienst.',
        source: { text: 'KI-Leitfaden der Ziviltechniker:innen', href: CHAMBER_GUIDE },
      },
      {
        key: 'Bilder',
        text: 'Wirkt ein KI-Bild fälschlich echt, etwa das geplante Haus in der wirklichen Straße, müssen Sie das seit 2.\u00a0August 2026 offenlegen.',
        source: { text: 'Art.\u00a050 KI-Verordnung', href: AI_ACT },
      },
      {
        key: 'Können',
        text: 'Ihr Büro muss alle, die mit KI arbeiten, dabei unterstützen, ihre KI-Kenntnisse auszubauen. Ein bestimmtes Niveau verlangt das Gesetz nicht.',
        source: { text: 'Art.\u00a04 KI-Verordnung', href: AI_ACT },
      },
    ],
  },
  method: {
    title: 'So haben wir gezählt.',
    items: [
      {
        key: 'Grundlage',
        text: 'Der Anthropic Economic Index, Ausgabe Oktober 2026: eine weltweite Stichprobe von Gesprächen mit Claude in den Tarifen Free, Pro und Max. Verträge für Teams und Unternehmen sind nicht dabei. Jedes Gespräch ist einer Aufgabe aus der Berufsdatenbank O*NET zugeordnet.',
      },
      {
        key: 'Messbar',
        text: 'Eine Aufgabe zählt, sobald der Datensatz sie in einem Monat ausweist. Seit Februar 2026 sind es jeden Monat dieselben neun. Im Mai kam das Gewinnen neuer Aufträge dazu, im Datensatz unter dem gleichlautenden Eintrag der Landschaftsarchitektur. In Claude Code und über die Programmierschnittstelle kommt keine zehnte dazu.',
      },
      {
        key: 'Grenzen',
        text: 'Auf Architekturaufgaben entfielen im Oktober 0,08 % der Gespräche, das ist eine kleine Stichprobe. Gezählt wird die Aufgabe, nicht der Beruf der Person. Was auch andere Berufe tun, etwa Präsentationen, kann dort gezählt sein. Die Zuordnung macht selbst eine KI, und andere KI-Modelle fehlen. Anthropics Arbeitsmarktdaten vom Dezember 2026 ordnen nach einem anderen Verfahren zu und finden Nutzung in drei der 24 Aufgaben, darunter im Gewinnen neuer Aufträge.',
      },
      {
        key: 'Stand',
        text: '25.\u00a0Dezember 2026. Die Auswertung dürfen Sie mit Quellenangabe weiterverwenden.',
      },
    ],
    sources: [
      { text: 'Daten: Anthropic, CC BY', href: INDEX },
      { text: 'Aufgaben: O*NET, 17-1011.00', href: ONET },
    ],
  },
  faqTitle: 'Häufige Fragen.',
  faq: [
    {
      q: 'Was kann KI in der Architektur heute?',
      a: 'Vor allem Texte: Vertragsunterlagen, Studien und Berichte. Dazu kommen Grundrissvorschläge, 3D-Modelle, Berechnungen zur Energie und Angaben zu Material und Kosten. In den Nutzungsdaten von Claude sind das neun der 24 Aufgaben, mit denen das US-Arbeitsministerium den Beruf beschreibt (Oktober 2026).',
    },
    {
      q: 'Wird KI Architekt:innen ersetzen?',
      a: 'Die Daten zeigen Hilfe bei einzelnen Aufgaben, keinen Ersatz. Messbar genutzt wird Claude in neun von 24, Baustelle, Vergabe und Koordination sind nicht darunter. 86 % der deutschen Büros, die KI verwenden, halten es für schwer oder unmöglich, fünf Jahre Berufserfahrung damit zu ersetzen (ifo Institut, Mai 2026). Und für den Plan steht ein Mensch ein.',
    },
    {
      q: 'Kann KI einen Grundriss entwerfen?',
      a: 'Einen Vorschlag, ja. Ob er am Grundstück, im Budget und nach der Bauordnung funktioniert, prüft sie damit nicht. In den Nutzungsdaten vom Oktober 2026 ist nur jedes vierte Gespräch über Grundrisse beruflich, die meisten sind privat.',
    },
    {
      q: 'Kann KI Pläne lesen?',
      a: 'Zum Teil. Schwer fällt ihr, was sich erst aus mehreren Stellen ergibt. Im Benchmark LED-Bench vom Oktober 2026 beantwortete das beste Modell 49 % der Fragen zu großformatigen Architekturplänen richtig, sein Vorgänger 18 %. Lassen Sie sich zu jeder Aussage die Stelle im Plan zeigen.',
    },
    {
      q: 'Wie viele Architekturbüros verwenden KI?',
      a: 'In Deutschland 54 %, nach 34 % im Jahr davor und 7 % im Jahr 2023 (ifo Institut, Mai 2026). In der Umfrage des britischen Verbands RIBA sind es 74 %, zumindest in einzelnen Projekten (2026). Von denen, die KI verwenden, haben sie erst 15 % fest in die tägliche Arbeit eingebaut.',
    },
    {
      q: 'Darf ich Pläne in ChatGPT hochladen?',
      a: 'In einen frei zugänglichen Dienst nicht, rät die Bundeskammer der Ziviltechniker:innen. Für einen Dienst mit Vertrag klären Sie drei Dinge: Gibt es eine Vereinbarung zur Auftragsverarbeitung, ist das Training mit Ihren Daten ausgeschlossen, und erlaubt es Ihre Verschwiegenheitspflicht?',
    },
    {
      q: 'Müssen KI-Renderings gekennzeichnet werden?',
      a: 'Ja, wenn das Bild wirklichen Orten oder Gebäuden ähnelt und fälschlich als echt durchgehen würde (Art.\u00a050 Abs.\u00a04 KI-Verordnung, seit 2.\u00a0August 2026). Bei einer erkennbaren Entwurfsdarstellung kommt es auf den Einzelfall an. Die Zeile „Visualisierung, mit KI erzeugt“ schafft Klarheit.',
    },
  ],
  cta: {
    title: '{name} automatisiert Prozesse.\nNicht Architektur.',
    text: 'Bringen Sie die Aufgabe mit, die Sie am öftesten vom Entwerfen abhält.',
  },
};

const en: typeof de = {
  title: 'AI in architecture: what it can do today',
  description:
    'Claude is measurably used in nine of the 24 tasks of the profession. On questions about figures, experts score 95%, the best model tested 52%.',
  hero: {
    title: 'AI in architecture.\nNine of 24 tasks.',
    text: 'The US Department of Labor describes the profession in 24 tasks. In nine of them, people measurably work with the AI model Claude. Site visits, contract awards and coordinating consultants do not show up in the dataset.',
  },
  drawing: {
    label: 'Twenty-four tasks as lines from April 2024 to October 2026. A line opens in the months in which AI is measurable in the task. In October 2026 that is nine.',
    from: 'April 2024',
    to: 'October 2026',
    source: { text: 'Our own analysis of the Anthropic Economic Index', href: INDEX },
  },
  tasks: {
    title: 'Six in April 2024.\nNine in October 2026.',
    lead: 'The new ones are drawing plans, building 3D models and working out what spaces a client needs.',
    text: 'The other fifteen are grey. Fourteen of them are not reported in any month, because too few conversations fall on them. Winning new work appears once, in May 2026.',
    measured: 'Measurable with AI',
    unmeasured: 'Not measurable at present',
    names: {
      130: 'Prepare details on materials, costs and construction time',
      134: 'Prepare contract documents for builders',
      140: 'Write studies, reports and manuals',
      19590: 'Calculate energy savings',
      20486: 'Plan layouts',
      136: 'Work engineering into the design',
      20488: 'Build 3D models',
      20479: 'Draw plans',
      131: 'Work out what spaces the client needs',
      138: 'Administer construction contracts',
      139: 'Represent the client in the award',
      19591: 'Upgrade existing buildings ecologically',
      19592: 'Plan sustainable buildings',
      19593: 'Design buildings to green standards',
      19594: 'Gather sustainability data',
      19595: 'Study feasibility',
      19596: 'Design buildings to the regulations',
      20480: 'Direct the drawing team',
      20481: 'Go through drawings with the client',
      20482: 'Win new work',
      20483: 'Develop construction drawings',
      20484: 'Walk the site',
      20485: 'Coordinate consultants',
      20487: 'Inspect plots',
    },
  },
  output: {
    title: 'Almost every second time,\nthe result is a document.',
    lead: 'Contract documents, studies, reports.',
    text: 'Members of the German chambers of architects report much the same. Those who use AI write with it: 58% do so often or very often. For 3D models and variants it is under 10%.',
    source: { text: 'Federal Chamber of German Architects, survey 2025', href: CHAMBERS },
    figures: [
      {
        value: '46%',
        text: 'of conversations on architecture tasks end in a document or report. Across all conversations it is 16%.',
        source: { text: 'Anthropic Economic Index, October 2026', href: INDEX },
      },
      {
        value: '52%',
        text: 'of these conversations take several rounds: set out, read, change. Across all conversations it is 29%.',
        source: { text: 'Anthropic Economic Index, October 2026', href: INDEX },
      },
    ],
  },
  reading: {
    title: 'When it comes to looking,\nyou are still far ahead.',
    lead: 'Experts solve 95% of questions about figures from the research literature of architecture and construction. The best AI model tested solves 52%.',
    text: 'It fails most often at combining: the single values are right, the conclusion is not. The gap is closing. On large-format architectural drawings, the best model answers 49% of the questions, while its predecessor reached 18%.',
    drawing: 'Two hatchings of 1,212 strokes each, one stroke per question. With the experts, 66 strokes fall out of line, with the best AI model tested 585.',
    people: 'Experts',
    model: 'Best AI model tested',
    wrong: 'wrong',
    unit: '1,212 questions, one stroke each',
    sources: [
      { text: 'MMArch, August 2026', href: FIGURE_QUESTIONS },
      { text: 'LED-Bench, October 2026', href: SHEET_QUESTIONS },
    ],
  },
  office: {
    title: 'Three AIs, one brief,\nthree houses.',
    lead: 'With the office’s rules and a check, it becomes almost the same house.',
    text: 'Three models from one provider got the same house and the same ten changes. Of 58 building parts and rooms, 23 came out different. Then they got twelve rules from the office and a program that measures the result. On a new brief for two of the models it found 24 breaches without the rules, and none with them.',
    link: 'On the blog: Ten sentences, three houses',
    unit: 'of 58 parts different',
    steps: [
      { value: '23', text: 'with the brief alone' },
      { value: '13', text: 'with the office’s rules' },
      { value: '1', text: 'after the second check' },
    ],
  },
  time: {
    title: 'More time for many.\nHigher fees for hardly anyone.',
    figures: [
      {
        value: '44%',
        text: 'of practices that use AI have more time for creative, high-value work because of it. 19% disagree.',
        source: { text: 'RIBA AI Report 2026', href: RIBA },
      },
      {
        value: '7%',
        text: 'have been able to raise their fees because of it. 58% disagree.',
        source: { text: 'RIBA AI Report 2026', href: RIBA },
      },
      {
        value: '86%',
        text: 'of practices that use AI think it hard or impossible to replace five years of professional experience with it.',
        source: { text: 'ifo Institute, Germany, May 2026', href: IFO },
      },
    ],
  },
  law: {
    title: 'The signature\nis yours.',
    items: [
      {
        key: 'Responsibility',
        text: 'Whoever draws up a building plan is responsible for it being correct and complete. The permit does not change that. Upper Austria, for example, puts it this way.',
        source: { text: '§\u00a029(7) Upper Austrian Building Code', href: BO_UPPER_AUSTRIA },
      },
      {
        key: 'Confidentiality',
        text: 'Plans, expert reports and personal data do not belong in a freely accessible online service.',
        source: { text: 'AI guide of the Austrian chamber (German)', href: CHAMBER_GUIDE },
      },
      {
        key: 'Images',
        text: 'If an AI image would falsely pass as real, such as the planned house in the actual street, you have had to disclose that since 2\u00a0August 2026.',
        source: { text: 'Art.\u00a050 EU AI Act', href: AI_ACT },
      },
      {
        key: 'Skills',
        text: 'Your office must support everyone who works with AI in building their AI skills. The law does not ask for a particular level.',
        source: { text: 'Art.\u00a04 EU AI Act', href: AI_ACT },
      },
    ],
  },
  method: {
    title: 'How we counted.',
    items: [
      {
        key: 'Basis',
        text: 'The Anthropic Economic Index, October 2026 release: a worldwide sample of conversations with Claude on the Free, Pro and Max plans. Team and enterprise contracts are not included. Each conversation is matched to a task from the occupational database O*NET.',
      },
      {
        key: 'Measurable',
        text: 'A task counts once the dataset reports it in a month. Since February 2026 it has been the same nine every month. In May, winning new work joined them, listed in the dataset under the identically worded entry for landscape architects. Claude Code and the programming interface add no tenth.',
      },
      {
        key: 'Limits',
        text: 'In October, 0.08% of conversations were about architecture tasks, which is a small sample. The task is counted, not the person’s profession. What other professions do too, such as presentations, may be counted there. An AI does the matching, and other AI models are missing. Anthropic’s labour market data of December 2026 uses a different matching method and finds use in three of the 24 tasks, winning new work among them.',
      },
      {
        key: 'As of',
        text: '25\u00a0December 2026. You may reuse this analysis if you name the source.',
      },
    ],
    sources: [
      { text: 'Data: Anthropic, CC BY', href: INDEX },
      { text: 'Tasks: O*NET, 17-1011.00', href: ONET },
    ],
  },
  faqTitle: 'Frequently asked questions.',
  faq: [
    {
      q: 'What can AI do in architecture today?',
      a: 'Mostly text: contract documents, studies and reports. Then layout proposals, 3D models, energy calculations and details on materials and costs. In Claude’s usage data, that is nine of the 24 tasks by which the US Department of Labor describes the profession (October 2026).',
    },
    {
      q: 'Will AI replace architects?',
      a: 'The data shows help with single tasks, not a replacement. Claude is measurably used in nine of 24, and site visits, contract awards and coordination are not among them. 86% of German practices that use AI think it hard or impossible to replace five years of professional experience with it (ifo Institute, May 2026). And a person answers for the plan.',
    },
    {
      q: 'Can AI design a floor plan?',
      a: 'A proposal, yes. That does not tell you whether it works on the plot, within the budget and under the building code. In the usage data for October 2026, only one in four conversations about layouts is for work, and most are private.',
    },
    {
      q: 'Can AI read architectural drawings?',
      a: 'In part. What only follows from several places at once is hard for it. In the LED-Bench benchmark of October 2026, the best model answered 49% of the questions on large-format architectural drawings correctly, its predecessor 18%. Ask to be shown the place in the drawing for every statement.',
    },
    {
      q: 'How many architecture practices use AI?',
      a: 'In Germany 54%, after 34% the year before and 7% in 2023 (ifo Institute, May 2026). In the survey by the British institute RIBA it is 74%, on at least some projects (2026). Of those that use AI, only 15% have it embedded in their day-to-day work.',
    },
    {
      q: 'May I upload plans to ChatGPT?',
      a: 'Not to a freely accessible service, advises the Austrian chamber of architects and engineers. For a service under contract, settle three things: is there a data processing agreement, is training on your data ruled out, and does your duty of confidentiality allow it?',
    },
    {
      q: 'Do AI renderings have to be labelled?',
      a: 'Yes, if the image resembles real places or buildings and would falsely pass as real (Art.\u00a050(4) of the EU AI Act, since 2\u00a0August 2026). For an image that is recognisably a design, it depends on the case. The line “Visualisation, made with AI” settles it.',
    },
  ],
  cta: {
    title: '{name} automates processes.\nNot architecture.',
    text: 'Bring the task that most often keeps you from designing.',
  },
};

export default { de, en };
