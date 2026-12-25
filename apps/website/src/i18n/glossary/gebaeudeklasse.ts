import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Gebäudeklassen 1 bis 5 nach OIB bestimmen',
  description:
    'Gebäudeklasse nach OIB bestimmen: Schritt für Schritt, mit den Fallen bei Hanglage, Dachboden und Reihenhaus. Und warum die Bauklasse etwas anderes ist.',
  name: 'Gebäudeklasse',
  heading: 'Gebäudeklasse bestimmen.',
  answer:
    'Die Gebäudeklasse ordnet ein Gebäude nach den OIB-Begriffsbestimmungen in eine von fünf Klassen, GK 1 bis GK 5. Es kommt auf die Zahl der oberirdischen Geschoße, das Fluchtniveau, die Fläche und die Zahl der Wohnungen oder Betriebseinheiten an. An der Klasse hängen viele Brandschutzanforderungen der OIB-Richtlinie 2.',
  drawing:
    'Schnitt durch ein Wohnhaus, rot umrandet: vier oberirdische Geschoße, daneben als Maß das Fluchtniveau von 9,52 m.',
  blocks: [
    {
      kind: 'table',
      title: 'Gebäudeklassen GK\u00a01 bis GK\u00a05 in Österreich.',
      intro: 'Die fünf Klassen der OIB-Richtlinien mit allen Bedingungen. Eine Zeile gilt, wenn jede ihrer Angaben zutrifft. GK\u00a03 und GK\u00a05 erfassen, was in keine Klasse davor fällt.',
      head: ['Klasse', 'Oberirdische Geschoße', 'Fluchtniveau', 'Wohnungen und Betriebseinheiten', 'Brutto-Grundfläche, oberirdisch', 'Lage und Nutzung'],
      rows: [
        ['GK\u00a01', 'höchstens 3', 'höchstens 7,00\u00a0m', 'höchstens 2 Wohnungen oder 1 Betriebseinheit', 'insgesamt höchstens 400\u00a0m²', 'freistehend, an mindestens 3 Seiten zugänglich'],
        ['GK\u00a02 a', 'höchstens 3', 'höchstens 7,00\u00a0m', 'ohne Vorgabe', 'insgesamt höchstens 400\u00a0m²', 'ohne Vorgabe'],
        ['GK\u00a02 b', 'höchstens 3', 'höchstens 7,00\u00a0m', 'Reihenhäuser', 'je Einheit höchstens 400\u00a0m²', 'ohne Vorgabe'],
        ['GK\u00a02 c', 'höchstens 3', 'höchstens 7,00\u00a0m', 'ohne Vorgabe', 'insgesamt höchstens 800\u00a0m²', 'freistehend, an mindestens 3 Seiten zugänglich, nur Wohnen'],
        ['GK\u00a03', 'höchstens 3', 'höchstens 7,00\u00a0m', 'ohne Vorgabe', 'ohne Vorgabe', 'weder GK\u00a01 noch GK\u00a02'],
        ['GK\u00a04 a', 'höchstens 4', 'höchstens 11\u00a0m', 'mehrere, je höchstens 400\u00a0m² Nutzfläche', 'ohne Vorgabe', 'ohne Vorgabe'],
        ['GK\u00a04 b', 'höchstens 4', 'höchstens 11\u00a0m', 'eine', 'ohne Vorgabe', 'ohne Vorgabe'],
        ['GK\u00a05', 'ohne Vorgabe', 'höchstens 22\u00a0m', 'ohne Vorgabe', 'ohne Vorgabe', 'keine der Klassen GK\u00a01 bis GK\u00a04'],
        ['keine Klasse', 'ohne Vorgabe', 'mehr als 22\u00a0m', 'ohne Vorgabe', 'ohne Vorgabe', 'OIB-Richtlinie 2.3'],
      ],
      note: 'Der Wortlaut der fünf Klassen ist in den Ausgaben April 2019, Mai 2023 und September 2025 gleich. Die Buchstaben a bis c sind die Unterpunkte dort.',
      cite: [0],
    },
    {
      kind: 'steps',
      title: 'So bestimmen Sie die Gebäudeklasse.',
      intro: 'Die Kriterien stehen in den Begriffsbestimmungen. Gehen Sie in dieser Reihenfolge vor, dann bleibt nichts liegen.',
      steps: [
        {
          title: 'Oberirdische Geschoße zählen.',
          text: 'Ein [oberirdisches Geschoß](glossary/oberirdisches-geschoss) liegt mit seinen äußeren Begrenzungsflächen in Summe zu mehr als der Hälfte über dem fertigen Gelände und enthält Wohnungen, Betriebseinheiten oder Teile davon.',
        },
        {
          title: 'Fluchtniveau ermitteln.',
          text: 'Das [Fluchtniveau](glossary/fluchtniveau) misst von der Fußbodenoberkante des höchsten oberirdischen Geschoßes zum angrenzenden Gelände nach Fertigstellung, im Mittel.',
        },
        {
          title: 'Flächen und Einheiten feststellen.',
          text: 'Zählen Sie Wohnungen und Betriebseinheiten und nehmen Sie ihre Flächen in den oberirdischen Geschoßen. Die unterirdischen bleiben bei der Einstufung außer Betracht.',
        },
        {
          title: 'Lage des Gebäudes prüfen.',
          text: 'GK 1 und die dritte Variante der GK 2 verlangen ein freistehendes Gebäude, das an mindestens drei Seiten für die Feuerwehr zugänglich ist.',
        },
        {
          title: 'Von GK 1 aufwärts prüfen.',
          text: 'Nehmen Sie die erste Klasse, deren Bedingungen alle erfüllt sind. GK 3 fängt jedes Gebäude mit höchstens drei oberirdischen Geschoßen und 7 m Fluchtniveau auf, das weder in GK 1 noch in GK 2 fällt. GK 5 reicht bis 22 m, darüber gilt für den Brandschutz die OIB-Richtlinie 2.3.',
        },
        {
          title: 'Sonderregel der Nutzung prüfen.',
          text: 'Bei Schulen und Kindergärten, Beherbergungsstätten, Altersheimen und Versammlungsstätten sind Gebäude der GK 1 und 2 mit mehr als einem oberirdischen Geschoß als GK 3 einzustufen (OIB-Richtlinie 2, Punkte 7.2.1, 7.3.1, 7.5.1 und 7.8.1).',
        },
      ],
      cite: [0, 1, 2],
    },
    {
      kind: 'rows',
      title: 'Wo die Einstufung oft schiefgeht.',
      rows: [
        {
          key: 'Hanglage',
          value: 'Ein Hanggeschoß zählt, sobald mehr als die Hälfte seiner äußeren Begrenzungsflächen über dem Gelände liegt und dort Wohnungen oder Betriebseinheiten liegen. Aus drei Geschoßen werden so vier, und GK 3 scheidet aus. Wie man das Gelände „im Mittel“ bildet, sagen die Begriffsbestimmungen nicht. Klären Sie das bei einem Grenzfall früh mit der Baubehörde.',
        },
        {
          key: 'Dachboden',
          value: 'Ein nicht ausgebauter Dachraum zählt nicht. Wer dort eine Wohnung ausbaut, gewinnt ein oberirdisches Geschoß und hebt das Fluchtniveau auf dessen Fußboden. Damit kann sich die Gebäudeklasse ändern.',
        },
        {
          key: 'Galerie und Maisonette',
          value: 'Eine Galerie innerhalb eines Raumes ist kein eigenes Geschoß. Laut Erläuterungen gilt das, solange sie mit dem Raum darunter luftraummäßig verbunden ist, die offene Luftraumfläche im Grundriss mindestens so groß ist wie die Galerie und sie an keine weiteren Räume anschließt. Hat die obere Ebene weitere Räume, ist sie ein Geschoß und das Fluchtniveau misst dorthin.',
        },
        {
          key: 'Zwei Arten von 400 m²',
          value: 'GK 1 und GK 2 rechnen in Brutto-Grundfläche der oberirdischen Geschoße. GK 4 mit mehreren Einheiten rechnet je Einheit in Nutzfläche.',
        },
        {
          key: 'Eine große Einheit',
          value: 'Ein viergeschoßiges Wohnhaus mit einem Geschäft von 500 m² Nutzfläche im Erdgeschoß ist nach dem Wortlaut nicht GK 4. Die erste Variante verlangt höchstens 400 m² je Einheit, die zweite verlangt, dass es nur eine Einheit gibt. Bis 22 m Fluchtniveau bleibt GK 5.',
        },
        {
          key: 'Gemischte Nutzung im freistehenden Haus',
          value: 'Die 800 m² der GK 2 gelten nur bei ausschließlicher Wohnnutzung. Ein freistehendes dreigeschoßiges Haus mit Büro im Erdgeschoß und 600 m² Brutto-Grundfläche fällt damit in GK 3. Bei GK 1 mit einer Wohnung und einem Büro ist der Wortlaut „zwei Wohnungen oder einer Betriebseinheit“ nicht eindeutig, das gehört vorab zur Behörde.',
        },
        {
          key: 'Angebautes Haus',
          value: 'GK 1 verlangt „freistehend“. Ein angebautes Einfamilienhaus ist darum nie GK 1, auch wenn es klein ist.',
        },
        {
          key: 'Mehrere Treppenhäuser',
          value: 'Die Zahl der Treppenhäuser ist kein Kriterium. Eine getrennte Einstufung nebeneinander liegender, brandabschnittsmäßig getrennter Teile sieht die OIB-Richtlinie 2 ausdrücklich für land- und forstwirtschaftliche Gebäude vor (Punkt 7.1.1). Wer sie anderswo ansetzen will, stimmt das besser vorab ab.',
        },
        {
          key: 'Reihenhäuser',
          value: 'Beim Fluchtniveau wird jede Einheit eines [Reihenhauses](glossary/reihenhaus) für sich betrachtet. Nach den Erläuterungen gibt es Reihenhäuser nur in GK 2 und GK 4.',
        },
      ],
      cite: [0, 1, 2],
    },
    {
      kind: 'table',
      title: 'Was an der Gebäudeklasse hängt.',
      intro: 'Beispiele aus Tabelle 1b der OIB-Richtlinie 2, Ausgabe 2023. Feuerwiderstand in Minuten, Spalte GK 5 für höchstens sechs oberirdische Geschoße.',
      head: ['Bauteil', 'GK 1', 'GK 2', 'GK 3', 'GK 4', 'GK 5'],
      rows: [
        ['Tragende Bauteile, sonstige oberirdische Geschoße (1.2)', 'R 30, bei reinem Wohnen oder Büro nicht nötig', 'R 30', 'R 60', 'R 60', 'R 90'],
        ['Trennwände in oberirdischen Geschoßen (2.2)', 'keine', 'REI 30 / EI 30, zwischen Reihenhaus-Einheiten REI 60 / EI 60 (2.4)', 'REI 60 / EI 60', 'REI 60 / EI 60', 'REI 90 / EI 90'],
        ['Trenndecken über sonstigen oberirdischen Geschoßen (4.3)', 'keine', 'REI 30', 'REI 60', 'REI 60', 'REI 90'],
        ['Brandabschnittsbildende Wand an der Grundgrenze (3.1)', 'REI 60 / EI 60', 'REI 90 / EI 90, bei Reihenhäusern zwischen den Einheiten REI 60 / EI 60', 'REI 90 und A2', 'REI 90 und A2', 'REI 90 und A2'],
      ],
      note: 'Dazu kommt Punkt 3.2.1: Außer in GK 1 sind Wohnungen und Betriebseinheiten durch Trennwände und Trenndecken voneinander zu trennen. Und Punkt 6: Bis GK 3 genügt für die Feuerwehr, dass der am weitesten entfernte nötige Zugang höchstens 80 m Gehweglänge von der Aufstellfläche liegt.',
      cite: [1],
    },
    {
      kind: 'passage',
      title: 'Gebäudeklasse 4 im Wortlaut.',
      intro: 'Die Definitionen der fünf Klassen sind in den Ausgaben 2019, 2023 und 2025 der Begriffsbestimmungen gleich. Steiermark, Vorarlberg und Burgenland binden noch die Richtlinien 2019.',
      quote:
        'a) Gebäude mit nicht mehr als vier oberirdischen Geschoßen und mit einem Fluchtniveau von nicht mehr als 11 m, bestehend aus mehreren Wohnungen bzw. mehreren Betriebseinheiten von jeweils nicht mehr als 400 m² Nutzfläche der einzelnen Wohnungen bzw. Betriebseinheiten in den oberirdischen Geschoßen, b) Gebäude mit nicht mehr als vier oberirdischen Geschoßen und mit einem Fluchtniveau von nicht mehr als 11 m, bestehend aus einer Wohnung bzw. einer Betriebseinheit ohne Begrenzung der Brutto-Grundfläche der oberirdischen Geschoße.',
      quoteLang: 'de',
      cite: [0],
    },
    {
      kind: 'text',
      title: 'Bauklasse ist etwas anderes.',
      paragraphs: [
        'Die [Bauklasse](glossary/bauklasse) ist ein Begriff der Bebauungsbestimmungen. In Wien legt sie in Wohngebieten und gemischten Baugebieten die zulässige Gebäudehöhe fest, in Bauklasse I etwa 2,5 bis 9 m, in Bauklasse III 9 bis 16 m (§ 75 Bauordnung für Wien). Sie sagt, wie hoch Sie bauen dürfen.',
        'Die Gebäudeklasse sagt, welche Brandschutzanforderungen das fertige Haus erfüllen muss. Ein Haus in Bauklasse III kann je nach Geschoßen und Einheiten in GK 4 oder GK 5 liegen. Die eine Zahl lässt sich aus der anderen nicht ablesen.',
      ],
      cite: [3],
    },
  ],
  product:
    '{name} nimmt Bundesland, Gebäudeklasse und Nutzungen aus dem Projekt und beantwortet Fragen zum Baurecht mit Fundstellen, die im Original aufgehen. Wo die Antwort eine eigene Einschätzung enthält, steht das dabei.',
  faq: [
    {
      q: 'Welche Gebäudeklassen gibt es?',
      a: 'Fünf, GK 1 bis GK 5. GK 1 ist das freistehende Haus mit höchstens drei oberirdischen Geschoßen, 7 m Fluchtniveau und 400 m², mit höchstens zwei Wohnungen oder einer Betriebseinheit. GK 5 reicht bis 22 m Fluchtniveau. Höhere Häuser fallen unter die zusätzlichen Regeln der OIB-Richtlinie 2.3.',
    },
    {
      q: 'Was ist Gebäudeklasse 4?',
      a: 'Höchstens vier oberirdische Geschoße und höchstens 11 m Fluchtniveau. Dazu entweder mehrere Wohnungen oder Betriebseinheiten mit je höchstens 400 m² Nutzfläche in den oberirdischen Geschoßen, oder eine einzige Einheit ohne Flächengrenze.',
    },
    {
      q: 'Was ist der Unterschied zwischen Gebäudeklasse und Bauklasse?',
      a: 'Die Gebäudeklasse kommt aus den OIB-Begriffsbestimmungen und steuert vor allem den Brandschutz. Die Bauklasse gehört zu den Bebauungsbestimmungen und legt in Wien fest, wie hoch ein Gebäude in Wohn- und gemischten Baugebieten sein darf.',
    },
    {
      q: 'Gelten die Gebäudeklassen auch in Wien?',
      a: 'Ja. Die Wiener Bautechnikverordnung macht die Begriffsbestimmungen der Ausgabe September 2025 verbindlich, mit denselben fünf Klassen wie in den anderen Ausgaben.',
    },
    {
      q: 'Zählt der Keller bei der Gebäudeklasse mit?',
      a: 'Nur wenn er nach der Definition ein oberirdisches Geschoß ist, also zu mehr als der Hälfte über dem fertigen Gelände liegt und Wohnungen oder Betriebseinheiten enthält. Ein gewöhnlicher Keller zählt nicht, seine Fläche auch nicht.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Building class (Gebäudeklasse) 1 to 5 in Austria',
  description:
    'How to work out the Austrian building class (Gebäudeklasse) under the OIB definitions, the cases that go wrong, and why the Viennese Bauklasse differs.',
  name: 'Building class',
  heading: 'How to determine the building class.',
  answer:
    'The building class (Gebäudeklasse) places a building in one of five classes, GK 1 to GK 5, under the definitions of the Austrian Institute of Construction Engineering (OIB). It depends on the number of storeys above ground, the escape level, floor area and the number of dwellings or business units. Many fire safety requirements of OIB Guideline 2 follow from it.',
  drawing:
    'Section through a residential building, outlined in red: four storeys above ground, with the escape level of 9.52 m dimensioned beside it.',
  blocks: [
    {
      kind: 'table',
      title: 'Austrian building classes GK\u00a01 to GK\u00a05.',
      intro: 'The five classes of the OIB guidelines with every condition. A row applies when each of its entries is true. GK\u00a03 and GK\u00a05 take what falls into none of the classes before them.',
      head: ['Class', 'Above-ground storeys', 'Escape level', 'Dwellings and business units', 'Gross floor area, above ground', 'Position and use'],
      rows: [
        ['GK\u00a01', '3 at most', '7.00\u00a0m at most', '2 dwellings or 1 business unit at most', '400\u00a0m² in total at most', 'detached, at least 3 sides accessible'],
        ['GK\u00a02 a', '3 at most', '7.00\u00a0m at most', 'no condition', '400\u00a0m² in total at most', 'no condition'],
        ['GK\u00a02 b', '3 at most', '7.00\u00a0m at most', 'terraced houses', '400\u00a0m² per unit at most', 'no condition'],
        ['GK\u00a02 c', '3 at most', '7.00\u00a0m at most', 'no condition', '800\u00a0m² in total at most', 'detached, at least 3 sides accessible, residential only'],
        ['GK\u00a03', '3 at most', '7.00\u00a0m at most', 'no condition', 'no condition', 'neither GK\u00a01 nor GK\u00a02'],
        ['GK\u00a04 a', '4 at most', '11\u00a0m at most', 'several, 400\u00a0m² usable floor area each at most', 'no condition', 'no condition'],
        ['GK\u00a04 b', '4 at most', '11\u00a0m at most', 'one', 'no condition', 'no condition'],
        ['GK\u00a05', 'no condition', '22\u00a0m at most', 'no condition', 'no condition', 'none of GK\u00a01 to GK\u00a04'],
        ['no class', 'no condition', 'above 22\u00a0m', 'no condition', 'no condition', 'OIB Guideline 2.3'],
      ],
      note: 'The wording of the five classes is the same in the April 2019, May 2023 and September 2025 editions. The letters a to c are the sub-points there.',
      cite: [0],
    },
    {
      kind: 'steps',
      title: 'Working out the class.',
      intro: 'The criteria are in the OIB definitions (Begriffsbestimmungen). Take them in this order and nothing is left over.',
      steps: [
        {
          title: 'Count the storeys above ground.',
          text: 'A [storey above ground](glossary/oberirdisches-geschoss) has its outer faces, taken together, more than half above the finished ground and contains dwellings, business units or parts of them.',
        },
        {
          title: 'Determine the escape level.',
          text: 'The [escape level](glossary/fluchtniveau) (Fluchtniveau) runs from the finished floor of the highest storey above ground to the adjoining ground after completion, taken as an average.',
        },
        {
          title: 'Note areas and units.',
          text: 'Count the dwellings and business units and take their areas in the storeys above ground. Storeys below ground are left out of the classification.',
        },
        {
          title: 'Check how the building stands.',
          text: 'GK 1 and the third variant of GK 2 require a detached building that the fire brigade can reach from at least three sides.',
        },
        {
          title: 'Test from GK 1 upwards.',
          text: 'Take the first class whose conditions are all met. GK 3 catches every building with at most three storeys above ground and an escape level of 7 m that fits neither GK 1 nor GK 2. GK 5 goes up to 22 m. Above that, OIB Guideline 2.3 applies to fire safety.',
        },
        {
          title: 'Check the special rule for the use.',
          text: 'For schools and kindergartens, accommodation, homes for the elderly and places of assembly, GK 1 and 2 buildings with more than one storey above ground count as GK 3 (OIB Guideline 2, points 7.2.1, 7.3.1, 7.5.1 and 7.8.1).',
        },
      ],
      cite: [0, 1, 2],
    },
    {
      kind: 'rows',
      title: 'Where classification often goes wrong.',
      rows: [
        {
          key: 'Sloping site',
          value: 'A storey in the slope counts once more than half of its outer faces are above ground and it holds dwellings or business units. Three storeys become four and GK 3 drops out. The definitions do not say how to take the average ground level. In a borderline case, settle it with the building authority early.',
        },
        {
          key: 'Attic',
          value: 'An unconverted roof space does not count. A flat built into it adds a storey above ground and raises the escape level to its floor. The building class can change with it.',
        },
        {
          key: 'Gallery and maisonette',
          value: 'A gallery inside a room is not a storey of its own. The explanatory notes say this holds while it shares the air space of the room below, the open air space seen in plan is at least as large as the gallery, and it opens into no further rooms. If the upper level has other rooms, it is a storey and the escape level runs up to it.',
        },
        {
          key: 'Two kinds of 400 m²',
          value: 'GK 1 and GK 2 use gross floor area of the storeys above ground. GK 4 with several units uses the usable floor area of each unit.',
        },
        {
          key: 'One large unit',
          value: 'A four-storey block of flats with a 500 m² shop on the ground floor is not GK 4 by the wording. The first variant caps each unit at 400 m², the second requires that there is only one unit. Up to an escape level of 22 m it stays GK 5.',
        },
        {
          key: 'Mixed use in a detached building',
          value: 'The 800 m² of GK 2 apply to purely residential use only. A detached three-storey house with an office on the ground floor and 600 m² gross floor area therefore falls in GK 3. For GK 1 with one flat and one office, the wording "two dwellings or one business unit" is not clear, so ask the authority first.',
        },
        {
          key: 'Attached house',
          value: 'GK 1 requires a detached building. An attached single-family house is never GK 1, however small.',
        },
        {
          key: 'Several stairwells',
          value: 'The number of stairwells is not a criterion. OIB Guideline 2 provides for side-by-side, fire-separated parts to be classed one by one for agricultural and forestry buildings (point 7.1.1). Agree it with the authority before you rely on it elsewhere.',
        },
        {
          key: 'Terraced houses',
          value: 'For the escape level, each unit of a [terraced house](glossary/reihenhaus) (Reihenhaus) is looked at separately. According to the explanatory notes, terraced houses exist only in GK 2 and GK 4.',
        },
      ],
      cite: [0, 1, 2],
    },
    {
      kind: 'table',
      title: 'What depends on the building class.',
      intro: 'Examples from Table 1b of OIB Guideline 2, 2023 edition. Fire resistance in minutes. The GK 5 column applies up to six storeys above ground.',
      head: ['Element', 'GK 1', 'GK 2', 'GK 3', 'GK 4', 'GK 5'],
      rows: [
        ['Load-bearing elements, other storeys above ground (1.2)', 'R 30, not needed for purely residential or office use', 'R 30', 'R 60', 'R 60', 'R 90'],
        ['Separating walls above ground (2.2)', 'none', 'REI 30 / EI 30, between terraced units REI 60 / EI 60 (2.4)', 'REI 60 / EI 60', 'REI 60 / EI 60', 'REI 90 / EI 90'],
        ['Separating floors over other storeys above ground (4.3)', 'none', 'REI 30', 'REI 60', 'REI 60', 'REI 90'],
        ['Compartment wall at the plot boundary (3.1)', 'REI 60 / EI 60', 'REI 90 / EI 90, between terraced units REI 60 / EI 60', 'REI 90 and A2', 'REI 90 and A2', 'REI 90 and A2'],
      ],
      note: 'Also point 3.2.1: except in GK 1, dwellings and business units need separating walls and floors between them. And point 6: up to GK 3, fire brigade access is sufficient if the farthest necessary entrance is at most 80 m of walking distance from the set-up area.',
      cite: [1],
    },
    {
      kind: 'passage',
      title: 'Building class 4 in the original wording.',
      intro: 'Our translation of the German definition. The five classes are worded the same in the 2019, 2023 and 2025 editions of the definitions. Styria, Vorarlberg and Burgenland still apply the 2019 guidelines.',
      quote:
        'a) Buildings with no more than four storeys above ground and an escape level of no more than 11 m, consisting of several dwellings or several business units, each with no more than 400 m² usable floor area in the storeys above ground, b) buildings with no more than four storeys above ground and an escape level of no more than 11 m, consisting of one dwelling or one business unit with no limit on the gross floor area of the storeys above ground.',
      quoteLang: 'en',
      cite: [0],
    },
    {
      kind: 'text',
      title: 'The Bauklasse is something else.',
      paragraphs: [
        'The [Bauklasse](glossary/bauklasse) belongs to the zoning rules. In Vienna it fixes the permitted building height in residential and mixed building areas, for instance 2.5 to 9 m in Bauklasse I and 9 to 16 m in Bauklasse III (section 75, Vienna Building Code). It says how high you may build.',
        'The building class says which fire safety requirements the finished building has to meet. A house in Bauklasse III may be GK 4 or GK 5 depending on storeys and units. You cannot read one figure from the other.',
      ],
      cite: [3],
    },
  ],
  product:
    '{name} takes the state, building class and uses from the project and answers building law questions with citations that open in the original. Where an answer contains its own assessment, it says so.',
  faq: [
    {
      q: 'What building classes are there?',
      a: 'Five, GK 1 to GK 5. GK 1 is the detached house with at most three storeys above ground, a 7 m escape level and 400 m², holding no more than two dwellings or one business unit. GK 5 goes up to an escape level of 22 m. Taller buildings come under the additional rules of OIB Guideline 2.3.',
    },
    {
      q: 'What is building class 4?',
      a: 'At most four storeys above ground and an escape level of at most 11 m. Then either several dwellings or business units of at most 400 m² usable floor area each in the storeys above ground, or a single unit with no area limit.',
    },
    {
      q: 'What is the difference between Gebäudeklasse and Bauklasse?',
      a: 'The building class comes from the OIB definitions and mainly controls fire safety. The Bauklasse belongs to the zoning rules and in Vienna fixes how high a building in a residential or mixed area may be.',
    },
    {
      q: 'Do the building classes apply in Vienna?',
      a: 'Yes. The Vienna Building Engineering Ordinance makes the September 2025 edition of the definitions binding, with the same five classes as in the other editions.',
    },
    {
      q: 'Does the basement count for the building class?',
      a: 'Only if it is a storey above ground under the definition, meaning more than half above the finished ground and containing dwellings or business units. An ordinary basement does not count, and neither does its area.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: ['glossary/fluchtniveau', 'glossary/oberirdisches-geschoss', 'glossary/bauklasse', 'glossary/reihenhaus', 'glossary/brandabschnitt', 'glossary/fluchtweg'],
  sources: [
    {
      title: 'OIB-Richtlinien: Begriffsbestimmungen',
      passage: 'Gebäudeklassen 1 bis 5, Geschoß, Fluchtniveau, Reihenhaus',
      edition: 'Ausgaben April 2019, Mai 2023 und September 2025',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 2',
      passage: 'Punkte 3.2.1, 6, 7 und Tabelle 1b',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'OIB-Richtlinie 2, Erläuternde Bemerkungen',
      passage: 'Zu Punkt 1',
      edition: 'Ausgabe Mai 2023',
      url: 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/',
    },
    {
      title: 'Bauordnung für Wien',
      passage: '§ 75 Abs. 1 und 2',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006',
    },
    {
      title: 'LGBl. für Wien Nr. 26/2026',
      passage: 'Anlage 2, Begriffsbestimmungen',
      edition: 'kundgemacht am 15.07.2026',
      url: 'https://www.ris.bka.gv.at/eli/lgbl/WI/2026/26/20260715',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
