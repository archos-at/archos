import { computeNeeds } from '@/lib/project-intake/needs'
import { locationRegisterFor, type LocationRegisterInput } from '@/lib/project-intake/location-register'
import type { IntakeMode, IntakeView, LocationRegisterView } from '@/lib/project-intake/types'
import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import { emptyProjectProfile } from '@/lib/project-profile/patch-engine'
import type { ProjectPrimitiveValue, ProjectProfile } from '@/lib/project-profile/types'
import type { StoredRuleset } from '@/lib/base-knowledge/rulesets/select'
import { FIXTURE_LOCATION, INTAKE_CLOSING, INTAKE_READING, INTAKE_READY, OPEN_PHASE } from './project-intake'
import registerSnapshot from './project-setup-questions.registers.json'

const AT = '2026-10-20T08:00:00.000Z'

function profileOf(
  facts: Record<string, ProjectPrimitiveValue>,
  suggestions: Record<string, ProjectPrimitiveValue> = {},
  unknowns: string[] = []
): ProjectProfile {
  const profile = emptyProjectProfile()
  for (const [key, value] of Object.entries(facts)) {
    profile.facts[key] = { value, confidence: 'confirmed', source: 'onboarding', updatedAt: AT }
  }
  for (const [key, value] of Object.entries(suggestions)) {
    profile.assumptions[key] = { value, status: 'unconfirmed', reason: 'gelesen', source: 'agent_suggested', updatedAt: AT }
  }
  profile.unknowns.push(...unknowns)
  return profile
}

interface RegisterInput {
  profile: ProjectProfile
  location: LocationRegisterInput['location']
  mode?: IntakeMode
}

export function registerOf(
  { profile, location, mode = 'active' }: RegisterInput,
  records: readonly StoredRuleset[]
): LocationRegisterView {
  const needs = computeNeeds(profile, projectIntakeDefinitionV1, { mode, dismissed: [], records })
  return locationRegisterFor({ profile, location, mode, needs, records })
}

const VIENNA_STOREY_ADDITION = {
  country: 'at',
  federal_state: 'vienna',
  work_type: ['extension', 'conversion'],
  'building_type@bldg1': 'building',
  'construction_status@bldg1': 'existing',
  'uses@bldg1': ['residential'],
}

export const REGISTER_INPUTS = {
  ready: { profile: profileOf(VIENNA_STOREY_ADDITION, { zoning: 'residential', development_plan: 'yes' }), location: FIXTURE_LOCATION },
  typedAddress: { profile: profileOf({ site_address: 'Hauptstraße 4, 3420 Kritzendorf', country: 'at' }), location: null },
  closing: { profile: profileOf({ work_type: ['new_build'] }), location: null, mode: 'closing' },
  done: {
    profile: profileOf(
      { ...VIENNA_STOREY_ADDITION, plot_register_number: 'EZ 1234, KG Hernals', 'heritage_protection@bldg1': 'no' },
      { zoning: 'residential', development_plan: 'yes', hazard_zones: ['none'], noise_situation: 'road' },
      ['plot_area']
    ),
    location: FIXTURE_LOCATION,
  },
} as const satisfies Record<string, RegisterInput>

const snapshotOf = (name: keyof typeof REGISTER_INPUTS): LocationRegisterView => registerSnapshot[name] as LocationRegisterView

const REGISTER_READY = snapshotOf('ready')

export const QUESTIONS_READY: IntakeView = { ...INTAKE_READY, locationRegister: REGISTER_READY }

export const QUESTIONS_UNREADABLE: IntakeView = {
  ...QUESTIONS_READY,
  questions: QUESTIONS_READY.questions.map((need, index) =>
    index === 0
      ? {
          ...need,
          unreadable: [
            { fileName: 'EP_Plankopf_Einreichung.pdf', reason: 'failed' },
            { fileName: 'Baubeschreibung_Scan.pdf', reason: 'partial' },
          ],
        }
      : need
  ),
}

export const QUESTIONS_TYPED_ADDRESS: IntakeView = {
  ...INTAKE_READY,
  location: null,
  questions: [],
  openQuestions: [OPEN_PHASE],
  locationRegister: snapshotOf('typedAddress'),
}

export const QUESTIONS_READING: IntakeView = { ...INTAKE_READING, locationRegister: REGISTER_READY }

export const QUESTIONS_CLOSING: IntakeView = {
  ...INTAKE_CLOSING,
  location: null,
  locationRegister: snapshotOf('closing'),
}

export const QUESTIONS_DONE: IntakeView = {
  ...INTAKE_READY,
  contradictions: [],
  questions: [],
  openQuestions: [],
  locationRegister: snapshotOf('done'),
}

export const QUESTIONS_FIXTURES = {
  ready: QUESTIONS_READY,
  unreadable: QUESTIONS_UNREADABLE,
  'typed-address': QUESTIONS_TYPED_ADDRESS,
  reading: QUESTIONS_READING,
  closing: QUESTIONS_CLOSING,
  done: QUESTIONS_DONE,
} as const satisfies Record<string, IntakeView>

export type QuestionsFixtureName = keyof typeof QUESTIONS_FIXTURES
