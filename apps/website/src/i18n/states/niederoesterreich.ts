import type { KnowledgeCopy, KnowledgeEntry, Source } from '../../lib/knowledge';

const bo = 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001079';
const edition = 'Fassung vom 25.12.2026';

const sources: Source[] = [
  { title: 'NÖ Bauordnung 2014', passage: '§§ 14 bis 17', edition, url: bo },
  { title: 'NÖ Bauordnung 2014', passage: '§§ 2, 5, 6, 18 bis 26, 30', edition, url: bo },
  { title: 'NÖ Bauordnung 2014', passage: '§§ 4, 49 bis 54, 56, 63, 70', edition, url: bo },
  { title: 'NÖ Bautechnikverordnung 2014', passage: '§§ 2, 3, 5 bis 12, 45 und Anlage 3', edition, url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001081' },
  { title: 'NÖ Raumordnungsgesetz 2014', passage: '§ 31', edition, url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001080' },
  { title: 'LGBl. für Niederösterreich Nr. 73/2026, Änderung der NÖ Bautechnikverordnung 2014', url: 'https://www.ris.bka.gv.at/eli/lgbl/NI/2026/73/20261217' },
  { title: 'LGBl. für Niederösterreich Nr. 9/2026, Änderung der NÖ Bauordnung 2014', url: 'https://www.ris.bka.gv.at/eli/lgbl/NI/2026/9/20260122' },
  { title: 'LGBl. für Niederösterreich Nr. 1/2026, Änderung der NÖ Bauordnung 2014', url: 'https://www.ris.bka.gv.at/eli/lgbl/NI/2026/1/20260105' },
  { title: 'LGBl. für Niederösterreich Nr. 104/2025', url: 'https://www.ris.bka.gv.at/eli/lgbl/NI/2025/104/20251229' },
  { title: 'Flächenwidmung im NÖ Atlas, Land Niederösterreich', url: 'https://atlas.noe.gv.at/atlas/portal/noe-atlas/map/Planung%20und%20Kataster/Fl%C3%A4chenwidmung' },
];

const de: KnowledgeCopy = {
  title: 'NÖ Bauordnung 2014: Baurecht Niederösterreich',
  description:
    'NÖ Bauordnung 2014 mit Stand 2026: Bewilligung, vereinfachtes Verfahren, Meldung, Fristen, Bauwich, Bauklassen und Abweichungen von den OIB-Richtlinien.',
  name: 'Niederösterreich',
  heading: 'Bauordnung für Niederösterreich.',
  answer:
    'Das Baurecht in Niederösterreich steht vor allem in der NÖ Bauordnung 2014, zuletzt geändert durch das LGBl. Nr. 9/2026. Die NÖ Bautechnikverordnung 2014 macht die OIB-Richtlinien 1 bis 5, Ausgabe Mai 2023, seit 20. März 2025 verbindlich und die OIB-Richtlinie 6, Ausgabe September 2025, seit 18. Dezember 2026.',
  drawing: 'Österreichkarte, Niederösterreich hervorgehoben.',
  blocks: [
    {
      kind: 'rows',
      title: 'Welche Gesetze gehören zum Baurecht in Niederösterreich?',
      rows: [
        { key: 'NÖ Bauordnung 2014', value: 'Bauverfahren, Anordnung und Gestaltung von Bauwerken, Stellplätze und technische Grundanforderungen.' },
        { key: 'NÖ Bautechnikverordnung 2014', value: 'Macht die [OIB-Richtlinien](glossary/oib-richtlinien) in einer niederösterreichischen Fassung verbindlich und regelt Stellplatzzahlen.' },
        { key: 'NÖ Raumordnungsgesetz 2014', value: 'Flächenwidmung, [Bebauungsplan](glossary/bebauungsplan), Bebauungsweisen und [Bauklassen](glossary/bauklasse).' },
        { key: 'Verordnungen der Gemeinde', value: 'Flächenwidmungsplan, Bebauungsplan und allenfalls eine abweichende Stellplatzverordnung (§ 63 Abs. 2 NÖ BO 2014).' },
      ],
      cite: [2, 3, 4],
    },
    {
      kind: 'rows',
      title: 'Was hat sich in Niederösterreich zuletzt geändert?',
      intro: 'Anhängige Verfahren laufen in der Regel nach dem alten Recht zu Ende. Die Übergangsbestimmung steht in § 70 NÖ BO 2014 und § 45 der Verordnung.',
      rows: [
        { key: 'LGBl. Nr. 73/2026, seit 18. Dezember 2026', value: 'Neue OIB-Richtlinie 6, Ausgabe September 2025. Die neue Fahrradstellplatzregel gilt auch für Verfahren, die seit 29. Mai 2026 anhängig sind.' },
        { key: 'LGBl. Nr. 9/2026, im Kern seit 1. März 2026', value: 'Die Bauanzeige entfällt, an ihre Stelle treten das vereinfachte Verfahren und die Meldung. Mindestraumhöhen der OIB-Richtlinie 3 entfallen. Weniger Stellplätze bei Ausbauten. Vor dem 1. März 2026 rechtmäßig angezeigte Vorhaben gelten als bewilligt.' },
        { key: 'LGBl. Nr. 1/2026, gestaffelt 2026', value: 'Umsetzung der EU-Gebäuderichtlinie: Glasfaser seit 12. Februar, Ladepunkte und Fahrradabstellplätze seit 29. Mai 2026.' },
        { key: 'LGBl. Nr. 104/2025, seit 1. Jänner 2026', value: 'Änderungen bei Zuständigkeit und Verfahren. Anhängige Verfahren laufen nach altem Recht.' },
      ],
      cite: [5, 6, 7, 8],
    },
    {
      kind: 'table',
      title: 'Was braucht eine Bewilligung, was nur eine Meldung?',
      intro: 'Seit 1. März 2026 kennt die NÖ Bauordnung Bewilligung, vereinfachtes Verfahren, meldepflichtige und freie Vorhaben. Die Beispiele sind eine Auswahl.',
      head: ['Verfahren', 'Typische Fälle', 'Stelle'],
      rows: [
        ['Baubewilligung', 'Neu- und Zubauten. Bauliche Anlagen. Änderungen, die tragende Bauteile beeinträchtigen könnten. Heizkessel über 400 kW. Geländeveränderungen im Bauland. Abbruch angebauter Bauwerke, wenn Nachbarrechte verletzt werden könnten.', '§\u00a014'],
        ['Vereinfachtes Verfahren', 'Verwendungszweck ändern oder Wohnungen schaffen, wenn etwa Stellplätze oder Brandschutz betroffen sein können. Umbauten mit möglicher Wirkung auf Brandschutz, Belichtung, Nachbarrechte oder Ortsbild. Einfriedung bis 3 m. Kleinbauten bis 10 m² sowie Carports oder ähnliche Anlagen bis 50 m², jeweils bis 3 m hoch. In Schutzzonen Abbruch; dort und in erhaltungswürdigen Altortgebieten auch einsehbare Fassaden, Fenster, Dächer, Solaranlagen und Wärmepumpen.', '§\u00a015'],
        ['Meldung nach Fertigstellung', 'Binnen vier Wochen: Wärmepumpe oder Klimaanlage über 70 kW, Klimaanlage über 12 kW auf Bauwerken, Ofen, Tausch eines Heizkessels bis 400 kW bei gleichem Brennstoff, Abbruch ohne Bewilligungspflicht, Fassadensanierung.', '§\u00a016'],
        ['Frei', 'Schwimmbecken bis 50 m³. Bei Wohngebäuden je Wohnung mit Garten eine Gartenhütte und ein Gewächshaus bis 10 m² und 3 m, nicht in Schutzzonen und nicht im vorderen Bauwich. Fenster- und Türentausch ohne erhebliche Außenwirkung, außer einsehbar in Schutzzonen und Altortgebieten. Innenumbauten ohne Folgen für Standsicherheit und Brandschutz.', '§\u00a017'],
      ],
      cite: [0],
    },
    {
      kind: 'steps',
      title: 'Wie läuft ein Bauverfahren in Niederösterreich ab?',
      intro: 'Baubehörde ist der Bürgermeister, in Städten mit eigenem Statut der Magistrat (§ 2). Eine Berufung ist ausgeschlossen, es bleibt die Beschwerde an das Landesverwaltungsgericht.',
      steps: [
        { title: 'Einreichen', text: 'Zustimmung des Grundeigentümers, Bauplan und Baubeschreibung dreifach, Energieausweis. Im vereinfachten Verfahren genügt eine maßstäbliche Darstellung in zweifacher Ausfertigung (§§ 18, 19). Siehe [Einreichplan](glossary/einreichplan).' },
        { title: 'Nachbarn beteiligen', text: 'Nachbarn sind Eigentümer angrenzender Grundstücke und solcher, die nur durch Flächen bis 14 m Gesamtbreite getrennt sind (§ 6). Sie haben zwei Wochen ab Verständigung für schriftliche Einwendungen (§ 21). Im vereinfachten Verfahren werden sie nur bei Änderungen nach § 15 Z 11 beteiligt.' },
        { title: 'Entscheidung', text: 'Braucht das Vorhaben keine Bewilligung nach einem anderen Gesetz, hat die Behörde binnen drei Monaten ab vollständigen Unterlagen zu entscheiden (§ 5 Abs. 2). Für Erneuerbare gelten eigene Fristen.' },
        { title: 'Baubeginn', text: 'Den Beginn vorher anzeigen. Die Anzeige verfällt, wenn nicht binnen vier Wochen begonnen wird (§ 26). Bei bewilligungspflichtigen Vorhaben nach § 14 braucht es in der Regel einen Bauführer (§ 25).' },
        { title: 'Fertigstellung', text: 'Binnen fünf Jahren ab Beginn, sonst erlischt das Recht. Begonnen werden muss binnen zwei Jahren ab Rechtskraft (§ 24). Die Fertigstellungsanzeige mit Bescheinigungen ist unvollständig nicht erstattet (§ 30).' },
      ],
      cite: [1],
    },
    {
      kind: 'rows',
      title: 'Wo weicht Niederösterreich von den OIB-Richtlinien ab?',
      intro: 'Die Anlagen der Verordnung sind die niederösterreichische Fassung der Richtlinien. Abweichen darf außerdem, wer die Grundanforderungen gleichwertig erfüllt (§ 2 NÖ BTV 2014).',
      rows: [
        { key: 'Raumhöhe', value: 'Seit 1. März 2026 gelten die Punkte 11.2.2 bis 11.3.2 der OIB-Richtlinie 3 nicht mehr, also auch die 2,50 m nicht. Es bleibt Punkt 11.2.1, ein ausreichendes Luftvolumen. Siehe [Raumhöhe](glossary/raumhoehe).' },
        { key: 'Häuser mit höchstens zwei Wohnungen', value: 'Bis drei oberirdische Geschoße: Auf Verlangen des Bauwerbers entfallen Belichtung und Sichtverbindung, Fußbodenniveau, Punkt 11.2.1 sowie baulicher Schallschutz und Raumakustik (§ 5).' },
        { key: 'Kindergärten und Schulen', value: 'Raumhöhe mindestens 3,00 m in Gruppen- und Unterrichtsräumen (in bestehenden Kindergärten unter Bedingungen bis 2,50 m), Türen 1,00 m, Stufen höchstens 16 cm bei mindestens 30 cm Auftritt, Absturzsicherungen mindestens 1,25 m (§ 6).' },
        { key: 'Stellplätze', value: 'Mindestens einer je Wohnung, im Büro einer je 40 m² Nutzfläche (§ 11 NÖ BTV 2014). Für Dachbodenausbauten, Umbauten und Nutzungsänderungen entfallen zusätzliche Stellplätze, wenn die ursprüngliche Bewilligung mindestens 20 Jahre alt ist (§ 63 Abs. 1b NÖ BO 2014).' },
      ],
      cite: [3, 2],
    },
    {
      kind: 'rows',
      title: 'Was sind Bauwich, Bauklasse und Bebauungsweise?',
      rows: [
        { key: 'Bauwich', value: 'Der vorgeschriebene Mindestabstand zu den Grundstücksgrenzen. Seitlich und hinten die halbe Gebäudehöhe, mindestens 3 m (§ 50). Bei mehr als 8 m Gebäudehöhe gilt die halbe Höhe nur für höchstens 15 m Front je Bauwich, sonst die volle Höhe. Siehe [Abstandsflächen](glossary/abstandsflaechen).' },
        { key: 'Bauwerke im Bauwich', value: 'Seitlich und hinten zulässig, wenn der Bebauungsplan sie nicht verbietet, zusammen höchstens 150 m² und die Front grundsätzlich höchstens 3 m hoch (§ 51 Abs. 2). Nachbarbelichtung darf nicht leiden.' },
        { key: 'Bauklasse', value: 'I bis 5 m, II über 5 bis 8 m, III bis 11 m, IV bis 14 m, V bis 17 m, VI bis 20 m, VII bis 23 m, VIII bis 25 m, IX darüber (§ 31 NÖ ROG 2014).' },
        { key: 'Ohne Bebauungsplan', value: 'Grundsätzlich offene Bebauungsweise und Bauklassen I und II, mit Ausnahmen für den Bestand (§ 54).' },
        { key: 'Ortsbild', value: 'Bewilligungspflichtige Vorhaben müssen dem Orts- und Landschaftsbild gerecht werden, soweit kein Bebauungsplan die Gestaltung regelt (§ 56).' },
      ],
      cite: [2, 4],
    },
    {
      kind: 'text',
      title: 'Wo finden Sie den Flächenwidmungsplan?',
      paragraphs: [
        'Der NÖ Atlas des Landes zeigt die Flächenwidmung der Gemeinden, der Link steht bei den Quellen. Verbindlich ist die Verordnung der Gemeinde. Den Bebauungsplan und die geltende Fassung bekommen Sie beim Gemeindeamt.',
      ],
      cite: [9],
    },
  ],
  product:
    '{name} beantwortet Fragen zum niederösterreichischen Baurecht und zu den OIB-Richtlinien mit Fundstellen, die sich im Original öffnen. Bundesland, Gebäudeklasse und Nutzungen kommen aus dem Projekt. Über das Ansuchen entscheidet weiterhin die Behörde.',
  faq: [
    {
      q: 'Welche OIB-Richtlinien gelten in Niederösterreich?',
      a: 'Die OIB-Richtlinien 1 bis 5 in der Ausgabe Mai 2023 seit 20. März 2025 und die OIB-Richtlinie 6 in der Ausgabe September 2025 seit 18. Dezember 2026, jeweils in der Fassung der NÖ Bautechnikverordnung 2014.',
    },
    {
      q: 'Gibt es in Niederösterreich noch die Bauanzeige?',
      a: 'Nein. Seit 1. März 2026 sind frühere Anzeigefälle entweder im vereinfachten Verfahren zu bewilligen (§ 15) oder nach Fertigstellung zu melden (§ 16). Vorher rechtmäßig angezeigte Vorhaben gelten als bewilligt.',
    },
    {
      q: 'Wie lange gilt eine Baubewilligung in Niederösterreich?',
      a: 'Der Bau muss binnen zwei Jahren ab Rechtskraft beginnen und binnen fünf Jahren ab Beginn fertig sein (§ 24 NÖ BO 2014). Fristen können auf Antrag verlängert werden.',
    },
    {
      q: 'Wie groß muss der Bauwich in Niederösterreich sein?',
      a: 'Seitlich und hinten grundsätzlich die halbe Gebäudehöhe, mindestens 3 m, außer der Bebauungsplan legt etwas anderes fest (§ 50 Abs. 1 NÖ BO 2014).',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Lower Austria Building Code: building law',
  description:
    'Lower Austria building law in 2026: permits, the simplified procedure, notices, deadlines, setbacks, building classes and departures from OIB guidelines.',
  name: 'Lower Austria',
  heading: 'Lower Austria Building Code.',
  answer:
    'Building law in Lower Austria sits mainly in the Lower Austrian Building Code 2014 (NÖ Bauordnung 2014), last amended by gazette LGBl. No. 9/2026. The Building Technology Ordinance 2014 (NÖ Bautechnikverordnung 2014) makes OIB Guidelines 1 to 5, May 2023 edition, binding since 20 March 2025 and OIB Guideline 6, September 2025 edition, since 18 December 2026.',
  drawing: 'Map of Austria with Lower Austria highlighted.',
  blocks: [
    {
      kind: 'rows',
      title: 'Which laws make up building law in Lower Austria?',
      rows: [
        { key: 'NÖ Bauordnung 2014', value: 'Building procedure, siting and design of structures, parking and basic technical requirements.' },
        { key: 'NÖ Bautechnikverordnung 2014', value: 'Makes the [OIB guidelines](glossary/oib-richtlinien) binding in a Lower Austrian version and sets parking numbers.' },
        { key: 'Spatial Planning Act 2014 (NÖ Raumordnungsgesetz)', value: 'Zoning, [development plan](glossary/bebauungsplan), building patterns and [building classes](glossary/bauklasse).' },
        { key: 'Municipal ordinances', value: 'Zoning plan, development plan and possibly a different parking ordinance (§ 63(2) Building Code).' },
      ],
      cite: [2, 3, 4],
    },
    {
      kind: 'rows',
      title: 'What has changed recently in Lower Austria?',
      intro: 'Pending procedures usually finish under the old law. The transitional rules are in § 70 of the Building Code and § 45 of the ordinance.',
      rows: [
        { key: 'LGBl. No. 73/2026, since 18 December 2026', value: 'New OIB Guideline 6, September 2025 edition. The new bicycle parking rule also applies to procedures pending since 29 May 2026.' },
        { key: 'LGBl. No. 9/2026, mainly since 1 March 2026', value: 'The building notification is gone, replaced by a simplified procedure and a report. The minimum room heights of OIB Guideline 3 are repealed. Fewer parking spaces for loft conversions. Projects lawfully notified before 1 March 2026 count as permitted.' },
        { key: 'LGBl. No. 1/2026, in stages in 2026', value: 'Transposition of the EU Buildings Directive: fibre since 12 February, charging points and bicycle spaces since 29 May 2026.' },
        { key: 'LGBl. No. 104/2025, since 1 January 2026', value: 'Changes to competence and procedure. Pending procedures run under the old law.' },
      ],
      cite: [5, 6, 7, 8],
    },
    {
      kind: 'table',
      title: 'What needs a permit, what only a report?',
      intro: 'Since 1 March 2026 the Building Code knows the full permit, the simplified procedure, projects to be reported and free projects. The examples are a selection.',
      head: ['Route', 'Typical cases', 'Section'],
      rows: [
        ['Building permit', 'New buildings and extensions. Structures. Alterations that could affect load-bearing parts. Boilers over 400 kW. Changes to ground levels on building land. Demolition of attached structures where neighbours\' rights could be affected.', '§\u00a014'],
        ['Simplified procedure', 'Change of use or more flats where, for example, parking or fire safety may be affected. Alterations that may touch fire safety, daylight, neighbours\' rights or townscape. Fence up to 3 m. Small structures up to 10 m² and carports or similar structures up to 50 m², each up to 3 m high. Demolition in protection zones; there and in old town areas worth preserving also visible facades, windows, roofs, solar systems and heat pumps.', '§\u00a015'],
        ['Report after completion', 'Within four weeks: heat pump or air conditioning over 70 kW, air conditioning over 12 kW on structures, stove, replacing a boiler up to 400 kW with the same fuel, demolition that needs no permit, facade refurbishment.', '§\u00a016'],
        ['Free', 'Swimming pool up to 50 m³. In residential buildings, one garden shed and one greenhouse up to 10 m² and 3 m for each flat with a garden, not in protection zones or the front setback. Window and door replacement without notable outside effect, except where visible in protection zones and old town areas. Interior works that leave structure and fire safety alone.', '§\u00a017'],
      ],
      cite: [0],
    },
    {
      kind: 'steps',
      title: 'How does a building procedure in Lower Austria run?',
      intro: 'The building authority is the mayor, in cities with their own statute the city administration (§ 2). There is no internal appeal, only the complaint to the Administrative Court of Lower Austria.',
      steps: [
        { title: 'Apply', text: 'Consent of the owner, plan and building description in triplicate, energy performance certificate. In the simplified procedure a scale drawing in duplicate is enough (§§ 18, 19). See [submission drawings](glossary/einreichplan).' },
        { title: 'Involve neighbours', text: 'Neighbours own adjoining plots or plots separated only by areas up to 14 m wide in total (§ 6). They have two weeks from notification to object in writing (§ 21). In the simplified procedure they take part only for alterations under § 15 no. 11.' },
        { title: 'Decision', text: 'If the project needs no permit under another act, the authority has to decide within three months of complete documents (§ 5(2)). Renewable energy systems have their own deadlines.' },
        { title: 'Start', text: 'Report the start beforehand. The report lapses if work does not begin within four weeks (§ 26). Projects under § 14 usually need a site manager (§ 25).' },
        { title: 'Completion', text: 'Within five years of the start, otherwise the right lapses. Work must start within two years of the permit becoming final (§ 24). An incomplete completion report does not count as filed (§ 30).' },
      ],
      cite: [1],
    },
    {
      kind: 'rows',
      title: 'Where does Lower Austria depart from the OIB guidelines?',
      intro: 'The annexes to the ordinance are the Lower Austrian version of the guidelines. You may also depart if you meet the basic requirements equally well (§ 2 of the ordinance).',
      rows: [
        { key: 'Room height', value: 'Since 1 March 2026 points 11.2.2 to 11.3.2 of OIB Guideline 3 no longer apply, so neither does the 2.50 m figure. Point 11.2.1, sufficient air volume, remains. See [room height](glossary/raumhoehe).' },
        { key: 'Houses with two flats at most', value: 'Up to three storeys above ground: at the client\'s request, daylight and view, floor level, point 11.2.1 and structural sound insulation and room acoustics drop out (§ 5).' },
        { key: 'Nurseries and schools', value: 'Room height at least 3.00 m in group and teaching rooms (down to 2.50 m in existing nurseries under conditions), doors 1.00 m, risers at most 16 cm with goings of at least 30 cm, guarding at least 1.25 m (§ 6).' },
        { key: 'Parking', value: 'At least one space per flat, in offices one per 40 m² of usable floor area (§ 11 of the ordinance). Loft conversions, alterations and changes of use need no extra spaces if the original permit is at least 20 years old (§ 63(1b) Building Code).' },
      ],
      cite: [3, 2],
    },
    {
      kind: 'rows',
      title: 'What are Bauwich, building class and building pattern?',
      rows: [
        { key: 'Setback (Bauwich)', value: 'The required minimum distance to the plot boundaries. To the sides and rear half the building height, at least 3 m (§ 50). Above 8 m building height, half applies to at most 15 m of facade per setback, the full height beyond that. See [setback areas](glossary/abstandsflaechen).' },
        { key: 'Structures in the setback', value: 'Allowed to the sides and rear unless the development plan forbids them, 150 m² in total and a facade as a rule no higher than 3 m (§ 51(2)). Neighbours\' daylight must not suffer.' },
        { key: 'Building class', value: 'I up to 5 m, II over 5 to 8 m, III to 11 m, IV to 14 m, V to 17 m, VI to 20 m, VII to 23 m, VIII to 25 m, IX above (§ 31 Spatial Planning Act).' },
        { key: 'Without a development plan', value: 'As a rule detached building and building classes I and II, with exceptions for existing buildings (§ 54).' },
        { key: 'Townscape (Ortsbild)', value: 'Projects needing a permit must suit the townscape and landscape unless a development plan regulates design (§ 56).' },
      ],
      cite: [2, 4],
    },
    {
      kind: 'text',
      title: 'Where do you find the zoning plan?',
      paragraphs: [
        'The state\'s NÖ Atlas shows the zoning of the municipalities, and the link is with the sources below. What binds is the municipal ordinance. The development plan and the version in force are available from the municipal office.',
      ],
      cite: [9],
    },
  ],
  product:
    '{name} answers questions on Lower Austrian building law and the OIB guidelines with citations that open in the original. State, building class and uses come from the project. The authority still decides on the application.',
  faq: [
    {
      q: 'Which OIB guidelines apply in Lower Austria?',
      a: 'OIB Guidelines 1 to 5 in the May 2023 edition since 20 March 2025 and OIB Guideline 6 in the September 2025 edition since 18 December 2026, each in the version of the NÖ Bautechnikverordnung 2014.',
    },
    {
      q: 'Does Lower Austria still have the building notification?',
      a: 'No. Since 1 March 2026 former notification cases either need a permit in the simplified procedure (§ 15) or are reported after completion (§ 16). Projects lawfully notified before count as permitted.',
    },
    {
      q: 'How long is a building permit valid in Lower Austria?',
      a: 'Work must start within two years of the permit becoming final and be finished within five years of the start (§ 24 Building Code). The periods can be extended on request.',
    },
    {
      q: 'How large does the setback have to be in Lower Austria?',
      a: 'To the sides and rear as a rule half the building height, at least 3 m, unless the development plan sets something else (§ 50(1) Building Code).',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['state/wien', 'state/burgenland', 'state/oberoesterreich', 'glossary/bauklasse', 'glossary/abstandsflaechen', 'glossary/bebauungsplan', 'glossary/raumhoehe'],
  sources,
  de,
  en,
} satisfies KnowledgeEntry;
