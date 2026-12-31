import 'server-only'
import { bestEffortInBackground } from '@/lib/best-effort'
import { captureServer } from '@/lib/analytics/posthog-server'
import { defaultLocale, type Locale } from '@/i18n/config'
import { ConflictError, ForbiddenError, isApiError, NotFoundError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { canManageOfficeShelf } from '@/lib/authz/organizations'
import { can } from '@/lib/authz/decide'
import { requireProjectAccess } from '@/lib/authz/projects'
import { dismissOperation, onlyAskerDecides, takesChoices, takesWithout } from './operation-applier'
import { findConversationInOrg } from '@/lib/conversations/repository'
import { personalUseChatsHiddenFromAgent } from '@/lib/conversations/shelf-titles'
import { actingDecision, actingTurn } from '@/lib/agent-api/acting-session'
import { findOperation } from '@/lib/agent-api/catalog'
import { requirePersonDecision } from '@/lib/agent-api/person-decision'
import { describeTargets, requireTargetsReadable, TooManyTargetsError, targetsOf } from '@/lib/agent-api/operation-targets'
import { decisionIdsIn, isDecisionOperation } from '@/lib/project-decisions/operations'
import { decisionsNamed } from '@/lib/project-decisions/service'
import { namedDecisionSchema, type NamedDecision } from '@/lib/project-decisions/view'
import { reachFor } from '@/lib/search/reach'
import { requireResourceAccess } from '@/lib/sharing/access'
import { officeTimeZone } from '@/lib/organizations/time-zone'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import { PRODUCT_NAME } from '@/lib/brand'
import { recordDecisionScore, type Decision } from '@/lib/langfuse/decision-score'
import { stripJsonNullBytes } from '@/lib/text/jsonb'
import { sameChangeKey } from '@/lib/inbox/proposal-ask'
import { onProposalCreated, onProposalDecided } from './attention'
import { auditProposalCreated, auditProposalDecided } from './audit'
import { resolveItemDocuments, type ItemDocument } from './executors'
import { filingSuggestionTarget, shelfFolderPaths, stillToFile } from './still-to-file'
import {
  applyKind,
  DECIDE_PERMISSIONS,
  noticeVariantOf,
  ORGANIZATION_KINDS,
  parseKindPayload,
  requireProposable,
  summaryOf,
  type KindPayload,
} from './kinds'
import { publishProposalDecided } from './live'
import {
  claimProposedChange,
  deleteUndecidedProposedChange,
  type OperationCallsAbout,
  dismissProposedChange,
  findOpenOperationProposal,
  findOpenProposalsAbout,
  findProposedChange,
  insertProposedChange,
  listShelfProposals,
  releaseProposedChange,
  settleProposedChange,
  type ProposalShelf,
  type ProposedChangeRow,
} from './repository'
import {
  operationPayloadSchema,
  PROPOSAL_LIST_SHELVES,
  proposalCursorOf,
  type ApplyProposalBody,
  type ListedProposal,
  type OperationPayload,
  type ParsedProposalListQuery,
  type ProposalListResponse,
  type ProposalScope,
  type ProposedChangeKind,
  type ProposedChangeResult,
  type ProposedChangeStatus,
  type ProposedChangeView,
} from './types'
import { AGENT_KIND } from '@/lib/agent-kind'

export const APPLY_CLAIM_TTL_MS = 5 * 60 * 1000

const staleBefore = (now = Date.now()) => new Date(now - APPLY_CLAIM_TTL_MS)

const claimIsLive = (row: ProposedChangeRow, now = Date.now()) =>
  row.applyingSince !== null && row.applyingSince.getTime() >= now - APPLY_CLAIM_TTL_MS

function scopeOf(projectId: string | null, typed: KindPayload): ProposalScope {
  if (projectId) return 'project'
  return ORGANIZATION_KINDS.has(typed.kind) ? 'organization' : 'office_shelf'
}

export interface CreateProposalInput {
  projectId: string | null
  kind: ProposedChangeKind
  payload: unknown
  conversationId: string | null
  answerMessageId: string | null
  originCardIndex?: number | null
  originTraceId?: string | null
  ownShelfOf?: string | null
}

export async function createProposal(session: AuthorizedSession, input: CreateProposalInput): Promise<ProposedChangeRow> {
  if (input.projectId) await requireProjectAccess(session, input.projectId, 'project:view')
  const typed = parseKindPayload(input.kind, input.payload)
  const scope = scopeOf(input.projectId, typed)
  requireProposable(typed, scope)
  if (input.conversationId) {
    const conversation = await findConversationInOrg(input.conversationId, session.organizationId)
    if (!conversation) throw new NotFoundError('Conversation not found')
    if (typed.kind === 'operation') {
      const open = await findOpenOperationProposal(session.organizationId, input.conversationId, session.userId, typed.payload)
      if (open) return open
    }
  }
  const { row, created } = await insertProposedChange({
    organizationId: session.organizationId,
    projectId: input.projectId,
    scope,
    kind: typed.kind,
    payload: typed.payload,
    proposedByKind: AGENT_KIND,
    onBehalfOf: session.userId,
    originConversationId: input.conversationId,
    originMessageId: input.answerMessageId,
    originCardIndex: input.answerMessageId ? (input.originCardIndex ?? null) : null,
    originTraceId: input.originTraceId ?? null,
    ...(input.ownShelfOf ? { ownShelfOf: input.ownShelfOf } : {}),
  })
  if (!created) {
    if (
      row.projectId !== input.projectId ||
      row.originConversationId !== input.conversationId ||
      row.kind !== typed.kind
    ) {
      throw new ConflictError('This card already names another proposal', { reason: 'proposal-card-taken' })
    }
    return row
  }
  auditProposalCreated(session, row, typed)
  bestEffortInBackground('attention (created)', () =>
    onProposalCreated({
      organizationId: row.organizationId,
      projectId: row.projectId,
      proposalId: row.id,
      originConversationId: row.originConversationId,
      onBehalfOf: row.onBehalfOf,
      summary: summaryOf(typed),
      sameAs: sameChangeKey({ projectId: row.projectId, ...typed }),
      variant: noticeVariantOf(typed),
    })
  )
  return row
}

function afterDecision(session: AuthorizedSession, row: ProposedChangeRow): void {
  const status = row.status
  if (status === 'proposed') return
  bestEffortInBackground('live publish', () => publishProposalDecided(row.id, status))
  bestEffortInBackground('attention (decided)', () => onProposalDecided({ organizationId: row.organizationId, proposalId: row.id }))
  auditProposalDecided(session, row)
  captureServer({
    event: 'proposal_decided',
    distinctId: session.userId,
    organizationId: row.organizationId,
    properties: { kind: row.kind, status, scope: row.scope },
  })
  const decision: Decision | null =
    status === 'dismissed' ? 'dismissed' : status === 'failed' ? null : 'accepted'
  if (!decision) return
  bestEffortInBackground('decision score', () =>
    recordDecisionScore({
      organizationId: row.organizationId,
      subject: 'proposal',
      subjectId: row.id,
      decision,
      decidedBy: session.userId,
      origin:
        row.originConversationId && row.originMessageId
          ? { conversationId: row.originConversationId, messageId: row.originMessageId }
          : null,
      traceId: row.originTraceId,
    })
  )
}

async function documentsFor(
  session: AuthorizedSession,
  row: ProposedChangeRow,
  typed: KindPayload = parseKindPayload(row.kind, row.payload)
): Promise<ItemDocument[] | null> {
  if (typed.kind !== 'file_operation') return []
  return resolveItemDocuments(session, row.projectId, typed.payload.operations)
}

const hiddenFromOthers = (session: AuthorizedSession, row: ProposedChangeRow) =>
  row.scope === 'organization' && !row.originConversationId && row.onBehalfOf !== session.userId

async function readableBy(session: AuthorizedSession, row: ProposedChangeRow): Promise<boolean> {
  try {
    await assertReadable(session, row)
    return true
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) return false
    throw error
  }
}

export async function requireReadableProposal(session: AuthorizedSession, id: string): Promise<ProposedChangeRow> {
  const row = await findProposedChange(session.organizationId, id)
  if (!row) throw new NotFoundError()
  await assertReadable(session, row)
  return row
}

async function assertReadable(session: AuthorizedSession, row: ProposedChangeRow): Promise<void> {
  if (row.projectId) await requireProjectAccess(session, row.projectId, 'project:view')
  if (row.originConversationId) {
    await requireResourceAccess(session, 'conversation', row.originConversationId, 'viewer')
  } else if (hiddenFromOthers(session, row) || (await documentsFor(session, row)) === null) {
    throw new NotFoundError()
  }
}

const deciderNeedsWrite = (kind: ProposedChangeKind) =>
  new ForbiddenError('Only someone who may make this change in the project can decide this proposal', {
    reason: 'proposal-decider-needs-write',
    kind,
  })

async function requireDecider(session: AuthorizedSession, row: ProposedChangeRow): Promise<void> {
  if (!row.projectId) {
    if (row.scope === 'organization' && ORGANIZATION_KINDS.has(row.kind)) return
    if (!canManageOfficeShelf(session)) throw deciderNeedsWrite(row.kind)
    return
  }
  if (row.kind === 'office_shelf_norm' && !canManageOfficeShelf(session)) throw deciderNeedsWrite(row.kind)
  try {
    await requireProjectAccess(session, row.projectId, DECIDE_PERMISSIONS[row.kind])
  } catch (error) {
    if (error instanceof NotFoundError) throw deciderNeedsWrite(row.kind)
    throw error
  }
}

async function mayDecide(session: AuthorizedSession, row: ProposedChangeRow): Promise<boolean> {
  try {
    await requireDecider(session, row)
    return true
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) return false
    throw error
  }
}

async function requireTargetsOfOperationReadable(session: AuthorizedSession, row: ProposedChangeRow): Promise<void> {
  if (row.kind !== 'operation') return
  const typed = parseKindPayload(row.kind, row.payload)
  if (typed.kind !== 'operation') return
  if (onlyAskerDecides(typed.payload) && !askedFor(session, row)) {
    throw new ForbiddenError('Only the person this was proposed to can decide it: it runs on their own machine', { reason: 'proposal-asker-decides' })
  }
  const op = findOperation(typed.payload.operation)
  if (!op) return
  try {
    await requireTargetsReadable(session, targetsOf(op, typed.payload.input))
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError || error instanceof TooManyTargetsError) {
      throw new ForbiddenError('This change names something you cannot open, so somebody who can must decide it', {
        reason: 'proposal-decider-cannot-read-target',
      })
    }
    throw error
  }
}

async function readsEveryTarget(session: AuthorizedSession, row: ProposedChangeRow): Promise<boolean> {
  try {
    await requireTargetsOfOperationReadable(session, row)
    return true
  } catch (error) {
    if (error instanceof ForbiddenError) return false
    throw error
  }
}

const askedFor = (session: AuthorizedSession, row: ProposedChangeRow) => row.onBehalfOf === session.userId

const alreadyDecided = (row: ProposedChangeRow) =>
  new ConflictError('This proposal has already been decided', { reason: 'proposal-decided', status: row.status })

const beingApplied = () => new ConflictError('This proposal is being applied', { reason: 'proposal-applying' })

function projectOf(row: ProposedChangeRow): string {
  if (!row.projectId) throw new Error(`A ${row.kind} proposal without a project`)
  return row.projectId
}

async function toView(
  session: AuthorizedSession,
  row: ProposedChangeRow,
  decides: (row: ProposedChangeRow) => Promise<boolean> = (candidate) => mayDecide(session, candidate)
): Promise<ProposedChangeView> {
  const directory = await loadOrganizationDirectory(session.organizationId)
  const nameOf = (userId: string | null) => (userId ? (directory.get(userId)?.name ?? null) : null)
  const undecided = row.status === 'proposed' && !claimIsLive(row)
  const decider = undecided && (await decides(row))
  const canDecide = decider && (await readsEveryTarget(session, row))
  const base = {
    id: row.id,
    status: row.status,
    proposedByKind: row.proposedByKind,
    onBehalfOf: row.onBehalfOf,
    onBehalfOfName: nameOf(row.onBehalfOf),
    originConversationId: row.originConversationId,
    originMessageId: row.originMessageId,
    createdAt: row.createdAt.toISOString(),
    decidedBy: row.decidedBy,
    decidedByName: nameOf(row.decidedBy),
    decidedAt: row.decidedAt ? row.decidedAt.toISOString() : null,
    results: row.results ?? null,
    canDecide,
    ...(decider && !canDecide && askedFor(session, row) ? { canOnlyDismiss: true as const } : {}),
  }
  const projectId = row.scope === 'project' ? projectOf(row) : row.projectId
  const typed = parseKindPayload(row.kind, row.payload)
  if (typed.kind === 'office_shelf_norm') return { ...base, ...typed, projectId, proposedByKind: 'person' }
  if (typed.kind !== 'operation') return { ...base, ...typed, projectId }
  const op = findOperation(typed.payload.operation)
  const targets = op ? await describeTargets(session, op, typed.payload.input, directory) : []
  const decisions = isDecisionOperation(typed.payload.operation) ? await decisionsOf(session, typed.payload.input) : undefined
  const automated = setsUpAnAutomation(typed.payload.operation) ? typed.payload.input.params?.id : undefined
  const officeWide = canDecide && typeof automated === 'string' ? await mayOfferToOffice(session, automated) : undefined
  const timeZone = typeof automated === 'string' ? await officeTimeZone(session.organizationId) : undefined
  return {
    ...base,
    ...typed,
    projectId,
    targets,
    ...(decisions && { decisions }),
    ...(timeZone && { timeZone }),
    ...(officeWide === undefined ? {} : { officeWide }),
  }
}

const setsUpAnAutomation = (operation: string): boolean => operation === 'task-create' || operation === 'task-update'

const mayOfferToOffice = (session: AuthorizedSession, projectId: string): Promise<boolean> =>
  can(session, 'project:skills:manage', { type: 'project', id: projectId })

async function decisionsOf(session: AuthorizedSession, input: OperationPayload['input']): Promise<NamedDecision[]> {
  const projectId = input.params?.id
  if (typeof projectId !== 'string') return []
  const read = await decisionsNamed(session, projectId, decisionIdsIn(input)).catch((error: unknown) => {
    if (isApiError(error)) return []
    throw error
  })
  return read.map((decision) => namedDecisionSchema.parse(decision))
}

export async function getProposal(session: AuthorizedSession, id: string): Promise<ProposedChangeView> {
  return toView(session, await requireReadableProposal(session, id))
}

const outcomeOf = (results: readonly ProposedChangeResult[]) => {
  const applied = results.filter((result) => result.ok).length
  if (applied === results.length) return 'applied' as const
  return applied === 0 ? ('failed' as const) : ('partially_applied' as const)
}

export interface ApplyProposalOptions extends ApplyProposalBody {
  locale?: Locale
}

function requireTakesWithout(row: ProposedChangeRow): void {
  const typed = parseKindPayload(row.kind, row.payload)
  if (typed.kind === 'operation' && takesWithout(typed.payload)) return
  throw new UnprocessableError('Nothing can be left out of this proposal', { reason: 'proposal-takes-no-selection' })
}

function requireTakesChoices(row: ProposedChangeRow): void {
  const typed = parseKindPayload(row.kind, row.payload)
  if (typed.kind === 'operation' && takesChoices(typed.payload)) return
  throw new UnprocessableError('This proposal is not a task', { reason: 'proposal-is-no-task' })
}

async function tellOperationDismissed(session: AuthorizedSession, row: ProposedChangeRow): Promise<void> {
  const typed = parseKindPayload(row.kind, row.payload)
  if (typed.kind === 'operation') await dismissOperation(typed.payload, session)
}

/** A program the person connected shows neither what is sent nor may it read what a service answers. */
const sendsOutside = (row: ProposedChangeRow): boolean => {
  const payload = operationPayloadSchema.safeParse(row.payload)
  return row.kind === 'operation' && payload.success && findOperation(payload.data.operation)?.outsideAnswer !== undefined
}

const decidedOnItsCard = () =>
  new ForbiddenError(`The person allows this only on its card in ${PRODUCT_NAME}, where they see everything that is sent.`, {
    reason: 'proposal-decided-in-app',
  })

export async function applyProposal(
  session: AuthorizedSession,
  id: string,
  request: Request,
  options: ApplyProposalOptions = {}
): Promise<ProposedChangeView> {
  requirePersonDecision('Applying a proposal')
  const row = await requireReadableProposal(session, id)
  if (row.status !== 'proposed') throw alreadyDecided(row)
  if (actingDecision() && sendsOutside(row)) throw decidedOnItsCard()
  await requireDecider(session, row)
  await requireTargetsOfOperationReadable(session, row)
  if (options.without) requireTakesWithout(row)
  if (options.task) requireTakesChoices(row)
  const claim = await claimProposedChange(session.organizationId, id, session.userId, staleBefore())
  if (!claim) {
    const now = await findProposedChange(session.organizationId, id)
    throw now && now.status === 'proposed' ? beingApplied() : alreadyDecided(now ?? row)
  }
  let results: ProposedChangeResult[]
  try {
    results = await applyKind(parseKindPayload(claim.kind, claim.payload), {
      session,
      projectId: claim.projectId,
      request,
      originConversationId: claim.originConversationId,
      locale: options.locale ?? defaultLocale,
      memoryScope: options.memoryScope,
      norms: options.norms,
      without: options.without,
      task: options.task,
      proposalId: claim.id,
      onBehalfOf: claim.onBehalfOf,
      ownShelfOf: claim.ownShelfOf,
    })
  } catch (error) {
    await releaseProposedChange(session.organizationId, claim)
    throw error
  }
  const settled = await settleProposedChange(session.organizationId, claim, { status: outcomeOf(results), results: stripJsonNullBytes(results) })
  if (!settled) throw new ConflictError('This proposal was decided while it was being applied', { reason: 'proposal-decided' })
  afterDecision(session, settled)
  return toView(session, settled)
}

export async function dismissProposal(session: AuthorizedSession, id: string): Promise<ProposedChangeView> {
  requirePersonDecision('Dismissing a proposal')
  const row = await requireReadableProposal(session, id)
  if (row.status !== 'proposed') throw alreadyDecided(row)
  await requireDecider(session, row)
  if (!askedFor(session, row)) await requireTargetsOfOperationReadable(session, row)
  const dismissed = await dismissProposedChange(session.organizationId, id, session.userId, staleBefore())
  if (!dismissed) {
    const now = await findProposedChange(session.organizationId, id)
    throw now && now.status === 'proposed' ? beingApplied() : alreadyDecided(now ?? row)
  }
  await tellOperationDismissed(session, dismissed)
  afterDecision(session, dismissed)
  return toView(session, dismissed)
}

async function shelvesAskedFor(
  session: AuthorizedSession,
  { projectId, shelf }: ParsedProposalListQuery
): Promise<{ shelves: ProposalShelf[]; projectNames: ReadonlyMap<string, string> }> {
  if (projectId) {
    await requireProjectAccess(session, projectId, 'project:view')
    return { shelves: [{ scope: 'project', projectId }], projectNames: new Map() }
  }
  if (shelf) return { shelves: [{ scope: shelf }], projectNames: new Map() }
  const { projects } = await reachFor(session, { kind: 'office' })
  return {
    shelves: [
      ...projects.map(({ project }) => ({ scope: 'project' as const, projectId: project.id })),
      ...PROPOSAL_LIST_SHELVES.map((scope) => ({ scope })),
    ],
    projectNames: new Map(projects.map(({ project }) => [project.id, project.name])),
  }
}

function oncePer<Asked, Answer>(key: (asked: Asked) => string | null, ask: (asked: Asked) => Promise<Answer>): (asked: Asked) => Promise<Answer> {
  const answers = new Map<string | null, Promise<Answer>>()
  return (asked) => {
    const known = answers.get(key(asked))
    if (known) return known
    const answer = ask(asked)
    answers.set(key(asked), answer)
    return answer
  }
}

export async function listOpenProposals(session: AuthorizedSession, query: ParsedProposalListQuery): Promise<ProposalListResponse> {
  const { shelves, projectNames } = await shelvesAskedFor(session, query)
  const rows = await listShelfProposals(session.organizationId, shelves, {
    statuses: ['proposed'],
    kind: query.kind,
    after: query.cursor,
    limit: query.limit + 1,
  })
  const hasMore = rows.length > query.limit
  const page = hasMore ? rows.slice(0, query.limit) : rows
  const otherChats = page.flatMap(({ originConversationId: from }) => (from && from !== actingTurn()?.conversationId ? [from] : []))
  const hiddenChats = await personalUseChatsHiddenFromAgent(session.organizationId, session.userId, otherChats)
  const decides = oncePer(
    (row: ProposedChangeRow) => `${row.scope} ${row.projectId} ${row.kind}`,
    (row) => mayDecide(session, row)
  )
  const folderPaths = oncePer(
    (projectId: string | null) => projectId,
    (projectId) => shelfFolderPaths(session, projectId)
  )
  const listed = await Promise.all(
    page.map(async (row): Promise<ListedProposal | null> => {
      if (row.originConversationId && (hiddenChats.has(row.originConversationId) || !(await readableBy(session, row)))) return null
      if (hiddenFromOthers(session, row)) return null
      const typed = parseKindPayload(row.kind, row.payload)
      const named = await documentsFor(session, row, typed)
      if (named === null) return null
      const target = filingSuggestionTarget(typed, row.originConversationId)
      const open = target ? stillToFile(named, target, await folderPaths(row.projectId)) : named
      if (target && named.length > 0 && open.length === 0) return null
      return {
        proposal: await toView(session, row, decides),
        documents: open.map(({ id, name }) => ({ id, name })),
        summary: summaryOf(typed),
        ...(row.projectId && projectNames.has(row.projectId) ? { projectName: projectNames.get(row.projectId) } : {}),
      }
    })
  )
  return {
    proposals: listed.filter((entry): entry is ListedProposal => entry !== null),
    nextCursor: hasMore ? proposalCursorOf(page[page.length - 1]!) : null,
  }
}

export interface ShelfProposalRecord {
  id: string
  status: ProposedChangeStatus
  typed: KindPayload
  originConversationId: string | null
  claimed: boolean
}

export async function listShelfFileProposals(
  organizationId: string,
  shelf: ProposalShelf
): Promise<ShelfProposalRecord[]> {
  const rows = await listShelfProposals(organizationId, [shelf], {
    statuses: ['proposed', 'dismissed'],
    kind: 'file_operation',
    limit: 500,
  })
  return rows.flatMap((row) => {
    try {
      return [
        {
          id: row.id,
          status: row.status,
          typed: parseKindPayload(row.kind, row.payload),
          originConversationId: row.originConversationId,
          claimed: claimIsLive(row),
        },
      ]
    } catch {
      return []
    }
  })
}

export async function withdrawProposal(organizationId: string, id: string): Promise<boolean> {
  const withdrawn = await deleteUndecidedProposedChange(organizationId, id, staleBefore())
  if (withdrawn) bestEffortInBackground('attention (withdrawn)', () => onProposalDecided({ organizationId, proposalId: id }))
  return withdrawn
}

/** What they would run is off the table. Nobody decided them, so they do not count as dismissed. */
export async function withdrawOperationProposals(owner: { organizationId: string; userId: string }, about: OperationCallsAbout): Promise<void> {
  for (const id of await findOpenProposalsAbout(owner, about)) await withdrawProposal(owner.organizationId, id)
}
