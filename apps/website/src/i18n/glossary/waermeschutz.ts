import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Wärmeschutz: U-Werte nach OIB-Richtlinie 6',
  description:
    'Wärmeschutz in Österreich: höchste U-Werte nach OIB-Richtlinie 6, Energieausweis, größere Renovierung, Ausgabe 2025 und welches Land sie verlangt.',
  name: 'Wärmeschutz',
  heading: 'Wärmeschutz und Energieeinsparung.',
  answer:
    'Wärmeschutz begrenzt, wie viel Wärme durch die Gebäudehülle verloren geht. Beim Neubau darf eine Außenwand einen U-Wert von höchstens 0,35 W/m²K haben (in Vorarlberg 0,30), ein Fenster im Wohnbau 1,40 und eine Decke gegen Außenluft 0,20. Die Anforderungen stehen in der OIB-Richtlinie 6, deren Ausgabe jedes Land selbst für verbindlich erklärt.',
  drawing:
    'Schnitt durch ein Wohnhaus: rot die geschlossene Linie der thermischen Gebäudehülle um die beheizten Geschoße, Keller und Dachraum liegen außerhalb.',
  blocks: [
    {
      kind: 'table',
      title: 'Die höchsten U-Werte für den Neubau.',
      intro:
        'Diese Werte gelten für konditionierte Räume der Gebäudekategorien 1 bis 12. Sie stehen gleich in den Ausgaben April 2019 und Mai 2023 (Punkt 4.4.1) und September 2025 (Punkt 4.5.1). Salzburg wendet noch die Ausgabe 2015 an: dort gilt für Trennwände 0,90, und kleine Außenwandflächen bis 2 % aller Außenwände dürfen 0,70 haben. Vorarlberg hat eine eigene Tabelle (§ 41a Bautechnikverordnung): 0,30 für Außenwände, 0,90 für Trennwände und 1,40 für Fenster auch in Nicht-Wohngebäuden.',
      head: ['Bauteil', 'U-Wert höchstens (W/m²K)'],
      rows: [
        ['Wände gegen Außenluft', '0,35'],
        ['Wände gegen unbeheizte oder nicht ausgebaute Dachräume', '0,35'],
        ['Wände gegen unbeheizte, frostfrei zu haltende Gebäudeteile und gegen Garagen', '0,60'],
        ['Erdberührte Wände', '0,40'],
        ['Trennwände zwischen Wohn- oder Betriebseinheiten oder konditionierten Treppenhäusern', '1,30'],
        ['Wände gegen andere Bauwerke an Nachbargrundstücks- oder Bauplatzgrenzen', '0,50'],
        ['Fenster, Fenstertüren und verglaste Türen in Wohngebäuden', '1,40'],
        ['Fenster, Fenstertüren und verglaste Türen in Nicht-Wohngebäuden', '1,70'],
        ['Sonstige transparente Bauteile senkrecht gegen Außenluft', '1,70'],
        ['Sonstige transparente Bauteile waagrecht oder schräg gegen Außenluft', '2,00'],
        ['Sonstige transparente Bauteile senkrecht gegen unbeheizte Gebäudeteile', '2,50'],
        ['Dachflächenfenster', '1,70'],
        ['Türen ohne Verglasung gegen Außenluft', '1,70'],
        ['Türen ohne Verglasung gegen unbeheizte Gebäudeteile', '2,50'],
        ['Tore (Roll-, Sektionaltore und Ähnliches) gegen Außenluft', '2,50'],
        ['Decken und Dachschrägen gegen Außenluft und gegen durchlüftete oder ungedämmte Dachräume', '0,20'],
        ['Decken gegen unbeheizte Gebäudeteile', '0,40'],
        ['Decken gegen getrennte Wohn- und Betriebseinheiten', '0,90'],
        ['Decken über Außenluft, etwa über Durchfahrten', '0,20'],
        ['Decken gegen Garagen', '0,30'],
        ['Erdberührte Böden', '0,40'],
      ],
      note: 'Dachschrägen steiler als 60 Grad gelten als Wände. Für 2 % der jeweiligen Fläche von Wänden, Decken und Böden darf der Wert bis doppelt so hoch sein, wenn keine schädliche Kondensation entsteht. Prüfmaße: Fenster 1,23 × 1,48 m, Fenstertür 1,48 × 2,18 m, Tür 1,23 × 2,18 m, Tor 2,00 × 2,18 m.',
      cite: [0, 1, 2, 3],
    },
    {
      kind: 'table',
      title: 'Welches Bundesland welche Ausgabe verlangt.',
      intro:
        'Stand 25. Dezember 2026. Übergangsbestimmungen können für früher eingereichte Vorhaben die alte Ausgabe weitergelten lassen.',
      head: ['Land', 'OIB-Richtlinie 6', 'Wichtigste Abweichung'],
      rows: [
        ['[Wien](state/wien)', 'September 2025', 'Die Punkte 4.10 A und B (Solargebot) sind nicht übernommen.'],
        ['[Niederösterreich](state/niederoesterreich)', 'September 2025', 'Eigene Fassung als Anlage 6 der NÖ Bautechnikverordnung.'],
        ['[Tirol](state/tirol)', 'September 2025', 'Für Wohngebäude gibt es zusätzlich einen Weg über U-Werte mit erneuerbarer Energie. Neue Räume unter 50 m² und bewilligungspflichtige Umbauten an der Gebäudehülle müssen die U-Werte um 24 % unterschreiten.'],
        ['[Burgenland](state/burgenland)', 'September 2025', '§ 36 Bauverordnung 2008 ändert an der Richtlinie nichts; die Behörde kann Abweichungen bei gleichem Schutzniveau zulassen.'],
        ['[Kärnten](state/kaernten)', 'Mai 2023', 'Die Kärntner Bautechnikverordnung ändert an der Richtlinie 6 nichts.'],
        ['[Oberösterreich](state/oberoesterreich)', 'April 2019', 'Für Umbauten gelten die Anforderungen an größere Renovierungen; die Punkte 4.11 und 4.13 gelten nicht.'],
        ['[Steiermark](state/steiermark)', 'April 2019', 'Die Punkte 4.4, 4.6 und 4.8 gelten auch für Zubauten.'],
        ['[Vorarlberg](state/vorarlberg)', 'April 2019', 'Eigene U-Wert-Tabelle in § 41a Bautechnikverordnung, für Außenwände 0,30.'],
        [
          '[Salzburg](state/salzburg)',
          'März 2015',
          'Statt der Punkte 4.2.1, 4.2.2 und 4.3 gelten LEK-T-Wert und Primärenergieindikator. Die U-Werte gelten auch für größere Renovierungen und Einzelmaßnahmen.',
        ],
      ],
      cite: [4, 5, 6, 7, 8, 9, 10, 11, 12],
    },
    {
      kind: 'rows',
      title: 'Wenn nur ein Bauteil erneuert wird.',
      intro:
        'Bei Einzelmaßnahmen außerhalb einer größeren Renovierung gibt es zwei Wege: ein Sanierungskonzept, dem die Maßnahme nicht widersprechen darf, oder U-Werte unter jenen für den Neubau. In Salzburg und Vorarlberg gilt das nicht: Dort gelten die U-Werte selbst, ohne Abschlag.',
      rows: [
        { key: 'April 2019', value: 'Ohne Konzept mindestens 18 % und seit 1.1.2021 mindestens 24 % unter den Neubauwerten.' },
        { key: 'Mai 2023', value: 'Ohne Konzept mindestens 24 % darunter.' },
        { key: 'September 2025', value: 'Ohne Sanierungskonzept oder Renovierungspass mindestens 24 % darunter (Punkt 4.5.4).' },
        {
          key: 'Rechenbeispiel',
          value: '24 % unter 0,35 sind 0,266 für die Außenwand, unter 0,20 sind es 0,152 für die oberste Decke und unter 1,40 sind es 1,064 für das Fenster.',
        },
      ],
      cite: [1, 2, 3],
    },
    {
      kind: 'passage',
      title: 'Was eine größere Renovierung ist.',
      intro: 'Die Definition steht gleichlautend in den OIB-Begriffsbestimmungen 2019, 2023 und 2025. Salzburg verwendet stattdessen jene seines Baupolizeigesetzes.',
      quote:
        'Renovierung, bei der mehr als 25 % der Oberfläche der Gebäudehülle einer Renovierung unterzogen werden, es sei denn, die Gesamtkosten der Renovierung der Gebäudehülle und der gebäudetechnischen Systeme betragen weniger als 25 % des Gebäudewertes, wobei der Wert des Grundstücks, auf dem das Gebäude errichtet wurde, nicht mitgerechnet wird.',
      quoteLang: 'de',
      cite: [13],
    },
    {
      kind: 'table',
      title: 'Energieausweis nach den Ausgaben 2019 und 2023.',
      intro:
        'Der Ausweis wird von qualifizierten und befugten Personen ausgestellt. Die Klassen beziehen sich auf das Standortklima. In Anzeigen sind Heizwärmebedarf und Gesamtenergieeffizienz-Faktor anzugeben.',
      head: ['Klasse', 'Heizwärmebedarf HWB (kWh/m²a)', 'Primärenergiebedarf PEB (kWh/m²a)', 'CO2-Äquivalent (kg/m²a)', 'Faktor fGEE'],
      rows: [
        ['A++', '10', '60', '8', '0,55'],
        ['A+', '15', '70', '10', '0,70'],
        ['A', '25', '80', '15', '0,85'],
        ['B', '50', '160', '30', '1,00'],
        ['C', '100', '220', '40', '1,75'],
        ['D', '150', '280', '50', '2,50'],
        ['E', '200', '340', '60', '3,25'],
        ['F', '250', '400', '70', '4,00'],
        ['G', 'über 250', 'über 400', 'über 70', 'über 4,00'],
      ],
      note: 'Die Werte sind die Obergrenzen der Klasse. HWB ist der Referenz-Heizwärmebedarf, also ohne Verluste der Haustechnik und ohne Ertrag aus Wärmerückgewinnung.',
      cite: [1, 2],
    },
    {
      kind: 'table',
      title: 'Energieausweis nach der Ausgabe September 2025.',
      intro:
        'Die Klassen richten sich nach Referenz-Heizwärmebedarf und Endenergiebedarf am Standort und nach dem Energieträger. Die Spalte "dekarbonisiert" gilt für biogene Träger, erneuerbare Fernwärme, Fernwärme aus Kraft-Wärme-Kopplung und Strom. Fossile Träger erreichen die Klasse A nicht. Werte in kWh/m²a, jeweils HWB und Endenergie.',
      head: ['Klasse', 'Dekarbonisiert', 'Fossil'],
      rows: [
        ['A', 'bis 40 und bis 90', 'nicht vorgesehen'],
        ['B', 'bis 60 und bis 110', 'bis 60 und bis 110'],
        ['C', 'bis 75 und bis 125', 'bis 75 und bis 125'],
        ['D', 'bis 85 und bis 140', 'bis 85 und bis 140'],
        ['E', 'bis 100 und bis 155', 'bis 100 und bis 155'],
        ['F', 'bis 120 und bis 175', 'bis 120 und bis 175'],
        ['G', 'über 120 und über 175', 'über 120 und über 175'],
      ],
      note: 'Der Ausweis wird nach einer Inaugenscheinnahme am Standort ausgestellt, die auch virtuell erfolgen kann. Er zeigt neben diesen Größen den Primärenergiebedarf, das CO2-Äquivalent und den Anteil am Standort erzeugter erneuerbarer Energie.',
      cite: [3],
    },
    {
      kind: 'rows',
      title: 'Was die Ausgabe September 2025 ändert.',
      intro: 'Sie setzt die Richtlinie (EU) 2024/1275 um. Die U-Werte für den Neubau bleiben gleich.',
      rows: [
        {
          key: 'Nullemissionsgebäude (4.3)',
          value: 'Ab 1.1.2028 für neue Gebäude im Eigentum öffentlicher Einrichtungen, ab 1.1.2030 für Neubauten und größere Renovierungen.',
        },
        {
          key: 'Heizwärmebedarf neu gebauter Wohnhäuser',
          value:
            'Nachweisweg 1: höchstens 9 × (1 + 3,0/ℓc) kWh/m²a, bei größerer Renovierung 14 × (1 + 2,8/ℓc). Ab 2030 sind es 8 × (1 + 3,0/ℓc) und 14 × (1 + 2,8/ℓc). ℓc ist das Verhältnis von konditioniertem Volumen zu umschließender Oberfläche.',
        },
        { key: 'Solarenergie (4.10)', value: 'Ein eigener Punkt verlangt unter Voraussetzungen die Erzeugung von Solarenergie.' },
        { key: 'Luftdichtheit (4.8)', value: 'n50 höchstens 3,00 pro Stunde, mit mechanischer Lüftung 1,50.' },
        { key: 'Energieausweis (6)', value: 'Neue Klassen A bis G, Renovierungspass möglich.' },
      ],
      cite: [3],
    },
  ],
  product:
    '{name} nimmt Bundesland, Gebäudeklasse und Nutzungen aus dem Projekt und beantwortet Fragen zum Wärmeschutz mit Fundstellen, die im Original aufgehen. Den Energieausweis stellt eine befugte Person aus.',
  faq: [
    {
      q: 'Welchen U-Wert braucht eine Außenwand?',
      a: 'Beim Neubau höchstens 0,35 W/m²K nach den OIB-Richtlinien 6 der Ausgaben 2019, 2023 und 2025. In Vorarlberg gilt nach § 41a der Bautechnikverordnung 0,30. Dort sind für kleinflächige Bauteile 0,40 erlaubt, wenn sie zusammen nicht mehr als 50 m² und 10 % der konditionierten Hüllfläche ausmachen.',
    },
    {
      q: 'Welchen U-Wert braucht ein neues Fenster?',
      a: 'In Wohngebäuden höchstens 1,40 W/m²K, in Nicht-Wohngebäuden 1,70; Vorarlberg verlangt für beide 1,40. Wird nur das Fenster getauscht und gibt es kein Sanierungskonzept, muss der Wert mindestens 24 % darunter liegen. In Salzburg und Vorarlberg gilt dieser Abschlag nicht.',
    },
    {
      q: 'Wann ist eine Renovierung eine größere Renovierung?',
      a: 'Wenn mehr als 25 % der Oberfläche der Gebäudehülle renoviert werden, außer die Gesamtkosten von Hülle und Haustechnik liegen unter 25 % des Gebäudewertes ohne Grundstück.',
    },
    {
      q: 'Welche OIB-Richtlinie 6 gilt in meinem Bundesland?',
      a: 'Wien, Niederösterreich, Tirol und das Burgenland verlangen die Ausgabe September 2025, Kärnten die Ausgabe 2023, Oberösterreich, die Steiermark und Vorarlberg die Ausgabe 2019 und Salzburg die Ausgabe 2015.',
    },
    {
      q: 'Was zeigt der Energieausweis?',
      a: 'Heizwärmebedarf, Primärenergiebedarf, CO2-Äquivalent und je nach Ausgabe den Gesamtenergieeffizienz-Faktor oder den Endenergiebedarf. Die erste Seite ordnet das Gebäude in eine Klasse ein.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Thermal insulation and U-values in Austria',
  description:
    'Thermal insulation (Wärmeschutz) in Austria: maximum U-values under OIB Guideline 6, the energy certificate, major renovation and the 2025 edition.',
  name: 'Thermal insulation',
  heading: 'Thermal insulation and energy saving.',
  answer:
    'Thermal insulation (Wärmeschutz) limits the heat lost through the building envelope. In new construction an external wall may have a U-value of at most 0.35 W/m²K (0.30 in Vorarlberg), a window in a residential building 1.40 and a roof or ceiling to outside air 0.20. The requirements are in Austrian OIB Guideline 6, and each state decides which edition binds.',
  drawing: 'Section through a residential building, in red the closed line of the thermal envelope around the heated storeys, with cellar and roof space outside.',
  blocks: [
    {
      kind: 'table',
      title: 'The maximum U-values for new construction.',
      intro:
        'These values apply to conditioned rooms in building categories 1 to 12. They are the same in the April 2019 and May 2023 editions (clause 4.4.1) and September 2025 (clause 4.5.1). Salzburg still applies the 2015 edition: partition walls have 0.90 there, and small external wall areas of up to 2 % of all external walls may have 0.70. Vorarlberg has its own table (section 41a of its building technology ordinance): 0.30 for external walls, 0.90 for partition walls and 1.40 for windows in non-residential buildings too.',
      head: ['Component', 'Maximum U-value (W/m²K)'],
      rows: [
        ['Walls to outside air', '0.35'],
        ['Walls to unheated or unfinished roof spaces', '0.35'],
        ['Walls to unheated frost-free parts of the building and to garages', '0.60'],
        ['Walls in contact with the ground', '0.40'],
        ['Partition walls between residential or business units or conditioned stairwells', '1.30'],
        ['Walls against other structures at the neighbouring plot boundary', '0.50'],
        ['Windows, French windows and glazed doors in residential buildings', '1.40'],
        ['Windows, French windows and glazed doors in non-residential buildings', '1.70'],
        ['Other transparent vertical components to outside air', '1.70'],
        ['Other transparent horizontal or sloping components to outside air', '2.00'],
        ['Other transparent vertical components to unheated parts', '2.50'],
        ['Roof windows', '1.70'],
        ['Unglazed doors to outside air', '1.70'],
        ['Unglazed doors to unheated parts', '2.50'],
        ['Gates (roller, sectional and similar) to outside air', '2.50'],
        ['Ceilings and roof slopes to outside air and to ventilated or uninsulated roof spaces', '0.20'],
        ['Ceilings to unheated parts of the building', '0.40'],
        ['Ceilings to separate residential or business units', '0.90'],
        ['Floors over outside air, for example over passageways', '0.20'],
        ['Ceilings to garages', '0.30'],
        ['Floors in contact with the ground', '0.40'],
      ],
      note: 'Roof slopes steeper than 60 degrees count as walls. For 2 % of the area of walls, ceilings and floors the value may be up to twice as high if no damaging condensation results. Test sizes: window 1.23 × 1.48 m, French window 1.48 × 2.18 m, door 1.23 × 2.18 m, gate 2.00 × 2.18 m.',
      cite: [0, 1, 2, 3],
    },
    {
      kind: 'table',
      title: 'Which state requires which edition.',
      intro: 'As of 25 December 2026. Transitional provisions can keep the old edition in force for projects filed earlier.',
      head: ['State', 'OIB Guideline 6', 'Main departure'],
      rows: [
        ['[Vienna](state/wien)', 'September 2025', 'Clauses 4.10 A and B (solar requirement) are not adopted.'],
        ['[Lower Austria](state/niederoesterreich)', 'September 2025', 'Own version as annex 6 to the Lower Austrian building technology ordinance.'],
        ['[Tyrol](state/tirol)', 'September 2025', 'Residential buildings have an additional route via U-values with renewable energy. New rooms under 50 m² and conversions of the envelope that need a permit must be 24 % below the U-values.'],
        ['[Burgenland](state/burgenland)', 'September 2025', 'Section 36 of the Building Ordinance 2008 changes nothing in the guideline; the authority may allow departures with the same level of protection.'],
        ['[Carinthia](state/kaernten)', 'May 2023', 'The Carinthian ordinance changes nothing in Guideline 6.'],
        ['[Upper Austria](state/oberoesterreich)', 'April 2019', 'Conversions must meet the requirements for major renovation; clauses 4.11 and 4.13 do not apply.'],
        ['[Styria](state/steiermark)', 'April 2019', 'Clauses 4.4, 4.6 and 4.8 also apply to extensions.'],
        ['[Vorarlberg](state/vorarlberg)', 'April 2019', 'Own U-value table in section 41a of the ordinance, 0.30 for external walls.'],
        [
          '[Salzburg](state/salzburg)',
          'March 2015',
          'Instead of clauses 4.2.1, 4.2.2 and 4.3 the LEK-T value and a primary energy indicator apply. The U-values also apply to major renovations and single measures.',
        ],
      ],
      cite: [4, 5, 6, 7, 8, 9, 10, 11, 12],
    },
    {
      kind: 'rows',
      title: 'When only one component is replaced.',
      intro:
        'For single measures outside a major renovation there are two routes: a renovation concept the measure must not contradict, or U-values below those for new construction. This does not apply in Salzburg and Vorarlberg, where the U-values themselves apply without a reduction.',
      rows: [
        { key: 'April 2019', value: 'Without a concept at least 18 % and since 1 January 2021 at least 24 % below the new-build values.' },
        { key: 'May 2023', value: 'Without a concept at least 24 % below.' },
        { key: 'September 2025', value: 'Without a renovation concept or renovation passport at least 24 % below (clause 4.5.4).' },
        {
          key: 'Worked example',
          value: '24 % below 0.35 is 0.266 for the external wall, below 0.20 it is 0.152 for the top ceiling and below 1.40 it is 1.064 for the window.',
        },
      ],
      cite: [1, 2, 3],
    },
    {
      kind: 'passage',
      title: 'What counts as a major renovation.',
      intro: 'Our translation. The German definition is identical in the OIB definitions of 2019, 2023 and 2025. Salzburg uses the one in its building police act instead.',
      quote:
        'Renovation in which more than 25 % of the surface of the building envelope is renovated, unless the total cost of renovating the envelope and the technical building systems is less than 25 % of the value of the building, not counting the value of the land on which it stands.',
      quoteLang: 'en',
      cite: [13],
    },
    {
      kind: 'table',
      title: 'Energy certificate under the 2019 and 2023 editions.',
      intro:
        'The certificate (Energieausweis) is issued by qualified and authorised persons. Classes refer to the local climate. Advertisements must state the heating demand and the overall energy efficiency factor.',
      head: ['Class', 'Heating demand HWB (kWh/m²a)', 'Primary energy PEB (kWh/m²a)', 'CO2 equivalent (kg/m²a)', 'Factor fGEE'],
      rows: [
        ['A++', '10', '60', '8', '0.55'],
        ['A+', '15', '70', '10', '0.70'],
        ['A', '25', '80', '15', '0.85'],
        ['B', '50', '160', '30', '1.00'],
        ['C', '100', '220', '40', '1.75'],
        ['D', '150', '280', '50', '2.50'],
        ['E', '200', '340', '60', '3.25'],
        ['F', '250', '400', '70', '4.00'],
        ['G', 'over 250', 'over 400', 'over 70', 'over 4.00'],
      ],
      note: 'The values are the upper limits of the class. HWB is the reference heating demand, without losses of the technical systems and without gains from heat recovery.',
      cite: [1, 2],
    },
    {
      kind: 'table',
      title: 'Energy certificate under the September 2025 edition.',
      intro:
        'Classes depend on reference heating demand and final energy demand at the site and on the energy source. The decarbonised column covers biogenic fuels, renewable district heat, district heat from cogeneration and electricity. Fossil sources cannot reach class A. Values in kWh/m²a, heating demand and final energy.',
      head: ['Class', 'Decarbonised', 'Fossil'],
      rows: [
        ['A', 'up to 40 and 90', 'not provided'],
        ['B', 'up to 60 and 110', 'up to 60 and 110'],
        ['C', 'up to 75 and 125', 'up to 75 and 125'],
        ['D', 'up to 85 and 140', 'up to 85 and 140'],
        ['E', 'up to 100 and 155', 'up to 100 and 155'],
        ['F', 'up to 120 and 175', 'up to 120 and 175'],
        ['G', 'over 120 and 175', 'over 120 and 175'],
      ],
      note: 'The certificate is issued after an inspection on site, which may be virtual. It also shows primary energy demand, CO2 equivalent and the share of renewable energy generated on site.',
      cite: [3],
    },
    {
      kind: 'rows',
      title: 'What the September 2025 edition changes.',
      intro: 'It implements Directive (EU) 2024/1275. The U-values for new construction stay the same.',
      rows: [
        {
          key: 'Zero-emission buildings (4.3)',
          value: 'From 1 January 2028 for new buildings owned by public bodies, from 1 January 2030 for new buildings and major renovations.',
        },
        {
          key: 'Heating demand of new residential buildings',
          value:
            'Route 1: at most 9 × (1 + 3.0/ℓc) kWh/m²a, for major renovation 14 × (1 + 2.8/ℓc). From 2030 it is 8 × (1 + 3.0/ℓc) and 14 × (1 + 2.8/ℓc). ℓc is the ratio of conditioned volume to enclosing surface.',
        },
        { key: 'Solar energy (4.10)', value: 'A separate clause requires solar energy generation under conditions.' },
        { key: 'Airtightness (4.8)', value: 'n50 at most 3.00 per hour, 1.50 with mechanical ventilation.' },
        { key: 'Energy certificate (6)', value: 'New classes A to G, a renovation passport is possible.' },
      ],
      cite: [3],
    },
  ],
  product:
    '{name} takes the state, building class and uses from the project and answers questions on thermal insulation with citations that open in the original. The energy certificate is issued by an authorised person.',
  faq: [
    {
      q: 'What U-value does an external wall need?',
      a: 'In new construction at most 0.35 W/m²K under the 2019, 2023 and 2025 editions of OIB Guideline 6. In Vorarlberg section 41a of the building technology ordinance requires 0.30. There, small components may have 0.40 if together they make up no more than 50 m² and 10 % of the conditioned envelope.',
    },
    {
      q: 'What U-value does a new window need?',
      a: 'At most 1.40 W/m²K in residential buildings and 1.70 in non-residential buildings; Vorarlberg requires 1.40 for both. If only the window is replaced and there is no renovation concept, the value must be at least 24 % lower. This reduction does not apply in Salzburg and Vorarlberg.',
    },
    {
      q: 'When is a renovation a major renovation?',
      a: 'When more than 25 % of the surface of the building envelope is renovated, unless the total cost for envelope and technical systems is below 25 % of the building value without the land.',
    },
    {
      q: 'Which OIB Guideline 6 applies in my state?',
      a: 'Vienna, Lower Austria, Tyrol and Burgenland require the September 2025 edition, Carinthia the 2023 edition, Upper Austria, Styria and Vorarlberg the 2019 edition and Salzburg the 2015 edition.',
    },
    {
      q: 'What does the energy certificate show?',
      a: 'Heating demand, primary energy demand, CO2 equivalent and, depending on the edition, the overall energy efficiency factor or the final energy demand. The first page places the building in a class.',
    },
  ],
};

const ris = (abfrage: string, number: string) =>
  `https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=${abfrage}&Gesetzesnummer=${number}`;
const oib = 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/';
const fassung = 'Fassung vom 25.12.2026';

export default {
  checked: '2026-12-25',
  related: ['glossary/brutto-grundflaeche', 'glossary/oib-richtlinien', 'state/wien', 'state/salzburg', 'state/tirol', 'state/vorarlberg'],
  sources: [
    { title: 'OIB-Richtlinie 6', passage: 'Punkt 4.4', edition: 'Ausgabe März 2015', url: oib },
    { title: 'OIB-Richtlinie 6', passage: 'Punkte 4.4, 4.5, 6', edition: 'Ausgabe April 2019', url: oib },
    { title: 'OIB-Richtlinie 6', passage: 'Punkte 4.4, 4.5, 6', edition: 'Ausgabe Mai 2023', url: oib },
    { title: 'OIB-Richtlinie 6', passage: 'Punkte 4, 6', edition: 'Ausgabe September 2025', url: oib },
    { title: 'Wiener Bautechnikverordnung 2023', passage: '§ 1 und Anlage 13', edition: fassung, url: ris('LrW', '20000702') },
    { title: 'NÖ Bautechnikverordnung 2014', passage: '§ 3 und Anlage 6', edition: fassung, url: ris('LrNO', '20001081') },
    { title: 'Tiroler Technische Bauvorschriften 2026', passage: '§§ 33, 34, 43', edition: fassung, url: ris('LrT', '20000634') },
    { title: 'Burgenländische Bauverordnung 2008', passage: '§ 36', edition: fassung, url: ris('LrBgld', '20000684') },
    { title: 'Kärntner Bautechnikverordnung 2024', passage: '§ 1', edition: fassung, url: ris('LrK', '20000961') },
    { title: 'Oö. Bautechnikverordnung 2013', passage: '§ 6', edition: fassung, url: ris('LrOO', '20000727') },
    { title: 'Steiermärkische Bautechnikverordnung 2020', passage: '§§ 1, 2', edition: fassung, url: ris('LrStmk', '20001611') },
    { title: 'Vorarlberger Bautechnikverordnung', passage: '§§ 41, 41a', edition: fassung, url: ris('LrVbg', '20000735') },
    { title: 'Salzburger Bautechnikverordnung', passage: 'Anlage 1 Teil E (LGBl. Nr. 83/2026)', edition: fassung, url: ris('LrSbg', '20001612') },
    { title: 'OIB-Richtlinien: Begriffsbestimmungen', passage: 'größere Renovierung', edition: 'Ausgaben 2019, 2023 und 2025', url: oib },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
