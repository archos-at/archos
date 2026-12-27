import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Baurecht Steiermark: Baugesetz und OIB',
  description: 'Steiermärkisches Baugesetz, Bautechnikverordnung 2020 und OIB-Richtlinien 2019: was eine Bewilligung braucht und was nur gemeldet wird.',
  name: 'Steiermark',
  heading: 'Baurecht in der Steiermark.',
  answer: 'Das Bauen in der Steiermark regelt das Steiermärkische Baugesetz, LGBl. Nr. 59/1995. Eine „Bauordnung“ gibt es dem Namen nach nicht. Die Technik steht in der Steiermärkischen Bautechnikverordnung 2020, die die OIB-Richtlinien 1 bis 6 in der Ausgabe April 2019 verbindlich macht, seit 1. September 2020.',
  drawing: 'Karte von Österreich, die Steiermark ist hervorgehoben.',
  blocks: [
    {
      kind: 'rows',
      title: 'Welche Gesetze dazugehören.',
      rows: [
        { key: 'Steiermärkisches Baugesetz', value: 'Bewilligung, Meldung, Verfahren, [Abstände](glossary/abstandsflaechen) und die bautechnischen Grundanforderungen.' },
        { key: 'Bautechnikverordnung 2020', value: 'Bindet die [OIB-Richtlinien](glossary/oib-richtlinien), ergänzt einzelne Anforderungen und nimmt andere aus.' },
        { key: 'Raumordnungsgesetz 2010', value: 'Örtliche Raumordnung mit Flächenwidmungsplan und [Bebauungsplan](glossary/bebauungsplan).' },
        { key: 'Bebauungsdichteverordnung 1993', value: 'Mindest- und Höchstwerte der [Bebauungsdichte](glossary/geschossflaechenzahl) je Baugebiet, im allgemeinen Wohngebiet 0,2 bis 1,5. Aus städtebaulichen Gründen oder wegen des Ortsbilds kann ein Bebauungsplan den Höchstwert überschreiten (§ 3).' },
        { key: 'Ortsbildgesetz 1977', value: 'Schützt ortsbildprägende Teile von Gemeinden in Schutzgebieten, außer in Graz.' },
        { key: 'Grazer Altstadterhaltungsgesetz 2008', value: 'Schützt Erscheinungsbild, Baustruktur und Bausubstanz der Grazer Altstadt in einem Schutzgebiet mit Zonen (§§ 1 und 2).' },
      ],
      cite: [0, 1, 2, 3, 4, 5],
    },
    {
      kind: 'text',
      title: 'Was sich zuletzt geändert hat.',
      paragraphs: [
        'Das Baugesetz hat 2026 zwei Novellen bekommen. Das Steiermärkische Deregulierungsgesetz 2025 (LGBl. Nr. 19/2026) gilt seit 27. Februar 2026 und hat unter anderem die Listen der bewilligungs- und meldepflichtigen Vorhaben geändert, etwa für Batterieanlagen und Wärmepumpen. Die Novelle LGBl. Nr. 20/2026 gilt seit 28. Februar 2026, einzelne Punkte seit 1. März 2026.',
        'Nach der zweiten Novelle gilt in Verfahren, die bei ihrem Inkrafttreten anhängig waren, § 80b zu hocheffizienten alternativen Energiesystemen in der alten Fassung (§ 119y). Für das Deregulierungsgesetz steht im Baugesetz keine Übergangsbestimmung.',
        'Die Bautechnikverordnung 2020 ist seit ihrer Erlassung unverändert. Baurechtliche Verfahren, die am 1. September 2020 anhängig waren, sind nach den davor geltenden Bestimmungen zu Ende zu führen (§ 5).',
        'Eine größere Änderung ist angekündigt: Am 30. Oktober 2026 hat das Land den Entwurf einer Baugesetznovelle in eine sechswöchige Begutachtung geschickt. Er sieht freie Bauvorhaben und kürzere Entscheidungsfristen vor. Die Landesregierung plant den Beschluss im ersten Halbjahr 2027, danach ist der Landtag am Zug. Bis dahin gilt das Gesetz in seiner jetzigen Fassung.',
      ],
      cite: [0, 1, 6],
    },
    {
      kind: 'table',
      title: 'Bewilligung oder Meldung.',
      intro: 'Das Baugesetz kennt die Baubewilligung im ordentlichen Verfahren, die Baubewilligung im vereinfachten Verfahren und die Meldung an die Gemeinde. Eine eigene Gruppe freier Vorhaben soll erst die angekündigte Novelle schaffen.',
      head: ['Verfahren', 'Grundlage', 'Typische Fälle'],
      rows: [
        ['Baubewilligung, ordentliches Verfahren', '§ 19', 'Soweit nicht §§ 20 oder 21 gelten: Neu-, Zu- und Umbauten; größere Renovierungen; Nutzungsänderungen, die etwa Brandschutz, Hygiene oder Nachbarrechte berühren; Feuerungsanlagen für feste oder flüssige Brennstoffe über 400 kW; Photovoltaik auf Freiflächen über 500 kWp.'],
        ['Baubewilligung, vereinfachtes Verfahren', '§§ 20, 33', 'Neu-, Zu- und Umbauten, Nutzungsänderungen und größere Renovierungen von Kleinhäusern (reine Wohnhäuser unter 600 m² Wohnnutzfläche mit höchstens drei oberirdischen Geschoßen); Garagen und Abstellflächen für Fahrzeuge bis je 3.500 kg, zusammen bis 250 m²; [Flugdächer](glossary/flugdach) über 40 m²; Nebengebäude; Einfriedungen über 1,5 m; Abbruch von Gebäuden außer Nebengebäuden.'],
        ['Meldung an die Gemeinde', '§ 21', 'Garagen bis 40 m²; Nebengebäude im Bauland bis zusammen 40 m²; Photovoltaik und Solarthermie auf Dach oder Fassade bis 3,50 m Höhe; Wärmepumpen; Einfriedungen bis 1,5 m; Umbauten ohne Änderung der äußeren Gestaltung; Abbruch von Anlagen, die nicht unter § 20 Z 6 fallen.'],
      ],
      note: 'Die Meldung erfolgt schriftlich vor der Ausführung (§ 21 Abs. 3). Auch gemeldete Vorhaben müssen Bau- und Raumordnungsvorschriften und die Abstände einhalten (§ 21 Abs. 4). Bei Wärmepumpen gehören das technische Datenblatt und die Bestätigung einer:eines befugten Sachverständigen über den zulässigen Schallpegel an der Grundgrenze dazu.',
      cite: [0, 6],
    },
    {
      kind: 'steps',
      title: 'So läuft das Bauverfahren.',
      steps: [
        { title: 'Unterlagen', text: 'Schriftliches Ansuchen mit Grundbuchnachweis, nicht älter als sechs Wochen, Zustimmung der Eigentümer:innen, Verzeichnis der Grundstücke bis 30 m von den Bauplatzgrenzen und Projekt in zweifacher Ausfertigung (§ 22). Zum [Einreichplan](glossary/einreichplan) gehören Lageplan 1:1.000 sowie Grundrisse, Schnitte und Ansichten 1:100 (§ 23).' },
        { title: 'Behörde', text: 'Zuständig ist der Bürgermeister, sofern die örtliche Baupolizei nicht durch Verordnung auf eine Landesbehörde übertragen ist, in Graz der Stadtsenat. Eine Berufung gegen Bescheide der Gemeindeorgane gibt es nicht (§ 2).' },
        { title: 'Nachbar:innen', text: 'Wurde die Bauverhandlung richtig kundgemacht, verliert die Parteistellung, wer nicht spätestens am Tag davor oder in der Verhandlung Einwendungen erhebt (§ 27). Einwenden lassen sich unter anderem Abstände, Schallschutz und der Brandschutz der Außenwände an der Nachbargrenze (§ 26).' },
        { title: 'Entscheidung', text: 'Die Behörde entscheidet mit schriftlichem Bescheid (§ 29). Im vereinfachten Verfahren ist nur die:der Bauwerber:in Partei, entschieden wird binnen drei Monaten ab vollständigen Unterlagen. Für Kleinhäuser, Garagen, Abstellflächen, große Flugdächer, Nebengebäude und Geländeveränderungen braucht dieses Verfahren die Zustimmung der Eigentümer:innen angrenzender Grundstücke, auch hinter bis zu 6 m breiten Zwischenstücken, auf den Plänen, sonst läuft das ordentliche Verfahren (§ 33).' },
        { title: 'Baubeginn', text: 'Mit dem Vorhaben muss binnen fünf Jahren ab Rechtskraft begonnen werden, sonst erlischt die Bewilligung (§ 31). Für Neu-, Zu- und Umbauten (außer Nebengebäuden), größere Renovierungen und Garagen braucht es eine:n Bauführer:in, die:der der Behörde den Baubeginn anzeigt (§ 34).' },
        { title: 'Rohbau und Fertigstellung', text: 'Bei Neu-, Zu- und Umbauten von Gebäuden und bei Garagen zeigt die:der Bauherr:in den fertigen Rohbau schriftlich an (§ 37). Vor der Benützung folgt die Fertigstellungsanzeige mit der Bescheinigung über die Ausführung nach Bewilligung und Bauvorschriften. Fehlt die Bescheinigung, ist eine Benützungsbewilligung zu beantragen (§ 38).' },
      ],
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'Wo die Steiermark von den OIB-Richtlinien abweicht.',
      rows: [
        { key: 'Feuerwiderstand in Gebäudeklasse 5', value: 'Bei Wohngebäuden, die an mindestens drei Seiten auf eigenem Grund oder von Verkehrsflächen aus für die Brandbekämpfung von außen zugänglich sind, gelten in [Gebäudeklasse](glossary/gebaeudeklasse) 5 mit bis zu sechs [oberirdischen Geschoßen](glossary/oberirdisches-geschoss) in den Zeilen 1.2, 2.2 und 4.3 der Tabelle 1b R 60, REI 60 bzw. EI 60 und REI 60 statt 90 Minuten (§ 3 Abs. 1 StBTV 2020).' },
        { key: 'Wärmeschutz bei Zubauten', value: 'Die Punkte 4.4, 4.6 und 4.8 der OIB-Richtlinie 6 zum [Wärmeschutz](glossary/waermeschutz) gelten auch für Zubauten (§ 2 Abs. 1).' },
        { key: 'Nutzungsänderungen im Bestand', value: 'Entstehen durch Nutzungsänderung Wohnungen oder konditionierte Gebäude der Kategorien 4 bis 13, gelten die Punkte 4.4, 4.5, 4.6 und 4.8 der Richtlinie 6 auch für den Bestand (§ 2 Abs. 2).' },
        { key: 'Beherbergungsstätten und Heime', value: 'Je angefangene 50 Betten ist mindestens eine Unterkunftseinheit samt Zugang [barrierefrei](glossary/barrierefreiheit) nach OIB-Richtlinie 4 auszuführen (§ 2 Abs. 3).' },
        { key: 'Treibstofflager von Einsatzorganisationen', value: 'Bis zu 500 l Treibstoff dürfen anerkannte Einsatzorganisationen nur in Gebäuden oder unter überdachten Stellplätzen bevorraten; die Anforderung für Räume mit erhöhter Brandgefahr gilt dabei nicht (§ 3 Abs. 2).' },
      ],
      cite: [1, 7],
    },
    {
      kind: 'text',
      title: 'Was die Ausgabe 2019 in der Praxis heißt.',
      paragraphs: [
        'Für Projekte in der Steiermark zählen die OIB-Richtlinien von April 2019 samt den Zusätzen und Ausnahmen der Bautechnikverordnung. Werte aus der Ausgabe 2023, die andere Bundesländer schon verbindlich gemacht haben, lassen sich nicht einfach übernehmen.',
        'Wer von einer Anforderung abweichen will, stellt einen Antrag und weist nach, dass das gleiche Schutzniveau erreicht wird. Die Behörde muss die Abweichung dann zulassen (§ 82 Abs. 4 Stmk. BauG).',
        'Weder die Seite des Landes zur Bautechnik noch die Aussendung zur Baugesetznovelle kündigt eine neue Ausgabe der Richtlinien an (Stand 25. Dezember 2026).',
      ],
      cite: [0, 1, 6, 8],
    },
    {
      kind: 'text',
      title: 'Bestand ohne nachweisbare Bewilligung.',
      paragraphs: [
        'War für eine bauliche Anlage bei ihrer Errichtung eine Bewilligung nötig und lässt sie sich nicht nachweisen, gilt die Anlage als rechtmäßig, wenn sie vor dem 1. Jänner 1969 errichtet wurde. Für Anlagen aus der Zeit vom 1. Jänner 1969 bis 31. August 1995 stellt die Behörde die Rechtmäßigkeit fest, wenn sie damals bewilligungsfähig gewesen wären (§ 40).',
      ],
      cite: [0],
    },
    {
      kind: 'text',
      title: 'Wo Sie den Flächenwidmungsplan finden.',
      paragraphs: [
        'Jede Gemeinde stellt ihren Flächenwidmungsplan als Verordnung auf (§ 25 StROG 2010). Online zeigt ihn der Digitale Atlas Steiermark in der Karte „Flächenwidmung“ unter „Planung - Kataster“. Die Karte dient der Orientierung, für ein Projekt zählt die verordnete Fassung der Gemeinde.',
      ],
      cite: [2, 9],
    },
  ],
  product: '{name} beantwortet Fragen zum steirischen Baurecht und zu den OIB-Richtlinien mit Zitaten, die sich im Original öffnen. Bundesland, Gebäudeklasse und Nutzungen kommen aus Ihrem Projekt. Ob ein Vorhaben bewilligt wird, entscheidet die Behörde.',
  faq: [
    { q: 'Gibt es eine steiermärkische Bauordnung?', a: 'Dem Namen nach nicht. Was anderswo Bauordnung heißt, ist in der Steiermark das Steiermärkische Baugesetz, LGBl. Nr. 59/1995. Die bautechnischen Anforderungen im Detail regelt die Bautechnikverordnung 2020.' },
    { q: 'Welche OIB-Richtlinien gelten in der Steiermark?', a: 'Die Richtlinien 1 bis 6 in der Ausgabe April 2019, seit 1. September 2020, mit den Zusätzen und Ausnahmen der §§ 2 und 3 der Steiermärkischen Bautechnikverordnung 2020.' },
    { q: 'Regelt das Baugesetz auch den Bauvertrag?', a: 'Nein. Das Baugesetz ist öffentliches Recht: was gebaut werden darf und wie die Behörde entscheidet. Der Vertrag mit Baufirma oder Planungsbüro ist Privatrecht, etwa als Werkvertrag nach § 1151 ABGB. Das gilt in ganz Österreich gleich.' },
    { q: 'Wie lange gilt eine Baubewilligung in der Steiermark?', a: 'Sie erlischt, wenn mit dem Vorhaben nicht binnen fünf Jahren nach Rechtskraft begonnen wird (§ 31 Stmk. BauG).' },
    { q: 'Wer ist Baubehörde in Graz?', a: 'Der Stadtsenat (§ 2 Abs. 1 Stmk. BauG). In den übrigen Gemeinden ist es der Bürgermeister, sofern die örtliche Baupolizei nicht auf eine Landesbehörde übertragen ist.' },
  ],
};

const en: KnowledgeCopy = {
  title: 'Styrian building law: the Act and OIB',
  description: 'The Styrian Building Act, the 2020 technical ordinance and the 2019 OIB guidelines: what needs a permit and what only needs a notification.',
  name: 'Styria',
  heading: 'Building law in Styria.',
  answer: 'Building in Styria is governed by the Styrian Building Act (Steiermärkisches Baugesetz), LGBl. No. 59/1995. It is not called a building code (Bauordnung). The technical requirements are in the Styrian Building Technology Ordinance 2020, which makes OIB Guidelines 1 to 6, April 2019 edition, binding from 1 September 2020.',
  drawing: 'Map of Austria with Styria highlighted.',
  blocks: [
    {
      kind: 'rows',
      title: 'Which laws belong to it.',
      rows: [
        { key: 'Steiermärkisches Baugesetz', value: 'Permits, notifications, procedure, [distances](glossary/abstandsflaechen) and the basic technical requirements.' },
        { key: 'Building Technology Ordinance 2020', value: 'Makes the [OIB Guidelines](glossary/oib-richtlinien) binding, adds some requirements and removes others.' },
        { key: 'Spatial Planning Act 2010', value: 'Local planning with the zoning plan (Flächenwidmungsplan) and the [development plan](glossary/bebauungsplan).' },
        { key: 'Development Density Ordinance 1993', value: 'Minimum and maximum [density](glossary/geschossflaechenzahl) for each kind of building area, 0.2 to 1.5 in general residential areas. A development plan may exceed the maximum for urban design or townscape reasons (§ 3).' },
        { key: 'Townscape Act 1977', value: 'Protects parts of municipalities that shape the townscape in protection areas, except in Graz.' },
        { key: 'Graz Old Town Preservation Act 2008', value: 'Protects the appearance, structure and fabric of the old town of Graz in a zoned protection area (§§ 1 and 2).' },
      ],
      cite: [0, 1, 2, 3, 4, 5],
    },
    {
      kind: 'text',
      title: 'What changed last.',
      paragraphs: [
        'The Building Act was amended twice in 2026. The Styrian Deregulation Act 2025 (LGBl. No. 19/2026) has applied since 27 February 2026 and changed, among other things, the lists of works that need a permit or a notification, for example for battery storage and heat pumps. LGBl. No. 20/2026 has applied since 28 February 2026, a few points since 1 March 2026.',
        'Under the second amendment, procedures pending when it took effect still use the old version of § 80b on highly efficient alternative energy systems (§ 119y). The Building Act holds no transitional provision for the Deregulation Act.',
        'The 2020 ordinance has not been amended since it was made. Building procedures pending on 1 September 2020 are completed under the previous rules (§ 5).',
        'A larger change is announced: on 30 October 2026 the state sent a draft amendment to the Building Act out for six weeks of consultation. It proposes works that need no procedure and shorter decision periods. The state government plans to adopt it in the first half of 2027, after which it goes to the state parliament. Until then the Act applies as it stands.',
      ],
      cite: [0, 1, 6],
    },
    {
      kind: 'table',
      title: 'Permit or notification.',
      intro: 'The Act provides a permit in the ordinary procedure, a permit in a simplified procedure, and a notification to the municipality. A separate group of works needing neither is only proposed in the announced amendment.',
      head: ['Procedure', 'Basis', 'Typical cases'],
      rows: [
        ['Permit, ordinary procedure', '§ 19', 'Unless §§ 20 or 21 apply: new buildings, extensions and conversions; major renovations; changes of use affecting, for example, fire protection, hygiene or neighbours’ rights; solid or liquid fuel boilers over 400 kW; open-field photovoltaics over 500 kWp.'],
        ['Permit, simplified procedure', '§§ 20, 33', 'New buildings, extensions, conversions, changes of use and major renovations of small houses (Kleinhäuser: purely residential, under 600 m² of net dwelling area and at most three storeys above ground); garages and parking for vehicles up to 3,500 kg each, up to 250 m² in total; [canopies](glossary/flugdach) over 40 m²; ancillary buildings; fences over 1.5 m; demolition of buildings other than ancillary buildings.'],
        ['Notification to the municipality', '§ 21', 'Garages up to 40 m²; ancillary buildings on building land up to 40 m² in total; photovoltaic and solar thermal systems on roofs or facades up to 3.50 m high; heat pumps; fences up to 1.5 m; conversions that do not change the exterior; demolition of structures not covered by § 20 Z 6.'],
      ],
      note: 'The notification is made in writing before work starts (§ 21(3)). Notified works must still comply with building and planning rules and the required distances (§ 21(4)). For heat pumps, add the technical data sheet and confirmation by an authorised expert that the permitted sound level at the boundary is kept.',
      cite: [0, 6],
    },
    {
      kind: 'steps',
      title: 'How the procedure runs.',
      steps: [
        { title: 'Documents', text: 'A written application with proof of title no older than six weeks, the owners’ consent, a list of the plots within 30 m of the site boundary with their owners, and the design in duplicate (§ 22). The [submission drawings](glossary/einreichplan) include a site plan at 1:1,000 and plans, sections and elevations at 1:100 (§ 23).' },
        { title: 'Authority', text: 'The mayor, unless an ordinance has moved local building control to a state authority, and the city senate in Graz. There is no appeal within the municipality against decisions of these bodies (§ 2).' },
        { title: 'Neighbours', text: 'If the building hearing was properly announced, a neighbour loses party status unless objections are raised by the day before the hearing or during it (§ 27). Grounds include distances, sound insulation and the fire design of external walls at the boundary (§ 26).' },
        { title: 'Decision', text: 'The authority decides by written ruling (§ 29). In the simplified procedure only the applicant is a party, and the decision is due within three months of a complete application. For small houses, garages, parking areas, large canopies, ancillary buildings and changes to the ground it requires the consent of adjoining owners, including those across a strip up to 6 m wide, signed on the plans; without it the ordinary procedure applies (§ 33).' },
        { title: 'Start of work', text: 'Work must start within five years of the permit becoming final, otherwise the permit lapses (§ 31). New buildings, extensions and conversions (except ancillary buildings), major renovations and garages need a site manager (Bauführer:in), who reports the start to the authority (§ 34).' },
        { title: 'Shell and completion', text: 'For new buildings, extensions, conversions and garages the client reports the completed shell in writing (§ 37). Before use comes the completion notice with a certificate that the work follows the permit and the building rules. Without that certificate, an occupancy permit must be applied for (§ 38).' },
      ],
      cite: [0],
    },
    {
      kind: 'rows',
      title: 'Where Styria differs from the OIB Guidelines.',
      rows: [
        { key: 'Fire resistance in building class 5', value: 'For residential buildings that firefighters can reach from outside on at least three sides, from the own plot or from traffic areas, [building class](glossary/gebaeudeklasse) 5 with up to six [storeys above ground](glossary/oberirdisches-geschoss) needs R 60, REI 60 or EI 60 and REI 60 instead of 90 minutes in rows 1.2, 2.2 and 4.3 of Table 1b (§ 3(1) of the 2020 ordinance).' },
        { key: 'Thermal performance of extensions', value: 'Points 4.4, 4.6 and 4.8 of OIB Guideline 6 on [thermal insulation](glossary/waermeschutz) also apply to extensions (§ 2(1)).' },
        { key: 'Changes of use in existing buildings', value: 'Where a change of use creates dwellings or conditioned buildings of categories 4 to 13, points 4.4, 4.5, 4.6 and 4.8 of Guideline 6 apply to the existing fabric too (§ 2(2)).' },
        { key: 'Lodging and care homes', value: 'For every 50 beds or part thereof, at least one accommodation unit and its access must be [accessible](glossary/barrierefreiheit) under OIB Guideline 4 (§ 2(3)).' },
        { key: 'Fuel stores of emergency services', value: 'Recognised emergency organisations may store up to 500 l of fuel only in buildings or under covered parking spaces; the rule for rooms with increased fire risk does not apply (§ 3(2)).' },
      ],
      cite: [1, 7],
    },
    {
      kind: 'text',
      title: 'What the 2019 edition means in practice.',
      paragraphs: [
        'Projects in Styria follow the OIB Guidelines of April 2019 with the additions and exclusions of the ordinance. Values from the 2023 edition, which other states have already adopted, cannot simply be taken over.',
        'Anyone who wants to depart from a requirement applies and shows that the same level of protection is achieved. The authority must then allow the departure (§ 82(4) of the Building Act).',
        'Neither the state’s page on building technology nor its release on the draft amendment announces a new edition of the guidelines (as of 25 December 2026).',
      ],
      cite: [0, 1, 6, 8],
    },
    {
      kind: 'text',
      title: 'Existing buildings without a traceable permit.',
      paragraphs: [
        'Where a structure needed a permit when it was built and none can be shown, it counts as lawful if it was built before 1 January 1969. For structures built between 1 January 1969 and 31 August 1995, the authority declares them lawful if they could have been permitted at the time (§ 40).',
      ],
      cite: [0],
    },
    {
      kind: 'text',
      title: 'Where to find the zoning plan.',
      paragraphs: [
        'Each municipality makes its zoning plan as an ordinance (§ 25 of the Spatial Planning Act 2010). The Styrian Digital Atlas shows it online in the map “Flächenwidmung” under “Planung - Kataster”. The map is for orientation; for a project the version the municipality enacted is what counts.',
      ],
      cite: [2, 9],
    },
  ],
  product: '{name} answers questions on Styrian building law and the OIB Guidelines with citations that open in the original. The state, building class and uses come from your project. Whether a project is permitted is for the authority to decide.',
  faq: [
    { q: 'Is there a Styrian building code?', a: 'Not by that name. What other places call a Bauordnung is in Styria the Building Act, LGBl. No. 59/1995. The detailed technical requirements are in the Building Technology Ordinance 2020.' },
    { q: 'Which OIB Guidelines apply in Styria?', a: 'Guidelines 1 to 6, April 2019 edition, since 1 September 2020, with the additions and exclusions in §§ 2 and 3 of the Styrian Building Technology Ordinance 2020.' },
    { q: 'Does the Building Act also govern the building contract?', a: 'No. The Building Act is public law: what may be built and how the authority decides. The contract with a builder or a design office is private law, for instance a contract for work (Werkvertrag) under § 1151 of the Civil Code. That is the same across Austria.' },
    { q: 'How long is a Styrian building permit valid?', a: 'It lapses if work does not start within five years of the permit becoming final (§ 31 of the Building Act).' },
    { q: 'Who is the building authority in Graz?', a: 'The city senate (§ 2(1) of the Building Act). In other municipalities it is the mayor, unless local building control has been moved to a state authority.' },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['state/kaernten', 'state/salzburg', 'state/niederoesterreich', 'state/burgenland', 'glossary/oib-richtlinien', 'glossary/gebaeudeklasse', 'glossary/bebauungsplan'],
  sources: [
    { title: 'Steiermärkisches Baugesetz, LGBl. Nr. 59/1995', passage: '§§ 2, 19 bis 23, 26, 27, 29, 31, 33, 34, 37, 38, 40, 82, 119y, 120a', edition: 'Fassung vom 25.12.2026', url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrStmk&Gesetzesnummer=20000070' },
    { title: 'Steiermärkische Bautechnikverordnung 2020, LGBl. Nr. 73/2020', passage: '§§ 1 bis 6', edition: 'Fassung vom 25.12.2026', url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrStmk&Gesetzesnummer=20001611' },
    { title: 'Steiermärkisches Raumordnungsgesetz 2010', passage: '§ 25', edition: 'Fassung vom 25.12.2026', url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrStmk&Gesetzesnummer=20000069' },
    { title: 'Bebauungsdichteverordnung 1993', passage: '§§ 2 und 3', edition: 'Fassung vom 25.12.2026', url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrStmk&Gesetzesnummer=20000819' },
    { title: 'Ortsbildgesetz 1977', passage: '§ 1', edition: 'Fassung vom 25.12.2026', url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrStmk&Gesetzesnummer=20000161' },
    { title: 'Grazer Altstadterhaltungsgesetz 2008', passage: '§§ 1 und 2', edition: 'Fassung vom 25.12.2026', url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrStmk&Gesetzesnummer=20000162' },
    { title: 'Land Steiermark, Steiermark entrümpelt Baugesetz', edition: '30. Oktober 2026', url: 'https://www.kommunikation.steiermark.at/cms/beitrag/13031883/2861976' },
    { title: 'OIB-Richtlinie 2, Brandschutz', passage: 'Tabelle 1b', edition: 'Ausgabe April 2019', url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/' },
    { title: 'Land Steiermark, Bautechnik: Steiermärkisches Baurecht', url: 'https://www.technik.steiermark.at/cms/ziel/58813874/DE/' },
    { title: 'Digitaler Atlas Steiermark, Karte Flächenwidmung', url: 'https://gis.stmk.gv.at/wgportal/atlasmobile/map/Planung%20-%20Kataster/Fl%C3%A4chenwidmung' },
    { title: 'Allgemeines bürgerliches Gesetzbuch', passage: '§ 1151', url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=Bundesnormen&Gesetzesnummer=10001622' },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
