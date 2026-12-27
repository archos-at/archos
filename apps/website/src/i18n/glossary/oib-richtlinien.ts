import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'OIB-Richtlinien: Inhalt, Ausgaben, Geltung',
  description:
    'Was die OIB-Richtlinien 1 bis 6 regeln, warum erst eine Landesverordnung sie verbindlich macht, wie Abweichen geht und was 2027 kommt.',
  name: 'OIB-Richtlinien',
  heading: 'Was sind die OIB-Richtlinien?',
  answer:
    'Die OIB-Richtlinien sind bautechnische Regeln des Österreichischen Instituts für Bautechnik zu Standsicherheit, Brandschutz, Hygiene, Nutzungssicherheit und Barrierefreiheit, Schallschutz und Energie. Aus eigener Kraft binden sie niemanden. Verbindlich werden sie erst durch eine Verordnung des Bundeslands, in der Ausgabe und mit den Ausnahmen, die diese Verordnung nennt.',
  drawing:
    'Karte Österreichs mit den neun Bundesländern und eine Tabelle dazu: welche Ausgabe der OIB-Richtlinien 1 bis 5 und der Richtlinie 6 dort verbindlich ist und seit wann.',
  blocks: [
    {
      kind: 'text',
      title: 'Wer sie herausgibt.',
      paragraphs: [
        'Das Österreichische Institut für Bautechnik (OIB) in Wien erarbeitet die Richtlinien mit Fachleuten der Bundesländer und mit Beteiligten aus Bauwesen und Wirtschaft. Beschlossen werden sie in der Generalversammlung des OIB, in der alle neun Länder vertreten sind. Danach kann jedes Land sie für verbindlich erklären, etwa mit seiner Bautechnikverordnung.',
        'Es gibt die Ausgaben 2007, 2011, 2015, 2019 und 2023, dazu die Richtlinie 6 eigens in der Ausgabe 2025, beschlossen am 29. August 2025. Bisher kam alle vier Jahre eine neue Ausgabe, künftig nennt das OIB fünf Jahre als Rhythmus. Die alten Ausgaben verschwinden nicht: In einem Land kann eine frühere weiter gelten, lange nachdem das OIB eine neue beschlossen hat.',
      ],
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'Richtlinie für Richtlinie.',
      intro: 'Die Nummer sagt, worum es geht. Die Inhalte stehen hier in Stichworten nach der Ausgabe 2023.',
      rows: [
        { key: 'OIB-Richtlinie 1', value: 'Mechanische Festigkeit und Standsicherheit.' },
        {
          key: 'OIB-Richtlinie 2',
          value: 'Brandschutz: Feuerwiderstand, Ausbreitung von Feuer und Rauch, Flucht- und Rettungswege, Brandbekämpfung. Die Anforderungen hängen an der [Gebäudeklasse](glossary/gebaeudeklasse).',
        },
        { key: 'OIB-Richtlinie 2.1', value: 'Brandschutz bei Betriebsbauten.' },
        { key: 'OIB-Richtlinie 2.2', value: 'Brandschutz bei Garagen, überdachten Stellplätzen und Parkdecks.' },
        { key: 'OIB-Richtlinie 2.3', value: 'Brandschutz bei Gebäuden mit einem [Fluchtniveau](glossary/fluchtniveau) von mehr als 22 m.' },
        {
          key: 'OIB-Richtlinie 3',
          value: 'Hygiene, Gesundheit und Umweltschutz: Sanitäreinrichtungen, Abwasser, Feuchtigkeit, Trinkwasser, [Belichtung](glossary/belichtungsflaeche), Lüftung und [Raumhöhe](glossary/raumhoehe).',
        },
        {
          key: 'OIB-Richtlinie 4',
          value: 'Nutzungssicherheit und Barrierefreiheit: Erschließung, [Treppen](glossary/stiege), Schutz vor Absturz und Stolpern, Blitzschutz und die [barrierefreie Gestaltung](glossary/barrierefreiheit).',
        },
        { key: 'OIB-Richtlinie 5', value: 'Schallschutz: baulicher Schallschutz, Raumakustik, Erschütterungsschutz.' },
        { key: 'OIB-Richtlinie 6', value: 'Energieeinsparung und Wärmeschutz, mit dem Energieausweis.' },
        {
          key: 'OIB-Richtlinie 7',
          value: 'Gibt es noch nicht als Richtlinie. Zur nachhaltigen Nutzung natürlicher Ressourcen liegen ein Grundlagendokument von 2023 und seit Juni 2026 ein Entwurf vor.',
        },
      ],
      cite: [0, 1],
    },
    {
      kind: 'passage',
      title: 'Warum sie erst mit einer Verordnung gelten.',
      intro:
        'Baurecht ist in Österreich Sache der Länder. Ein Land macht die Richtlinien meist so verbindlich wie Wien: Wer sie einhält, erfüllt die bautechnischen Vorschriften. Wortlaut der Wiener Bautechnikverordnung 2023, § 1, erster Satz:',
      quote:
        'Den im 9. Teil der Bauordnung für Wien festgelegten bautechnischen Vorschriften wird entsprochen, wenn die in den Anlagen enthaltenen Richtlinien des Österreichischen Instituts für Bautechnik, soweit in ihnen bautechnische Anforderungen geregelt werden, eingehalten werden.',
      quoteLang: 'de',
      cite: [2],
    },
    {
      kind: 'text',
      title: 'Der Landestext kann vom OIB-Text abweichen.',
      paragraphs: [
        'Was in [Wien](state/wien) oder [Niederösterreich](state/niederoesterreich) gilt, steht in der Verordnung samt Anlagen, nicht im Heft des OIB. Wien nimmt in § 1 einzelne Punkte aus. Niederösterreich druckt eigene Fassungen der Richtlinien als Anlagen seiner Bautechnikverordnung. [Tirol](state/tirol) nimmt etwa den Punkt 5 der Richtlinie 5 aus und lockert einzelne Brandschutzanforderungen.',
        'Lesen Sie deshalb zuerst den Verordnungstext, dann die Richtlinie.',
      ],
      cite: [2, 3, 6],
    },
    {
      kind: 'text',
      title: 'Die Karte und die Tabelle lesen.',
      paragraphs: [
        'Oben steht für jedes Land, welche Ausgabe heute verbindlich ist und seit wann. Die Richtlinie 6 hat eine eigene Spalte, weil viele Länder für die Energieanforderungen eine andere Ausgabe führen als für die Richtlinien 1 bis 5. Die Angaben haben wir am 25. Dezember 2026 an den Verordnungen im RIS geprüft. Ein Klick auf ein Land führt zu seiner Bauordnung.',
        'Die Tabelle sagt nichts darüber, was für ein Verfahren gilt, das schon läuft.',
      ],
    },
    {
      kind: 'rows',
      title: 'Welche Ausgabe gilt für ein laufendes Verfahren?',
      intro:
        'Die Verordnungen regeln den Übergang selbst. Entscheidend ist, ob das Verfahren am Tag des Inkrafttretens schon bei der Behörde anhängig war. Drei Beispiele:',
      rows: [
        {
          key: 'Wien',
          value: '§ 5 Abs. 2 WBTV 2023 und Artikel II der Novelle LGBl. Nr. 26/2026: Für alle zu diesem Zeitpunkt anhängigen Verfahren gilt die bisherige Rechtslage.',
        },
        {
          key: 'Niederösterreich',
          value: '§ 45 Abs. 7 NÖ BTV 2014: Anhängige Verfahren sind nach der bisherigen Rechtslage zu Ende zu führen. § 14 in der neuen Fassung gilt aber auch für Verfahren, die seit dem 29. Mai 2026 anhängig sind.',
        },
        {
          key: 'Salzburg',
          value: '§ 9 Abs. 2 der Salzburger Bautechnikverordnung: Verfahren, die am 1. September 2026 anhängig waren, sind nach den bis dahin geltenden Bestimmungen fortzuführen.',
        },
      ],
      cite: [2, 7, 3, 4],
    },
    {
      kind: 'text',
      title: 'Warum das RIS entscheidet und nicht die Übersicht.',
      paragraphs: [
        'Das OIB führt auf seiner Website, wann die Länder die Richtlinien in Kraft gesetzt haben. Die Tabellen tragen einen Stand, und der liegt hinter dem Landesgesetzblatt. Für die Richtlinie 6, Ausgabe 2025, steht dort mit Stand Juli 2026 bei Niederösterreich kein Datum, obwohl sie laut § 3 der NÖ Bautechnikverordnung seit Dezember 2026 gilt. Für Salzburg nennt die Übersicht zur Ausgabe 2023 den 6. August 2026, die Verordnung selbst tritt nach § 9 Abs. 1 erst am 1. September 2026 in Kraft.',
        'Die Übersicht zeigt, wo Sie suchen müssen. Was gilt, liest man in der Verordnung in der Fassung des maßgeblichen Tags, am schnellsten über das [Rechtsinformationssystem](glossary/ris).',
      ],
      cite: [0, 3, 4],
    },
    {
      kind: 'passage',
      title: 'Abweichen mit gleichem Schutzniveau.',
      intro: 'Die Richtlinien lassen andere Lösungen zu. Vorbemerkungen der OIB-Richtlinie 3, Ausgabe 2023:',
      quote:
        'Von den Anforderungen dieser OIB-Richtlinie kann entsprechend den jeweiligen landesrechtlichen Bestimmungen abgewichen werden, wenn vom Bauwerber nachgewiesen wird, dass das gleiche Schutzniveau wie bei Anwendung der Richtlinie erreicht wird.',
      quoteLang: 'de',
      cite: [8],
    },
    {
      kind: 'text',
      title: 'Was der Nachweis in der Praxis heißt.',
      paragraphs: [
        'Die Beweislast liegt bei der Bauwerberin oder dem Bauwerber. Wer abweicht, legt dar, womit dasselbe Ziel erreicht wird, und die Behörde beurteilt das. In [Oberösterreich](state/oberoesterreich) braucht es dafür einen Antrag (§ 8 Abs. 1 Oö. Bautechnikverordnung 2013). Die NÖ Bautechnikverordnung misst die Abweichung an den Grundanforderungen der Bauordnung, die gleichwertig erfüllt sein müssen (§ 2).',
        'Im Brandschutz verlangt die Richtlinie 2 für den Nachweis den OIB-Leitfaden „Abweichungen im Brandschutz und Brandschutzkonzepte“.',
      ],
      cite: [5, 3, 9],
    },
    {
      kind: 'text',
      title: 'Was 2027 kommt.',
      paragraphs: [
        'Die Entwürfe zur Ausgabe 2027 standen seit Sommer 2026 öffentlich zur Stellungnahme, bis 30. September 2026. Nach Angaben des OIB gingen über 2.500 Änderungsvorschläge ein, die Anhörung ist abgeschlossen. Die endgültigen Fassungen sollen nach aktuellem Zeitplan im zweiten Quartal 2027 der Generalversammlung vorgelegt werden.',
        'Neu ist die geplante Richtlinie 7 zur nachhaltigen Nutzung natürlicher Ressourcen. Bei der Richtlinie 1 sollen die Eurocodes der zweiten Generation erst im September 2027 vorliegen. Der zuständige Sachverständigenbeirat hat deshalb beim OIB-Vorstand darum ersucht, die Dokumente auf dieser Grundlage bis 2028 zu überarbeiten. Verbindlich wird auch die Ausgabe 2027 erst, wenn ein Land sie in seiner Verordnung nennt.',
      ],
      cite: [10, 1, 11],
    },
  ],
  product:
    '{name} beantwortet Fragen zu den OIB-Richtlinien mit Punkt und Seite, nimmt das Bundesland aus dem Projekt und öffnet die zitierte Stelle im Original.',
  faq: [
    {
      q: 'Sind die OIB-Richtlinien ein Gesetz?',
      a: 'Nein. Es sind Richtlinien eines Instituts. Verbindlich werden sie durch eine Verordnung oder einen Verweis im Baurecht eines Bundeslands, in der dort genannten Ausgabe und mit den dort geregelten Ausnahmen.',
    },
    {
      q: 'Wann treten die OIB-Richtlinien in Kraft?',
      a: 'Sie haben kein gemeinsames Datum. Jedes Land setzt sie mit seiner Verordnung in Kraft. Die Richtlinien 1 bis 5 der Ausgabe 2023 gelten zum Beispiel in Wien seit 23. Februar 2024 und in Salzburg seit 1. September 2026, die Steiermark führt noch die Ausgabe 2019.',
    },
    {
      q: 'Welche OIB-Richtlinien gibt es?',
      a: 'Sechs Richtlinien: 1 Standsicherheit, 2 Brandschutz mit 2.1 Betriebsbauten, 2.2 Garagen und 2.3 Gebäude mit mehr als 22 m Fluchtniveau, 3 Hygiene, 4 Nutzungssicherheit und Barrierefreiheit, 5 Schallschutz, 6 Energie. Dazu kommen Begriffsbestimmungen, zitierte Normen und Leitfäden.',
    },
    {
      q: 'Darf man von den OIB-Richtlinien abweichen?',
      a: 'Ja, wenn die Bauwerberin oder der Bauwerber nachweist, dass das gleiche Schutzniveau erreicht wird. Wie der Nachweis geführt wird und ob es dafür einen Antrag braucht, regelt das Landesrecht.',
    },
    {
      q: 'Gilt die OIB-Richtlinie 7 schon?',
      a: 'Nein. Es gibt ein Grundlagendokument aus 2023 und seit Juni 2026 einen Entwurf im Rahmen der Ausgabe 2027. Eine verbindliche Richtlinie 7 gibt es in keinem Bundesland.',
    },
    {
      q: 'Wo finde ich die OIB-Richtlinien?',
      a: 'Auf der Website des OIB, je Ausgabe mit allen Dokumenten. Den Text, der in Ihrem Land verbindlich ist, finden Sie in der Bautechnikverordnung im Rechtsinformationssystem des Bundes.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'OIB guidelines: contents, editions, validity',
  description:
    'What Austria’s OIB guidelines 1 to 6 cover, why only a state ordinance makes them binding, how deviations work and what changes in 2027.',
  name: 'OIB guidelines',
  heading: 'What are the OIB guidelines?',
  answer:
    'The OIB guidelines (OIB-Richtlinien) are technical building rules issued by the Austrian Institute of Construction Engineering on structural safety, fire safety, hygiene, safety in use and accessibility, sound insulation and energy. On their own they bind nobody. They apply only once a federal state’s ordinance makes them binding, in the edition and with the exceptions that ordinance names.',
  drawing:
    'Map of Austria with its nine federal states and a table beside it: which edition of OIB guidelines 1 to 5 and of guideline 6 is binding there, and since when.',
  blocks: [
    {
      kind: 'text',
      title: 'Who issues them.',
      paragraphs: [
        'The Austrian Institute of Construction Engineering (Österreichisches Institut für Bautechnik, OIB) in Vienna drafts the guidelines with experts from the federal states and with people from construction and business. The OIB general assembly, in which all nine states are represented, adopts them. Each state can then declare them binding, for instance through its technical building ordinance (Bautechnikverordnung).',
        'There are editions from 2007, 2011, 2015, 2019 and 2023, plus guideline 6 on its own in a 2025 edition, adopted on 29 August 2025. So far a new edition came every four years; the OIB now gives five years as the cycle. Old editions do not vanish: a state can keep applying an earlier one long after the OIB has adopted a newer one.',
      ],
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'Guideline by guideline.',
      intro: 'The number tells you the subject. The contents are summarised from the 2023 edition.',
      rows: [
        { key: 'OIB guideline 1', value: 'Mechanical resistance and stability (Mechanische Festigkeit und Standsicherheit).' },
        {
          key: 'OIB guideline 2',
          value: 'Fire safety: fire resistance, spread of fire and smoke, escape and rescue routes, firefighting. The requirements depend on the [building class](glossary/gebaeudeklasse).',
        },
        { key: 'OIB guideline 2.1', value: 'Fire safety in industrial and commercial buildings.' },
        { key: 'OIB guideline 2.2', value: 'Fire safety in garages, covered parking spaces and car park decks.' },
        { key: 'OIB guideline 2.3', value: 'Fire safety in buildings with a [highest escape level](glossary/fluchtniveau) of more than 22 m.' },
        {
          key: 'OIB guideline 3',
          value: 'Hygiene, health and the environment: sanitary facilities, waste water, damp, drinking water, [daylight](glossary/belichtungsflaeche), ventilation and [room height](glossary/raumhoehe).',
        },
        {
          key: 'OIB guideline 4',
          value: 'Safety in use and accessibility: access, [stairs](glossary/stiege), protection against falls and trips, lightning protection and [barrier-free design](glossary/barrierefreiheit).',
        },
        { key: 'OIB guideline 5', value: 'Sound insulation: building acoustics, room acoustics, protection against vibration.' },
        { key: 'OIB guideline 6', value: 'Energy saving and thermal insulation, including the energy performance certificate.' },
        {
          key: 'OIB guideline 7',
          value: 'Does not yet exist as a guideline. On the sustainable use of natural resources there is a foundation document from 2023 and, since June 2026, a draft.',
        },
      ],
      cite: [0, 1],
    },
    {
      kind: 'passage',
      title: 'Why they apply only through an ordinance.',
      intro:
        'Building law is a matter for the states. They mostly make the guidelines binding the way Vienna does: whoever follows them meets the technical building rules. Our translation of § 1, first sentence, of the Vienna technical building ordinance 2023 (Wiener Bautechnikverordnung):',
      quote:
        'The technical building rules laid down in Part 9 of the Building Code for Vienna are complied with if the guidelines of the Austrian Institute of Construction Engineering contained in the annexes are observed, in so far as they regulate technical building requirements.',
      quoteLang: 'en',
      cite: [2],
    },
    {
      kind: 'text',
      title: 'The state text may differ from the OIB text.',
      paragraphs: [
        'What applies in [Vienna](state/wien) or [Lower Austria](state/niederoesterreich) is in the ordinance and its annexes, not in the OIB booklet. Vienna excludes individual points in § 1. Lower Austria prints its own versions of the guidelines as annexes to its ordinance. [Tyrol](state/tirol), for example, excludes point 5 of guideline 5 and relaxes individual fire safety requirements.',
        'So read the ordinance first and the guideline second.',
      ],
      cite: [2, 3, 6],
    },
    {
      kind: 'text',
      title: 'How to read the map and the table.',
      paragraphs: [
        'For each state they show which edition is binding today and since when. Guideline 6 has a column of its own because many states apply a different edition to the energy requirements than to guidelines 1 to 5. We checked the entries against the ordinances in the federal legal information system (RIS) on 25 December 2026. Click a state to reach its building code.',
        'The table says nothing about a procedure that is already running.',
      ],
    },
    {
      kind: 'rows',
      title: 'Which edition applies to a pending procedure?',
      intro:
        'The ordinances settle the transition themselves. What counts is whether the procedure was pending with the authority on the day the ordinance took effect. Three examples:',
      rows: [
        {
          key: 'Vienna',
          value: '§ 5 para. 2 of the 2023 ordinance and Article II of the amendment LGBl. No. 26/2026: the previous law applies to all procedures pending at that point.',
        },
        {
          key: 'Lower Austria',
          value: '§ 45 para. 7 of the technical building ordinance: pending procedures are completed under the previous law. § 14 in its new version, however, also applies to procedures pending since 29 May 2026.',
        },
        {
          key: 'Salzburg',
          value: '§ 9 para. 2 of the Salzburg technical building ordinance: procedures pending on 1 September 2026 continue under the provisions that applied until then.',
        },
      ],
      cite: [2, 7, 3, 4],
    },
    {
      kind: 'text',
      title: 'Why RIS decides and not an overview.',
      paragraphs: [
        'The OIB lists on its website when the states put the guidelines into force. Its tables carry a date of their own, and that date lags behind the state law gazettes. For guideline 6, 2025 edition, the overview dated July 2026 shows no date for Lower Austria, although under § 3 of the Lower Austrian ordinance it has applied since December 2026. For Salzburg the overview of the 2023 edition gives 6 August 2026, while the ordinance itself only takes effect on 1 September 2026 under § 9 para. 1.',
        'The overview tells you where to look. What applies is what the ordinance says in the version of the relevant day, quickest to find in the [legal information system](glossary/ris).',
      ],
      cite: [0, 3, 4],
    },
    {
      kind: 'passage',
      title: 'Deviating with the same level of protection.',
      intro: 'The guidelines allow other solutions. Our translation of the preliminary remarks of OIB guideline 3, 2023 edition:',
      quote:
        'The requirements of this OIB guideline may be departed from in accordance with the relevant state provisions if the developer proves that the same level of protection is achieved as when the guideline is applied.',
      quoteLang: 'en',
      cite: [8],
    },
    {
      kind: 'text',
      title: 'What the proof means in practice.',
      paragraphs: [
        'The burden of proof lies with the developer (Bauwerber:in). Whoever deviates shows how the same goal is reached, and the authority assesses it. In [Upper Austria](state/oberoesterreich) this needs an application (§ 8 para. 1 of the Upper Austrian technical building ordinance). The Lower Austrian ordinance measures a deviation against the basic requirements of the building code, which must be met equivalently (§ 2).',
        'For fire safety, guideline 2 requires the proof to follow the OIB guide on deviations in fire safety and on fire safety concepts.',
      ],
      cite: [5, 3, 9],
    },
    {
      kind: 'text',
      title: 'What comes in 2027.',
      paragraphs: [
        'The drafts of the 2027 edition were open for public comment from summer 2026 until 30 September 2026. According to the OIB more than 2,500 proposals for changes came in, and the hearing is closed. On the current timetable the final versions go before the general assembly in the second quarter of 2027.',
        'New is the planned guideline 7 on the sustainable use of natural resources. For guideline 1 the second generation Eurocodes are only due in September 2027, so the expert committee has asked the OIB board to let it revise the documents on that basis by 2028. The 2027 edition, too, becomes binding only when a state names it in its ordinance.',
      ],
      cite: [10, 1, 11],
    },
  ],
  product:
    '{name} answers questions on the OIB guidelines with the point and page, takes the federal state from the project and opens the cited passage in the original.',
  faq: [
    {
      q: 'Are the OIB guidelines law?',
      a: 'No. They are guidelines of an institute. They become binding through an ordinance or a reference in a federal state’s building law, in the edition named there and with the exceptions it sets out.',
    },
    {
      q: 'When do the OIB guidelines come into force?',
      a: 'There is no common date. Each state puts them into force by ordinance. Guidelines 1 to 5 of the 2023 edition have applied in Vienna since 23 February 2024 and in Salzburg since 1 September 2026, while Styria still applies the 2019 edition.',
    },
    {
      q: 'Which OIB guidelines are there?',
      a: 'Six: 1 structural safety, 2 fire safety with 2.1 industrial buildings, 2.2 garages and 2.3 buildings with a highest escape level above 22 m, 3 hygiene, 4 safety in use and accessibility, 5 sound insulation, 6 energy. Alongside them are the definitions, the cited standards and guides.',
    },
    {
      q: 'May you deviate from the OIB guidelines?',
      a: 'Yes, if the developer proves that the same level of protection is achieved. How the proof is made and whether it needs an application is a matter for state law.',
    },
    {
      q: 'Does OIB guideline 7 apply yet?',
      a: 'No. There is a foundation document from 2023 and, since June 2026, a draft within the 2027 edition. No federal state has a binding guideline 7.',
    },
    {
      q: 'Where can I find the OIB guidelines?',
      a: 'On the OIB website, edition by edition with all documents. The text binding in your state is in its technical building ordinance in the federal legal information system.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['glossary/ris', 'glossary/gebaeudeklasse', 'state/wien', 'state/niederoesterreich', 'state/steiermark', 'glossary/fluchtniveau'],
  sources: [
    {
      title: 'OIB, Harmonisierung der Bauvorschriften',
      passage: 'Inhalte, Ablauf und Inkrafttreten der OIB-Richtlinien',
      edition: 'abgerufen am 25.12.2026',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB, Anhörungsverfahren OIB-Richtlinien 2027',
      passage: 'Entwürfe und Stellungnahmen bis 30.09.2026',
      edition: 'Stand Juni 2026',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien1/richtlinien/oib-richtlinien-2027/',
    },
    {
      title: 'Wiener Bautechnikverordnung 2023',
      passage: '§§ 1, 2 und 5',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000702',
    },
    {
      title: 'NÖ Bautechnikverordnung 2014',
      passage: '§§ 2, 3 und 45 Abs. 7',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001081',
    },
    {
      title: 'Salzburger Bautechnikverordnung',
      passage: '§ 9',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrSbg&Gesetzesnummer=20001612',
    },
    {
      title: 'Oö. Bautechnikverordnung 2013',
      passage: '§ 8 Abs. 1',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrOO&Gesetzesnummer=20000727',
    },
    {
      title: 'Technische Bauvorschriften 2026 (Tirol)',
      passage: 'Verbindlicherklärung der OIB-Richtlinien',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrT&Gesetzesnummer=20000634',
    },
    {
      title: 'LGBl. für Wien Nr. 26/2026',
      passage: 'Artikel II',
      edition: 'kundgemacht am 15.07.2026',
      url: 'https://www.ris.bka.gv.at/eli/lgbl/WI/2026/26/20260715',
    },
    {
      title: 'OIB-Richtlinie 3',
      passage: 'Punkt 0, Vorbemerkungen',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 2',
      passage: 'Punkt 0, Vorbemerkungen',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB, OIB-Richtlinien 2027: Anhörungsverfahren abgeschlossen',
      edition: '18.12.2026',
      url: 'https://www.oib.or.at/nicht-kategorisiert/baurecht/oib-richtlinien-2027-ein-intensiver-herbst-im-zeichen-des-dialogs/',
    },
    {
      title: 'OIB, OIB-Richtlinien 2027: Neue Anforderungen, neue Herausforderungen',
      edition: 'Dezember 2026',
      url: 'https://www.oib.or.at/nicht-kategorisiert/baurecht/oib-richtlinien-2027-neue-anforderungen-neue-herausforderungen/',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
