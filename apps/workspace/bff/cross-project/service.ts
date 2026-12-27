import 'server-only'
import { LEGACY_AGENT_KIND } from '@/lib/legacy-agent-kind'
import { decisionOriginOf } from './decision-origin'
import { BadRequestError, NotFoundError, UpstreamError } from '@/lib/api/errors'
import { actingDoor, actingTurn } from '@/lib/agent-api/acting-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { clearanceOf, readableFolderIdsFor } from '@/lib/authz/folder-access'
import { recordCrossProjectHandOut, type CrossProjectHandOut } from '@/lib/conversations/cross-project-use'
import type { Project } from '@/lib/db/schema/projects'
import type { ListedDocument } from '@/lib/documents/document-listing'
import { BACKEND_SEARCH_MAX_COLLECTIONS, fetchGroupedSemanticHits, hydrateProjectHits, planProjectSearch, projectsWithinCollectionCap, type GroupedSearchFilters, type ProjectSearchPlan, type SearchedDocument } from '@/lib/documents/semantic-search'
import { similarityBoostOf } from './project-facts-mirror'
import { factKey } from '@/lib/project-intake/fact-keys'
import { withoutSettledSpellings } from '@/lib/project-intake/same-statement'
import { PROCEDURE_IDS } from '@/lib/project-profile/intake-stages/project-basis'
import { buildProjectPromptView } from '@/lib/project-profile/prompt-view'
import { findProjectInOrg } from '@/lib/projects/repository'
import { askedInProject, audienceReach, personReach, type AudienceReach } from './audience-reach'
import { searchProjectDecisions, type DecisionScope, type FoundDecision } from './decisions-repository'
import { liveFolderAccess } from '@/lib/permits/live-access'
import { searchPermitRequirements, type FoundPermitRecord } from '@/lib/permits/repository'
import { federalStateOf, rankBySimilarity, similarityFacts } from './similarity'
import { closingOf, toProjectStatus } from '@/lib/projects/project-status'
import { inPool } from '@/lib/utils/in-pool'
import {
  CROSS_PROJECT_PAGE_PROJECTS,
  type CrossProjectBriefRequest,
  type CrossProjectBriefResponse,
  type CrossProjectDecision,
  type CrossProjectFacts,
  type CrossProjectHandOutNote,
  type CrossProjectHit,
  type CrossProjectListed,
  type CrossProjectRef,
  type CrossProjectListRequest,
  type CrossProjectListResponse,
  type CrossProjectPermit,
  type CrossProjectSearchRequest,
  type CrossProjectSearchResponse,
  type ProjectStatus,
} from './types'

export const SEARCH_CONCURRENCY = 4

export const CROSS_PROJECT_SNIPPET_CHARS = 900

export interface CrossProjectCaller {
  session: AuthorizedSession
  conversationId: string | null
  currentProjectId: string | null
  answerMessageId?: string | null
}

export async function lookupCallerOf(session: AuthorizedSession): Promise<CrossProjectCaller> {
  const turn = actingTurn()
  if (turn) {
    return {
      session,
      conversationId: turn.conversationId,
      currentProjectId: await askedInProject(session.organizationId, turn.conversationId),
      answerMessageId: turn.answerMessageId,
    }
  }
  if (actingDoor()?.door === LEGACY_AGENT_KIND) {
    throw new BadRequestError('A cross-project lookup by the agent needs the conversation it was asked in')
  }
  return { session, conversationId: null, currentProjectId: null, answerMessageId: null }
}

function reachOf(caller: CrossProjectCaller): Promise<AudienceReach> {
  return caller.conversationId ? audienceReach(caller.session, caller.conversationId) : personReach(caller.session)
}

async function recordHandOut(caller: CrossProjectCaller, handOut: CrossProjectHandOut, version: number | null): Promise<void> {
  if (!caller.conversationId) return
  await recordCrossProjectHandOut(
    {
      organizationId: caller.session.organizationId,
      userId: caller.session.userId,
      conversationId: caller.conversationId,
      answerMessageId: caller.answerMessageId,
    },
    handOut,
    version
  )
}

function handOutNote(handedOut: ReadonlyArray<{ collection: string; status: ProjectStatus; restricted: boolean }>): CrossProjectHandOutNote {
  return {
    collections: [...new Set(handedOut.map((item) => item.collection))],
    restricting: handedOut.some((item) => item.status !== 'closed' || item.restricted),
  }
}

export function projectStatusOf(project: Pick<Project, 'status'>): ProjectStatus {
  return toProjectStatus(project.status)
}

export function projectPeriodOf(
  project: Pick<Project, 'createdAt' | 'startedOn' | 'endedOn' | 'status'>
): { start: string; end: string | null } {
  const start = project.startedOn ?? new Date(project.createdAt).toISOString().slice(0, 10)
  return { start, end: closingOf(project) }
}

export function periodOverlaps(period: { start: string; end: string | null }, from?: string, to?: string): boolean {
  return (!to || period.start <= to) && (!from || period.end === null || period.end >= from)
}

export function projectAddressOf(project: Pick<Project, 'profile'>): string | null {
  const value = project.profile?.facts?.site_address?.value
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function projectRefOf(project: Project): CrossProjectRef {
  return {
    id: project.id,
    name: project.name,
    status: projectStatusOf(project),
    federal_state: federalStateOf(project.profile),
  }
}

const FILED_ON = factKey('filed_on', { procedure: PROCEDURE_IDS[0] })
const DAY = /^\d{4}-\d{2}-\d{2}$/

export function filedOnOf(profile: Project['profile'] | null): CrossProjectListed['filedOn'] {
  const fact = profile?.facts?.[FILED_ON]?.value
  if (typeof fact === 'string' && DAY.test(fact)) return { value: fact, confirmed: true }
  const suggestion = profile?.assumptions?.[FILED_ON]
  if (suggestion?.source === 'agent_suggested' && typeof suggestion.value === 'string' && DAY.test(suggestion.value)) {
    return { value: suggestion.value, confirmed: false }
  }
  return null
}

function listed(project: Project, currentProjectId: string | null): CrossProjectListed {
  return {
    ...projectRefOf(project),
    collection: project.collectionName,
    address: projectAddressOf(project),
    period: projectPeriodOf(project),
    filedOn: filedOnOf(project.profile),
    current: project.id === currentProjectId,
  }
}

export function holdsFacts(profile: Project['profile'] | null, filter: CrossProjectFacts | undefined): boolean {
  if (!filter) return true
  const facts = similarityFacts(profile)
  const anyOf = <T>(wanted: readonly T[] | undefined, held: readonly T[]) =>
    !wanted?.length || wanted.some((value) => held.includes(value))
  return (
    anyOf(filter.federal_state, facts.federal_state ? [facts.federal_state] : []) &&
    anyOf(filter.building_class, facts.building_class) &&
    anyOf(filter.construction_method, facts.construction_method) &&
    anyOf(filter.uses, facts.uses) &&
    anyOf(filter.work_type, facts.work_type)
  )
}

export function projectsInScope(
  reachable: readonly Project[],
  request: Pick<CrossProjectSearchRequest, 'scope' | 'projectIds' | 'from' | 'to'> &
    Partial<Pick<CrossProjectSearchRequest, 'order' | 'projectFacts'>>,
  current: { id: string; profile: Project['profile'] | null } | null
): Project[] {
  const others = reachable.filter(
    (project) =>
      project.id !== current?.id &&
      periodOverlaps(projectPeriodOf(project), request.from, request.to) &&
      holdsFacts(project.profile, request.projectFacts)
  )
  if (request.scope === 'similar') return fitFirst(rankBySimilarity(current?.profile ?? null, others), request.order)
  if (request.scope === 'closed') {
    return fitFirst(
      rankBySimilarity(
        current?.profile ?? null,
        others.filter((project) => projectStatusOf(project) === 'closed')
      ),
      request.order
    )
  }
  if (request.scope === 'named') {
    const named = new Set(request.projectIds)
    return others.filter((project) => named.has(project.id))
  }
  return others
}

function fitFirst(ranked: Project[], order: readonly string[] | undefined): Project[] {
  if (!order?.length) return ranked
  const position = new Map(order.map((id, index) => [id, index]))
  const first = ranked.filter((project) => position.has(project.id))
  first.sort((a, b) => (position.get(a.id) ?? 0) - (position.get(b.id) ?? 0))
  return [...first, ...ranked.filter((project) => !position.has(project.id))]
}

async function currentProjectOf(caller: CrossProjectCaller): Promise<Project | null> {
  return caller.currentProjectId ? findProjectInOrg(caller.currentProjectId, caller.session.organizationId) : null
}

export async function listLookupProjects(
  caller: CrossProjectCaller,
  request: CrossProjectListRequest
): Promise<CrossProjectListResponse> {
  const reach = await reachOf(caller)
  const needle = request.query?.toLocaleLowerCase('de') ?? ''
  const matching = reach.projects.filter((project) => {
    if (request.status && projectStatusOf(project) !== request.status) return false
    if (!periodOverlaps(projectPeriodOf(project), request.from, request.to)) return false
    if (!holdsFacts(project.profile, request.projectFacts)) return false
    if (!needle) return true
    const haystack = `${project.name} ${projectAddressOf(project) ?? ''}`.toLocaleLowerCase('de')
    return haystack.includes(needle)
  })
  const projects = matching.slice(0, request.limit).map((project) => listed(project, caller.currentProjectId))
  const others = projects.filter((project) => !project.current)
  await recordHandOut(caller, { projectIds: others.map((project) => project.id), folderIds: [] }, reach.version)
  return {
    projects,
    total: matching.length,
    handOut: handOutNote(others.map((project) => ({ ...project, restricted: false }))),
  }
}

export async function readProjectBrief(
  caller: CrossProjectCaller,
  request: CrossProjectBriefRequest
): Promise<CrossProjectBriefResponse> {
  const reach = await reachOf(caller)
  const project =
    reach.projects.find((candidate) => candidate.id === request.projectId) ??
    (request.projectId === caller.currentProjectId ? await currentProjectOf(caller) : null)
  if (!project) throw new NotFoundError()
  let facts = ''
  try {
    facts = buildProjectPromptView(withoutSettledSpellings(project.profile))
  } catch {
    // A profile that does not parse has no facts to tell; the name and summary still do.
  }
  const read = listed(project, caller.currentProjectId)
  if (!read.current) await recordHandOut(caller, { projectIds: [project.id], folderIds: [] }, reach.version)
  return {
    project: read,
    summary: project.profileDisplay?.summary?.trim() || null,
    facts,
    handOut: handOutNote(read.current ? [] : [{ ...read, restricted: false }]),
  }
}

export function matchesTags(
  tags: readonly string[],
  request: Pick<CrossProjectSearchRequest, 'documentTypes' | 'disciplines'>
): boolean {
  const has = (wanted: readonly string[]) => wanted.length === 0 || wanted.some((tag) => tags.includes(tag))
  return has(request.documentTypes) && has(request.disciplines)
}

interface FoundHit {
  hit: CrossProjectHit
  folderId: string | null
  rank?: number
}

async function foundHitsOf(
  project: Project,
  found: Array<SearchedDocument<ListedDocument>>,
  request: CrossProjectSearchRequest,
  reach: Pick<AudienceReach, 'restrictedFolders'>,
  accessOf: () => Promise<{ sourceFolderOf: (collection: string) => string | null | undefined }>
): Promise<FoundHit[]> {
  const ref = projectRefOf(project)
  const matching = found.filter(
    (hit) => matchesTags(hit.tags ?? [], request) && (reach.restrictedFolders || hit.collectionName === project.collectionName)
  )
  const restricted = matching.some((hit) => hit.collectionName !== project.collectionName)
  const access = restricted ? await accessOf() : null
  return matching.flatMap((hit) => {
    const folderId = hit.collectionName === project.collectionName ? null : (access?.sourceFolderOf(hit.collectionName) ?? null)
    if (hit.collectionName !== project.collectionName && !folderId) return []
    return [
      {
        folderId,
        ...(hit.rank === undefined ? {} : { rank: hit.rank }),
        hit: {
          project: ref,
          documentId: hit.id,
          filename: hit.filename,
          title: hit.displayName && hit.displayName !== hit.filename ? hit.displayName : null,
          collection: hit.collectionName,
          page: hit.page,
          snippet: hit.snippet,
          score: hit.score,
          tags: hit.tags ?? [],
          uploadedAt: new Date(hit.createdAt).toISOString(),
        },
      },
    ]
  })
}

interface SearchedPage {
  found: FoundHit[]
  covered: number
  searched: Project[]
  unread: Project[]
}

async function searchPage(
  session: AuthorizedSession,
  page: readonly Project[],
  request: CrossProjectSearchRequest,
  reach: Pick<AudienceReach, 'restrictedFolders'>,
  current: Pick<Project, 'profile'> | null
): Promise<SearchedPage> {
  const refused = new Set<string>()
  const planned = await inPool(page, SEARCH_CONCURRENCY, (project) =>
    planProjectSearch(session, project.id).catch((error: unknown) => {
      if (error instanceof NotFoundError) refused.add(project.id)
      return null
    })
  )
  if (page.length > 0 && planned.every((plan) => plan === null)) {
    throw new UpstreamError('No project of the page could be authorized for the search')
  }
  const collectionsOf = (plan: ProjectSearchPlan) =>
    reach.restrictedFolders ? plan.collections : [plan.project.collectionName]
  const covered = projectsWithinCollectionCap(planned.map((plan) => (plan ? collectionsOf(plan).length : 0)))
  const plans = planned.slice(0, covered).filter((plan): plan is ProjectSearchPlan => plan !== null)
  const hits = await fetchGroupedSemanticHits(
    session.organizationId,
    plans.flatMap(collectionsOf).slice(0, BACKEND_SEARCH_MAX_COLLECTIONS),
    request.query,
    request.limit,
    CROSS_PROJECT_SNIPPET_CHARS,
    { filters: tagFiltersOf(request), boost: current ? similarityBoostOf(current.profile) : null }
  )
  const perProject = await inPool(plans, SEARCH_CONCURRENCY, async (plan) => {
    const own = new Set(collectionsOf(plan))
    const projectHits = hits.filter((hit) => own.has(hit.collection))
    if (projectHits.length === 0) return []
    const found = await hydrateProjectHits(session, plan, projectHits, { forModel: true }).catch((error: unknown) => {
      throw new UpstreamError(
        'The hits could not be joined to their documents',
        error instanceof Error ? error.message : undefined
      )
    })
    return foundHitsOf(plan.project, found, request, reach, async () => plan.access)
  })
  const reached = page.slice(0, covered)
  return {
    found: perProject.flat(),
    covered,
    searched: reached.filter((_, at) => planned[at] !== null),
    unread: reached.filter((project, at) => planned[at] === null && !refused.has(project.id)),
  }
}

function tagFiltersOf(request: CrossProjectSearchRequest): GroupedSearchFilters | undefined {
  if (request.documentTypes.length + request.disciplines.length === 0) return undefined
  return {
    ...(request.documentTypes.length ? { document_types: [...request.documentTypes] } : {}),
    ...(request.disciplines.length ? { disciplines: [...request.disciplines] } : {}),
  }
}

function byRelevance(a: FoundHit, b: FoundHit): number {
  if (a.rank !== undefined && b.rank !== undefined) return a.rank - b.rank
  return b.hit.score - a.hit.score
}

async function decisionScopes(
  session: AuthorizedSession,
  projects: readonly Project[],
  reach: Pick<AudienceReach, 'restrictedFolders'>
): Promise<DecisionScope[]> {
  if (!reach.restrictedFolders) return projects.map((project) => ({ projectId: project.id, readableFolderIds: [] }))
  return inPool(projects, SEARCH_CONCURRENCY, async (project) => ({
    projectId: project.id,
    readableFolderIds: await readableFolderIdsFor(
      session.organizationId,
      project.id,
      await clearanceOf(session, project.id)
    ),
  }))
}

function asDecision(found: FoundDecision, byId: ReadonlyMap<string, Project>): CrossProjectDecision | null {
  const project = byId.get(found.projectId)
  if (!project) return null
  const origin = decisionOriginOf(found)
  return {
    project: projectRefOf(project),
    collection: project.collectionName,
    kind: found.kind === 'constraint' ? 'constraint' : 'decision',
    decisionId: found.decisionId,
    content: found.content,
    reason: found.reason,
    origin,
    confirmed: origin === 'person',
    evidence: found.evidence,
    recordedAt: found.updatedAt.toISOString(),
    restricted: found.restrictedFolderIds !== null,
  }
}

function asPermit(found: FoundPermitRecord, byId: ReadonlyMap<string, Project>): CrossProjectPermit | null {
  const project = byId.get(found.projectId)
  if (!project) return null
  return {
    project: projectRefOf(project),
    collection: found.collectionName,
    fileName: found.fileName,
    kind: found.kind,
    authority: found.authority,
    municipality: found.municipality,
    issuedOn: found.issuedOn,
    reference: found.reference,
    requirements: found.requirements,
    restricted: found.restrictedFolderIds !== null,
  }
}

export async function searchAcrossProjects(
  caller: CrossProjectCaller,
  request: CrossProjectSearchRequest
): Promise<CrossProjectSearchResponse> {
  const [audience, current] = await Promise.all([
    reachOf(caller),
    request.scope === 'similar' || request.scope === 'closed' ? currentProjectOf(caller) : Promise.resolve(null),
  ])
  const reach = request.openFoldersOnly ? { ...audience, restrictedFolders: false } : audience
  const scope = projectsInScope(
    reach.projects,
    request,
    current ?? (caller.currentProjectId ? { id: caller.currentProjectId, profile: null } : null)
  )
  const page = scope.slice(request.offset, request.offset + CROSS_PROJECT_PAGE_PROJECTS)
  const { found: documents, covered, searched, unread } = await searchPage(caller.session, page, request, reach, current)
  const memoryScopes = decisionScopes(caller.session, searched, reach)
  const [decided, permitted] = await Promise.all([
    memoryScopes.then((scopes) => searchProjectDecisions(caller.session.organizationId, scopes, request.query)),
    memoryScopes.then(async (scopes) =>
      searchPermitRequirements(
        caller.session.organizationId,
        await inPool(scopes, SEARCH_CONCURRENCY, async (scope) => ({
          projectId: scope.projectId,
          access: await liveFolderAccess(caller.session.organizationId, scope.projectId, scope.readableFolderIds),
        })),
        request.query
      )
    ),
  ])
  const byId = new Map(searched.map((project) => [project.id, project]))
  const decisions = decided.flatMap((found) => {
    const decision = asDecision(found, byId)
    return decision ? [{ decision, folderIds: found.restrictedFolderIds ?? [] }] : []
  })
  const permits = permitted.flatMap((found) => {
    const permit = asPermit(found, byId)
    return permit ? [{ permit, folderIds: found.restrictedFolderIds ?? [] }] : []
  })
  const kept = [...documents].sort(byRelevance).slice(0, request.limit)
  await recordHandOut(
    caller,
    {
      projectIds: [
        ...kept.map((found) => found.hit.project.id),
        ...decisions.map(({ decision }) => decision.project.id),
        ...permits.map(({ permit }) => permit.project.id),
        ...unread.map((project) => project.id),
      ],
      folderIds: [
        ...kept.map((found) => found.folderId).filter((folderId): folderId is string => folderId !== null),
        ...decisions.flatMap(({ folderIds }) => folderIds),
        ...permits.flatMap(({ folderIds }) => folderIds),
      ],
    },
    reach.version
  )
  const next = request.offset + covered
  return {
    decisions: decisions.map(({ decision }) => decision),
    permits: permits.map(({ permit }) => permit),
    hits: kept.map((found) => found.hit),
    projectsInScope: scope.length,
    projectsSearched: searched.length,
    projectsUnread: unread.map((project) => project.name),
    nextOffset: next < scope.length ? next : null,
    handOut: handOutNote([
      ...unread.map((project) => ({ collection: project.collectionName, status: projectStatusOf(project), restricted: false })),
      ...decisions.map(({ decision }) => ({ ...decision, status: decision.project.status })),
      ...permits.map(({ permit }) => ({ ...permit, status: permit.project.status })),
      ...kept.map((found) => ({ ...found.hit, status: found.hit.project.status, restricted: found.folderId !== null })),
    ]),
  }
}
