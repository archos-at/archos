import type { ProjectLaw } from '@/lib/base-knowledge/wire/project-law'
import type { DerivationReview, IntakeView, Suggestion, SuggestionGroup } from '@/lib/project-intake/types'
import {
  DERIVATION_OPEN,
  DERIVATION_READY,
  fromDocument,
  INTAKE_READY,
  SUGGESTION_CLASS,
  SUGGESTION_ESCAPE_LEVEL,
  SUGGESTION_STOREYS,
  SUGGESTION_PHASE,
  SUGGESTION_UNITS,
} from './project-intake'

const OIB_PAGE = 'https://www.oib.or.at/kernaufgaben/oib-richtlinien/'

export const LAW_VIENNA: ProjectLaw = {
  gate: 'core',
  uses: [
    { workId: 'work:at-wien-bo', editionId: 'edition:at-wien-bo-2023', role: 'binding', qualifier: null, title: 'Bauordnung für Wien', designation: 'BO für Wien', editionLabel: 'LGBl. Nr. 37/2023', applicability: null, sourceUrl: null },
    { workId: 'work:oib-rl-2', editionId: 'edition:oib-rl-2-2023', role: 'binding', qualifier: null, title: 'Brandschutz', designation: 'OIB-RL 2', editionLabel: '2023', applicability: null, sourceUrl: OIB_PAGE },
    {
      workId: 'work:oib-rl-2-2',
      editionId: 'edition:oib-rl-2-2-2023',
      role: 'binding',
      qualifier: null,
      title: 'Brandschutz bei Garagen, überdachten Stellplätzen und Parkdecks',
      designation: 'OIB-RL 2.2',
      editionLabel: '2023',
      applicability: { verdict: 'applies', basis: ['uses'], open: [], provision: 'OIB-Richtlinie 2.2 (Ausgabe Mai 2023): Anwendungsbereich' },
      sourceUrl: OIB_PAGE,
    },
    {
      workId: 'work:oib-rl-2-3',
      editionId: 'edition:oib-rl-2-3-2023',
      role: 'binding',
      qualifier: null,
      title: 'Brandschutz bei Gebäuden mit einem Fluchtniveau von mehr als 22 m',
      designation: 'OIB-RL 2.3',
      editionLabel: '2023',
      applicability: { verdict: 'check', basis: [], open: ['escape_level_m'], provision: null },
      sourceUrl: OIB_PAGE,
    },
    { workId: 'work:oib-rl-4', editionId: 'edition:oib-rl-4-2023', role: 'binding', qualifier: null, title: 'Nutzungssicherheit und Barrierefreiheit', designation: 'OIB-RL 4', editionLabel: '2023', applicability: null, sourceUrl: OIB_PAGE },
    { workId: 'work:oenorm-b-1600', editionId: 'edition:oenorm-b-1600-2017', role: 'guidance', qualifier: null, title: 'Barrierefreies Bauen', designation: 'ÖNORM B 1600', editionLabel: '2017', applicability: null, sourceUrl: null },
    { workId: 'work:oib-erl-2', editionId: 'edition:oib-erl-2-2023', role: 'interpretation', qualifier: null, title: 'Erläuternde Bemerkungen zu OIB-Richtlinie 2', designation: 'OIB-RL 2 Erläuterungen', editionLabel: '2023', applicability: null, sourceUrl: null },
  ],
  factLabels: { uses: 'Nutzungen', escape_level_m: 'Fluchtniveau' },
  referenceDate: { date: '2024-11-14', basis: 'filed_on' },
}

const confirm = (item: Suggestion): Suggestion => ({ ...item, state: 'confirmed', alternatives: [], decisive: false })

export const SUGGESTION_ESCAPE_LEVEL_CORROBORATED: Suggestion = {
  ...SUGGESTION_ESCAPE_LEVEL,
  evidence: [
    ...SUGGESTION_ESCAPE_LEVEL.evidence,
    fromDocument('Baubeschreibung.pdf', 2, 'Das Fluchtniveau des obersten Geschoßes liegt bei 18,40 m.'),
  ],
}

const withItems = (groups: readonly SuggestionGroup[], replace: (item: Suggestion) => Suggestion): SuggestionGroup[] =>
  groups.map((group) => ({ ...group, items: group.items.map(replace) }))

const REVIEW_GROUPS = withItems(INTAKE_READY.groups, (item) =>
  item.key === SUGGESTION_ESCAPE_LEVEL.key ? SUGGESTION_ESCAPE_LEVEL_CORROBORATED : item
)

export const PROFILE_REVIEW: IntakeView = {
  ...INTAKE_READY,
  groups: REVIEW_GROUPS,
  applicableLaw: LAW_VIENNA,
}

const READER = { you: true, name: 'Anna Erste' }
const MIA = { you: false, name: 'Mia Huber' }
const DECIDED = new Set([SUGGESTION_STOREYS.key, SUGGESTION_ESCAPE_LEVEL.key, SUGGESTION_UNITS.key])

const CLASS_CONFIRMED: DerivationReview = {
  ...DERIVATION_READY,
  inputs: DERIVATION_READY.inputs.map((input) => ({ ...input, suggested: input.key.startsWith('building_type') })),
  suggestion: confirm(SUGGESTION_CLASS),
}

export const PROFILE_CONFIRMED: IntakeView = {
  ...PROFILE_REVIEW,
  counts: { ...PROFILE_REVIEW.counts, contradictions: 0, decisiveOpen: 0, suggested: 3 },
  contradictions: [],
  questions: [],
  groups: withItems(REVIEW_GROUPS, (item) => {
    if (item.key === SUGGESTION_PHASE.key) return { ...item, confirmedBy: MIA }
    return DECIDED.has(item.key) ? { ...confirm(item), confirmedBy: item.key === SUGGESTION_UNITS.key ? MIA : READER } : item
  }),
  derivations: [CLASS_CONFIRMED],
  buildings: [{ id: 'bldg1', name: 'Bauwerk 1' }],
}

const ESCAPE_LEVEL_HIGH: Suggestion = {
  ...SUGGESTION_ESCAPE_LEVEL,
  value: 24.6,
  display: '24.6 m',
  state: 'confirmed',
  decisive: false,
  evidence: [fromDocument('E-02 Schnitt A-A.pdf', 1, 'Fluchtniveau +24,60 m über Gelände')],
}

export const PROFILE_HIGH_RISE: IntakeView = {
  ...PROFILE_CONFIRMED,
  groups: withItems(PROFILE_CONFIRMED.groups, (item) => (item.key === ESCAPE_LEVEL_HIGH.key ? ESCAPE_LEVEL_HIGH : item)),
  derivations: [
    {
      ...DERIVATION_READY,
      value: null,
      highRise: true,
      inputs: DERIVATION_READY.inputs.map((input) =>
        input.key === ESCAPE_LEVEL_HIGH.key ? { ...input, value: 24.6, suggested: false } : input
      ),
      suggestion: null,
    },
    DERIVATION_OPEN,
  ],
  buildings: [
    { id: 'bldg1', name: 'Bauwerk 1' },
    { id: 'bldg2', name: 'Bauwerk 2' },
  ],
}

export const PROFILE_CLASS_SHIFT: IntakeView = {
  ...PROFILE_REVIEW,
  derivations: [
    {
      ...DERIVATION_READY,
      value: 4,
      inputs: [
        { key: 'building_type@bldg1', value: 'building', suggested: false },
        { key: 'storeys_above_ground@bldg1', value: 4, suggested: true },
        { key: 'escape_level_m@bldg1', value: 9.2, suggested: true },
        { key: 'use_units@bldg1', value: 12, suggested: true },
        { key: 'building_position@bldg1', value: 'attached', suggested: false },
      ],
      shift: {
        existing: { value: 3, highRise: false },
        crossed: [
          { key: 'storeys_above_ground@bldg1', existing: 3, planned: 4, limit: 3 },
          { key: 'escape_level_m@bldg1', existing: 6.4, planned: 9.2, limit: 7 },
        ],
      },
      suggestion: null,
    },
  ],
}

export const PROFILE_HIGH_RISE_SHIFT: IntakeView = {
  ...PROFILE_REVIEW,
  derivations: [
    {
      ...DERIVATION_READY,
      value: null,
      highRise: true,
      inputs: [
        { key: 'building_type@bldg1', value: 'building', suggested: false },
        { key: 'storeys_above_ground@bldg1', value: 8, suggested: true },
        { key: 'escape_level_m@bldg1', value: 23, suggested: true },
      ],
      shift: {
        existing: { value: 5, highRise: false },
        crossed: [{ key: 'escape_level_m@bldg1', existing: 20, planned: 23, limit: 22 }],
      },
      suggestion: null,
    },
  ],
}

export const PROFILE_SEVERAL_BUILDINGS: IntakeView = {
  ...PROFILE_HIGH_RISE,
  buildings: [
    { id: 'bldg1', name: 'Haus A, Turm' },
    { id: 'bldg2', name: 'Haus B, Hoftrakt' },
  ],
}

export const PROFILE_PROPOSED_BUILDINGS: IntakeView = {
  ...PROFILE_REVIEW,
  proposedBuildings: [
    {
      id: 'proposal-0b7c8f5e-1d1e-4c39-9d2c-3f0f6c1a2b3c',
      name: 'Haus A – Turm',
      evidence: { kind: 'document', fileName: 'Baubeschreibung_Testgasse.pdf', page: 1, quote: 'Haus A – Turm: 9 Obergeschoße, 1 Untergeschoß, Fluchtniveau 25,0 m' },
      values: 5,
    },
    {
      id: 'proposal-1b7c8f5e-1d1e-4c39-9d2c-3f0f6c1a2b3c',
      name: 'Haus B – Hofhaus',
      evidence: { kind: 'document', fileName: 'Baubeschreibung_Testgasse.pdf', page: 1, quote: 'Haus B – Hofhaus: 3 Obergeschoße, Fluchtniveau 7,0 m' },
      values: 4,
    },
  ],
}

export const PROFILE_SITE_UNKNOWN: IntakeView = { ...PROFILE_REVIEW, applicableLaw: { gate: 'site_unknown', uses: [], factLabels: {} } }

export const PROFILE_UNCURATED: IntakeView = {
  ...PROFILE_REVIEW,
  applicableLaw: {
    gate: 'open',
    uses: [
      { workId: 'work:at-wien-bo', editionId: null, role: 'binding', qualifier: 'uncurated', title: 'Bauordnung für Wien', designation: 'BO für Wien', editionLabel: null, applicability: null, sourceUrl: null },
      { workId: 'work:oib-rl-2', editionId: 'edition:oib-rl-2-2023', role: 'information', qualifier: null, title: 'Brandschutz', designation: 'OIB-RL 2', editionLabel: '2023', applicability: null, sourceUrl: null },
    ],
    factLabels: {},
    referenceDate: { date: '2026-12-08', basis: 'today' },
  },
}

export const PROFILE_NOT_ENTITLED: IntakeView = { ...PROFILE_REVIEW, applicableLaw: { gate: 'not_entitled', uses: [], factLabels: {} } }

export const PROFILE_READONLY: IntakeView = { ...PROFILE_REVIEW, canDecide: false, canComplete: false }

export const PROFILE_LAW_NAMES: IntakeView = {
  ...PROFILE_REVIEW,
  applicableLaw: {
    ...LAW_VIENNA,
    uses: [
      ...LAW_VIENNA.uses.slice(0, 2),
      { workId: 'work:oib-begriffsbestimmungen', editionId: 'edition:oib-begriffsbestimmungen-2025', role: 'binding', qualifier: null, title: 'Begriffsbestimmungen', designation: null, editionLabel: 'Ausgabe September 2025', applicability: null, sourceUrl: OIB_PAGE },
      { workId: 'work:oib-zitierte-normen', editionId: 'edition:oib-zitierte-normen-2025', role: 'guidance', qualifier: null, title: 'Zitierte Normen und sonstige technische Regelwerke', designation: null, editionLabel: 'Ausgabe September 2025', applicability: null, sourceUrl: OIB_PAGE },
      { workId: 'work:eu-cpr', editionId: 'edition:eu-cpr-305-2011', role: 'binding', qualifier: null, title: 'Bauproduktenverordnung', designation: 'Verordnung (EU) Nr. 305/2011', editionLabel: 'Verordnung (EU) Nr. 305/2011', applicability: null, sourceUrl: null },
      { workId: 'work:eu-epbd', editionId: 'edition:eu-epbd-2024', role: 'binding', qualifier: null, title: 'Richtlinie über die Gesamtenergieeffizienz von Gebäuden', designation: 'Richtlinie (EU) 2024/1275', editionLabel: 'Richtlinie (EU) 2024/1275', applicability: null, sourceUrl: null },
    ],
  },
}

export const PROFILE_EVERY_INPUT: IntakeView = {
  ...PROFILE_REVIEW,
  derivations: [
    {
      ...DERIVATION_READY,
      value: 4,
      inputs: [
        { key: 'building_type@bldg1', value: 'building', suggested: false },
        { key: 'storeys_above_ground@bldg1', value: 4, suggested: false },
        { key: 'escape_level_m@bldg1', value: 9.2, suggested: false },
        { key: 'gfa_above_ground@bldg1', value: 1500, suggested: false },
        { key: 'use_units@bldg1', value: 12, suggested: false },
        { key: 'units_over_400@bldg1', value: 'no', suggested: false },
        { key: 'building_position@bldg1', value: 'attached', suggested: false },
        { key: 'access_three_sides@bldg1', value: true, suggested: false },
        { key: 'uses@bldg1', value: ['residential', 'office'], suggested: false },
      ],
    },
  ],
}

export const PROFILE_STEP_FIXTURES = {
  lawNames: PROFILE_LAW_NAMES,
  review: PROFILE_REVIEW,
  confirmed: PROFILE_CONFIRMED,
  highRise: PROFILE_HIGH_RISE,
  classShift: PROFILE_CLASS_SHIFT,
  highRiseShift: PROFILE_HIGH_RISE_SHIFT,
  severalBuildings: PROFILE_SEVERAL_BUILDINGS,
  proposedBuildings: PROFILE_PROPOSED_BUILDINGS,
  siteUnknown: PROFILE_SITE_UNKNOWN,
  notEntitled: PROFILE_NOT_ENTITLED,
  uncurated: PROFILE_UNCURATED,
  readonly: PROFILE_READONLY,
  everyInput: PROFILE_EVERY_INPUT,
} as const

export type ProfileStepFixtureName = keyof typeof PROFILE_STEP_FIXTURES
