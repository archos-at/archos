import 'server-only'
import { NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { gateNamesLaw } from '@/lib/base-knowledge/wire/project-law'
import { contextForPage } from '@/lib/base-knowledge/context/service'
import type { StoredRuleset } from '@/lib/base-knowledge/rulesets/select'
import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import type { ProjectIntakeDefinition } from '@/lib/project-profile/intake-types'
import { siteCountry } from '@/lib/project-profile/site'
import type { ProjectProfile } from '@/lib/project-profile/types'
import { findProjectProfileInOrg } from '@/lib/projects/repository'
import { deriveDocumentFindings, type DocumentFinding } from '@/lib/documents/findings'
import { readProjectFindingsInput } from '@/lib/documents/findings-service'
import { germanNumber } from '@/lib/documents/profile-contradictions'
import {
  classificationEvaluateRequestSchema,
  type ClassificationEvaluateRequest,
  type ClassificationEvaluation,
} from './classification-wire'
import { existingInputsOf, outcomeOf, shiftOf, type ClassInputs } from './class-shift'
import { buildingClassInputsFor } from './needs'
import { readSetupRecords } from './setup-records'
import {
  buildingClassificationOf,
  classificationInputs,
  factSourcesOf,
  hasSetupRecords,
  setupScopeOf,
  type SetupScope,
} from './setup-scope'

function requestsFor(scope: SetupScope, open: ReadonlySet<string>): ClassificationEvaluation['requests'] {
  const entries = factSourcesOf(scope)?.entries ?? []
  return entries
    .filter((entry) => entry.factKeys.some((key) => open.has(key)))
    .map((entry) => {
      const variant = entry.variants[scope.chain[0] ?? '']
      return {
        factKeys: entry.factKeys.filter((key) => open.has(key)),
        document: variant?.document ?? entry.request.document,
        reason: variant?.reason ?? entry.request.reason,
        sources: variant?.sources ?? entry.sources,
      }
    })
}

function unclassifiedStatus(profile: ProjectProfile, scope: SetupScope): 'site_unknown' | 'not_published' | 'no_classification' {
  const stated = siteCountry(profile)
  if (scope.chain.length === 0 && stated === null) return 'site_unknown'
  const country = scope.chain.length > 0 ? scope.chain[scope.chain.length - 1] : stated?.toUpperCase()
  return country && /^[A-Z]{2}$/.test(country) && !hasSetupRecords(scope.records, country, scope.on) ? 'not_published' : 'no_classification'
}

const INPUT_FOR_SUBJECT: Readonly<Record<string, string>> = {
  storeys_above_ground: 'storeys_above_ground',
  escape_level: 'escape_level_m',
  use: 'uses',
}

type Contested = ClassificationEvaluation['contested'][number]
type Variant = ClassificationEvaluation['variants'][number]

function contestedOf(findings: readonly DocumentFinding[]): Contested[] {
  return findings
    .filter((finding) => finding.kind === 'profile_contradiction')
    .map((finding) => ({
      subject: finding.subject,
      input: INPUT_FOR_SUBJECT[finding.subject] ?? null,
      profileKey: finding.profileKey,
      profileValue: finding.profileValue,
      sources: finding.sources.map((source) => ({
        documentId: source.documentId,
        name: source.name,
        pages: [...source.pages],
        value: source.value ?? null,
        unit: source.unit ?? null,
      })),
    }))
}

function alternativeValue(
  type: 'number' | 'boolean' | 'code' | 'codes' | 'date',
  raw: string | null
): string | number | boolean | null | undefined {
  if (raw === null) return undefined
  const text = raw.trim()
  if (!text) return undefined
  if (type === 'number') return germanNumber(text) ?? undefined
  if (type === 'boolean') {
    const folded = text.toLowerCase()
    if (['ja', 'true', 'yes', '1'].includes(folded)) return true
    if (['nein', 'false', 'no', '0'].includes(folded)) return false
    return undefined
  }
  if (type === 'code' || type === 'codes') {
    const token = foldedToken(text)
    return token || undefined
  }
  if (type === 'date') return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : undefined
  return undefined
}

function foldedToken(text: string): string {
  return text
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/\s+/g, '_')
}

function variantsOf(
  classification: NonNullable<ReturnType<typeof buildingClassificationOf>>,
  plannedInputs: ClassInputs,
  existingValues: ClassInputs | null,
  contested: readonly Contested[]
): Variant[] {
  const inputs = classificationInputs(classification)
  const variants: Variant[] = []
  const seen = new Set<string>()
  for (const entry of contested) {
    if (!entry.input || !inputs.includes(entry.input)) continue
    const definition = classification.table.inputs.find((input) => input.key === entry.input)
    if (!definition) continue
    for (const source of entry.sources) {
      let value: Variant['value'] | undefined
      if (definition.type === 'code' || definition.type === 'codes') {
        if (source.value === null) continue
        const token = foldedToken(source.value)
        const fact = classification.definitions.facts.find((candidate) => candidate.key === entry.input)
        if (!token || (fact?.codes && !fact.codes.includes(token))) continue
        value = definition.type === 'codes' ? [token] : token
      } else {
        value = alternativeValue(definition.type, source.value)
      }
      if (value === undefined) continue
      const identity = `${entry.input}:${JSON.stringify(value)}:${source.documentId}`
      if (seen.has(identity)) continue
      seen.add(identity)
      const planned = outcomeOf(classification, { ...plannedInputs, [entry.input]: value })
      const existing = existingValues ? outcomeOf(classification, { ...existingValues, [entry.input]: value }) : null
      variants.push({
        input: entry.input,
        value,
        documentId: source.documentId,
        name: source.name,
        pages: source.pages,
        planned,
        existing,
        shift: shiftOf(existing, planned),
      })
    }
  }
  return variants
}

export function evaluateClassification(
  profile: ProjectProfile,
  definition: ProjectIntakeDefinition,
  input: ClassificationEvaluateRequest,
  records: readonly StoredRuleset[],
  findings: readonly DocumentFinding[] = []
): ClassificationEvaluation {
  const request = classificationEvaluateRequestSchema.parse(input)
  const scope = setupScopeOf(profile, { records, on: request.on })
  const classification = buildingClassificationOf(scope)
  const site = { chain: [...scope.chain] }
  const contested = contestedOf(findings)
  if (!classification) {
    const status = unclassifiedStatus(profile, scope)
    return {
      status,
      gate: null,
      site,
      classification: null,
      planned: null,
      existing: null,
      shift: null,
      requests: [],
      contested,
      variants: [],
    }
  }
  const fromProfile = buildingClassInputsFor(profile, definition, request.buildingId, classificationInputs(classification))
  const plannedInputs = { ...fromProfile, ...request.planned }
  const planned = outcomeOf(classification, plannedInputs)
  const existingValues = existingInputsOf(profile, classification, plannedInputs, request)
  const existing = existingValues ? outcomeOf(classification, existingValues) : null
  const open = new Set([...planned.missing, ...(existing?.missing ?? [])])
  return {
    status: 'evaluated',
    gate: null,
    site,
    classification: {
      rulesetId: classification.rulesetId,
      territoryId: classification.territoryId,
      rule: classification.derivation.rule,
      citation: classification.derivation.citation,
    },
    planned,
    existing,
    shift: shiftOf(existing, planned),
    requests: requestsFor(scope, open),
    contested,
    variants: variantsOf(classification, plannedInputs, existingValues, contested),
  }
}

export async function evaluateProjectClassification(
  session: AuthorizedSession,
  projectId: string,
  input: ClassificationEvaluateRequest
): Promise<ClassificationEvaluation> {
  await requireProjectAccess(session, projectId, 'project:view')
  const state = await findProjectProfileInOrg(projectId, session.organizationId)
  if (!state) throw new NotFoundError()
  const { gate } = await contextForPage(session.organizationId, projectId)
  if (!gateNamesLaw(gate.state)) {
    const withheld = { state: gate.state, reason: gate.reason }
    return {
      status: 'undetermined',
      gate: withheld,
      site: { chain: [] },
      classification: null,
      planned: null,
      existing: null,
      shift: null,
      requests: [],
      contested: [],
      variants: [],
    }
  }
  let findings: DocumentFinding[] = []
  try {
    const read = await readProjectFindingsInput(session, projectId)
    findings = deriveDocumentFindings(read.documents, read.profile)
  } catch (error) {
    console.warn(`[classification] document findings of project ${projectId} could not be read:`, error)
  }
  return evaluateClassification(
    state.profile,
    projectIntakeDefinitionV1,
    input,
    await readSetupRecords(session.organizationId),
    findings
  )
}

export async function lawWithheldAt(organizationId: string, projectId: string): Promise<boolean> {
  const { gate } = await contextForPage(organizationId, projectId)
  return !gateNamesLaw(gate.state)
}
