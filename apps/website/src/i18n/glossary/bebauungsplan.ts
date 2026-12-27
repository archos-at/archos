import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Bebauungsplan: Inhalt, Lesen, Abruf je Bundesland',
  description:
    'Was der Bebauungsplan festlegt, wie er sich vom Flächenwidmungsplan unterscheidet, wie man ihn liest und wo man ihn in jedem Bundesland abruft.',
  name: 'Bebauungsplan',
  heading: 'Was regelt der Bebauungsplan?',
  answer:
    'Der Bebauungsplan ist eine Verordnung der Gemeinde, die festlegt, wie ein Grundstück im Bauland bebaut werden darf, etwa mit Fluchtlinien, Bauweise und Höhe. Der Flächenwidmungsplan sagt davor, wofür eine Fläche gewidmet ist, ob als Bauland, Grünland oder Verkehrsfläche.',
  drawing: 'Ein Gebäude, um das in Rot das Volumen steht, das der Plan erlaubt, mit Fluchtlinien und Höhengrenze.',
  blocks: [
    {
      kind: 'rows',
      title: 'Flächenwidmung und Bebauungsplan sind zwei Stufen.',
      cite: [0, 1],
      rows: [
        {
          key: 'Flächenwidmungsplan',
          value: 'Wofür eine Fläche da ist. Er teilt das Gemeindegebiet in Widmungen wie Wohngebiet, gemischtes Baugebiet, Industriegebiet oder Grünland.',
        },
        {
          key: 'Bebauungsplan',
          value: 'Wie darauf gebaut werden darf. Er legt Linien, Höhen und die Stellung der Gebäude fest und hat sich an die Widmung zu halten.',
        },
        { key: 'Ein Plan für beides', value: 'Wien darf beide in einem Plan zusammenfassen und tut das auch (§ 5 Abs. 8 BO für Wien).' },
      ],
    },
    {
      kind: 'passage',
      title: 'Warum die Widmung allein noch nichts erlaubt.',
      intro: 'Für Wien sagt es die Bauordnung in § 4 Abs. 1. In anderen Ländern wirkt die Widmung stärker, das Burgenland etwa lässt Bewilligungen nur zu, wenn sie ihr nicht widersprechen.',
      cite: [0, 10],
      quote: 'die Flächenwidmungspläne begründen unmittelbar weder Rechte noch Verpflichtungen',
      quoteLang: 'de',
    },
    {
      kind: 'table',
      title: 'Was der Plan festlegen muss und darf.',
      cite: [0, 1, 3, 6],
      head: ['Bundesland', 'Muss enthalten', 'Kann enthalten, zum Beispiel'],
      rows: [
        [
          'Wien',
          'Widmungen, Fluchtlinien, Höhenlage und Breite der Verkehrsflächen; im Bauland außer Gartensiedlungs- und Industriegebiet Bauklassen und Bauweisen oder Strukturen (§ 5 BO)',
          'Schutzzonen, Gebäudehöhe, bebaubare Fläche, Dachneigung, Begrünung',
        ],
        [
          'Niederösterreich',
          'für das Bauland Straßenfluchtlinien, Bebauungsweise und Bebauungshöhe oder höchstzulässige Gebäudehöhe (§ 30 NÖ ROG)',
          'Baufluchtlinien, Bauplatzgrößen, Bebauungsdichte oder Geschoßflächenzahl, Freiflächen',
        ],
        [
          'Oberösterreich',
          'Planungsgebiet, Widmungen, Fluchtlinien, Gebäudehöhe, Verkehrsflächen, Wasser, Abwasser und Energie, bestehende Bauwerke (§ 32 Oö. ROG)',
          'Bauplätze und ihre Mindestgröße, Bauweise, Maß der baulichen Nutzung',
        ],
        [
          'Salzburg',
          'in der Grundstufe Straßenfluchtlinien, Gemeindestraßen, Baufluchtlinien oder Baulinien, Ausnutzbarkeit, Bauhöhen (§ 51 ROG)',
          'Festlegungen einer Aufbaustufe (§ 53 ROG)',
        ],
      ],
      note: 'In Salzburg kann die Ausnutzbarkeit für bereits bebaute Flächen offen bleiben.',
    },
    {
      kind: 'rows',
      title: 'So lesen Sie einen Wiener Plan.',
      intro: 'Im Plandokument stehen die roten Zeichen für Widmung und Bebauungsbestimmungen, das Schwarze zeigt den Bestand.',
      cite: [11, 0],
      rows: [
        { key: 'Großbuchstaben', value: 'Die Widmung. W ist Wohngebiet, GB gemischtes Baugebiet, IG Industriegebiet.' },
        { key: 'I bis VI', value: 'Die [Bauklasse](glossary/bauklasse), also der Rahmen für die Gebäudehöhe.' },
        { key: 'Kleinbuchstaben', value: 'Die Bauweise. o offen, gk gekuppelt, ogk offen oder gekuppelt, gr Gruppenbauweise, g geschlossen.' },
        { key: 'G', value: 'Gärtnerisch zu gestaltende Flächen.' },
        { key: 'BB', value: 'Besondere Bestimmungen. Was sie verlangen, steht im Textteil.' },
        { key: 'Zahl mit m', value: 'Eine zusätzliche Beschränkung der Gebäudehöhe.' },
        { key: 'Baulinie', value: 'Die Grenze zwischen öffentlicher Verkehrsfläche und Bauland. An ihr darf man Fenster und Eingänge herstellen.' },
        { key: 'Baufluchtlinie', value: 'Über sie darf kein Gebäude vorrücken, von den zulässigen Vorbauten abgesehen.' },
        { key: 'Ein Beispiel', value: 'W III g heißt Wohngebiet, Bauklasse III, geschlossene Bauweise.' },
      ],
    },
    {
      kind: 'text',
      title: 'Lesen Sie den Verordnungstext mit.',
      cite: [1, 2],
      paragraphs: [
        'Zum Bebauungsplan gehört mehr als die Zeichnung. In Niederösterreich sind es der Wortlaut der Verordnung und die Plandarstellungen (§ 29 Abs. 3 NÖ ROG). Vieles, was ein Projekt kippen kann, steht nur im Text, etwa zu Dächern, Stellplätzen oder Einfriedungen.',
        'Die Planzeichen regelt jedes Land selbst durch Verordnung. Ein Zeichen aus Wien sagt in Niederösterreich nichts.',
      ],
    },
    {
      kind: 'rows',
      title: 'Was gilt, wo es keinen Plan gibt?',
      cite: [0, 2, 5],
      rows: [
        {
          key: 'Wien',
          value: 'Für Gebiete ohne Bebauungsplan besteht Bausperre. Bewilligt wird dort nur unter besonderen Voraussetzungen, etwa wenn das Vorhaben mit den Zielen der Stadtplanung vereinbar ist (§ 8 Abs. 1 BO).',
        },
        {
          key: 'Niederösterreich',
          value: 'Auf Bauland außerhalb der Industriegebiete gelten für Hauptgebäude grundsätzlich die offene Bebauungsweise und die Bauklassen I und II. Ein bewilligter Bestand kann anderes ergeben (§ 54 NÖ BO).',
        },
        {
          key: 'Steiermark',
          value: 'Wo kein Bebauungsplan erforderlich ist, legt die Behörde auf Antrag die Bebauungsgrundlagen mit Bescheid fest, darunter Bebauungsweise, Bebauungsdichte und Höhe (§ 18 BauG).',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'Wann muss die Gemeinde einen Plan erlassen?',
      cite: [3, 4, 6, 7, 8, 9, 10],
      rows: [
        { key: 'Oberösterreich', value: 'Soweit er für eine zweckmäßige und geordnete Bebauung oder für den Umweltschutz erforderlich ist (§ 31 Abs. 1 Oö. ROG).' },
        {
          key: 'Steiermark',
          value: 'Nach der Zonierung im Flächenwidmungsplan. Wo ein Plan nötig ist, darf grundsätzlich erst bewilligt werden, wenn er rechtswirksam ist (§ 40 ROG).',
        },
        {
          key: 'Salzburg',
          value: 'Für die Teile, die innerhalb von höchstens zehn Jahren für eine Bebauung in Betracht kommen oder eine städtebauliche Ordnung brauchen (§ 50 Abs. 1 ROG).',
        },
        {
          key: 'Tirol',
          value: 'Für die im örtlichen Raumordnungskonzept festgelegten Flächen, sobald sie gewidmet sind und die Gemeinde die Erschließung finanzieren kann (§ 54 Abs. 2 TROG).',
        },
        { key: 'Vorarlberg', value: 'Wenn es für eine zweckmäßige Bebauung erforderlich ist, etwa bei neuen Gebieten (§ 28 Abs. 1 RPG).' },
        { key: 'Kärnten', value: 'Für das Bauland beschließt der Gemeinderat einen generellen Bebauungsplan in Textform (§ 47 K-ROG).' },
        { key: 'Burgenland', value: 'Das Gesetz kennt Bebauungspläne, Teilbebauungspläne und Bebauungsrichtlinien (§ 23 Raumplanungsgesetz).' },
      ],
    },
    {
      kind: 'rows',
      title: 'Wo bekommen Sie den Plan?',
      intro: 'Die Kartendienste der Länder sind der schnellste Einstieg in die Widmung. Verbindlich ist die verordnete Fassung. Die Links stehen unten bei den Quellen.',
      cite: [12, 13, 14, 15, 16, 17, 18, 19, 20],
      rows: [
        { key: 'Wien', value: 'Der Stadtplan „Flächenwidmungs- und Bebauungsplan“ zeigt beides.' },
        { key: 'Niederösterreich', value: 'NÖ Atlas für die Widmung, den Bebauungsplan hat die Gemeinde.' },
        { key: 'Oberösterreich', value: 'DORIS für die Widmung, den Bebauungsplan hat die Gemeinde.' },
        { key: 'Steiermark', value: 'GIS Steiermark für die Widmung, den Bebauungsplan hat die Gemeinde.' },
        { key: 'Kärnten', value: 'KAGIS, den Bebauungsplan hat die Gemeinde.' },
        { key: 'Salzburg', value: 'SAGIS, den Bebauungsplan hat die Gemeinde.' },
        { key: 'Tirol', value: 'Elektronischer Flächenwidmungsplan im tiris, den Bebauungsplan hat die Gemeinde.' },
        { key: 'Vorarlberg', value: 'Vorarlberg Atlas, den Bebauungsplan hat die Gemeinde.' },
        { key: 'Burgenland', value: 'GeoDaten Burgenland für die Widmung, den Bebauungsplan hat die Gemeinde.' },
      ],
    },
    {
      kind: 'rows',
      title: 'Wie weit darf man in Wien abweichen?',
      intro: '§ 69 BO für Wien erlaubt Abweichungen für einzelne Bauvorhaben. Sie dürfen die Zielrichtung von Widmung und Bebauungsplan nicht unterlaufen.',
      cite: [0],
      rows: [
        {
          key: 'Grenzen',
          value:
            'Die Bebaubarkeit der Nachbargründe darf ohne Zustimmung der betroffenen Nachbar:innen nicht sinken. Nicht mehr Emissionen als bei widmungsgemäßer Nutzung, keine Störung des Stadtbilds, keine grundlegend andere Flächennutzung oder Aufschließung, keine Beeinträchtigung der Welterbestätten. In Schutzzonen geht es nur, wenn das Interesse am Stadtbild eine besondere Lage und Form des Baus überwiegend verlangt, und ohne mehr Ausnützbarkeit (§ 69 Abs. 3).',
        },
        {
          key: 'Grund',
          value:
            'Die Abweichung muss zusätzlich nachvollziehbar etwas bringen, etwa eine zweckmäßigere Fläche oder Nutzung, ein zeitgemäßes Stadtbild, den Erhalt eines Gebäudes, schützenswerter Bäume oder einen dauerhaften Beitrag zum Klima.',
        },
        { key: 'Abwägung', value: 'Die Behörde wägt die Gründe dafür und dagegen ab. Die Bewilligung gilt nur, solange der Bau besteht.' },
        { key: 'Verfahren', value: 'Wer eine Abweichung nach § 69 braucht, kann das vereinfachte Baubewilligungsverfahren nicht nutzen (§ 70a).' },
      ],
    },
  ],
  product:
    '{name} beantwortet Fragen zur Bauordnung im Bundesland Ihres Projekts und öffnet die Fundstelle im Original. Es liest die Unterlagen, die Sie ins Projekt legen. Welche Festlegungen für ein Grundstück gelten, sagt verbindlich die Gemeinde.',
  faq: [
    {
      q: 'Was ist der Unterschied zwischen Flächenwidmungsplan und Bebauungsplan?',
      a: 'Der Flächenwidmungsplan sagt, wofür eine Fläche genutzt werden darf. Der Bebauungsplan sagt, wie darauf gebaut werden darf, also mit welchen Fluchtlinien, Höhen und in welcher Bauweise.',
    },
    {
      q: 'Wo finde ich den Bebauungsplan für mein Grundstück?',
      a: 'In Wien im Stadtplan „Flächenwidmungs- und Bebauungsplan“. In den anderen Bundesländern bei der Gemeinde. Die Landeskarten zeigen dort vor allem die Widmung.',
    },
    {
      q: 'Gibt es für jedes Grundstück einen Bebauungsplan?',
      a: 'Nein. Viele Länder verlangen ihn nur, wo er für die Ordnung der Bebauung nötig ist. Wo er fehlt, gelten eigene Regeln, in Niederösterreich etwa die offene Bebauungsweise und die Bauklassen I und II.',
    },
    {
      q: 'Kann man vom Bebauungsplan abweichen?',
      a: 'In Wien für einzelne Bauvorhaben nach § 69 der Bauordnung, wenn die Ziele des Plans nicht unterlaufen werden und ein nachvollziehbarer Vorteil dafür spricht. Andere Länder haben eigene Ausnahmeregeln.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Development plans in Austria: read and find them',
  description:
    'What an Austrian development plan (Bebauungsplan) fixes, how it differs from zoning, how to read one and where to find it in each state.',
  name: 'Development plan',
  heading: 'What does a development plan regulate?',
  answer:
    'The development plan (Bebauungsplan) is a municipal ordinance that sets how a plot of building land may be built on, for example with building lines, the arrangement of buildings and their height. The zoning plan (Flächenwidmungsplan) says beforehand what an area is for, such as building land, green land or a traffic area.',
  drawing: 'A building surrounded in red by the volume the plan permits, with building lines and height limit.',
  blocks: [
    {
      kind: 'rows',
      title: 'Zoning and development plan are two stages.',
      cite: [0, 1],
      rows: [
        {
          key: 'Zoning plan',
          value: 'What an area is for. It divides the municipality into designations such as residential, mixed, industrial or green land.',
        },
        { key: 'Development plan', value: 'How it may be built on. It fixes lines, heights and the position of buildings and has to respect the zoning.' },
        { key: 'One plan for both', value: 'Vienna may combine the two in one plan and does so (§ 5(8) Building Code for Vienna).' },
      ],
    },
    {
      kind: 'passage',
      title: 'Why zoning alone permits nothing.',
      intro:
        'Vienna’s building code says so in § 4(1). Elsewhere zoning has more effect of its own. Burgenland, for instance, only allows permits that do not contradict it. Our translation; only the German text is binding.',
      cite: [0, 10],
      quote: 'the zoning plans do not directly establish any rights or obligations',
      quoteLang: 'en',
    },
    {
      kind: 'table',
      title: 'What the plan must and may contain.',
      cite: [0, 1, 3, 6],
      head: ['State', 'Must contain', 'May contain, for example'],
      rows: [
        [
          'Vienna',
          'designations, building lines, levels and widths of traffic areas; in building land other than garden settlement and industrial areas, building classes and layouts or structures (§ 5 BO)',
          'protection zones, building height, buildable area, roof pitch, greening',
        ],
        [
          'Lower Austria',
          'for building land the street lines, the arrangement of buildings and the building height or maximum height (§ 30 NÖ ROG)',
          'building lines, plot sizes, density or floor area ratio, open space',
        ],
        [
          'Upper Austria',
          'planning area, designations, building lines, building height, traffic areas, water, sewage and energy, existing structures (§ 32 Oö. ROG)',
          'building plots and their minimum size, building layout, intensity of use',
        ],
        [
          'Salzburg',
          'in the basic stage street lines, municipal roads, building lines, intensity of use, building heights (§ 51 ROG)',
          'provisions of a second stage (§ 53 ROG)',
        ],
      ],
      note: 'In Salzburg the intensity of use may be left open for land already built on.',
    },
    {
      kind: 'rows',
      title: 'How to read a Viennese plan.',
      intro: 'In the plan document the red symbols carry zoning and building rules, the black ones show what exists.',
      cite: [11, 0],
      rows: [
        { key: 'Capital letters', value: 'The zoning. W is residential, GB mixed building area, IG industrial.' },
        { key: 'I to VI', value: 'The [building class](glossary/bauklasse) (Bauklasse), the range for building height.' },
        {
          key: 'Small letters',
          value: 'The layout (Bauweise). o detached, gk semi-detached, ogk detached or semi-detached, gr grouped, g continuous street frontage.',
        },
        { key: 'G', value: 'Areas to be laid out as gardens.' },
        { key: 'BB', value: 'Special provisions. The text part says what they require.' },
        { key: 'A figure with m', value: 'An additional limit on building height.' },
        { key: 'Baulinie', value: 'The boundary between a public street and building land. Windows and entrances may be made on it.' },
        { key: 'Baufluchtlinie', value: 'No building may project beyond it, apart from the permitted projections.' },
        { key: 'An example', value: 'W III g means residential area, building class III, continuous street frontage.' },
      ],
    },
    {
      kind: 'text',
      title: 'Read the ordinance text too.',
      cite: [1, 2],
      paragraphs: [
        'A development plan is more than the drawing. In Lower Austria it consists of the wording of the ordinance and the drawings (§ 29(3) NÖ ROG). Much of what can stop a project is only in the text, for instance on roofs, parking or fences.',
        'Each state sets its own plan symbols by ordinance. A Viennese symbol tells you nothing in Lower Austria.',
      ],
    },
    {
      kind: 'rows',
      title: 'What applies where there is no plan?',
      cite: [0, 2, 5],
      rows: [
        {
          key: 'Vienna',
          value: 'Areas without a development plan are under a building freeze (Bausperre). Permits are granted only on special conditions, such as compatibility with the city’s planning aims (§ 8(1) BO).',
        },
        {
          key: 'Lower Austria',
          value: 'On building land outside industrial areas, main buildings are as a rule detached and in building classes I and II. An approved existing building can lead to a different result (§ 54 NÖ BO).',
        },
        {
          key: 'Styria',
          value: 'Where no development plan is required, the authority sets the building parameters by decision on request, including layout, density and height (§ 18 BauG).',
        },
      ],
    },
    {
      kind: 'rows',
      title: 'When must a municipality adopt a plan?',
      cite: [3, 4, 6, 7, 8, 9, 10],
      rows: [
        { key: 'Upper Austria', value: 'As far as needed for orderly and suitable development or for environmental protection (§ 31(1) Oö. ROG).' },
        { key: 'Styria', value: 'According to the zoning plan’s plan areas. Where a plan is required, permits may as a rule only be granted once it is in force (§ 40 ROG).' },
        { key: 'Salzburg', value: 'For the parts that come into question for building within at most ten years or need urban design order (§ 50(1) ROG).' },
        { key: 'Tyrol', value: 'For the areas set in the local spatial planning concept, once they are zoned and the municipality can finance access and services (§ 54(2) TROG).' },
        { key: 'Vorarlberg', value: 'Where needed for suitable development, for example in new areas (§ 28(1) RPG).' },
        { key: 'Carinthia', value: 'For building land the council adopts a general development plan in text form (§ 47 K-ROG).' },
        { key: 'Burgenland', value: 'The act provides for development plans, partial development plans and development guidelines (§ 23 Raumplanungsgesetz).' },
      ],
    },
    {
      kind: 'rows',
      title: 'Where do you get the plan?',
      intro: 'The states’ map services are the fastest way to the zoning. What binds is the enacted version. The links are under the sources below.',
      cite: [12, 13, 14, 15, 16, 17, 18, 19, 20],
      rows: [
        { key: 'Vienna', value: 'The city map “Flächenwidmungs- und Bebauungsplan” shows both.' },
        { key: 'Lower Austria', value: 'NÖ Atlas for zoning; the municipality holds the development plan.' },
        { key: 'Upper Austria', value: 'DORIS for zoning; the municipality holds the development plan.' },
        { key: 'Styria', value: 'GIS Steiermark for zoning; the municipality holds the development plan.' },
        { key: 'Carinthia', value: 'KAGIS; the municipality holds the development plan.' },
        { key: 'Salzburg', value: 'SAGIS; the municipality holds the development plan.' },
        { key: 'Tyrol', value: 'Electronic zoning plan in tiris; the municipality holds the development plan.' },
        { key: 'Vorarlberg', value: 'Vorarlberg Atlas; the municipality holds the development plan.' },
        { key: 'Burgenland', value: 'GeoDaten Burgenland for zoning; the municipality holds the development plan.' },
      ],
    },
    {
      kind: 'rows',
      title: 'How far may you depart from the plan in Vienna?',
      intro: '§ 69 Building Code for Vienna allows departures for individual projects. They must not undermine the aim of zoning and development plan.',
      cite: [0],
      rows: [
        {
          key: 'Limits',
          value:
            'The buildability of neighbouring land must not fall without the affected neighbour’s consent. No more emissions than a use matching the zoning would cause, no disturbance of the townscape, no fundamentally different land use or access, no harm to the World Heritage sites. In protection zones a departure is only possible where the interest in the townscape in a particular position and shape of the building prevails, and without more buildable area (§ 69(3)).',
        },
        {
          key: 'Reason',
          value: 'The departure must also bring a comprehensible benefit, such as better use of land or buildings, a townscape in keeping with the times, keeping a building or valuable trees, or a lasting contribution to the climate.',
        },
        { key: 'Weighing', value: 'The authority weighs the reasons for and against. The permission lasts only as long as the building stands.' },
        { key: 'Procedure', value: 'A project needing a departure under § 69 cannot use the simplified permit procedure (§ 70a).' },
      ],
    },
  ],
  product:
    '{name} answers questions on the building code of your project’s state and opens the passage in the original. It reads the documents you add to the project. Which provisions apply to a plot is for the municipality to say.',
  faq: [
    {
      q: 'What is the difference between a zoning plan and a development plan?',
      a: 'The zoning plan says what an area may be used for. The development plan says how it may be built on, with which building lines, heights and layout.',
    },
    {
      q: 'Where do I find the development plan for my plot?',
      a: 'In Vienna on the city map “Flächenwidmungs- und Bebauungsplan”. In the other states from the municipality. The state maps there mainly show the zoning.',
    },
    {
      q: 'Is there a development plan for every plot?',
      a: 'No. Many states require one only where it is needed to order development. Where it is missing, other rules apply, in Lower Austria for instance detached buildings in building classes I and II.',
    },
    {
      q: 'Can you depart from a development plan?',
      a: 'In Vienna for individual projects under § 69 of the building code, if the plan’s aims are not undermined and there is a comprehensible benefit. Other states have their own exception rules.',
    },
  ],
};

export default {
  checked: '2026-12-25',
  related: [
    'glossary/bauklasse',
    'glossary/geschossflaechenzahl',
    'glossary/einreichplan',
    'glossary/abstandsflaechen',
    'glossary/ris',
    'state/wien',
    'state/niederoesterreich',
  ],
  sources: [
    {
      title: 'Bauordnung für Wien',
      passage: '§§ 4, 5, 8, 69, 70a',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrW&Gesetzesnummer=20000006',
    },
    {
      title: 'NÖ Raumordnungsgesetz 2014',
      passage: '§§ 29, 30',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001080',
    },
    {
      title: 'NÖ Bauordnung 2014',
      passage: '§ 54',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrNO&Gesetzesnummer=20001079',
    },
    {
      title: 'Oö. Raumordnungsgesetz 1994',
      passage: '§§ 31, 32',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrOO&Gesetzesnummer=10000370',
    },
    {
      title: 'Steiermärkisches Raumordnungsgesetz 2010',
      passage: '§§ 40, 41',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrStmk&Gesetzesnummer=20000069',
    },
    {
      title: 'Steiermärkisches Baugesetz',
      passage: '§ 18',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrStmk&Gesetzesnummer=20000070',
    },
    {
      title: 'Salzburger Raumordnungsgesetz 2009',
      passage: '§§ 50 bis 53',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrSbg&Gesetzesnummer=20000615',
    },
    {
      title: 'Tiroler Raumordnungsgesetz 2022',
      passage: '§§ 29, 54',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrT&Gesetzesnummer=20000910',
    },
    {
      title: 'Vorarlberger Raumplanungsgesetz',
      passage: '§ 28',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrVbg&Gesetzesnummer=20000653',
    },
    {
      title: 'Kärntner Raumordnungsgesetz 2021',
      passage: '§ 47',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrK&Gesetzesnummer=20000386',
    },
    {
      title: 'Burgenländisches Raumplanungsgesetz 2019',
      passage: '§§ 23, 45',
      edition: 'Fassung vom 25.12.2026',
      url: 'https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=LrBgld&Gesetzesnummer=20001224',
    },
    {
      title: 'Stadt Wien, Plan lesen und Plan verstehen',
      passage: 'Zeichenerklärung und Zeichensprache Bebauungsplan',
      edition: 'abgerufen am 25.12.2026',
      url: 'https://www.wien.gv.at/pdf/ma21/plan-lesen-verstehen.pdf',
    },
    {
      title: 'Stadt Wien, Flächenwidmungs- und Bebauungsplan',
      edition: 'abgerufen am 25.12.2026',
      url: 'https://www.wien.gv.at/flaechenwidmung/public/',
    },
    {
      title: 'Land Niederösterreich, Karten und Geoinformationen',
      edition: 'abgerufen am 25.12.2026',
      url: 'https://noe.gv.at/noe/Karten-Geoinformationen/Top_Themen.html',
    },
    {
      title: 'Land Oberösterreich, DORIS',
      edition: 'abgerufen am 25.12.2026',
      url: 'https://www.doris.at/',
    },
    {
      title: 'Land Steiermark, GIS Steiermark',
      edition: 'abgerufen am 25.12.2026',
      url: 'https://www.landesentwicklung.steiermark.at/gis-steiermark',
    },
    {
      title: 'Land Kärnten, KAGIS',
      edition: 'abgerufen am 25.12.2026',
      url: 'https://kagis.ktn.gv.at/',
    },
    {
      title: 'Land Salzburg, SAGIS',
      edition: 'abgerufen am 25.12.2026',
      url: 'https://www.salzburg.gv.at/themen/salzburg/sagis',
    },
    {
      title: 'Land Tirol, Flächenwidmungsplan',
      edition: 'abgerufen am 25.12.2026',
      url: 'https://www.tirol.gv.at/bauen-wohnen/raumordnung/oertliche-raumordnung/flaechenwidmungsplan/',
    },
    {
      title: 'Land Vorarlberg, Vorarlberg Atlas',
      edition: 'abgerufen am 25.12.2026',
      url: 'https://vorarlberg.at/atlas',
    },
    {
      title: 'Burgenland, GeoDaten Servicestelle',
      edition: 'abgerufen am 25.12.2026',
      url: 'https://geodaten.bgld.gv.at/',
    },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
