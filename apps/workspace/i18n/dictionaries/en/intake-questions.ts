import { PRODUCT_NAME } from '@/lib/brand'

export interface StageWords {
  title: string
  description?: string
}

export interface QuestionWords {
  label: string
  why?: string
  help?: string
  hint?: string
  group?: string
  placeholder?: string
  options?: Readonly<Record<string, string>>
}

const OPEN = 'not decided yet'
const NONE = 'none'
const CALENDAR_DAY = 'A calendar day as YYYY-MM-DD.'

export const intakeStageWords: Readonly<Record<string, StageWords>> = {
  A: { title: 'Project basics', description: 'Key data, site and type of project.' },
  B: {
    title: 'Plot and zoning',
    description: 'Zoning, the core of the development plan, site risks and servicing. Every value can be left open on its own.',
  },
  C: {
    title: 'Buildings',
    description:
      'For each building: new or existing, the existing state where there is one, then the target geometry. The target geometry always describes the state after all works; the building class is derived from it.',
  },
  D: {
    title: 'Uses',
    description: 'The mix of uses per building. Each chosen use creates a zone with general and use-specific figures.',
  },
  E: {
    title: 'Building services and energy',
    description: 'Heat supply, solar power, ventilation and fire protection systems per building.',
  },
  F: {
    title: 'Procedures and special law',
    description: 'Permit procedures, funding and special topics. Most of it is prefilled; confirm it here.',
  },
  G: {
    title: 'Project context',
    description: 'Free text for everything the assistant should know beyond the figures. All fields are optional: the more context, the better.',
  },
  I: {
    title: 'Project documents',
    description: `Everything that already exists. ${PRODUCT_NAME} bases every answer about this project on these documents, and tells you what is still missing.`,
  },
  H: {
    title: 'Summary',
    description: `Your answers at a glance. Check everything before the project profile goes to ${PRODUCT_NAME}.`,
  },
}

export const intakeQuestionWords: Readonly<Record<string, QuestionWords>> = {
  A1: { label: 'Project name', placeholder: 'e.g. Quellenstraße housing' },
  A2_adr: {
    label: 'Address / municipality',
    placeholder: 'Street, postal code and town',
    why: 'Local rules follow from the municipality, such as district heating areas or protection zones.',
  },
  A2_country: {
    label: 'Country',
    help: 'In which country is the project?',
    why: 'The site decides which laws and guidelines apply to this project. The questions and rules for Germany are still being adapted.',
    options: { at: 'Austria (AT)', de: 'Germany (DE)', ch: 'Switzerland (CH)', other: 'Another country' },
  },
  A2_land: {
    label: 'Federal state',
    why: 'Decides which state laws are used for the site.',
    options: {
      vienna: 'Vienna',
      lower_austria: 'Lower Austria',
      upper_austria: 'Upper Austria',
      styria: 'Styria',
      carinthia: 'Carinthia',
      salzburg: 'Salzburg',
      tyrol: 'Tyrol',
      vorarlberg: 'Vorarlberg',
      burgenland: 'Burgenland',
      outside_austria: 'Outside Austria',
    },
  },
  site_details: {
    label: 'Country and region',
    help: 'Country and region or city, e.g. “Bavaria, Germany”, to place the law that applies.',
  },
  A4: {
    label: 'Current project phase',
    why: 'Sets how exact answers have to be: early on, estimates are offered; before the submission you are reminded of estimates that are still open.',
    options: {
      basic_evaluation: 'Basic evaluation',
      preliminary_design: 'Preliminary design',
      design: 'Design',
      submission_planning: 'Permit drawings',
      execution_planning: 'Construction drawings',
      tendering: 'Tendering and award',
      construction: 'Construction',
      completion_handover: 'Completion and handover',
      existing_operation: 'Existing building in use',
    },
  },
  A5: {
    label: 'Type of project (as a whole)',
    why: 'Decides which questions and topics matter for this project at all.',
    options: {
      new_build: 'New building',
      extension: 'Extension',
      conversion: 'Conversion',
      refurbishment: 'Refurbishment',
      change_of_use: 'Change of use',
      demolition: 'Demolition',
      external_works: 'External works',
    },
  },
  P_filed_on: {
    label: 'Submitted on',
    why: `The day of the submission is the reference date: the law in force on that day applies. ${CALENDAR_DAY}`,
  },
  P_decided_on: {
    label: 'Permit dated',
    why: `The date of the building permit. “pending” while the authority has not decided. ${CALENDAR_DAY}`,
  },
  P_works_started_on: {
    label: 'Start of construction',
    why: `The day the building works began. “not_started” while nothing is being built. ${CALENDAR_DAY}`,
  },
  B0_ez: {
    label: 'Land register number and cadastral municipality',
    placeholder: 'e.g. EZ 1234, KG 01503 Hernals',
    why: 'Identifies the plot. The land register, the zoning and the hazard zones can then be looked up for exactly this plot.',
  },
  B0_flaeche: { label: 'Plot area', why: 'The reference for the building density and the buildable area.' },
  B1: {
    label: 'Zoning (category)',
    why: 'Helps to judge whether the planned use is possible on this site at all.',
    options: {
      residential: 'residential area',
      mixed: 'mixed-use area',
      core: 'central area',
      commercial: 'commercial or industrial area',
      special: 'special area',
      green_special: 'green land with special zoning',
      other: 'other',
      open: OPEN,
    },
  },
  B1_text: {
    label: 'Zoning in its original wording or your own words',
    placeholder: 'e.g. W II g 12m, or describe it freely',
  },
  B2: { label: 'Is there a development plan?' },
  B2_upl: {
    label: 'File the development plan',
    why: `The plan is the source for the height class, the building pattern, the density and the building lines. ${PRODUCT_NAME} can then refer to it.`,
  },
  B3_hoehe: {
    label: 'Height class or permitted building height',
    why: 'Height limits from the state building code; the basis for checking whether the design is permissible.',
  },
  B3_weise: {
    label: 'Building pattern',
    options: { open: 'open', semi_detached: 'semi-detached', closed: 'closed', undecided: OPEN },
  },
  B3_dichte: { label: 'Building density (floor area ratio, site coverage or buildable area)', placeholder: 'e.g. 1.5' },
  'B3_flucht': { label: 'Do building lines or limits restrict the project?' },
  B3_bes: {
    label: 'Special provisions, protection zone included',
    placeholder: 'e.g. protection zone, roof rules, greening duty',
  },
  B3_stellplatz: { label: 'Parking regulation (if there is one)', placeholder: 'e.g. 1 parking space per dwelling' },
  B4: {
    label: 'Site risks and protected assets',
    why: 'These can bring restrictions or further procedures; the assistant keeps them in view.',
    options: {
      flood_hq30: '30-year flood',
      flood_hq100: '100-year flood',
      torrent_yellow: 'Torrent or avalanche, yellow zone',
      torrent_red: 'Torrent or avalanche, red zone',
      landslide: 'Landslide or rockfall',
      contaminated_land: 'Contaminated or suspected land',
      tree_stock: 'Protected trees',
      protected_area: 'Nature or landscape reserve',
      none: NONE,
      open: OPEN,
    },
  },
  B5: {
    label: 'Noise at the site',
    why: 'Noise usually affects what windows and external walls must achieve; exact levels follow with the noise report.',
    options: {
      quiet: 'quiet',
      urban: 'usual for a city',
      road: 'busy road',
      rail: 'railway',
      air: 'aircraft',
      commercial: 'commercial noise',
      open: OPEN,
    },
  },
  B6: {
    label: 'Is the plot fully serviced (sewer, water, power, access)?',
    why: 'Shows whether the project has to deal with connections or access.',
    options: { yes: 'yes', partial: 'partly', no: 'no', open: OPEN },
  },
  B7: {
    label: 'District heating',
    why: 'Some areas require a connection; it also matters for the choice of heat supply.',
    options: {
      available: 'available',
      connection_area: 'connection area (connection may be mandatory)',
      unavailable: 'not available',
      open: OPEN,
    },
  },
  B8: {
    label: 'Will you build against a neighbouring building or close to the boundary?',
    why: 'Close to the boundary, distances and fire protection between buildings matter more.',
  },
  C1: {
    label: 'Type of structure',
    why: 'Far fewer requirements apply to very small and other structures.',
    options: {
      building: 'Building',
      small: 'Very small building (up to 15 m²)',
      other: 'Other structure (canopy, retaining wall, advertising sign …)',
    },
  },
  C2: {
    label: 'New or existing building?',
    why: 'Existing buildings have their own questions, because different rules partly apply to them.',
    options: { new_build: 'New building', existing: 'Existing building' },
  },
  CB1: {
    group: 'The building today',
    label: 'Year the existing building was built (approx.)',
    placeholder: 'e.g. 1962',
    why: 'The age shows which rules applied then and what is still protected today.',
  },
  CB2: {
    label: 'Previous use',
    placeholder: 'e.g. house, warehouse, office building',
    why: 'A change of use can bring further requirements.',
  },
  CB3: {
    label: 'Is the building listed?',
    why: 'A listed building has its own procedure, and partly easier terms for other requirements.',
  },
  CB4: {
    label: 'Planned works on the existing building',
    why: 'The type of works decides which requirements apply to the existing building at all.',
    options: {
      envelope_refurbishment: 'Refurbishment of the building envelope',
      interior_conversion: 'Conversion inside',
      storey_addition: 'Added storeys',
      extension: 'Extension',
      change_of_use: 'Change of use',
      core_refurbishment: 'Refurbishment down to the structure',
      partial_demolition: 'Partial demolition',
    },
  },
  CB5: {
    label: 'Will the works affect the load-bearing structure?',
    why: 'Works on the structure need separate attention, structurally and in the procedure.',
  },
  CB6: {
    label: 'Major renovation (more than 25 % of the building envelope)?',
    why: 'Above a certain extent, stricter energy requirements apply.',
  },
  CB7_og: {
    label: 'Today: storeys above ground',
    why: 'Comparing today with the target shows which parts count more as new building and which stay protected.',
  },
  CB7_ug: { label: 'Today: storeys below ground' },
  CB7_bgf: { label: 'Today: gross floor area of the storeys above ground' },
  CB7_fn: { label: 'Today: escape level' },
  C3: {
    group: 'Target state, after all works',
    label: 'Number of storeys above ground (target state)',
    why: 'One of the most important values for classifying the building; it also matters for the lift.',
    hint: 'Always the state AFTER all works: if three storeys become five, enter five.',
  },
  C4: { label: 'Number of storeys below ground (target state)' },
  C5: {
    label: 'Escape level (target state)',
    why: 'The key value for classifying the building; very tall buildings have rules of their own.',
    hint: 'The height difference between the finished floor of the highest storey above ground and the average level of the finished ground next to the building.',
  },
  C6: { label: 'Total gross floor area of the storeys above ground (target state)' },
  C7: { label: 'Number of units (dwellings and commercial units, target state)' },
  C8: {
    label: 'Are there single dwellings or commercial units with more than 400 m² gross floor area?',
    why: 'Helps to tell the building classes apart; asked only when the classification really needs it.',
  },
  C9: {
    label: 'Position of the building',
    options: { freestanding: 'detached', attached: 'attached', terraced: 'terraced house' },
  },
  C9_zugang: {
    label: 'Can the fire service reach at least three sides from the own plot or from public roads?',
    why: 'For detached buildings, this decides between building class 1 and 2 (OIB definitions).',
  },
  C10: {
    label: 'Structure / construction method (choose several if combined)',
    why: 'The construction method, timber above all, strongly affects the fire protection requirements. Please also describe combinations briefly.',
    options: {
      masonry_solid: 'Masonry / solid construction',
      reinforced_concrete: 'Reinforced concrete',
      timber: 'Timber',
      steel: 'Steel',
      open: OPEN,
    },
  },
  C10_text: {
    label: 'Describe the combination (optional)',
    placeholder: 'e.g. ground floor reinforced concrete, timber from the first floor up',
  },
  C11: {
    label: 'Heating and cooling',
    why: 'Energy requirements and the energy certificate mainly concern heated or cooled buildings.',
    options: {
      heated: 'heated',
      heated_cooled: 'heated and cooled',
      partly_conditioned: 'partly heated or cooled',
      unconditioned: 'neither heated nor cooled',
    },
  },
  C_GK_CONFIRM: {
    label: 'Building class',
    hint: `The building class follows from the escape level, the storeys, the area and the use, always for the target geometry. It is not set automatically here yet. While it is open, ${PRODUCT_NAME} asks before it cites a requirement that depends on the class.`,
  },
  D0: {
    label: 'Which uses does this building contain (target state)?',
    why: 'Each use brings its own topics and rules, from fire protection to special permits.',
    hint: 'Choose several; figures follow for each use.',
    options: {
      residential: 'Residential',
      office: 'Office / administration',
      retail: 'Retail',
      catering: 'Catering',
      lodging: 'Accommodation',
      assembly: 'Assembly / events',
      education: 'Education / childcare',
      healthcare: 'Health / care',
      production: 'Production / trade / storage',
      garage: 'Garage / parking',
      agriculture: 'Agriculture',
      technical: 'Technical / other',
    },
  },
  DX1: {
    label: 'Is the building (partly) open to the public?',
    why: 'Areas open to the public usually have to be accessible.',
  },
  DX2: {
    label: 'Is the building (partly) a workplace?',
    why: 'Workplaces also fall under the rules on the protection of employees.',
    hint: 'Prefilled from the uses (e.g. office, retail, production); confirm it here.',
  },
  D_fl: { label: 'Area of the zone (gross floor area)' },
  D_lage: {
    label: 'Position in the building',
    options: { above_ground: 'above ground', below_ground: 'below ground', both: 'both' },
  },
  D_we: { label: 'Number of dwellings' },
  D_wohnform: {
    label: 'Type of housing',
    options: { conventional: 'conventional', assisted: 'assisted living', care_home: 'residential home', student: 'student housing' },
  },
  D_an: { label: 'Most employees present at the same time' },
  D_vkf: { label: 'Sales area' },
  D_ekz: { label: 'Part of a shopping centre?' },
  D_plaetze: { label: 'Most seats / persons' },
  D_betten: { label: 'Number of guest beds' },
  D_pers: { label: 'Most persons present at the same time' },
  D_bildung: {
    label: 'Type of facility',
    options: { kindergarten: 'Kindergarten', school: 'School', university: 'University', after_school_care: 'After-school care' },
  },
  D_kinder: { label: 'Number of children / pupils' },
  D_gesund: {
    label: 'Type of facility',
    options: { practice: 'Medical practice', hospital: 'Hospital', nursing_home: 'Nursing home' },
  },
  D_gefstoffe: { label: 'Are hazardous substances stored or used?' },
  D_brandlast: { label: 'Use with a high fire load?' },
  D_stp: { label: 'Number of car parking spaces' },
  D_garagenlage: {
    label: 'Position',
    options: {
      underground: 'Underground garage',
      above_ground_enclosed: 'above ground, enclosed',
      covered_open: 'covered, open',
      open_air: 'open-air parking',
    },
  },
  D_garagenfl: { label: 'Usable area of the garage' },
  D_lade: { label: 'Charging points for electric cars planned?' },
  D_tiere: { label: 'Livestock?' },
  D_technik: { label: 'Short description', placeholder: 'e.g. transformer station, plant room' },
  E1: {
    label: 'Planned heat supply',
    why: 'Matters for the rules on renewable heat; for fossil systems in a new building, possible conflicts are pointed out.',
    options: {
      heat_pump: 'Heat pump',
      district_heating: 'District heating',
      biomass: 'Biomass',
      solar_hybrid: 'Solar hybrid',
      gas: 'Gas (existing buildings only)',
      open: OPEN,
    },
  },
  E2: {
    label: 'Other systems considered',
    why: 'Depending on the site, some systems have their own rules or funding.',
    options: {
      pv: 'Solar power',
      ventilation: 'mechanical ventilation',
      cooling: 'active cooling',
      infiltration: 'rainwater infiltration',
      none: NONE,
      open: OPEN,
    },
  },
  E3: {
    label: 'Fire protection systems considered',
    why: 'These systems are often part of the fire protection concept and have their own technical guidelines.',
    options: {
      fire_alarm: 'Fire alarm system',
      sprinkler: 'Sprinklers',
      smoke_extraction: 'Smoke and heat extraction',
      pressurisation: 'Pressurised ventilation',
      none: NONE,
      open: OPEN,
    },
  },
  E4: {
    label: 'Lift planned?',
    hint: 'Whether a lift is mandatory is later derived from the storeys and the state law and checked against this answer.',
  },
  E5: { label: 'Fireplaces / chimneys planned?' },
  F1: {
    label: 'Commercial operating facility?',
    why: 'Commercial facilities need a permit under trade law, alongside the building permit.',
    hint: 'To be prefilled from the uses.',
  },
  F2: {
    label: 'Environmental impact assessment',
    hint: 'Your answers are checked against the statutory thresholds (parking spaces, sales areas, urban development) to show whether an environmental impact assessment could be needed.',
  },
  F3: {
    label: 'Will a permit under water law probably be needed?',
    hint: 'Prefilled from the site risks (B4) and infiltration (E2).',
  },
  F4: {
    label: 'Are you aiming for funding or a certificate?',
    why: 'Funding and certificates often bring their own, partly stricter requirements.',
    options: {
      housing_subsidy: 'State housing subsidy',
      refurbishment_subsidy: 'Refurbishment subsidy',
      klimaaktiv: 'klimaaktiv',
      oegni_dgnb: 'ÖGNI / DGNB',
      leed_breeam: 'LEED / BREEAM',
      none: NONE,
      open: OPEN,
    },
  },
  F5: {
    label: 'Survey of pollutants / deconstruction concept needed?',
    why: 'In a demolition, pollutants and reuse need separate attention.',
  },
  G1: {
    label: 'Project description, design idea and surroundings',
    placeholder: 'What is the project in 3–10 sentences? Urban setting, concept, materials, what is special about the plot and the neighbourhood …',
  },
  G2: {
    label: 'The client’s goals and priorities',
    placeholder: 'Budget and schedule, sustainability, flexibility, special wishes …',
  },
  G3: {
    label: 'Known conflicts and risks',
    placeholder: 'Neighbours, early talks with authorities, technical risks, zoning conflicts …',
  },
  G4: {
    label: 'Special solutions, deviations and anything else',
    placeholder: 'Planned deviations (e.g. a fire protection concept with compensation) and anything else the assistant should know.',
  },
}
