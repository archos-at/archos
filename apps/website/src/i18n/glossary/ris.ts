import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'RIS: Bauordnung zum Stichtag finden',
  description:
    'So finden Sie im RIS die Bauordnung in der Fassung eines Tags, prüfen die Kundmachung im Landesgesetzblatt, zitieren richtig und verlinken dauerhaft.',
  name: 'RIS',
  heading: 'Wie finde ich im RIS die Bauordnung zum Stichtag?',
  answer:
    'Im Rechtsinformationssystem des Bundes (RIS), der Rechtsdatenbank des Bundeskanzleramts, öffnen Sie das konsolidierte Landesrecht Ihres Bundeslands, suchen das Gesetz, tragen unter „Fassung vom“ den Stichtag ein und rufen die gesamte Rechtsvorschrift auf. Verbindlich bleibt das Landesgesetzblatt: Die konsolidierte Fassung ist eine Arbeitshilfe ohne Haftung.',
  drawing:
    'Zehn Stapel von Blättern für den Bund und die neun Bundesländer. Ein Blatt ist rot: die Fassung, die für den gesuchten Tag zählt.',
  blocks: [
    {
      kind: 'text',
      title: 'Was im RIS steht.',
      paragraphs: [
        'Das RIS führt das Bundesrecht konsolidiert und das Bundesgesetzblatt, das seit 2004 im RIS rechtlich verbindlich kundgemacht wird. Das Landesrecht aller neun Länder erfassen die Ämter der Landesregierungen: ein Dokument je Paragraf, Artikel oder Anlage.',
        'Die authentischen Landesgesetzblätter stehen für Kärnten, die Steiermark, Tirol und Wien ab 2014 im RIS, für Burgenland, Niederösterreich, Oberösterreich, Salzburg und Vorarlberg ab 2015. Dazu kommen Entscheidungen der Höchstgerichte und der Landesverwaltungsgerichte sowie ausgewählte Verordnungen mancher Gemeinden.',
      ],
      cite: [0],
    },
    {
      kind: 'steps',
      title: 'Die Bauordnung zu einem Stichtag finden.',
      intro: 'Am Beispiel Wien, in den anderen Ländern geht es gleich.',
      steps: [
        {
          title: 'Landesrecht wählen.',
          text: 'Auf ris.bka.gv.at unter „Länder“ das konsolidierte Landesrecht des Bundeslands öffnen.',
        },
        {
          title: 'Gesetz suchen.',
          text: 'Unter „Titel, Abkürzung“ den Namen eingeben, etwa „Bauordnung für Wien“. Manche Länder nennen ihr Gesetz Baugesetz: Wie es heißt, steht auf den Seiten zu [Wien](state/wien), [Niederösterreich](state/niederoesterreich), [Steiermark](state/steiermark) und den anderen Ländern.',
        },
        {
          title: 'Stichtag eintragen.',
          text: 'Unter „Suche nach Fassung“ im Feld „Fassung vom“ den Tag eintragen, für den Sie die Rechtslage brauchen, etwa den Tag des Ansuchens.',
        },
        {
          title: 'Ganze Vorschrift öffnen.',
          text: 'Aus einem Treffer zur gesamten Rechtsvorschrift wechseln. Die Überschrift nennt die Fassung: Steht dort nicht Ihr Tag, sind Sie falsch.',
        },
        {
          title: 'Paragraf für Paragraf prüfen.',
          text: 'Die Seite eines Paragrafen nennt Inkrafttretensdatum und letzte Änderung. Unter „Alle Fassungen“ stehen die früheren Stände mit ihrem Zeitraum.',
        },
      ],
      cite: [1, 2],
    },
    {
      kind: 'rows',
      title: 'Wie weit die alten Fassungen zurückreichen.',
      intro: 'Frühere Stände hat das RIS nicht für jedes Land gleich lang. Davor helfen nur die gedruckten Landesgesetzblätter.',
      rows: [
        { key: 'Kärnten und Tirol', value: 'seit 1. Jänner 2011' },
        { key: 'Steiermark', value: 'seit 1. Jänner 2014' },
        { key: 'Wien', value: 'seit Mitte 2014' },
        { key: 'Niederösterreich', value: 'seit 2015' },
        { key: 'Vorarlberg', value: 'seit 2016' },
        { key: 'Burgenland, Oberösterreich, Salzburg', value: 'Die Informationsseite des RIS nennt kein Anfangsdatum.' },
      ],
      cite: [0],
    },
    {
      kind: 'passage',
      title: 'Konsolidiert ist nicht kundgemacht.',
      intro: 'So sagt es das RIS selbst, für alle Fassungen außer den amtssignierten Verlautbarungen:',
      quote:
        'Für alle weiteren Fassungen und übrigen Informationen (Anwendungen) wird für die Richtigkeit, Aktualität und Vollständigkeit keine Haftung übernommen. Es ist ausschließlich der Wortlaut der im Bundesgesetzblatt (rechtlich verbindliche Papierversion bis einschließlich 2003), im Landesgesetzblatt (der Zeitraum der rechtlich verbindlichen Papierversion hängt vom Bundesland ab) oder in anderen Publikationsorganen verlautbarten Rechtsvorschriften ausschlaggebend.',
      quoteLang: 'de',
      cite: [0],
    },
    {
      kind: 'text',
      title: 'Was das bei Übergangsbestimmungen heißt.',
      paragraphs: [
        'In der konsolidierten Fassung sind die Novellen in den Text eingearbeitet, und das macht sie so bequem. Die Übergangsbestimmungen einer Novelle können aber nur im Gesetzblatt stehen. Ein Beispiel: Die konsolidierte Wiener Bautechnikverordnung zeigt in § 5 den Übergang von 2024. Welche anhängigen Verfahren die Novelle von 2026 unberührt lässt, steht in Artikel II des LGBl. Nr. 26/2026.',
        'Wenn es auf den Wortlaut ankommt, etwa vor einer Beschwerde, lesen Sie das amtssignierte Landesgesetzblatt.',
      ],
      cite: [3, 4, 0],
    },
    {
      kind: 'rows',
      title: 'Richtig zitieren.',
      intro: 'Ein Zitat ist nachvollziehbar, wenn es Stelle, Fundstelle und Stand nennt. § 63 der Bauordnung für Wien am 25. Dezember 2026 zum Beispiel:',
      rows: [
        { key: 'Stelle', value: '§ 63 Abs. 1 Bauordnung für Wien' },
        { key: 'Fundstelle', value: 'LGBl. Nr. 11/1930, zuletzt geändert durch LGBl. Nr. 25/2026' },
        { key: 'Stand', value: 'Fassung vom 25.12.2026, § 63 in dieser Form seit 15.07.2026' },
      ],
      cite: [2],
    },
    {
      kind: 'text',
      title: 'Links, die halten.',
      paragraphs: [
        'Ein Link auf die geltende Fassung zeigt morgen vielleicht einen anderen Text. Hängt an der Adresse der gesamten Rechtsvorschrift „&FassungVom=2025-03-01“, bleibt der Stand derselbe. Schreiben Sie das Datum in der Adresse so, Jahr, Monat, Tag: „01.03.2025“ liest das RIS dort als 3. Jänner 2025. Das haben wir am 25. Dezember 2026 ausprobiert.',
        'Jede Paragrafenseite nennt außerdem einen European Legislation Identifier (ELI). Er gehört zu genau diesem Stand des Paragrafen: § 63 der Wiener Bauordnung im Stand vom 1. März 2025 hat einen anderen als heute. Für Gesetzblätter baut sich die Adresse aus Land, Jahr, Nummer und Kundmachungstag auf, etwa /eli/lgbl/WI/2026/26/20260715.',
      ],
      cite: [5, 2, 4],
    },
    {
      kind: 'rows',
      title: 'Was Sie im RIS nicht finden.',
      rows: [
        {
          key: 'ÖNORMEN',
          value: 'Ihren Text verkauft Austrian Standards. Das RIS zeigt nur, wo ein Gesetz oder eine Verordnung auf eine Norm verweist.',
        },
        {
          key: '[OIB-Richtlinien](glossary/oib-richtlinien) als eigene Sammlung',
          value: 'Manche Länder drucken sie als Anlage ihrer Verordnung ab. Kärnten etwa verweist für den Text auf die Auflage beim Amt und auf die Website des OIB.',
        },
        {
          key: 'Flächenwidmungs- und [Bebauungspläne](glossary/bebauungsplan)',
          value: 'In der Regel nicht. Sie liegen bei Gemeinde oder Magistrat und in den Kartendiensten der Länder.',
        },
        {
          key: 'Ihr Baubescheid',
          value: 'Bescheide der Baubehörde stehen nicht im RIS. Sie liegen im Bauakt bei der Behörde.',
        },
      ],
      cite: [0, 6],
    },
    {
      kind: 'text',
      title: 'RIS oder Suchmaschine?',
      paragraphs: [
        'Eine Suchmaschine findet Seiten über ein Gesetz. Darunter sind private Abschriften und Stände, die längst überholt sind, und am Text ist das nicht zu erkennen. Das RIS zeigt, welche Fassung Sie lesen.',
        'Die Suche im RIS geht von Ihren Wörtern aus. Wer den Begriff des Gesetzes nicht kennt, findet die Stelle schwerer. Suchen Sie den Begriff, wo Sie wollen, und lesen Sie die Stelle dann im RIS.',
      ],
    },
  ],
  product:
    '{name} beantwortet Fragen aus Bauordnung und OIB-Richtlinien im Bundesland Ihres Projekts. Das Landesrecht liest es aus dem RIS, und jede Fundstelle öffnet sich im Original.',
  faq: [
    {
      q: 'Ist die Fassung im RIS verbindlich?',
      a: 'Die konsolidierte Fassung nicht. Rechtlich verbindlich sind die amtssignierten Dokumente der authentischen Gesetz- und Verordnungsblätter. Für die konsolidierten Texte übernimmt das Bundeskanzleramt keine Haftung.',
    },
    {
      q: 'Wie finde ich eine alte Fassung einer Bauordnung?',
      a: 'Im konsolidierten Landesrecht des Bundeslands den Titel suchen, unter „Fassung vom“ den Stichtag eintragen und die gesamte Rechtsvorschrift öffnen. Wie weit die alten Stände zurückreichen, hängt vom Land ab.',
    },
    {
      q: 'Stehen die OIB-Richtlinien im RIS?',
      a: 'Nur dort, wo ein Land sie als Anlage seiner Verordnung kundmacht. Sonst verweist die Verordnung auf den Text beim OIB.',
    },
    {
      q: 'Was ist der ELI im RIS?',
      a: 'Der European Legislation Identifier ist eine dauerhafte Adresse. Auf der Seite eines Paragrafen zeigt er auf genau diesen Stand, bei einem Gesetzblatt auf die Kundmachung.',
    },
    {
      q: 'Findet man Bebauungspläne im RIS?',
      a: 'In der Regel nicht. Fragen Sie bei der Gemeinde oder dem Magistrat und nutzen Sie den Kartendienst des Landes.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'RIS: find a building code on a given date',
  description:
    'How to open an Austrian state building code in RIS as it stood on a given day, check the authentic gazette, cite it correctly and link to it for good.',
  name: 'RIS',
  heading: 'How do you find a building code in RIS as it stood on a date?',
  answer:
    'In the federal legal information system (Rechtsinformationssystem, RIS), run by the Austrian Federal Chancellery, open the consolidated law of your federal state, search for the act, enter the date under “Fassung vom” (version of) and open the whole act. The state law gazette remains binding: the consolidated version is a working aid with no liability.',
  drawing:
    'Ten stacks of sheets for the federation and the nine federal states. One sheet is red: the version that counts for the day you are looking for.',
  blocks: [
    {
      kind: 'text',
      title: 'What RIS holds.',
      paragraphs: [
        'RIS carries consolidated federal law and the Federal Law Gazette, which has been published with binding effect in RIS since 2004. State law of all nine states is entered by the offices of the state governments: one document per section, article or annex.',
        'The authentic state law gazettes are in RIS from 2014 for Carinthia, Styria, Tyrol and Vienna, and from 2015 for Burgenland, Lower Austria, Upper Austria, Salzburg and Vorarlberg. There are also decisions of the highest courts and the state administrative courts, and selected ordinances of some municipalities.',
      ],
      cite: [0],
    },
    {
      kind: 'steps',
      title: 'Finding a building code as of a date.',
      intro: 'Using Vienna as the example; the other states work the same way. The interface is in German.',
      steps: [
        {
          title: 'Pick the state law.',
          text: 'On ris.bka.gv.at, under “Länder” (states), open the consolidated state law (Landesrecht konsolidiert) of your state.',
        },
        {
          title: 'Search for the act.',
          text: 'Enter its name under “Titel, Abkürzung” (title, abbreviation), for instance “Bauordnung für Wien”. Some states call theirs a Baugesetz; the pages on [Vienna](state/wien), [Lower Austria](state/niederoesterreich), [Styria](state/steiermark) and the other states give the names.',
        },
        {
          title: 'Enter the date.',
          text: 'Under “Suche nach Fassung” (search by version), in the field “Fassung vom”, enter the day whose law you need, such as the day of the application.',
        },
        {
          title: 'Open the whole act.',
          text: 'From a result, switch to the whole act (gesamte Rechtsvorschrift). Its heading names the version: if it is not your date, you are in the wrong place.',
        },
        {
          title: 'Check section by section.',
          text: 'The page of one section states when it took effect and its last amendment. “Alle Fassungen” (all versions) lists the earlier texts with their periods.',
        },
      ],
      cite: [1, 2],
    },
    {
      kind: 'rows',
      title: 'How far back the old versions go.',
      intro: 'RIS does not keep earlier versions equally long for every state. Before that, only the printed state law gazettes help.',
      rows: [
        { key: 'Carinthia and Tyrol', value: 'from 1 January 2011' },
        { key: 'Styria', value: 'from 1 January 2014' },
        { key: 'Vienna', value: 'from mid-2014' },
        { key: 'Lower Austria', value: 'from 2015' },
        { key: 'Vorarlberg', value: 'from 2016' },
        { key: 'Burgenland, Upper Austria, Salzburg', value: 'The RIS information page gives no start date.' },
      ],
      cite: [0],
    },
    {
      kind: 'passage',
      title: 'Consolidated is not promulgated.',
      intro: 'Our translation of what RIS says about every version except the officially signed gazettes:',
      quote:
        'No liability is accepted for the correctness, currency and completeness of all other versions and other information. Only the wording of the legal provisions published in the Federal Law Gazette (binding paper version up to and including 2003), in the state law gazette (the period of the binding paper version depends on the state) or in other official organs is decisive.',
      quoteLang: 'en',
      cite: [0],
    },
    {
      kind: 'text',
      title: 'What that means for transitional provisions.',
      paragraphs: [
        'In the consolidated version the amendments are worked into the text, which makes it convenient. The transitional provisions of an amendment may only be in the gazette. An example: the consolidated Vienna technical building ordinance shows the 2024 transition in § 5. Which pending procedures the 2026 amendment leaves untouched is in Article II of LGBl. No. 26/2026.',
        'When the wording matters, for instance before an appeal, read the officially signed state law gazette.',
      ],
      cite: [3, 4, 0],
    },
    {
      kind: 'rows',
      title: 'Citing correctly.',
      intro: 'A citation can be checked when it names the provision, the gazette reference and the version. § 63 of the Building Code for Vienna on 25 December 2026, for instance:',
      rows: [
        { key: 'Provision', value: '§ 63 para. 1 Building Code for Vienna (Bauordnung für Wien)' },
        { key: 'Gazette reference', value: 'LGBl. No. 11/1930, last amended by LGBl. No. 25/2026' },
        { key: 'Version', value: 'Version of 25 December 2026, § 63 in this form since 15 July 2026' },
      ],
      cite: [2],
    },
    {
      kind: 'text',
      title: 'Links that last.',
      paragraphs: [
        'A link to the version in force may show a different text tomorrow. If the address of the whole act ends in “&FassungVom=2025-03-01”, the version stays the same. Write the date in the address that way, year, month, day: RIS reads “01.03.2025” there as 3 January 2025. We tried this on 25 December 2026.',
        'Each section page also shows a European Legislation Identifier (ELI). It belongs to exactly that version of the section: § 63 of the Vienna code as of 1 March 2025 has a different one from today’s. For gazettes the address is built from state, year, number and day of publication, for instance /eli/lgbl/WI/2026/26/20260715.',
      ],
      cite: [5, 2, 4],
    },
    {
      kind: 'rows',
      title: 'What you will not find in RIS.',
      rows: [
        {
          key: 'ÖNORM standards',
          value: 'Austrian Standards sells their text. RIS only shows where an act or ordinance refers to a standard.',
        },
        {
          key: 'The [OIB guidelines](glossary/oib-richtlinien) as a collection of their own',
          value: 'Some states print them as annexes to their ordinance. Carinthia, for instance, points to the copies held at the state office and to the OIB website for the text.',
        },
        {
          key: 'Zoning and [development plans](glossary/bebauungsplan)',
          value: 'As a rule not. They are with the municipality or the city administration and in the states’ map services.',
        },
        {
          key: 'Your building permit',
          value: 'Decisions of the building authority are not in RIS. They are in the building file at the authority.',
        },
      ],
      cite: [0, 6],
    },
    {
      kind: 'text',
      title: 'RIS or a search engine?',
      paragraphs: [
        'A search engine finds pages about a law. Among them are private copies and versions long out of date, and the text does not show it. RIS shows which version you are reading.',
        'RIS searches for your words. If you do not know the term the law uses, the passage is harder to find. Look the term up wherever you like, then read the passage in RIS.',
      ],
    },
  ],
  product:
    '{name} answers questions on the building code and the OIB guidelines of your project’s state. It takes state law from RIS, and each citation opens in the original.',
  faq: [
    {
      q: 'Is the version in RIS binding?',
      a: 'Not the consolidated one. What binds are the officially signed documents of the authentic law and ordinance gazettes. The Federal Chancellery accepts no liability for consolidated texts.',
    },
    {
      q: 'How do I find an old version of a building code?',
      a: 'In the consolidated law of the state, search for the title, enter the date under “Fassung vom” and open the whole act. How far back old versions go depends on the state.',
    },
    {
      q: 'Are the OIB guidelines in RIS?',
      a: 'Only where a state publishes them as an annex to its ordinance. Otherwise the ordinance refers to the text at the OIB.',
    },
    {
      q: 'What is the ELI in RIS?',
      a: 'The European Legislation Identifier is a permanent address. On a section page it points to exactly that version; for a gazette it points to the publication.',
    },
    {
      q: 'Are development plans in RIS?',
      a: 'As a rule not. Ask the municipality or city administration and use the state’s map service.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['glossary/oib-richtlinien', 'glossary/bebauungsplan', 'glossary/einreichplan', 'state/wien', 'state/niederoesterreich', 'state/steiermark'],
  sources: [
    {
      title: 'RIS, Allgemeine Informationen',
      passage: 'Anwendungen, Fassungen und Haftung',
      edition: 'abgerufen am 25.12.2026',
      url: 'https://www.ris.bka.gv.at/UI/Info.aspx',
    },
    {
      title: 'RIS, Landesrecht konsolidiert Wien',
      passage: 'Suchformular',
      edition: 'abgerufen am 25.12.2026',
      url: 'https://www.ris.bka.gv.at/Lr-Wien/',
    },
    {
      title: 'Bauordnung für Wien',
      passage: '§ 63',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/NormDokument.wxe?Abfrage=LrW&Gesetzesnummer=20000006&Paragraf=63',
    },
    {
      title: 'Wiener Bautechnikverordnung 2023',
      passage: '§ 5',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000702',
    },
    {
      title: 'LGBl. für Wien Nr. 26/2026',
      passage: 'Artikel II',
      edition: 'kundgemacht am 15.07.2026',
      url: 'https://www.ris.bka.gv.at/eli/lgbl/WI/2026/26/20260715',
    },
    {
      title: 'RIS-Zusatzhandbuch „Links auf RIS-Dokumente setzen“',
      passage: 'Punkte 2.5 bis 2.7 und ELI',
      edition: 'Jänner 2026',
      url: 'https://www.ris.bka.gv.at/RisInfo/LinksaufDokumenteimRISsetzen.pdf',
    },
    {
      title: 'Kärntner Bautechnikverordnung 2024',
      passage: '§ 6, Kundmachung der Richtlinien',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrK&Gesetzesnummer=20000961',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
