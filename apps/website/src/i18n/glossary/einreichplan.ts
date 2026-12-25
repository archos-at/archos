import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Einreichplan: Inhalt, Maßstab, Farben, Checkliste',
  description:
    'Einreichplan und Einreichplanung in Österreich: welche Pläne, welcher Maßstab, welche Farben, wie viele Ausfertigungen und wer unterschreibt, je Bundesland.',
  name: 'Einreichplan',
  heading: 'Was gehört in einen Einreichplan?',
  answer:
    'Der Einreichplan ist der Plansatz, den Sie der Baubehörde mit dem Antrag auf Baubewilligung vorlegen. Dazu gehören Lageplan, Grundrisse, Schnitte und Ansichten, begleitet von der Baubeschreibung. Maßstab, Farben, Zahl der Ausfertigungen und Unterschriften regelt jedes Bundesland in seiner Bauordnung oder in einer Verordnung dazu.',
  drawing: 'Ein Schnitt auf einem Planblatt mit Rahmen, Plankopf und Maßketten, die neuen Wände rot.',
  blocks: [
    {
      kind: 'rows',
      title: 'Diese Teile hat ein Einreichplan.',
      cite: [0, 2, 3],
      rows: [
        {
          key: 'Lageplan',
          value:
            'Der Bauplatz mit seinen Grenzen, die Nachbargrundstücke, der Bestand, das neue Bauwerk und die Nordrichtung. Welche Angaben genau hineinmüssen, zählt die Bauordnung oder die Verordnung des Landes auf.',
        },
        { key: 'Grundrisse', value: 'Alle Geschoße mit der Widmung der Räume.' },
        { key: 'Schnitte', value: 'Alle, die man zum Beurteilen braucht, bei Gebäuden vor allem durch die Stiegen.' },
        { key: 'Ansichten', value: 'Die Fassaden, soweit sie für die äußere Gestalt und den Anschluss an Nachbarbauten nötig sind.' },
        {
          key: 'Baubeschreibung',
          value: 'Flächen, Rauminhalt, Nutzung, Baustoffe und Haustechnik in Worten und Zahlen. Manche Länder verlangen auch die Gebäudeklasse.',
        },
        {
          key: 'Nachweise',
          value:
            'Je nach Vorhaben und Land etwa Energieausweis, Zustimmung der Grundeigentümer:innen, Stellplatzberechnung oder statische Vorbemessung. Sie sind Beilagen, keine Pläne, und stehen in der Bauordnung oft an anderer Stelle.',
        },
      ],
    },
    {
      kind: 'table',
      title: 'Maßstab und Ausfertigungen nach Bundesland.',
      intro: 'Stand der Bestimmungen am 25. Dezember 2026.',
      cite: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      head: ['Bundesland', 'Lageplan', 'Grundrisse, Schnitte, Ansichten', 'Ausfertigungen', 'Fundstelle'],
      rows: [
        [
          'Wien',
          '1:200 oder 1:500',
          '1:100',
          'dreifach, im elektronischen Verfahren über das Portal der Behörde',
          'BO §§ 63, 63a; Bauplanverordnung §§ 2, 3',
        ],
        [
          'Niederösterreich',
          '1:500',
          '1:100, in begründeten Fällen anders',
          'dreifach, im vereinfachten Verfahren zweifach',
          'BO 2014 §§ 18, 19',
        ],
        [
          'Oberösterreich',
          '1:500 oder 1:1000',
          '1:50, 1:100 oder 1:200',
          'zweifach, ein Exemplar genügt neben einem digitalen Plan bis DIN A3',
          'BauO § 28; Bautechnikverordnung § 22',
        ],
        ['Steiermark', '1:1000, sofern kein anderer Maßstab besser passt', '1:100, sofern kein anderer Maßstab besser passt', 'zweifach', 'BauG §§ 22, 23'],
        ['Kärnten', '1:500, sonst 1:200', '1:100, sonst 1:50', 'zweifach', 'K-BO 1996 § 10; K-BAV 2022 § 3'],
        ['Salzburg', '1:500', '1:100 oder 1:50', 'elektronisch, sonst dreifach', 'Baupolizeigesetz § 5'],
        ['Tirol', '1:500 oder größer', '1:100', 'auf Papier zweifach', 'TBO 2022 § 29; Bauunterlagenverordnung 2026 §§ 7, 8'],
        [
          'Vorarlberg',
          '1:500 oder größer',
          '1:100 oder größer',
          'Papier oder elektronisch, die Behörde kann weitere verlangen',
          'Baueingabeverordnung §§ 1, 2, 7',
        ],
        ['Burgenland', '1:200 oder 1:500', '1:100 oder 1:50', 'dreifach', 'Baugesetz § 17'],
      ],
      note: 'Die Angabe „sonst“ meint: nur wenn der erste Maßstab keine Beurteilung zulässt.',
    },
    {
      kind: 'rows',
      title: 'Welche Farben haben Neubau, Bestand und Abbruch?',
      intro:
        'Grau für Bestand, Rot für Neues und Gelb für Abbruch ist verbreitet, in den Grundrissen aber nicht überall. Wien und Oberösterreich färben dort nach Baustoff, und sie tun es verschieden.',
      cite: [1, 4, 5, 10, 11, 8, 2],
      rows: [
        {
          key: 'Wien, Lageplan',
          value: 'Neu rot, Bestand grau, Abbruch gelb. Was abgebrochen und an derselben Stelle neu errichtet wird, ist rot-gelb schraffiert.',
        },
        {
          key: 'Wien, Grundrisse und Schnitte',
          value: 'Bestand grau, Abbruch gelb. Neu nach Baustoff: Ziegel rot, Beton grün, Stahlbeton schwarz, Stahl blau, Holz braun.',
        },
        { key: 'Oberösterreich, Lageplan', value: 'Bestand grau, geplant rot, Abbruch gelb.' },
        {
          key: 'Oberösterreich, Grundrisse und Schnitte',
          value: 'Bestand grau. Neu nach Baustoff: Mauerwerk rot, Beton grün, Stahlbeton blau, Stahlkonstruktion violett, Holz braun.',
        },
        { key: 'Steiermark', value: 'Bei Zu- und Umbauten Abbruch gelb, neue Bauteile rot.' },
        {
          key: 'Tirol',
          value: 'Schraffuren in Grau für Bestand, Rot für Geplantes, Gelb für Abbruch, im Lageplan und bei Zu- und Umbauten auch in Grundrissen und Schnitten. Im Lageplan sind die Bauplatzgrenzen grün.',
        },
        { key: 'Vorarlberg', value: 'Grau, Gelb und Rot, oder eine andere Unterscheidung, etwa durch Signaturen oder Schraffuren.' },
        { key: 'Salzburg', value: 'Bestand, Abbruch und Neubau verschiedenfarbig in den technisch üblichen Farben.' },
        { key: 'Niederösterreich', value: 'Neu, Bestand, Abbruch und die Baustoffe farblich verschieden. Bestimmte Farben schreibt das Gesetz nicht vor.' },
      ],
    },
    {
      kind: 'passage',
      title: 'Wer darf als Planverfasser:in unterschreiben?',
      intro: 'Wien sagt es in der Liste der Einreichunterlagen (§ 63 Abs. 1 lit. a BO für Wien).',
      cite: [0],
      quote: 'die Baupläne müssen von einem nach den für die Berufsausübung maßgeblichen Vorschriften Berechtigten verfaßt und unterfertigt sein',
      quoteLang: 'de',
    },
    {
      kind: 'rows',
      title: 'Wer unterschreibt den Plan?',
      intro:
        'Die Berechtigung selbst steht im Berufsrecht, etwa im Ziviltechnikergesetz und in der Gewerbeordnung. Wer außer den Verfasser:innen unterschreiben muss, ist je Land verschieden.',
      cite: [0, 2, 3, 5, 6, 8, 9, 10, 11, 12],
      rows: [
        { key: 'Wien', value: 'Die berechtigte Person. Im elektronischen Verfahren sind die Pläne elektronisch signiert (§§ 63a, 65 BO).' },
        {
          key: 'Niederösterreich',
          value: 'Alle Beilagen unterschreiben ihre Verfasser:innen, die für Vollständigkeit und Richtigkeit verantwortlich sind (§ 18 Abs. 2 BO).',
        },
        {
          key: 'Oberösterreich',
          value:
            'Planverfasser:in, Grundeigentümer:innen, Bauwerber:in und Bauführer:in. Bei den in § 29 Abs. 5 BauO genannten Vorhaben darf nur eine gesetzlich befugte Person den Plan erstellen.',
        },
        {
          key: 'Steiermark',
          value: 'Bauwerber:in, Grundeigentümer:innen oder Bauberechtigte und die Verfasser:innen, die gesetzlich berechtigt sein müssen (§ 23 Abs. 4 BauG).',
        },
        { key: 'Kärnten', value: 'Eine berechtigte Person erstellt und unterschreibt, die Bewilligungswerber:in unterschreibt mit (§ 10 Abs. 4 K-BO).' },
        {
          key: 'Salzburg',
          value:
            'Antragsteller:in und Verfasser:in. Werden Bauten, Zu- oder Aufbauten mit mehr als 300 m³ umbautem Raum errichtet, muss die Verfasser:in ausdrücklich befugt sein (§ 5 Abs. 9 Baupolizeigesetz).',
        },
        { key: 'Tirol', value: 'Die befugte Person oder Stelle, die den Plan verfasst hat (§ 31 Abs. 6 TBO), bei digitalen Plänen mit elektronischer Signatur.' },
        { key: 'Vorarlberg', value: 'Wer den Plan verfasst hat, bei elektronischer Einreichung mit qualifizierter Signatur (§ 1 Abs. 8 Baueingabeverordnung).' },
        {
          key: 'Burgenland',
          value:
            'Eine befugte Planverfasser:in erstellt den Plan, Bauwerber:in und Planverfasser:in unterschreiben (§ 17 Abs. 3). Im Verfahren nach § 17 unterschreiben außerdem die Eigentümer:innen der Grundstücke, die weniger als 15 m von den Fronten des Baus entfernt sind, ihre Zustimmung auf den Plänen.',
        },
      ],
    },
    {
      kind: 'steps',
      title: 'Was kommt vor und nach der Einreichung?',
      cite: [0, 2, 3, 5],
      steps: [
        {
          title: 'Widmung und Bebauungsplan klären.',
          text: 'Sie legen fest, ob und wie hoch gebaut werden darf. Wo man sie bekommt, steht unter [Bebauungsplan](glossary/bebauungsplan).',
        },
        {
          title: 'Bauplatz klären.',
          text: 'In Wien braucht der Antrag die Bewilligung des Bauplatzes oder den Nachweis, dass das Verfahren läuft (§ 63 Abs. 1 lit. f). Auch Oberösterreich und die Steiermark verlangen Angaben oder Nachweise zum Bauplatz.',
        },
        {
          title: 'Verfahren wählen.',
          text: 'Nicht jedes Vorhaben braucht eine Baubewilligung. Wien kennt daneben die Bauanzeige (§ 62) und bewilligungsfreie Vorhaben (§ 62a). Niederösterreich unterscheidet bewilligungspflichtige (§§ 14, 15), meldepflichtige (§ 16) und freie Vorhaben (§ 17).',
        },
        {
          title: 'Einreichen.',
          text: 'Antrag, Pläne, Baubeschreibung und Nachweise gehen an die Baubehörde, auf Papier oder elektronisch, wie das Land es vorsieht.',
        },
        {
          title: 'Baubeginn anzeigen.',
          text: 'In Wien meldet die Bauführer:in den Beginn mindestens drei Tage vorher, bei einer Bauanzeige spätestens am selben Tag (§ 124 Abs. 2). In Niederösterreich zeigt die Bauherrschaft das Datum vorher an (§ 26).',
        },
        {
          title: 'Fristen im Blick behalten.',
          text: 'In Wien wird die Bewilligung unwirksam, wenn der Bau nicht binnen vier Jahren ab Rechtskraft beginnt oder nicht binnen vier Jahren nach Baubeginn fertig ist (§ 74 Abs. 1). In Niederösterreich sind es zwei Jahre bis zum Beginn und fünf Jahre bis zur Fertigstellung (§ 24 Abs. 1).',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'Checkliste vor dem Einreichen.',
      intro: 'Zum Durchgehen im Büro, bevor der Plansatz die Tür verlässt.',
      rows: [
        { key: 'Fassung', value: 'Gilt die Fassung der Bauordnung, mit der Sie geplant haben, noch am Tag der Einreichung? [So finden Sie sie im RIS](glossary/ris).' },
        { key: 'Vollständigkeit', value: 'Lageplan, alle Geschoße samt Keller, die nötigen Schnitte, alle relevanten Ansichten, Baubeschreibung.' },
        { key: 'Maßstab', value: 'Auf jedem Blatt angegeben und zum Land passend. Der Lageplan hat einen Nordpfeil.' },
        { key: 'Farben', value: 'Bestand, Neubau und Abbruch unterscheidbar, die Baustoffe nach den Regeln des Landes.' },
        { key: 'Zahlen', value: 'Flächen und Rauminhalt in Plan und Baubeschreibung gleich. Gebäudeklasse und Fluchtniveau angegeben, wo verlangt.' },
        { key: 'Nachweise', value: 'Energieausweis, Stellplätze, Zustimmung der Grundeigentümer:innen und was Ihr Land noch verlangt.' },
        { key: 'Unterschriften', value: 'Alle, die das Land verlangt, auf Papier oder elektronisch.' },
        { key: 'Form', value: 'Ausfertigungen gezählt, gefaltet auf das verlangte Format oder als Dateien im verlangten Format und Seitenmaß.' },
      ],
    },
  ],
  product:
    '{name} beantwortet Fragen zur Bauordnung und zu den OIB-Richtlinien im Bundesland Ihres Projekts und öffnet die Fundstelle im Original. Es liest die Unterlagen des Projekts. Eine Vorprüfung durch die Behörde ersetzt es nicht.',
  faq: [
    {
      q: 'Was ist der Unterschied zwischen Einreichplanung und Ausführungsplanung?',
      a: 'Die Einreichplanung richtet sich an die Behörde und zeigt, was bewilligt werden soll. Die Ausführungsplanung richtet sich an die Baustelle und zeigt, wie gebaut wird. Die Pläne für die Einreichung sind meist im Maßstab 1:100, die Ausführungspläne gehen ins Detail.',
    },
    {
      q: 'In welchem Maßstab ist ein Einreichplan?',
      a: 'Grundrisse, Schnitte und Ansichten sind meist im Maßstab 1:100. Beim Lageplan reicht die Spanne von 1:200 bis 1:1000, je nach Bundesland.',
    },
    {
      q: 'Welche Farben hat ein Einreichplan?',
      a: 'Verbreitet sind Grau für den Bestand, Rot für Neues und Gelb für Abbruch. In Wien und Oberösterreich werden neue Bauteile in Grundrissen und Schnitten nach Baustoff gefärbt, und die Farben unterscheiden sich zwischen den beiden Ländern.',
    },
    {
      q: 'Kann ich meinen Einreichplan selbst zeichnen?',
      a: 'Bei bewilligungspflichtigen Neubauten in der Regel nicht. Wien, Niederösterreich, die Steiermark, Kärnten, Tirol und das Burgenland verlangen eine befugte Person für Planung oder Verfassung, Oberösterreich und Salzburg für die im Gesetz genannten Vorhaben. Ob Ihr Vorhaben darunter fällt, sagt die Bauordnung des Landes oder die Baubehörde.',
    },
    {
      q: 'Wie viele Ausfertigungen braucht die Behörde?',
      a: 'Auf Papier sind es meist zwei oder drei. Salzburg will die Unterlagen grundsätzlich elektronisch, und auch Wien führt ein elektronisches Verfahren über ein Portal.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Submission plans in Austria: contents and checks',
  description:
    'Submission plans in Austria (Einreichplan): which drawings, what scale and colours, how many copies and who may sign, state by state, with a checklist.',
  name: 'Submission plan',
  heading: 'What goes into a submission plan?',
  answer:
    'The submission plan (Einreichplan) is the set of drawings you hand to the building authority with the application for a building permit. It holds the site plan, floor plans, sections and elevations, with a written building description. Each state sets the scale, colours, number of copies and signatures in its building code or an ordinance under it.',
  drawing: 'A section on a drawing sheet with frame, title block and dimensions, the new walls in red.',
  blocks: [
    {
      kind: 'rows',
      title: 'These are the parts of a submission plan.',
      cite: [0, 2, 3],
      rows: [
        {
          key: 'Site plan',
          value:
            'The building plot with its boundaries, the neighbouring plots, existing structures, the new building and north. The building code or ordinance of the state lists the exact contents.',
        },
        { key: 'Floor plans', value: 'Every storey, with the use of each room.' },
        { key: 'Sections', value: 'As many as needed to assess the design, in buildings mainly through the stairs.' },
        { key: 'Elevations', value: 'The façades, as far as needed to judge the appearance and the junction with neighbouring buildings.' },
        {
          key: 'Building description',
          value: 'Areas, volume, use, materials and building services in words and figures. Some states also ask for the building class.',
        },
        {
          key: 'Evidence',
          value:
            'Depending on project and state, for example the energy certificate, the owners’ consent, the parking calculation or a preliminary structural design. They are enclosures rather than drawings, so check that list separately.',
        },
      ],
    },
    {
      kind: 'table',
      title: 'Scale and number of copies by state.',
      intro: 'Provisions as they stood on 25 December 2026.',
      cite: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      head: ['State', 'Site plan', 'Plans, sections, elevations', 'Copies', 'Source'],
      rows: [
        ['Vienna', '1:200 or 1:500', '1:100', 'three, or through the authority’s portal in the electronic procedure', 'BO §§ 63, 63a; Bauplanverordnung §§ 2, 3'],
        ['Lower Austria', '1:500', '1:100, another scale for good reason', 'three, two in the simplified procedure', 'BO 2014 §§ 18, 19'],
        ['Upper Austria', '1:500 or 1:1000', '1:50, 1:100 or 1:200', 'two, one is enough with a digital plan up to A3', 'BauO § 28; Bautechnikverordnung § 22'],
        ['Styria', '1:1000 unless another scale suits better', '1:100 unless another scale suits better', 'two', 'BauG §§ 22, 23'],
        ['Carinthia', '1:500, otherwise 1:200', '1:100, otherwise 1:50', 'two', 'K-BO 1996 § 10; K-BAV 2022 § 3'],
        ['Salzburg', '1:500', '1:100 or 1:50', 'electronic, otherwise three', 'Baupolizeigesetz § 5'],
        ['Tyrol', '1:500 or larger', '1:100', 'two on paper', 'TBO 2022 § 29; Bauunterlagenverordnung 2026 §§ 7, 8'],
        ['Vorarlberg', '1:500 or larger', '1:100 or larger', 'paper or electronic, the authority may ask for more', 'Baueingabeverordnung §§ 1, 2, 7'],
        ['Burgenland', '1:200 or 1:500', '1:100 or 1:50', 'three', 'Baugesetz § 17'],
      ],
      note: '“Otherwise” means only if the first scale does not allow the authority to assess the project.',
    },
    {
      kind: 'rows',
      title: 'Which colours mark new work, existing fabric and demolition?',
      intro:
        'Grey for existing, red for new and yellow for demolition is common, but not everywhere in floor plans. Vienna and Upper Austria colour them by material, and they do it differently.',
      cite: [1, 4, 5, 10, 11, 8, 2],
      rows: [
        { key: 'Vienna, site plan', value: 'New red, existing grey, demolition yellow. Parts demolished and rebuilt in the same place are hatched red and yellow.' },
        {
          key: 'Vienna, plans and sections',
          value: 'Existing grey, demolition yellow. New work by material: brick red, concrete green, reinforced concrete black, steel blue, timber brown.',
        },
        { key: 'Upper Austria, site plan', value: 'Existing grey, planned red, demolition yellow.' },
        {
          key: 'Upper Austria, plans and sections',
          value: 'Existing grey. New work by material: masonry red, concrete green, reinforced concrete blue, steel construction violet, timber brown.',
        },
        { key: 'Styria', value: 'For additions and alterations demolition yellow, new parts red.' },
        { key: 'Tyrol', value: 'Hatching in grey for existing, red for planned, yellow for demolition, on the site plan and, for additions and alterations, on floor plans and sections too. On the site plan the plot boundaries are green.' },
        { key: 'Vorarlberg', value: 'Grey, yellow and red, or another distinction such as symbols or hatching.' },
        { key: 'Salzburg', value: 'Existing, demolition and new work in different colours, the technically usual ones.' },
        { key: 'Lower Austria', value: 'New, existing, demolished and the materials in different colours. The act does not name the colours.' },
      ],
    },
    {
      kind: 'passage',
      title: 'Who may sign as the author of the plans (Planverfasser:in)?',
      intro: 'Vienna puts it in the list of enclosures (§ 63(1)(a) Building Code for Vienna). Our translation; only the German text is binding.',
      cite: [0],
      quote: 'the building plans must be drawn up and signed by a person entitled to do so under the rules governing the profession',
      quoteLang: 'en',
    },
    {
      kind: 'rows',
      title: 'Who signs the plan?',
      intro:
        'The entitlement itself comes from professional law, such as the Ziviltechnikergesetz and the Trade Code. Who has to sign besides the author differs between states.',
      cite: [0, 2, 3, 5, 6, 8, 9, 10, 11, 12],
      rows: [
        { key: 'Vienna', value: 'The entitled person. In the electronic procedure the plans carry an electronic signature (§§ 63a, 65 BO).' },
        { key: 'Lower Austria', value: 'The authors sign every enclosure and are responsible for its completeness and accuracy (§ 18(2) BO).' },
        {
          key: 'Upper Austria',
          value: 'The author of the plans, the landowners, the applicant and the site manager (Bauführer:in). For the projects named in § 29(5) BauO only a legally authorised person may draw up the plan.',
        },
        { key: 'Styria', value: 'The applicant, the owners or building right holders, and the authors, who must be legally entitled (§ 23(4) BauG).' },
        { key: 'Carinthia', value: 'An entitled person draws up and signs, and the applicant signs too (§ 10(4) K-BO).' },
        {
          key: 'Salzburg',
          value: 'The applicant and the author. For buildings and additions with more than 300 m³ of enclosed volume the author must be expressly authorised (§ 5(9) Baupolizeigesetz).',
        },
        { key: 'Tyrol', value: 'The authorised person or body that drew up the plan (§ 31(6) TBO), with an electronic signature on digital plans.' },
        { key: 'Vorarlberg', value: 'Whoever drew up the plan, with a qualified electronic signature if submitted electronically (§ 1(8) Baueingabeverordnung).' },
        {
          key: 'Burgenland',
          value:
            'An authorised author draws up the plan, applicant and author sign it (§ 17(3)). In the procedure under § 17 the owners of plots less than 15 m from the fronts of the building also sign their consent on the plans.',
        },
      ],
    },
    {
      kind: 'steps',
      title: 'What comes before and after submission?',
      cite: [0, 2, 3, 5],
      steps: [
        {
          title: 'Check zoning and the development plan.',
          text: 'They decide whether and how high you may build. Where to get them is explained under [development plan](glossary/bebauungsplan).',
        },
        {
          title: 'Settle the building plot.',
          text: 'In Vienna the application needs the approval of the building plot or proof that the procedure is pending (§ 63(1)(f)). Upper Austria and Styria also ask for particulars or evidence about the plot.',
        },
        {
          title: 'Choose the procedure.',
          text: 'Not every project needs a building permit. Vienna also has the building notification (§ 62) and permit-free work (§ 62a). Lower Austria separates projects that need a permit (§§ 14, 15), a report (§ 16) or nothing (§ 17).',
        },
        { title: 'Submit.', text: 'Application, drawings, description and evidence go to the building authority, on paper or electronically as the state provides.' },
        {
          title: 'Report the start of work.',
          text: 'In Vienna the site manager reports the start at least three days ahead, or on the same day for a building notification (§ 124(2)). In Lower Austria the client reports the date in advance (§ 26).',
        },
        {
          title: 'Watch the deadlines.',
          text: 'In Vienna the permit lapses if work does not start within four years of it becoming final or is not finished within four years of the start (§ 74(1)). In Lower Austria it is two years to start and five years to finish (§ 24(1)).',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'Checklist before you submit.',
      intro: 'For the office to go through before the set leaves the door.',
      rows: [
        { key: 'Version', value: 'Is the version of the building code you designed with still in force on the day of submission? [How to find it in RIS](glossary/ris).' },
        { key: 'Completeness', value: 'Site plan, every storey including the cellar, the sections needed, all relevant elevations, building description.' },
        { key: 'Scale', value: 'Stated on every sheet and right for the state. The site plan has a north arrow.' },
        { key: 'Colours', value: 'Existing, new and demolished can be told apart, materials follow the state’s rules.' },
        { key: 'Figures', value: 'Areas and volume agree between drawings and description. Building class and escape level stated where asked for.' },
        { key: 'Evidence', value: 'Energy certificate, parking spaces, owners’ consent and whatever else your state asks for.' },
        { key: 'Signatures', value: 'All that the state requires, on paper or electronic.' },
        { key: 'Form', value: 'Copies counted and folded to the required format, or files in the required format and page size.' },
      ],
    },
  ],
  product:
    '{name} answers questions on the building code and the OIB guidelines of your project’s state and opens the passage in the original. It reads the project documents. It does not replace the authority’s preliminary check.',
  faq: [
    {
      q: 'What is the difference between submission planning and execution planning?',
      a: 'Submission planning is addressed to the authority and shows what is to be permitted. Execution planning is addressed to the site and shows how it is to be built. Submission drawings are mostly at 1:100, execution drawings go into detail.',
    },
    {
      q: 'What scale is a submission plan in Austria?',
      a: 'Floor plans, sections and elevations are mostly at 1:100. For the site plan the range runs from 1:200 to 1:1000, depending on the state.',
    },
    {
      q: 'Which colours does a submission plan use?',
      a: 'Grey for existing, red for new and yellow for demolition are common. In Vienna and Upper Austria new parts in floor plans and sections are coloured by material, and the two states use different colours.',
    },
    {
      q: 'Can I draw my own submission plan?',
      a: 'For new buildings that need a permit, usually not. Vienna, Lower Austria, Styria, Carinthia, Tyrol and Burgenland require an authorised person to plan or draw up the documents, Upper Austria and Salzburg do so for the projects named in the law. The state’s building code or the building authority tells you whether your project is one of them.',
    },
    {
      q: 'How many copies does the authority need?',
      a: 'On paper it is mostly two or three. Salzburg wants the documents electronically as a rule, and Vienna also runs an electronic procedure through a portal.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['glossary/bebauungsplan', 'glossary/bauklasse', 'glossary/gebaeudeklasse', 'glossary/ris', 'state/wien', 'state/niederoesterreich', 'state/oberoesterreich'],
  sources: [
    {
      title: 'Bauordnung für Wien',
      passage: '§§ 62 bis 65, 74, 124',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006',
    },
    {
      title: 'Wien, Verordnung über Baupläne (Bauplanverordnung)',
      passage: '§§ 1 bis 3',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000017',
    },
    {
      title: 'NÖ Bauordnung 2014',
      passage: '§§ 14 bis 19, 24 bis 26',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001079',
    },
    {
      title: 'Oö. Bauordnung 1994',
      passage: '§§ 28, 29',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrOO&Gesetzesnummer=10000411',
    },
    {
      title: 'Oö. Bautechnikverordnung 2013',
      passage: '§§ 21 bis 23',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrOO&Gesetzesnummer=20000727',
    },
    {
      title: 'Steiermärkisches Baugesetz',
      passage: '§§ 22, 23',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrStmk&Gesetzesnummer=20000070',
    },
    {
      title: 'Kärntner Bauordnung 1996',
      passage: '§§ 10, 11',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrK&Gesetzesnummer=10000201',
    },
    {
      title: 'Kärntner Bauansuchenverordnung 2022',
      passage: '§§ 1 bis 3',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrK&Gesetzesnummer=20000448',
    },
    {
      title: 'Salzburger Baupolizeigesetz 1997',
      passage: '§§ 2, 5',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrSbg&Gesetzesnummer=10001005',
    },
    {
      title: 'Tiroler Bauordnung 2022',
      passage: '§§ 29, 31',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrT&Gesetzesnummer=20000911',
    },
    {
      title: 'Tirol, Bauunterlagenverordnung 2026',
      passage: '§§ 1, 7, 8',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrT&Gesetzesnummer=20001064',
    },
    {
      title: 'Vorarlberger Baueingabeverordnung',
      passage: '§§ 1, 2, 7',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrVbg&Gesetzesnummer=20000736',
    },
    {
      title: 'Burgenländisches Baugesetz 1997',
      passage: '§ 17',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrBgld&Gesetzesnummer=10000504',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
