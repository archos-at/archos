import type { ProjectIntakeDefinition, ProjectIntakeQuestion, ProjectIntakeStage } from '@/lib/project-profile/intake-types'
import { formatIntakeAnswer, labelForProfileKey } from '@/lib/project-profile/intake-vocabulary'
import type { ProjectAssumption, ProjectFact, ProjectProfile } from '@/lib/project-profile/types'
import { truncateGraphemes } from '@/lib/text/graphemes'
import type { ProjectIntakeRow } from '@/lib/db/schema/project-intakes'
import { gateNamesLaw, type ProjectLaw } from '@/lib/base-knowledge/wire/project-law'
import type { StoredRuleset } from '@/lib/base-knowledge/rulesets/select'
import { contradictingAlternatives } from './same-statement'
import { buildingsOf } from './buildings'
import { deriveAll, profileAsTheLawShows } from './derivation-view'
import { locationRegisterFor } from './location-register'
import { proposedBuildingsView } from './proposals'
import { BUILDING_CLASS_RULE, setupUnpublished } from './setup-scope'
import { profileKeyParts } from './profile-edits'
import { procedureDateKey, procedureDateOf, type ProcedureDateKey } from '@/lib/project-profile/intake-stages/project-basis'
import {
  MAX_INTAKE_NEEDS,
  MAX_DISPLAY_LENGTH,
  type DerivationReview,
  type IntakeCounts,
  type IntakeStart,
  type IntakeView,
  type Need,
  type ProcedureDateView,
  type ProcedureView,
  type ReadingProgress,
  type Suggestion,
  type SuggestionGroup,
  type SuggestionState,
} from './types'

interface KeyHome {
  stage: ProjectIntakeStage
  question: ProjectIntakeQuestion | null
}

function stageQuestions(stage: ProjectIntakeStage): ProjectIntakeQuestion[] {
  return [
    ...stage.questions,
    ...(stage.zoneCommon ?? []),
    ...Object.values(stage.zoneDefinitions ?? {}).flatMap((zone) => zone.questions),
  ]
}

export function keyHomes(definition: ProjectIntakeDefinition): Map<string, KeyHome> {
  const homes = new Map<string, KeyHome>()
  for (const stage of definition.stages) {
    for (const question of stageQuestions(stage)) {
      const written = /^\/facts\/([^/]+)/.exec(question.writesTo ?? '')?.[1]
      if (written && !homes.has(written)) homes.set(written, { stage, question })
      if (question.derives === BUILDING_CLASS_RULE && !homes.has(question.derives)) {
        homes.set(question.derives, { stage, question })
      }
    }
  }
  return homes
}

function displayOf(home: KeyHome, value: ProjectFact['value']): string {
  const { question } = home
  if (question?.derives === BUILDING_CLASS_RULE) return `GK ${String(value)}`
  return truncateGraphemes(question ? formatIntakeAnswer(question, value) : String(value), MAX_DISPLAY_LENGTH, '…')
}

/** Who looks at the view, and the names of the office for whoever else confirmed a value. */
export interface IntakeReader {
  userId: string
  names: ReadonlyMap<string, { name: string }>
}

const NOBODY: IntakeReader = { userId: '', names: new Map() }

function confirmedBy(entry: ProjectFact | ProjectAssumption, reader: IntakeReader): Suggestion['confirmedBy'] {
  const person = entry.evidence?.find((evidence) => evidence.kind === 'person')
  if (person?.kind !== 'person') return undefined
  return { you: person.userId === reader.userId, name: reader.names.get(person.userId)?.name.slice(0, 200) || null }
}

function stateOf(contradicted: boolean, confirmed: boolean): SuggestionState {
  if (contradicted) return 'contested'
  return confirmed ? 'confirmed' : 'suggested'
}

function suggestionOf(
  key: string,
  entry: ProjectFact | ProjectAssumption,
  confirmed: boolean,
  home: KeyHome,
  definition: ProjectIntakeDefinition,
  decisive: ReadonlySet<string>,
  reader: IntakeReader
): Suggestion {
  const { baseKey, buildingId } = profileKeyParts(key)
  const alternatives = contradictingAlternatives(key, entry)
  const label = home.question?.derives ? home.question.label : labelForProfileKey(definition, key)
  return {
    key,
    baseKey,
    buildingId: buildingId,
    label,
    value: entry.value,
    display: displayOf(home, entry.value),
    state: stateOf(alternatives.length > 0, confirmed),
    evidence: entry.evidence ?? [],
    alternatives,
    decisive: decisive.has(key),
    ...(confirmed ? { confirmedBy: confirmedBy(entry, reader) } : {}),
  }
}

function profileItems(
  profile: ProjectProfile,
  definition: ProjectIntakeDefinition,
  needs: readonly Need[],
  reader: IntakeReader = NOBODY
): Array<{ stage: string; item: Suggestion }> {
  const homes = keyHomes(definition)
  const decisive = new Set(needs.filter((need) => need.decisive).map((need) => need.key))
  const items: Array<{ stage: string; item: Suggestion }> = []
  const add = (key: string, entry: ProjectFact | ProjectAssumption, confirmed: boolean) => {
    const home = homes.get(profileKeyParts(key).baseKey)
    if (home) items.push({ stage: home.stage.id, item: suggestionOf(key, entry, confirmed, home, definition, decisive, reader) })
  }
  for (const [key, fact] of Object.entries(profile.facts)) add(key, fact, true)
  for (const [key, assumption] of Object.entries(profile.assumptions)) {
    if (!(key in profile.facts)) add(key, assumption, false)
  }
  return items
}

const isDerivedClass = (item: Suggestion) => item.baseKey === BUILDING_CLASS_RULE

export function suggestionGroups(
  profile: ProjectProfile,
  definition: ProjectIntakeDefinition,
  needs: readonly Need[],
  reader?: IntakeReader
): SuggestionGroup[] {
  const byStage = new Map<string, Suggestion[]>()
  for (const { stage, item } of profileItems(profile, definition, needs, reader)) {
    if (isDerivedClass(item)) continue
    byStage.set(stage, [...(byStage.get(stage) ?? []), item])
  }
  return definition.stages
    .filter((stage) => byStage.has(stage.id))
    .map((stage) => ({ stage: stage.id, title: stage.title, items: byStage.get(stage.id) ?? [] }))
}

function derivationReviews(
  profile: ProjectProfile,
  definition: ProjectIntakeDefinition,
  needs: readonly Need[],
  lawWithheld: boolean,
  records: readonly StoredRuleset[]
): DerivationReview[] {
  const classes = new Map(
    profileItems(profile, definition, needs)
      .filter(({ item }) => isDerivedClass(item))
      .map(({ item }) => [item.key, item])
  )
  return deriveAll(profile, definition, { lawWithheld, records }).map((derivation) => ({
    ...derivation,
    suggestion: classes.get(`${BUILDING_CLASS_RULE}@${derivation.buildingId}`) ?? null,
  }))
}

function contestedItems(
  profile: ProjectProfile,
  definition: ProjectIntakeDefinition,
  needs: readonly Need[]
): Suggestion[] {
  const order = new Map(definition.stages.map((stage, index) => [stage.id, index]))
  return profileItems(profile, definition, needs)
    .filter(({ item }) => item.state === 'contested')
    .sort((a, b) => (order.get(a.stage) ?? 0) - (order.get(b.stage) ?? 0))
    .map(({ item }) => item)
}

export function intakeCounts(
  profile: ProjectProfile,
  definition: ProjectIntakeDefinition,
  needs: readonly Need[],
  documentsRead: number
): IntakeCounts {
  return {
    documentsRead,
    suggested: Object.values(profile.assumptions).filter((entry) => entry.source === 'agent_suggested').length,
    contradictions: contestedItems(profile, definition, needs).length,
    decisiveOpen: needs.filter((need) => need.decisive && need.state === 'open').length,
  }
}

export interface IntakeViewInput {
  row: ProjectIntakeRow
  profile: ProjectProfile
  definition: ProjectIntakeDefinition
  needs: readonly Need[]
  records: readonly StoredRuleset[]
  unreadDocuments: number
  canDecide: boolean
  canComplete: boolean
  start?: IntakeStart
  readingDocuments?: { readable: readonly ReadingDocument[]; unread: readonly ReadingDocument[] }
  applicableLaw?: ProjectLaw
  reader?: IntakeReader
}

const iso = (value: Date | string | null | undefined): string | null =>
  value ? new Date(value).toISOString() : null

function procedureDateView(profile: ProjectProfile, base: ProcedureDateKey): ProcedureDateView {
  const key = procedureDateKey(base)
  const shown = (value: unknown): string | null => (typeof value === 'string' ? value.slice(0, 20) : null)
  const fact = profile.facts[key]
  if (fact) return { key, value: shown(fact.value), state: 'confirmed' }
  if (profile.unknowns.includes(key)) return { key, value: null, state: 'unknown' }
  const assumption = profile.assumptions[key]
  if (assumption) return { key, value: shown(assumption.value), state: 'suggested' }
  return { key, value: null, state: 'open' }
}

export function procedureView(profile: ProjectProfile): ProcedureView {
  return {
    filedOn: procedureDateView(profile, 'filed_on'),
    decidedOn: procedureDateView(profile, 'decided_on'),
    worksStartedOn: procedureDateView(profile, 'works_started_on'),
  }
}

export function buildIntakeView(input: IntakeViewInput): IntakeView {
  const { row, definition, needs } = input
  const lawWithheld = input.applicableLaw ? !gateNamesLaw(input.applicableLaw.gate) : false
  const profile = profileAsTheLawShows(input.profile, definition, input.applicableLaw?.gate ?? null)
  const groups = suggestionGroups(profile, definition, needs, input.reader)
  const contradictions = contestedItems(profile, definition, needs)
  const questions = needs.filter((need) => need.decisive && need.state === 'open').slice(0, MAX_INTAKE_NEEDS)
  const openQuestions = needs
    .filter((need) => !need.decisive && need.state === 'open' && procedureDateOf(need.key) === null)
    .slice(0, MAX_INTAKE_NEEDS)
  const counts = intakeCounts(profile, definition, needs, row.documentsRead.length)
  return {
    projectId: row.projectId,
    status: row.status,
    mode: row.mode,
    description: row.description ?? null,
    location: row.location ?? null,
    closing: row.closing ?? null,
    counts: { ...counts, unreadDocuments: input.unreadDocuments },
    readingStartedAt: iso(row.startedAt),
    readingFinishedAt: iso(row.finishedAt),
    summary: row.summary ?? null,
    contradictions,
    questions,
    openQuestions,
    groups,
    derivations: derivationReviews(profile, definition, needs, lawWithheld, input.records),
    buildings: buildingsOf(profile, definition).map(({ id, name }) => ({ id, name: name.slice(0, 200) })),
    proposedBuildings: proposedBuildingsView(row.proposedBuildings),
    canDecide: input.canDecide,
    canComplete: input.canComplete,
    ...(input.applicableLaw ? { applicableLaw: input.applicableLaw } : {}),
    procedure: procedureView(input.profile),
    locationRegister: locationRegisterFor({ profile, location: row.location ?? null, mode: row.mode, needs, records: input.records }),
    setupPublished: !setupUnpublished(profile, input.records),
    ...(row.setupStep ? { setupStep: row.setupStep } : {}),
    ...(input.start ? { start: input.start } : {}),
    readingProgress: readingProgressOf(input),
  }
}

export interface ReadingDocument {
  documentId: string
  fileName: string
}

export function readingDocumentProgress(
  readingFiles: readonly string[],
  readable: readonly ReadingDocument[],
  unread: readonly ReadingDocument[]
): Pick<ReadingProgress, 'documentsOpened' | 'documentsTotal'> {
  const named = new Set(readingFiles)
  const before = new Set(unread.map((document) => document.documentId))
  let documentsOpened = 0
  for (const document of readable) {
    if (!named.has(document.fileName)) continue
    documentsOpened += 1
    before.add(document.documentId)
  }
  return { documentsOpened, documentsTotal: before.size }
}

type SiteSource = NonNullable<ReadingProgress['site']['source']>

function siteSource(entry: ProjectFact | ProjectAssumption, confirmed: boolean, row: ProjectIntakeRow): SiteSource {
  const kinds = new Set((entry.evidence ?? []).map((evidence) => evidence.kind))
  if (kinds.has('register')) return 'register'
  if (confirmed && row.location?.federalState === entry.value) return 'geocoder'
  if (kinds.has('document')) return 'document'
  if (kinds.has('geocoder')) return 'geocoder'
  return 'person'
}

function registerMunicipality(profile: ProjectProfile): string | null {
  const fact = profile.facts.municipality
  return fact?.evidence?.some((evidence) => evidence.kind === 'register') ? String(fact.value) : null
}

export function readingSite(
  row: ProjectIntakeRow,
  profile: ProjectProfile,
  definition: ProjectIntakeDefinition
): ReadingProgress['site'] {
  const homes = keyHomes(definition)
  const shown = (key: string, value: ProjectFact['value']) => {
    const home = homes.get(key)
    return home ? displayOf(home, value) : String(value)
  }
  const fact = profile.facts.federal_state
  const entry = fact ?? profile.assumptions.federal_state
  const address = profile.facts.site_address ?? profile.assumptions.site_address
  const addressText = address ? String(address.value) : (row.location?.label ?? null)
  return {
    federalState: entry ? shown('federal_state', entry.value).slice(0, 200) : null,
    municipality: (registerMunicipality(profile) ?? row.location?.municipality)?.slice(0, 200) ?? null,
    address: addressText ? addressText.slice(0, 500) : null,
    source: entry ? siteSource(entry, Boolean(fact), row) : null,
    confirmed: Boolean(fact),
  }
}

function readingProgressOf(input: IntakeViewInput): ReadingProgress {
  const documents = input.readingDocuments ?? { readable: [], unread: [] }
  return {
    ...readingDocumentProgress(input.row.readingFiles ?? [], documents.readable, documents.unread),
    site: readingSite(input.row, input.profile, input.definition),
  }
}
