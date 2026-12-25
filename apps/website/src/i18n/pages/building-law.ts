import type { GlossarySlug, StateSlug } from '../knowledge-paths'
import type { Part } from '../../lib/guideline-editions'
import { coverageCopy } from './coverage.generated'

const laws: Record<StateSlug, string> = {
  wien: 'Bauordnung für Wien',
  niederoesterreich: 'NÖ Bauordnung 2014',
  oberoesterreich: 'Oö. Bauordnung 1994, Oö. Bautechnikgesetz 2013',
  steiermark: 'Steiermärkisches Baugesetz',
  kaernten: 'Kärntner Bauordnung 1996, Kärntner Bauvorschriften',
  salzburg: 'Salzburger Bautechnikgesetz 2015, Baupolizeigesetz 1997, Bebauungsgrundlagengesetz',
  tirol: 'Tiroler Bauordnung 2022',
  vorarlberg: 'Baugesetz',
  burgenland: 'Burgenländisches Baugesetz 1997',
}

interface PendingCase {
  state: StateSlug
  parts: Part[]
  text: string
}

const de = {
  title: 'Bauordnungen und OIB-Richtlinien in Österreich',
  description:
    'Welche OIB-Richtlinien in welchem Bundesland gelten, mit Datum und Fundstelle, dazu die Bauvorschriften der neun Länder und die wichtigsten Baubegriffe.',
  hero: {
    title: 'Bauordnungen in Österreich.',
    text: 'Bauvorschriften sind in Österreich Landesrecht. Jedes der neun Bundesländer hat eigene Baugesetze und legt selbst fest, welche Ausgabe der OIB-Richtlinien verbindlich ist.',
  },
  editions: {
    title: 'Welche OIB-Richtlinien\ngelten in welchem Bundesland?',
    mapLabel: 'Österreichkarte mit der verbindlichen Ausgabe der OIB-Richtlinien je Bundesland',
    parts: { guidelines1to5: 'die OIB-Richtlinien 1 bis 5', guideline6: 'die OIB-Richtlinie 6' } satisfies Record<Part, string>,
    first: 'Stand {date} gilt für {part} {groups}.',
    next: 'Für {part} gilt {groups}.',
    group: 'die Ausgabe {edition} {states}',
    inState: {
      wien: 'in Wien',
      niederoesterreich: 'in Niederösterreich',
      oberoesterreich: 'in Oberösterreich',
      steiermark: 'in der Steiermark',
      kaernten: 'in Kärnten',
      salzburg: 'in Salzburg',
      tirol: 'in Tirol',
      vorarlberg: 'in Vorarlberg',
      burgenland: 'im Burgenland',
    } satisfies Record<StateSlug, string>,
  },
  pending: {
    title: 'Was für laufende Verfahren gilt.',
    since: '{parts}, seit {date}.',
    parts: { guidelines1to5: 'OIB 1 bis 5', guideline6: 'OIB 6', both: 'OIB 1 bis 6' },
    cases: [
      {
        state: 'niederoesterreich',
        parts: ['guideline6'],
        text: 'Anhängige Verfahren werden nach der bisherigen Rechtslage zu Ende geführt. §\u00a014 über Abstellanlagen für Fahrräder gilt jedoch auch für Verfahren, die seit dem 29. Mai 2026 anhängig sind (§\u00a045 Abs. 7 NÖ Bautechnikverordnung 2014).',
      },
      {
        state: 'burgenland',
        parts: ['guideline6'],
        text: 'Die Novelle LGBl. Nr. 75/2026 enthält keine Übergangsregel für anhängige Verfahren.',
      },
      {
        state: 'salzburg',
        parts: ['guidelines1to5'],
        text: 'Anhängige baurechtliche Verfahren werden nach den bis dahin geltenden Bestimmungen fortgeführt (§\u00a09 Abs. 2 Salzburger Bautechnikverordnung).',
      },
      {
        state: 'tirol',
        parts: ['guidelines1to5', 'guideline6'],
        text: 'Für Bewilligungs- und Anzeigeverfahren, die beim Inkrafttreten des Gesetzes LGBl. Nr. 51/2026 anhängig waren, gelten die Technischen Bauvorschriften 2016 in der Fassung LGBl. Nr. 102/2022 weiter (§\u00a046 Abs. 4 Technische Bauvorschriften 2026).',
      },
      {
        state: 'wien',
        parts: ['guideline6'],
        text: 'Für alle beim Inkrafttreten anhängigen Verfahren gilt die bisherige Rechtslage (Art. II LGBl. Nr. 26/2026).',
      },
    ] satisfies PendingCase[] as PendingCase[],
  },
  states: {
    title: 'Die Bauvorschriften der neun Bundesländer.',
    text: 'Zu jedem Land eine eigene Seite mit den Regeln, die ein Projekt zuerst trifft, und ihren Fundstellen.',
    linkLabel: 'Baurecht {inState}',
    laws,
  },
  terms: {
    title: 'Begriffe, an denen die Anforderungen hängen.',
    all: 'Alle Begriffe im Glossar',
    items: [
      { slug: 'gebaeudeklasse', name: 'Gebäudeklasse', text: 'Eine von fünf Klassen, GK 1 bis GK 5, nach oberirdischen Geschoßen, Fluchtniveau, Brutto-Grundfläche und Zahl der Wohnungen oder Betriebseinheiten.' },
      { slug: 'fluchtniveau', name: 'Fluchtniveau', text: 'Höhendifferenz zwischen der Fußbodenoberkante des höchstgelegenen oberirdischen Geschoßes und dem angrenzenden Gelände nach Fertigstellung, im Mittel.' },
      { slug: 'oib-richtlinien', name: 'OIB-Richtlinien', text: 'Sechs Richtlinien, von Standsicherheit und Brandschutz bis Energie und Wärmeschutz. Bindend sind sie erst durch eine Verordnung des Landes.' },
      { slug: 'aufenthaltsraum', name: 'Aufenthaltsraum', text: 'Ein Raum zum länger dauernden Aufenthalt von Personen. Badezimmer und Toiletten zählen nicht dazu.' },
      { slug: 'belichtungsflaeche', name: 'Belichtungsfläche', text: 'Die Lichteintrittsfläche der Fenster und Oberlichten. In Aufenthaltsräumen mindestens 12\u00a0% der Bodenfläche (OIB-Richtlinie 3, Punkt 9.1.1, Ausgabe Mai 2023).' },
      { slug: 'raumhoehe', name: 'Raumhöhe', text: 'In Aufenthaltsräumen von Wohnungen genügen 2,50\u00a0m lichte Höhe jedenfalls, bei höchstens drei Wohnungen und in Reihenhäusern 2,40\u00a0m (OIB-Richtlinie 3, Punkt 11.2, Ausgabe Mai 2023).' },
      { slug: 'bauklasse', name: 'Bauklasse', text: 'Der Rahmen für die Gebäudehöhe im Bebauungsplan, in Wien I bis VI, in Niederösterreich I bis IX. Nicht zu verwechseln mit der Gebäudeklasse.' },
      { slug: 'bebauungsplan', name: 'Bebauungsplan', text: 'Die Verordnung der Gemeinde, die festlegt, ob und wie ein Grundstück bebaut werden darf.' },
      { slug: 'einreichplan', name: 'Einreichplan', text: 'Die Baupläne, die mit dem Bauansuchen zur Behörde gehen. Ihren Inhalt regelt jedes Land selbst, Wien in §\u00a064 der Bauordnung.' },
      { slug: 'fluchtweg', name: 'Fluchtweg', text: 'Der Weg, auf dem man im Gefahrenfall grundsätzlich ohne fremde Hilfe einen sicheren Ort im Freien erreicht.' },
      { slug: 'brandabschnitt', name: 'Brandabschnitt', text: 'Ein Bereich, den brandabschnittsbildende Wände oder Decken vom übrigen Gebäude trennen.' },
      { slug: 'barrierefreiheit', name: 'Barrierefreiheit', text: 'Zugänglich und nutzbar für Kinder, ältere Menschen und Menschen mit Behinderungen, ohne besondere Erschwernis und grundsätzlich ohne fremde Hilfe.' },
    ] satisfies { slug: GlossarySlug; name: string; text: string }[] as { slug: GlossarySlug; name: string; text: string }[],
  },
  intro: {
    title: 'Das Projekt bestimmt, was gilt.',
    lead: 'Bauordnung, OIB-Richtlinien und die Unterlagen Ihres Projekts in einer Suche. Jede Antwort nennt die Stelle, aus der sie stammt.',
    text: 'Welche Anforderung ein Projekt trifft, hängt am Bundesland, an der Gebäudeklasse und an der Nutzung. {name} übernimmt diese Angaben aus dem Projekt und sucht mit ihnen, statt allgemein zu antworten.',
    postLink: 'Im Blog: Wo ChatGPT beim Baurecht an Grenzen stößt',
    imageAlt:
      'Frage an {name} im Grundriss: „Ist der Aufgang als Fluchtweg breit genug?“ {name} liest dafür Plan und Projektunterlagen, Quellen sind Grundrisse und Brandschutzkonzept',
  },
  items: [
    {
      title: 'Die Stelle, nicht nur die Antwort',
      text: 'Jede Aussage nennt Paragraf, Punkt der Richtlinie oder Seite. Ein Klick öffnet die Stelle im Original.',
    },
    {
      title: 'Das Projekt als Rahmen',
      text: 'Bundesland, Gebäudeklasse und Nutzungen fragt {name} beim Einrichten des Projekts ab und leitet daraus ab, welche OIB-Richtlinien gelten.',
    },
    {
      title: 'Gesetz und Unterlagen zusammen',
      text: 'Antworten stützen sich auf Bauordnung und OIB-Richtlinien ebenso wie auf Bebauungsplan, Bescheid und Raumprogramm im Projekt.',
    },
    {
      title: 'Einschätzungen gekennzeichnet',
      text: 'Ist etwas eine Einschätzung, steht das in der Antwort. Was {name} nicht belegen kann, gibt es nicht als Tatsache aus.',
    },
    {
      title: 'Eigene Normen dazu',
      text: 'Normen, die Ihr Büro lizenziert hat, laden Sie selbst hoch. {name} zitiert sie wie jede andere Quelle.',
    },
    {
      title: 'Aus der Antwort ein Aktenvermerk',
      text: 'Auf Wunsch schreibt {name} einen Aktenvermerk ins Projekt. Gültig wird er mit Ihrer Freigabe.',
    },
  ],
  coverage: {
    title: 'Was heute abgedeckt ist.',
    items: [
      { key: 'Landesrecht', value: 'Das Baurecht der neun österreichischen Bundesländer, aus dem Rechtsinformationssystem des Bundes (RIS), in der heute geltenden Fassung. Auf Nachfrage liest {name} die Fassung, die an einem früheren Tag gegolten hat.' },
      { key: 'OIB-Richtlinien', value: 'Die OIB-Richtlinien mit ihren Begriffsbestimmungen.' },
      { key: 'Normen', value: 'Ein kuratiertes Normenverzeichnis und die Normen, die Ihr Büro selbst hochlädt.' },
      { key: coverageCopy.de.itemKey, value: coverageCopy.de.itemValue },
    ],
  },
  roles: {
    title: '{name} sucht und belegt. Sie entscheiden und zeichnen.',
    text: 'Über ein Ansuchen entscheidet die Behörde. Die Verantwortung für die Planung bleibt bei Ihrem Büro. {name} sorgt dafür, dass Sie die Grundlage dafür schneller vor sich haben, mit jeder Fundstelle.',
  },
  faqTitle: 'Häufige Fragen.',
  editionQuestion: {
    q: 'Welche OIB-Richtlinien gelten in meinem Bundesland?',
    note: 'Datum, Landesgesetzblatt und Verordnung zu jedem Land stehen in der Tabelle auf dieser Seite. {name} leitet beim Einrichten Ihres Projekts ab, welche Richtlinien dafür gelten.',
  },
  faq: [
    {
      q: 'Was ist der Unterschied zwischen Gebäudeklasse und Bauklasse?',
      a: 'Die Gebäudeklasse stammt aus den OIB-Richtlinien und steuert vor allem die Anforderungen an den Brandschutz. Die Bauklasse stammt aus dem Landesrecht. Über sie legt der Bebauungsplan den Rahmen für die Gebäudehöhe fest, in Wien in den Klassen I bis VI, in Niederösterreich in den Klassen I bis IX. Ein Gebäude dort kann beides haben, und beides folgt aus verschiedenen Regeln.',
    },
    {
      q: 'Woher stammen die Gesetzestexte?',
      a: 'Das Landesrecht stammt aus dem Rechtsinformationssystem des Bundes (RIS), die OIB-Richtlinien vom Österreichischen Institut für Bautechnik. Jede Fundstelle können Sie dort im Original nachlesen.',
    },
    {
      q: 'Ersetzt {name} die Prüfung durch die Behörde?',
      a: 'Nein. {name} bereitet vor, sucht und belegt. Über ein Ansuchen entscheidet die Behörde, und die Planung verantwortet Ihr Büro.',
    },
    {
      q: coverageCopy.de.faqQ,
      a: coverageCopy.de.faqA,
    },
  ],
  cta: {
    title: 'Bringen Sie eine Frage aus Ihrem Projekt mit.',
    text: 'Wir beantworten sie mit Ihnen in {name}, mit Fundstelle.',
  },
};

const en: typeof de = {
  title: 'Building codes and OIB guidelines in Austria',
  description:
    'Which edition of the OIB guidelines applies in which Austrian state, with dates and sources, plus the building laws of all nine states and key terms.',
  hero: {
    title: 'Building codes in Austria.',
    text: 'Building regulations in Austria are state law. Each of the nine states has its own building acts and decides for itself which edition of the OIB guidelines (OIB-Richtlinien) is binding.',
  },
  editions: {
    title: 'Which OIB guidelines apply in which state?',
    mapLabel: 'Map of Austria showing the binding edition of the OIB guidelines in each state',
    parts: { guidelines1to5: 'OIB guidelines 1 to 5', guideline6: 'OIB guideline 6' },
    first: 'As of {date}, {part} are binding {groups}.',
    next: '{part} is binding {groups}.',
    group: 'in the {edition} edition in {states}',
    inState: {
      wien: 'Vienna',
      niederoesterreich: 'Lower Austria',
      oberoesterreich: 'Upper Austria',
      steiermark: 'Styria',
      kaernten: 'Carinthia',
      salzburg: 'Salzburg',
      tirol: 'Tyrol',
      vorarlberg: 'Vorarlberg',
      burgenland: 'Burgenland',
    },
  },
  pending: {
    title: 'What applies to pending proceedings.',
    since: '{parts}, since {date}.',
    parts: { guidelines1to5: 'OIB 1 to 5', guideline6: 'OIB 6', both: 'OIB 1 to 6' },
    cases: [
      {
        state: 'niederoesterreich',
        parts: ['guideline6'],
        text: 'Pending proceedings are completed under the previous law. §\u00a014 on bicycle parking, however, also applies to proceedings pending since 29 May 2026 (§\u00a045(7) NÖ Bautechnikverordnung 2014).',
      },
      {
        state: 'burgenland',
        parts: ['guideline6'],
        text: 'The amendment LGBl. Nr. 75/2026 has no transitional rule for pending proceedings.',
      },
      {
        state: 'salzburg',
        parts: ['guidelines1to5'],
        text: 'Pending building proceedings continue under the provisions in force until then (§\u00a09(2) Salzburger Bautechnikverordnung).',
      },
      {
        state: 'tirol',
        parts: ['guidelines1to5', 'guideline6'],
        text: 'For permit and notification proceedings pending when the act LGBl. Nr. 51/2026 took effect, the Technische Bauvorschriften 2016 as amended by LGBl. Nr. 102/2022 continue to apply (§\u00a046(4) Technische Bauvorschriften 2026).',
      },
      {
        state: 'wien',
        parts: ['guideline6'],
        text: 'The previous law applies to all proceedings pending when the amendment took effect (Art. II LGBl. Nr. 26/2026).',
      },
    ],
  },
  states: {
    title: 'The building laws of the nine states.',
    text: 'One page for each state, with the rules a project meets first and where they are written.',
    linkLabel: 'Building law in {inState}',
    laws,
  },
  terms: {
    title: 'Terms the requirements depend on.',
    all: 'All terms in the glossary',
    items: [
      { slug: 'gebaeudeklasse', name: 'Building class (Gebäudeklasse)', text: 'One of five classes, GK 1 to GK 5, set by above-ground storeys, escape level, gross floor area and the number of dwellings or business units.' },
      { slug: 'fluchtniveau', name: 'Escape level (Fluchtniveau)', text: 'The height between the finished floor of the highest above-ground storey and the adjoining ground after completion, taken as an average.' },
      { slug: 'oib-richtlinien', name: 'OIB guidelines (OIB-Richtlinien)', text: 'Six guidelines, from structural safety and fire protection to energy and thermal insulation. They bind only through a state ordinance.' },
      { slug: 'aufenthaltsraum', name: 'Habitable room (Aufenthaltsraum)', text: 'A room meant for people to stay in for longer periods. Bathrooms and toilets never count.' },
      { slug: 'belichtungsflaeche', name: 'Daylight opening (Belichtungsfläche)', text: 'The light-admitting area of windows and rooflights. In habitable rooms at least 12\u00a0% of the floor area (OIB guideline 3, clause 9.1.1, May 2023 edition).' },
      { slug: 'raumhoehe', name: 'Room height (Raumhöhe)', text: 'In the habitable rooms of dwellings a clear height of 2.50\u00a0m is always enough, 2.40\u00a0m in buildings with up to three dwellings and in terraced houses (OIB guideline 3, clause 11.2, May 2023 edition).' },
      { slug: 'bauklasse', name: 'Height class (Bauklasse)', text: 'The frame for building height in the zoning plan, I to VI in Vienna, I to IX in Lower Austria. Not the same as the building class.' },
      { slug: 'bebauungsplan', name: 'Zoning plan (Bebauungsplan)', text: 'The municipal ordinance that sets whether and how a plot may be built on.' },
      { slug: 'einreichplan', name: 'Permit drawings (Einreichplan)', text: 'The drawings that go to the authority with the application. Each state sets their content, Vienna in §\u00a064 of its building code.' },
      { slug: 'fluchtweg', name: 'Escape route (Fluchtweg)', text: 'The way to a safe place outdoors in an emergency, as a rule without help from others.' },
      { slug: 'brandabschnitt', name: 'Fire compartment (Brandabschnitt)', text: 'An area that compartment walls or floors separate from the rest of the building.' },
      { slug: 'barrierefreiheit', name: 'Accessibility (Barrierefreiheit)', text: 'Accessible and usable by children, older people and people with disabilities, without particular difficulty and as a rule without help.' },
    ],
  },
  intro: {
    title: 'The project decides what applies.',
    lead: 'Building code, OIB guidelines and your project documents in one search. Every answer names the passage it comes from.',
    text: 'Which requirements apply to a project depends on the state, the building class and the use. {name} takes these facts from the project and searches with them, instead of answering in general.',
    postLink: 'On the blog: where ChatGPT falls short on building law',
    imageAlt:
      'A question to {name} on the floor plan: “Is the stair wide enough as an escape route?” {name} reads the plan and the project documents; the sources are the floor plans and the fire safety concept',
  },
  items: [
    {
      title: 'The passage, not just the answer',
      text: 'Every statement names the section, the clause of the guideline or the page. One click opens the passage in the original.',
    },
    {
      title: 'The project as the frame',
      text: '{name} asks for the state, building class and uses when the project is set up, and derives which OIB guidelines apply.',
    },
    {
      title: 'Law and documents together',
      text: 'Answers draw on the building code and the OIB guidelines as much as on the zoning plan, the permit and the room schedule in the project.',
    },
    {
      title: 'Assessments marked',
      text: 'When something is an assessment, the answer says so. What {name} cannot back up, it does not present as fact.',
    },
    {
      title: 'Your own standards too',
      text: 'Upload the standards your office has licensed. {name} cites them like any other source.',
    },
    {
      title: 'From answer to file note',
      text: 'On request, {name} writes a file note into the project. It takes effect with your approval.',
    },
  ],
  coverage: {
    title: 'What is covered today.',
    items: [
      { key: 'State law', value: 'The building law of the nine Austrian states, from the federal legal information system (RIS), as in force today. If you ask, {name} reads the version that applied on an earlier day.' },
      { key: 'OIB guidelines', value: 'The OIB guidelines with their definitions.' },
      { key: 'Standards', value: 'A curated register of standards and the standards your office uploads itself.' },
      { key: coverageCopy.en.itemKey, value: coverageCopy.en.itemValue },
    ],
  },
  roles: {
    title: '{name} searches and cites. You decide and sign.',
    text: 'The authority decides on an application. Responsibility for the design stays with your firm. {name} puts the basis for it in front of you sooner, with every citation.',
  },
  faqTitle: 'Frequently asked questions.',
  editionQuestion: {
    q: 'Which OIB guidelines apply in my state?',
    note: 'The date, state law gazette and ordinance for each state are in the table on this page. When your project is set up, {name} derives which guidelines apply to it.',
  },
  faq: [
    {
      q: 'What is the difference between building class and Bauklasse?',
      a: 'The building class (Gebäudeklasse) comes from the OIB guidelines and mainly governs fire safety requirements. The Bauklasse comes from state law. Through it the zoning plan sets the frame for building height, in classes I to VI in Vienna and I to IX in Lower Austria. A building there can have both, and each follows from different rules.',
    },
    {
      q: 'Where do the legal texts come from?',
      a: 'State law comes from the federal legal information system (RIS), the OIB guidelines from the Austrian Institute of Construction Engineering. You can read every citation there in the original.',
    },
    {
      q: 'Does {name} replace the authority’s review?',
      a: 'No. {name} prepares, searches and cites. The authority decides on an application, and your firm is responsible for the design.',
    },
    {
      q: coverageCopy.en.faqQ,
      a: coverageCopy.en.faqA,
    },
  ],
  cta: {
    title: 'Bring a question from your project.',
    text: 'We answer it with you in {name}, with the citation.',
  },
};

export default { de, en };
