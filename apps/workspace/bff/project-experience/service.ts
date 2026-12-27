import 'server-only'
import { inItsWords } from '@/lib/project-decisions/in-its-words'
import { sharedDecisions } from '@/lib/project-decisions/shared-log'
import { agentHostFetch } from '@/lib/agent-host-fetch'
import { NotFoundError } from '@/lib/api/errors'
import { getBackendUrl } from '@/lib/backend-proxy'
import { internalServiceHeaders } from '@/lib/internal-auth'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { documentEvidence, reasonFromEvidence } from '@/lib/project-intake/evidence'
import { MAX_PROFILE_EVIDENCE } from '@/lib/project-profile/evidence-schema'
import { patchProjectProfile } from '@/lib/project-profile/profile-service'
import { salvageProjectProfile } from '@/lib/project-profile/salvage'
import { emptyProjectProfile } from '@/lib/project-profile/patch-engine'
import type { ProjectPrimitiveValue, ProjectProfile, ProjectProfilePatchOperation } from '@/lib/project-profile/types'
import { createProjectMemoryItemForProject, listProjectMemory } from '@/lib/projects/memory-service'
import { findProjectInOrg } from '@/lib/projects/repository'
import {
  EXPERIENCE_KNOWN_DECISIONS_MAX,
  EXPERIENCE_KNOWN_DECISION_MAX_CHARS,
  experienceResponseSchema,
  type ExperienceDecision,
  type ExperienceEvidence,
  type ExperienceFingerprintItem,
  type ExperienceRequest,
  type ExperienceResponse,
  type ExperienceVocabulary,
  type ExperienceVocabularyEntry,
  type ProjectExperienceResult,
} from './types'
import { extractableFileNames } from './readable-files'
import { debriefFactKey } from './fact-place'
import { experienceVocabulary } from './vocabulary'

const EXTRACTION_TIMEOUT_MS = 90_000

const UNAVAILABLE: ProjectExperienceResult = { suggested: 0, drafted: 0, documentsRead: [], error: 'backend_unavailable' }
const NO_DOCUMENTS: ProjectExperienceResult = { suggested: 0, drafted: 0, documentsRead: [], error: 'no_documents' }

function readFrom<Item extends { evidence: ExperienceEvidence[] }>(items: Item[], readable: ReadonlySet<string>): Item[] {
  return items.flatMap((item) => {
    const evidence = item.evidence.filter((entry) => readable.has(entry.fileName))
    return evidence.length > 0 ? [{ ...item, evidence }] : []
  })
}

function confirmedFactKeys(profile: ProjectProfile): Set<string> {
  return new Set(
    Object.entries(profile.facts)
      .filter(([, fact]) => fact.value !== null)
      .map(([key]) => key.split('@')[0] ?? key)
  )
}

function storedValue(key: string, entry: ExperienceVocabularyEntry, value: string | string[]): ProjectPrimitiveValue | null {
  const tokens = typeof value === 'string' ? [value] : value
  const allowed = new Set(entry.options.map((option) => option.token))
  if (!tokens.every((token) => allowed.has(token))) return null
  if (entry.multiple) return [...new Set(tokens)]
  const token = tokens.length === 1 ? tokens[0] : undefined
  if (token === undefined) return null
  return key === 'building_class' ? Number(token) : token
}

function entryOf(vocabulary: ExperienceVocabulary, key: string): ExperienceVocabularyEntry | undefined {
  return Object.entries(vocabulary).find(([name]) => name === key)?.[1]
}

function pageOf(page: string): number | null {
  const first = Number.parseInt(page, 10)
  return Number.isInteger(first) && first >= 1 ? first : null
}

async function evidenceOf(organizationId: string, evidence: ExperienceEvidence) {
  return documentEvidence(
    { fileName: evidence.fileName, page: pageOf(evidence.page), quote: evidence.quote },
    { organizationId }
  )
}

async function fingerprintOperations(
  organizationId: string,
  profile: ProjectProfile,
  fingerprint: ExperienceFingerprintItem[],
  vocabulary: ExperienceVocabulary,
  knownKeys: ReadonlySet<string>,
  updatedAt: string
): Promise<ProjectProfilePatchOperation[]> {
  const operations = new Map<string, ProjectProfilePatchOperation>()
  for (const item of fingerprint) {
    const entry = entryOf(vocabulary, item.key)
    if (!entry || item.evidence.length === 0 || knownKeys.has(item.key) || operations.has(item.key)) continue
    const key = debriefFactKey(profile, item.key)
    if (key === null || profile.assumptions[key]) continue
    const value = storedValue(item.key, entry, item.value)
    if (value === null) continue
    const evidence = await Promise.all(
      item.evidence.slice(0, MAX_PROFILE_EVIDENCE).map((read) => evidenceOf(organizationId, read))
    )
    operations.set(item.key, {
      op: 'add',
      path: `/assumptions/${key}`,
      value: {
        value,
        status: 'unconfirmed',
        reason: reasonFromEvidence(evidence[0]),
        source: 'agent_suggested',
        updatedAt,
        evidence,
      },
    })
  }
  return [...operations.values()]
}

async function knownDecisionsOf(projectId: string, organizationId: string): Promise<string[]> {
  const [logged, items] = await Promise.all([
    sharedDecisions(organizationId, [projectId], { standing: 'confirmed', limit: EXPERIENCE_KNOWN_DECISIONS_MAX }),
    listProjectMemory(projectId, { organizationId }),
  ])
  const noted = items.filter((item) => item.kind === 'decision' || item.kind === 'constraint').map((item) => item.content)
  return [...logged.map(inItsWords), ...noted]
    .slice(0, EXPERIENCE_KNOWN_DECISIONS_MAX)
    .map((content) => content.slice(0, EXPERIENCE_KNOWN_DECISION_MAX_CHARS))
}

async function writeDecisions(projectId: string, decisions: ExperienceDecision[]): Promise<number> {
  let drafted = 0
  for (const decision of decisions) {
    if (decision.evidence.length === 0) continue
    const item = await createProjectMemoryItemForProject(projectId, {
      kind: decision.kind,
      content: decision.content,
      confidence: 'medium',
      provenanceType: 'distillation',
      verification: 'source_grounded',
      evidence: decision.evidence.map((evidence) => ({ fileName: evidence.fileName, page: evidence.page || null })),
    })
    if (item) drafted += 1
  }
  return drafted
}

async function askBackend(body: ExperienceRequest): Promise<ExperienceResponse | null> {
  let response: Response
  try {
    response = await agentHostFetch(`${getBackendUrl()}/v1/internal/project-experience`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...internalServiceHeaders(getBackendUrl()),
        'x-organization-id': body.organizationId,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(EXTRACTION_TIMEOUT_MS),
    })
  } catch (error) {
    console.warn('[project-experience] Backend unreachable:', error)
    return null
  }
  if (!response.ok) {
    console.warn('[project-experience] Backend returned', response.status)
    return null
  }
  let raw: unknown
  try {
    raw = await response.json()
  } catch {
    return null
  }
  const parsed = experienceResponseSchema.safeParse(raw)
  if (!parsed.success) {
    console.warn('[project-experience] Backend answered outside the contract')
    return null
  }
  return parsed.data
}

export async function extractProjectExperience(
  session: AuthorizedSession,
  projectId: string
): Promise<ProjectExperienceResult> {
  await requireProjectAccess(session, projectId, ['project:memory:write', 'project:edit'])
  const project = await findProjectInOrg(projectId, session.organizationId)
  if (!project) throw new NotFoundError()

  const profile = salvageProjectProfile(project.profile).profile ?? emptyProjectProfile()
  const knownKeys = confirmedFactKeys(profile)
  const vocabulary = experienceVocabulary()
  const fileNames = await extractableFileNames(session.organizationId, projectId, project.collectionName)
  if (fileNames.length === 0) return NO_DOCUMENTS
  const readable = new Set(fileNames)
  const response = await askBackend({
    organizationId: session.organizationId,
    projectId,
    collection: project.collectionName,
    fileNames,
    vocabulary,
    knownFacts: [...knownKeys],
    knownDecisions: await knownDecisionsOf(projectId, session.organizationId),
  })
  if (!response) return UNAVAILABLE
  if (response.error) return { suggested: 0, drafted: 0, documentsRead: [], error: response.error }

  const operations = await fingerprintOperations(
    session.organizationId,
    profile,
    readFrom(response.fingerprint, readable),
    vocabulary,
    knownKeys,
    new Date().toISOString()
  )
  if (operations.length > 0) await patchProjectProfile(session, projectId, operations)
  const drafted = await writeDecisions(projectId, readFrom(response.decisions, readable))
  const documentsRead = response.documentsRead.filter((name) => readable.has(name))
  return { suggested: operations.length, drafted, documentsRead, error: null }
}
