import type { KnowledgeCopy, KnowledgeEntry } from '../../lib/knowledge';

const de: KnowledgeCopy = {
  title: 'Barrierefreiheit im Bau: Pflichten, Maße',
  description:
    'Barrierefreiheit im Bau in Österreich: welche Gebäude sie brauchen, die Maße der OIB-Richtlinie 4, anpassbarer Wohnbau und das Gleichstellungsgesetz.',
  name: 'Barrierefreiheit',
  heading: 'Barrierefreiheit im Bauwesen.',
  answer:
    'Barrierefrei ist ein Bauwerk, wenn Kinder, ältere Menschen und Menschen mit Behinderungen es in der allgemein üblichen Weise, ohne besondere Erschwernis und grundsätzlich ohne fremde Hilfe nutzen können. Welche Gebäude das erfüllen müssen, legt jedes Bundesland selbst fest. Die Maße dafür stehen in der OIB-Richtlinie 4.',
  drawing:
    'Schnitt durch ein Wohnhaus: rot der stufenlose Weg von der Straße durch den Eingang und den Aufzug bis in eine Wohnung.',
  blocks: [
    {
      kind: 'passage',
      title: 'Die Definition im Wortlaut.',
      intro: 'So lautet sie in den OIB-Begriffsbestimmungen der Ausgaben April 2019, Mai 2023 und September 2025.',
      quote:
        'Barrierefrei im Sinne der OIB-Richtlinie 4 sind bauliche Anlagen, wenn sie für Kinder, ältere Menschen und Menschen mit Behinderungen in der allgemein üblichen Weise, ohne besondere Erschwernis und grundsätzlich ohne fremde Hilfe zugänglich und nutzbar sind.',
      quoteLang: 'de',
      cite: [0],
    },
    {
      kind: 'table',
      title: 'Welche Gebäude barrierefrei sein müssen.',
      intro:
        'Die Richtlinie 4 überlässt diese Frage ausdrücklich dem Landesrecht. Alle neun Länder erfassen ohne Besucherschwelle Bauten von Behörden, Schulen, Gesundheitseinrichtungen, Banken, Arztpraxen, Apotheken, öffentliche Toiletten und Geschäfte, mindestens jene für den täglichen Bedarf. Sie unterscheiden sich bei sonstigen öffentlich zugänglichen Bauten und vor allem im Wohnbau.',
      head: ['Land und Stelle', 'Sonstige allgemein zugängliche Bauten', 'Wohnbau'],
      rows: [
        [
          '[Wien](state/wien), § 115 Bauordnung',
          'Jedes Bauwerk mit Aufenthaltsräumen, sonst ab 50 Besucher:innen oder Kund:innen; Sportstätten und Kirchen immer',
          'Alle Bauwerke mit Aufenthaltsräumen. Ausgenommen sind Häuser mit einer Wohnung, Häuser bis 7,50 m Gebäudehöhe mit höchstens zwei Wohnungen und einem Geschoß für Betrieb oder Geschäft, Reihenhäuser und Kleingartenhäuser. Bei Wohngebäuden bis zwei Hauptgeschoße folgt daraus keine Aufzugspflicht.',
        ],
        [
          '[Niederösterreich](state/niederoesterreich), § 46 NÖ Bauordnung 2014',
          'ab 120',
          'Bei mehr als zwei Wohnungen je Stiegenhaus sind die allgemeinen Bereiche barrierefrei. Bis drei oberirdische Geschoße müssen bei 3 bis 5 Wohnungen eine, bei 6 bis 8 zwei, bei 9 bis 12 drei und darüber alle barrierefrei oder anpassbar sein. Bei mehr als drei Geschoßen alle.',
        ],
        [
          '[Oberösterreich](state/oberoesterreich), § 31 Oö. Bautechnikgesetz 2013',
          'ab 50; außerdem Betriebs- und Bürogebäude, Gaststätten mit mehr als 25 Plätzen, Beherbergungen mit mehr als 20 Betten, Kultur- und Sportstätten, Garagen über 1.000 m²',
          'Mehr als drei Wohnungen, außer in verdichteter Flachbauweise: Wohnungen anpassbar, allgemeine Teile barrierefrei.',
        ],
        [
          '[Steiermark](state/steiermark), § 76 Stmk. Baugesetz',
          'ab 50 gleichzeitig Anwesenden',
          'Neubauten und Nutzungsänderungen mit mehr als drei Wohnungen: anpassbarer Wohnbau.',
        ],
        [
          '[Kärnten](state/kaernten), § 39 Kärntner Bauvorschriften',
          'ab 50',
          'Mehr als vier Wohneinheiten, ausgenommen Reihenhäuser: stufenlos erreichbarer Eingang. Mehr als zehn: auch Wege und Türbreiten, Wohnungen anpassbar.',
        ],
        [
          '[Salzburg](state/salzburg), § 31 Bautechnikgesetz 2015',
          'ab 50',
          'Mehr als neun Wohnungen: stufenloser Eingang, Wege und Türbreiten; mindestens 30 % der Wohnungen barrierefrei.',
        ],
        [
          '[Tirol](state/tirol), § 29 Technische Bauvorschriften 2026',
          'ab 50; Handels- und Dienstleistungsbetriebe immer',
          'Wohnanlagen, das sind nach § 2 Tiroler Bauordnung Gebäude mit mehr als sechs Wohnungen: Teile für Besucher:innen barrierefrei, Wohnungen anpassbar. Reihenhäuser sind ausgenommen.',
        ],
        [
          '[Vorarlberg](state/vorarlberg), §§ 34 und 35 Bautechnikverordnung',
          'ab 75; außerdem Garagen mit mehr als 50 Einstellplätzen',
          'Aufzugspflicht ab vier Geschoßen und mehr als zehn Wohneinheiten je Erschließungseinheit. Dann müssen mindestens 80 % der Wohnungen stufenlos erreichbar und ein Sanitärraum mit Wendekreis 1,50 m oder anpassbar sein.',
        ],
        [
          '[Burgenland](state/burgenland), § 30 Bauverordnung 2008',
          'ab 50; Veranstaltungsstätten, Hotels, Gaststätten und Bäder immer',
          'Wohnheime und Wohnhäuser im Sinn des Wohnbauförderungsgesetzes, für die um Förderung angesucht werden soll.',
        ],
      ],
      note: 'Die Tabelle kürzt die Gesetze auf die Schwellen. Für Zubauten, Umbauten und Nutzungsänderungen hat jedes Land eigene Regeln.',
      cite: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
    },
    {
      kind: 'rows',
      title: 'Die wichtigsten Maße der OIB-Richtlinie 4.',
      intro:
        'Sie gelten dort, wo barrierefrei zu bauen ist. Die Punktnummern sind jene der Ausgabe Mai 2023. Die Zahlen stimmen mit April 2019 überein, soweit nicht anders vermerkt. Alle Maße sind Fertigmaße.',
      rows: [
        {
          key: 'Eingang (2.1.1)',
          value: 'Mindestens ein Eingang, der Haupteingang oder einer in dessen Nähe, ist stufenlos erreichbar.',
        },
        {
          key: 'Aufzug (2.1.5 und 2.3.1)',
          value:
            'Niveauunterschiede brauchen Rampen oder zusätzlich zur [Stiege](glossary/stiege) einen Aufzug; bei nicht mehr als zwei Geschoßen genügt eine Hebeeinrichtung mit geschlossenem Lastträger. Fahrkorb mindestens 1,10 m breit und 1,40 m tief, Schiebetüren mit 90 cm lichter Breite, Wendekreis 1,50 m vor den Schachttüren.',
        },
        {
          key: 'Rampe (2.2.2 und 2.4.4)',
          value:
            'Höchstens 6 % Längsgefälle, kein Quergefälle, Handläufe und Radabweiser auf beiden Seiten, mindestens 1,20 m lichte Breite. Am Anfang und Ende 1,20 m ebene Fläche, Zwischenpodeste spätestens alle 10 m; bei Richtungsänderung um mehr als 45 Grad sind die Flächen 1,50 m lang.',
        },
        {
          key: 'Gänge (2.4.1 und 2.4.2)',
          value:
            'Hauptgänge mindestens 1,20 m; bei höchstens drei Wohnungen und in Reihenhäusern genügen 1,00 m. In allgemein zugänglichen Hauptgängen, die durch Türen getrennt werden, ein Wendekreis von 1,50 m; diese Regel steht erst in der Ausgabe 2023.',
        },
        {
          key: 'Türen (2.7.1 und 2.9.1 bis 2.9.3)',
          value:
            'Nutzbare Durchgangslichte mindestens 80 cm, bei mehrflügeligen Türen am Gehflügel. In barrierefreien Wohngebäuden vom Haupteingang bis einschließlich Wohnungstür 90 cm. Auf beiden Seiten Anfahrbereiche, an der Drückerseite 50 cm über die Lichte hinaus, oder automatisches Öffnen. In Wohnungen gilt das nur für die Wohnungstür, die Türen zu Sanitärräumen und zu einem Aufenthaltsraum.',
        },
        {
          key: 'Toilette (7.1)',
          value:
            'Mindestens 2,15 × 1,65 m, Tür nicht nach innen öffnend und von außen entriegelbar. Am WC ein Wendekreis von 1,50 m, seitlich mindestens 90 cm, davor 1,20 m. Das unterfahrbare Handwaschbecken ist mindestens 35 cm tief (2019: 35 bis 45 cm).',
        },
        { key: 'Bad mit WC und Dusche (7.2.2)', value: 'Ein kombinierter Sanitärraum mit Toilette, Waschbecken und Dusche hat mindestens 5,00 m².' },
        {
          key: 'Balkon und Terrasse (7.3)',
          value:
            'Wendekreis 1,50 m, Schwelle bei mindestens einer Tür höchstens 3 cm. In Wohnungen genügt ein solcher Freibereich, der Wendekreis darf dabei abweichen.',
        },
        {
          key: 'Stellplatz (Tabelle 2)',
          value: '3,50 × 5,00 m bei Senkrecht- und Schrägparken, 3,50 × 6,50 m längs. Darin 2,30 m Stellplatz und 1,20 m zum Ein- und Aussteigen.',
        },
      ],
      cite: [1],
    },
    {
      kind: 'passage',
      title: 'Anpassbarer Wohnbau.',
      intro:
        'In barrierefreien Wohngebäuden sind die allgemeinen Bereiche barrierefrei und die Wohnungen anpassbar auszuführen (Punkt 7.4.1). Was anpassbar heißt, sagt Punkt 7.4.2.',
      quote:
        'Anpassbare Wohnungen müssen so errichtet werden, dass die Anforderungen an die Barrierefreiheit (z.B. Raumeinteilung und Ausstattung der Sanitärräume, Breite der Gänge, Anfahrbereiche oder Türen, die automatisch geöffnet werden können, Errichtung eines Treppenschrägaufzuges mit Rollstuhlplattform in mehrgeschoßigen Wohnungen, Zugang zu Freibereichen, Freilauftürschließer oder kraftunterstützende Antriebe bei Wohnungseingangstüren) bei Bedarf durch bauliche Änderungen leicht erfüllt werden können. Tragende Bauteile sowie Absturzsicherungen bei Freibereichen sind so auszuführen, dass diese bei einer Anpassung nicht verändert werden müssen. Eine Änderung der Elektro- und Sanitärinstallationen darf nur in einem geringfügigen Ausmaß erforderlich sein.',
      quoteLang: 'de',
      cite: [1],
    },
    {
      kind: 'rows',
      title: 'Welche Ausgabe und welche Norm gilt.',
      rows: [
        {
          key: 'Ausgabe Mai 2023',
          value:
            'Wien, Niederösterreich, Oberösterreich, Kärnten, Salzburg und Tirol. Wien übernimmt die Punkte 2.1.5 und 2.1.6 nicht und regelt Aufzüge selbst (§ 111 Bauordnung). In Oberösterreich gilt die Aufzugspflicht aus Punkt 2.1.5 nicht für Wohngebäude, innen dürfen Rampen bis 5 m Länge in begründeten Fällen 10 % steil sein und Punkt 2.4.2 gilt nicht (§ 4 Abs. 2 Oö. Bautechnikverordnung). Tirol übernimmt die Punkte 2.1.1 und 2.1.5 nicht und regelt Eingang und Höhenunterschiede selbst in § 29 Abs. 3.',
        },
        {
          key: 'Ausgabe April 2019',
          value:
            'Steiermark, Vorarlberg und Burgenland. Vorarlberg weicht bei Aufzug, Abstellraumtüren und Stiegenpodesten ab (§ 35 Bautechnikverordnung).',
        },
        {
          key: 'ÖNORM B 1600',
          value:
            'Die Richtlinie 4 nennt sie nicht, und das Dokument der zitierten Normen (Ausgaben 2019, 2023 und 2025) führt sie nicht. Die Maße oben stehen in der Richtlinie selbst. Ob ein Vertrag oder eine Förderung die Norm verlangt, ist gesondert zu prüfen.',
        },
      ],
      cite: [1, 2, 4, 10, 12, 14, 15],
    },
    {
      kind: 'rows',
      title: 'Zubau und Umbau: die Erleichterungen.',
      intro:
        'Punkt 7.7 erlaubt Abweichungen, wenn die Anforderung aus technischen Gründen, wegen der kulturhistorischen Bedeutung oder nur mit unverhältnismäßigem Aufwand nicht erfüllbar ist.',
      rows: [
        { key: 'Eingang', value: 'Die barrierefreie Erschließung darf über einen gekennzeichneten Nebeneingang führen.' },
        { key: 'Stiege', value: 'Treppenschrägaufzüge mit Rollstuhlplattform dürfen auch mehr als zwei Geschoße überwinden.' },
        { key: 'Rampe', value: 'Bis 10 % Längsgefälle, die Handläufe müssen nicht weitergeführt werden.' },
        { key: 'Aufzug', value: 'Der Fahrkorb darf kleiner als 1,10 × 1,40 m sein.' },
      ],
      cite: [1],
    },
    {
      kind: 'text',
      title: 'Das Gleichstellungsrecht gilt daneben.',
      paragraphs: [
        'Das Bundes-Behindertengleichstellungsgesetz verbietet unmittelbare und mittelbare Diskriminierung auf Grund einer Behinderung (§ 4). Mittelbar kann auch ein Merkmal eines gestalteten Lebensbereichs benachteiligen (§ 5 Abs. 2), also auch ein Gebäude.',
        'Eine mittelbare Diskriminierung liegt nicht vor, wenn die Beseitigung rechtswidrig oder unverhältnismäßig wäre. Dann ist trotzdem eine maßgebliche Verbesserung anzustreben (§ 6). Wer verletzt ist, hat Anspruch auf Ersatz des Vermögensschadens und eine Entschädigung (§ 9). Vor einer Klage steht ein Schlichtungsverfahren beim Sozialministeriumservice.',
        'Das Gesetz gilt seit 2006. Für Gebäude mit Baubewilligung vor 2006 galt bis Ende 2015 eine Übergangsregel (§ 19 Abs. 2). Die Baubewilligung allein schützt seither nicht mehr.',
      ],
      cite: [3],
    },
  ],
  product:
    '{name} nimmt Bundesland, Gebäudeklasse und Nutzungen aus dem Projekt und beantwortet Fragen zur Barrierefreiheit mit Fundstellen, die im Original aufgehen. Ob ein Plan genügt, entscheidet die Behörde.',
  faq: [
    {
      q: 'Welche Gebäude müssen barrierefrei sein?',
      a: 'Das bestimmt das jeweilige Bundesland. Überall gilt die Pflicht ohne Schwelle für Behörden, Schulen, Gesundheitseinrichtungen, Banken, Arztpraxen, Apotheken, öffentliche Toiletten und Geschäfte des täglichen Bedarfs. Sonstige allgemein zugängliche Bauten werden meist ab 50 Besucher:innen erfasst, in Vorarlberg ab 75 und in Niederösterreich ab 120. In Wien trifft sie jedes Bauwerk mit Aufenthaltsräumen, ausgenommen kleine Wohnbauten. Im Wohnbau sind die Schwellen verschieden.',
    },
    {
      q: 'Wie breit muss eine barrierefreie Tür sein?',
      a: 'Die nutzbare Durchgangslichte muss nach OIB-Richtlinie 4 mindestens 80 cm betragen. In barrierefreien Wohngebäuden sind es vom Haupteingang bis einschließlich der Wohnungseingangstüren 90 cm.',
    },
    {
      q: 'Wie steil darf eine barrierefreie Rampe sein?',
      a: 'Höchstens 6 % Längsgefälle ohne Quergefälle. In Oberösterreich dürfen Rampen innen bis 5 m Länge in begründeten Fällen 10 % steil sein. Bei Zubauten und Umbauten darf das Gefälle unter den Voraussetzungen des Punktes 7.7 bis zu 10 % betragen.',
    },
    {
      q: 'Gilt die ÖNORM B 1600?',
      a: 'Die OIB-Richtlinie 4 verweist nicht auf sie. Verbindlich sind die Maße der Richtlinie, soweit ein Land sie für verbindlich erklärt. Ein Vertrag oder eine Förderung kann die Norm zusätzlich verlangen.',
    },
    {
      q: 'Was bedeutet anpassbarer Wohnbau?',
      a: 'Die Wohnung ist so gebaut, dass sie bei Bedarf mit geringem Aufwand barrierefrei wird. Tragende Bauteile und Absturzsicherungen bleiben dabei unverändert, Elektro- und Sanitärinstallationen müssen nur geringfügig geändert werden.',
    },
    {
      q: 'Muss ein bestehendes Gebäude barrierefrei werden?',
      a: 'Das Baurecht greift vor allem bei Zubauten, Umbauten und Nutzungsänderungen. Unabhängig davon kann das Behindertengleichstellungsgesetz Ansprüche geben, wenn eine Barriere diskriminiert und ihre Beseitigung zumutbar ist.',
    },
  ],
};

const en: KnowledgeCopy = {
  title: 'Accessibility in Austrian buildings',
  description:
    'Accessibility (Barrierefreiheit) in Austria: which buildings need it, the dimensions in OIB Guideline 4, adaptable housing and federal equality law.',
  name: 'Accessibility',
  heading: 'Accessibility in building.',
  answer:
    'A structure is accessible (barrierefrei) if children, older people and people with disabilities can reach and use it in the usual way, without particular difficulty and generally without help. Each federal state decides which buildings must meet this. The dimensions are set out in Austrian OIB Guideline 4.',
  drawing: 'Section through a residential building, in red the step-free way from the street through the entrance and the lift into a flat.',
  blocks: [
    {
      kind: 'passage',
      title: 'The definition in its wording.',
      intro: 'Our translation of the German definition in the OIB definitions, editions April 2019, May 2023 and September 2025.',
      quote:
        'Accessible within the meaning of OIB Guideline 4 are structures which children, older people and people with disabilities can reach and use in the usual way, without particular difficulty and generally without help from others.',
      quoteLang: 'en',
      cite: [0],
    },
    {
      kind: 'table',
      title: 'Which buildings have to be accessible.',
      intro:
        'Guideline 4 expressly leaves this question to state law. All nine states cover, with no visitor threshold, buildings of public authorities, schools, health facilities, banks, doctors’ practices, pharmacies, public toilets and shops, at least those for daily goods. They differ on other buildings open to the public and above all on housing.',
      head: ['State and clause', 'Other buildings open to the public', 'Housing'],
      rows: [
        [
          '[Vienna](state/wien), section 115 Building Code',
          'every structure with habitable rooms, otherwise from 50 visitors or customers; sports venues and churches always',
          'All structures with habitable rooms. Exempt are houses with one flat, houses up to 7.50 m building height with at most two flats and one storey in business use, terraced houses and allotment houses. For residential buildings with up to two main storeys this creates no duty to install a lift.',
        ],
        [
          '[Lower Austria](state/niederoesterreich), section 46 Building Code 2014',
          'from 120',
          'With more than two flats per stair core, common areas are accessible. Up to three storeys above ground, 3 to 5 flats need one, 6 to 8 two, 9 to 12 three and more than 12 all accessible or adaptable. With more than three storeys, all.',
        ],
        [
          '[Upper Austria](state/oberoesterreich), section 31 Building Technology Act 2013',
          'from 50; also business and office buildings, restaurants with more than 25 seats, lodging with more than 20 beds, cultural and sports venues, garages over 1,000 m²',
          'More than three flats, except dense low-rise: flats adaptable, common parts accessible.',
        ],
        [
          '[Styria](state/steiermark), section 76 Building Act',
          'from 50 people present at once',
          'New buildings and changes of use with more than three flats: adaptable housing.',
        ],
        [
          '[Carinthia](state/kaernten), section 39 Building Regulations',
          'from 50',
          'More than four units, except terraced houses: step-free entrance. More than ten: also routes and door widths, flats adaptable.',
        ],
        [
          '[Salzburg](state/salzburg), section 31 Building Technology Act 2015',
          'from 50',
          'More than nine flats: step-free entrance, routes and door widths; at least 30 % of flats accessible.',
        ],
        [
          '[Tyrol](state/tirol), section 29 Technical Building Regulations 2026',
          'from 50; trade and service businesses always',
          'Residential complexes, meaning buildings with more than six flats under section 2 of the Building Code: parts for visitors accessible, flats adaptable. Terraced houses are exempt.',
        ],
        [
          '[Vorarlberg](state/vorarlberg), sections 34 and 35 Building Technology Ordinance',
          'from 75; also garages with more than 50 spaces',
          'A lift is required from four storeys and more than ten units per stair core. At least 80 % of the flats must then be step-free and one sanitary room must have a 1.50 m turning circle or be adaptable.',
        ],
        [
          '[Burgenland](state/burgenland), section 30 Building Ordinance 2008',
          'from 50; event venues, hotels, restaurants and baths always',
          'Homes and residential buildings within the meaning of the housing subsidy act for which a subsidy is to be applied for.',
        ],
      ],
      note: 'The table reduces the acts to their thresholds. Each state has its own rules for extensions, conversions and changes of use.',
      cite: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
    },
    {
      kind: 'rows',
      title: 'The main dimensions of OIB Guideline 4.',
      intro:
        'They apply where a building must be accessible. Clause numbers are those of the May 2023 edition. The figures match April 2019 unless noted. All dimensions are finished dimensions.',
      rows: [
        {
          key: 'Entrance (2.1.1)',
          value: 'At least one entrance, the main entrance or one near it, can be reached without steps.',
        },
        {
          key: 'Lift (2.1.5 and 2.3.1)',
          value:
            'Differences in level need ramps, or a passenger lift in addition to [stairs](glossary/stiege); with no more than two storeys a lifting device with an enclosed carrier is enough. Lift car at least 1.10 m wide and 1.40 m deep, sliding doors with 90 cm clear width, a 1.50 m turning circle in front of the shaft doors.',
        },
        {
          key: 'Ramp (2.2.2 and 2.4.4)',
          value:
            'At most 6 % longitudinal slope, no cross fall, handrails and wheel guards on both sides, at least 1.20 m clear width. Level areas of 1.20 m at top and bottom, intermediate landings at least every 10 m; where the direction turns by more than 45 degrees these areas are 1.50 m long.',
        },
        {
          key: 'Corridors (2.4.1 and 2.4.2)',
          value:
            'Main corridors at least 1.20 m; 1.00 m is enough with at most three flats and in terraced houses. In commonly accessible main corridors divided by doors, a 1.50 m turning circle; this rule appears only in the 2023 edition.',
        },
        {
          key: 'Doors (2.7.1 and 2.9.1 to 2.9.3)',
          value:
            'Usable clear width at least 80 cm, measured at the active leaf of double doors. In accessible residential buildings 90 cm from the main entrance to and including the flat doors. Manoeuvring space on both sides, extending 50 cm beyond the clear width on the handle side, or automatic opening. Inside flats this applies only to the flat entrance door and the doors to sanitary rooms and to one habitable room.',
        },
        {
          key: 'Toilet (7.1)',
          value:
            'At least 2.15 × 1.65 m, door not opening inwards and unlockable from outside. At the WC a 1.50 m turning circle, at least 90 cm to one side and 1.20 m in front. The wheelchair-friendly hand washbasin is at least 35 cm deep (2019: 35 to 45 cm).',
        },
        { key: 'Bathroom with WC and shower (7.2.2)', value: 'A combined sanitary room with WC, washbasin and shower has at least 5.00 m².' },
        {
          key: 'Balcony and terrace (7.3)',
          value:
            'Turning circle 1.50 m, threshold at at least one door at most 3 cm. In flats one such outdoor area is enough, and the turning circle may differ.',
        },
        {
          key: 'Parking space (table 2)',
          value: '3.50 × 5.00 m for perpendicular and angled parking, 3.50 × 6.50 m parallel. That is 2.30 m for the car and 1.20 m to get in and out.',
        },
      ],
      cite: [1],
    },
    {
      kind: 'passage',
      title: 'Adaptable housing.',
      intro:
        'In accessible residential buildings the common areas are accessible and the flats adaptable (clause 7.4.1). Clause 7.4.2 says what adaptable means. Our translation.',
      quote:
        'Adaptable flats must be built so that the requirements for accessibility (for example layout and fittings of the sanitary rooms, width of corridors, manoeuvring areas or doors that can be opened automatically, installation of a stair lift with a wheelchair platform in flats on several storeys, access to outdoor areas, free-swing door closers or power-assisted drives at flat entrance doors) can easily be met by building alterations when needed. Load-bearing parts and fall protection at outdoor areas must be built so that they do not have to be changed during an adaptation. Changes to electrical and plumbing installations may only be needed to a minor extent.',
      quoteLang: 'en',
      cite: [1],
    },
    {
      kind: 'rows',
      title: 'Which edition and which standard apply.',
      rows: [
        {
          key: 'May 2023 edition',
          value:
            'Vienna, Lower Austria, Upper Austria, Carinthia, Salzburg and Tyrol. Vienna does not adopt clauses 2.1.5 and 2.1.6 and regulates lifts itself (§ 111 of the building code). In Upper Austria the lift duty of clause 2.1.5 does not apply to residential buildings, indoor ramps up to 5 m long may be 10 % steep in justified cases and clause 2.4.2 does not apply (§ 4(2) Oö. Bautechnikverordnung). Tyrol does not adopt clauses 2.1.1 and 2.1.5 and regulates entrance and level differences itself in section 29(3).',
        },
        {
          key: 'April 2019 edition',
          value:
            'Styria, Vorarlberg and Burgenland. Vorarlberg departs on lifts, storeroom doors and stair landings (section 35 of the ordinance).',
        },
        {
          key: 'ÖNORM B 1600',
          value:
            'Guideline 4 does not mention it, and the list of cited standards (2019, 2023 and 2025 editions) does not include it. The dimensions above are in the guideline itself. Whether a contract or a subsidy requires the standard has to be checked separately.',
        },
      ],
      cite: [1, 2, 4, 10, 12, 14, 15],
    },
    {
      kind: 'rows',
      title: 'Extensions and conversions: the reliefs.',
      intro:
        'Clause 7.7 allows departures where a requirement cannot be met for technical reasons, because of cultural and historical significance or only with disproportionate effort.',
      rows: [
        { key: 'Entrance', value: 'The accessible route may lead through a signposted side entrance.' },
        { key: 'Stairs', value: 'Stair lifts with a wheelchair platform may also serve more than two storeys.' },
        { key: 'Ramp', value: 'Slopes of up to 10 %, and the handrails need not be extended.' },
        { key: 'Lift', value: 'The car may be smaller than 1.10 × 1.40 m.' },
      ],
      cite: [1],
    },
    {
      kind: 'text',
      title: 'Equality law applies alongside.',
      paragraphs: [
        'The Federal Disability Equality Act (Bundes-Behindertengleichstellungsgesetz) forbids direct and indirect discrimination because of a disability (section 4). A feature of a designed environment can discriminate indirectly (section 5(2)), so a building can too.',
        'There is no indirect discrimination if removing the barrier would be unlawful or disproportionate. A material improvement must still be sought (section 6). A person affected is entitled to compensation for financial loss and personal impairment (section 9). Before a court action comes a conciliation procedure at the Sozialministeriumservice.',
        'The act has applied since 2006. For buildings permitted before 2006 a transitional rule ran until the end of 2015 (section 19(2)). Since then the building permit alone no longer protects.',
      ],
      cite: [3],
    },
  ],
  product:
    '{name} takes the state, building class and uses from the project and answers questions on accessibility with citations that open in the original. Whether a plan is sufficient is for the authority to decide.',
  faq: [
    {
      q: 'Which buildings have to be accessible?',
      a: 'Each federal state decides. Everywhere the duty covers, with no threshold, public authorities, schools, health facilities, banks, doctors’ practices, pharmacies, public toilets and shops for daily goods. Other buildings open to the public are mostly covered from 50 visitors, in Vorarlberg from 75 and in Lower Austria from 120. In Vienna it covers every structure with habitable rooms, apart from small residential buildings. The thresholds for housing differ.',
    },
    {
      q: 'How wide must an accessible door be?',
      a: 'Under OIB Guideline 4 the usable clear width must be at least 80 cm. In accessible residential buildings it is 90 cm from the main entrance to and including the flat doors.',
    },
    {
      q: 'How steep may an accessible ramp be?',
      a: 'At most 6 % longitudinal slope without cross fall. In Upper Austria indoor ramps up to 5 m long may reach 10 % in justified cases. For extensions and conversions the slope may reach 10 % on the conditions of clause 7.7.',
    },
    {
      q: 'Does ÖNORM B 1600 apply?',
      a: 'OIB Guideline 4 does not refer to it. The dimensions of the guideline are binding where a state makes them so. A contract or a subsidy can require the standard in addition.',
    },
    {
      q: 'What is adaptable housing?',
      a: 'The flat is built so that it can be made accessible with little effort when needed. Load-bearing parts and fall protection stay as they are, and electrical and plumbing installations need only minor changes.',
    },
    {
      q: 'Does an existing building have to be made accessible?',
      a: 'Building law mainly takes hold at extensions, conversions and changes of use. Separately, the Disability Equality Act can give claims where a barrier discriminates and removing it is reasonable.',
    },
  ],
};

const ris = (abfrage: string, number: string) =>
  `https://www.ris.bka.gv.at/GeltendeFassung.wxe?Abfrage=${abfrage}&Gesetzesnummer=${number}`;
const oib = 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/';
const fassung = 'Fassung vom 25.12.2026';

export default {
  checked: '2026-12-25',
  related: ['glossary/stiege', 'glossary/fluchtweg', 'glossary/oib-richtlinien', 'state/wien', 'state/niederoesterreich', 'state/steiermark'],
  sources: [
    { title: 'OIB-Richtlinien: Begriffsbestimmungen', passage: 'Barrierefreiheit', edition: 'Ausgaben April 2019, Mai 2023 und September 2025', url: oib },
    { title: 'OIB-Richtlinie 4', passage: 'Punkte 0, 2 und 7, Tabelle 2', edition: 'Ausgaben April 2019 und Mai 2023', url: oib },
    { title: 'OIB-Richtlinien: Zitierte Normen und sonstige technische Regelwerke', edition: 'Ausgaben 2019, 2023 und 2025', url: oib },
    { title: 'Bundes-Behindertengleichstellungsgesetz', passage: '§§ 4, 5, 6, 9, 14, 19', edition: fassung, url: ris('Bundesnormen', '20004228') },
    { title: 'Bauordnung für Wien', passage: '§§ 111, 115', edition: fassung, url: ris('LrW', '20000006') },
    { title: 'NÖ Bauordnung 2014', passage: '§ 46', edition: fassung, url: ris('LrNO', '20001079') },
    { title: 'Oö. Bautechnikgesetz 2013', passage: '§ 31', edition: fassung, url: ris('LrOO', '20000726') },
    { title: 'Steiermärkisches Baugesetz', passage: '§ 76', edition: fassung, url: ris('LrStmk', '20000070') },
    { title: 'Kärntner Bauvorschriften', passage: '§ 39', edition: fassung, url: ris('LrK', '10000103') },
    { title: 'Salzburger Bautechnikgesetz 2015', passage: '§ 31', edition: fassung, url: ris('LrSbg', '20001000') },
    { title: 'Tiroler Technische Bauvorschriften 2026', passage: '§ 29 und OIB-Richtlinie 4', edition: fassung, url: ris('LrT', '20000634') },
    { title: 'Tiroler Bauordnung 2022', passage: '§ 2 Abs. 5', edition: fassung, url: ris('LrT', '20000911') },
    { title: 'Vorarlberger Bautechnikverordnung', passage: '§§ 34, 35', edition: fassung, url: ris('LrVbg', '20000735') },
    { title: 'Burgenländische Bauverordnung 2008', passage: '§ 30', edition: fassung, url: ris('LrBgld', '20000684') },
    { title: 'Oö. Bautechnikverordnung 2013', passage: '§ 4 Abs. 2', edition: fassung, url: ris('LrOO', '20000727') },
    { title: 'Wiener Bautechnikverordnung 2023', passage: '§ 1', edition: fassung, url: ris('LrW', '20000702') },
  ],
  de,
  en,
} satisfies KnowledgeEntry;
