/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/auth/pinned-session', () => ({ resolvePinnedRequesterSessionStrict: vi.fn() }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/sharing/access', () => ({ requireResourceAccess: vi.fn() }))
vi.mock('@/lib/conversations/repository', () => ({
  findConversationTenancy: vi.fn(),
  findConversationStartedAt: vi.fn(async () => null),
}))
vi.mock('@/lib/project-profile/prompt-view-load', () => ({ loadProjectPromptView: vi.fn() }))
vi.mock('@/lib/org-instructions/service', () => ({ resolveOrgInstructions: vi.fn() }))
vi.mock('@/lib/projects/memory-service', () => ({ buildMemoryDigests: vi.fn() }))
vi.mock('@/lib/personal-memory/service', () => ({ buildPersonalMemoryDigest: vi.fn() }))
vi.mock('@/lib/conversations/temporary', () => ({ isTemporaryConversation: vi.fn() }))
vi.mock('@/lib/projects/proposal-decisions', async (original) => ({
  ...(await original<typeof import('@/lib/projects/proposal-decisions')>()),
  buildProposalDecisionsBlock: vi.fn(),
}))
vi.mock('@/lib/project-decisions/prompt-block', () => ({ buildDecisionLogBlock: vi.fn(async () => 'Decision log') }))
vi.mock('@/lib/documents/review-decisions', () => ({ buildReviewDecisionsBlock: vi.fn() }))
vi.mock('@/lib/filing/folder-descriptions-block', () => ({
  buildFolderDescriptionBlocks: vi.fn(async () => ({ project: null, office: null })),
}))
vi.mock('@/lib/conversations/cross-project-use', () => ({
  drewOnOtherProjects: vi.fn(async () => false),
}))
vi.mock('@/lib/conversation-context/types', async (original) => ({
  ...(await original<typeof import('@/lib/conversation-context/types')>()),
  isSoloAudience: vi.fn(() => true),
}))
vi.mock('@/lib/conversations/restricted-use-repository', () => ({
  readConversationAudience: vi.fn(async () => ({})),
  markAnswerRestrictedUse: vi.fn(async () => undefined),
}))
vi.mock('@/lib/conversation-context/record', () => ({ recordDecidedAnswer: vi.fn(async () => true) }))
vi.mock('@/lib/file-server/service', () => ({ serverInProject: vi.fn(async () => ({ folders: [], missing: null, mayLink: false })) }))
vi.mock('@/lib/connectors/turn-facts', () => ({ connectorsForTurn: vi.fn(async () => []) }))
vi.mock('@/lib/db', () => ({ getDb: vi.fn(() => ({})) }))
vi.mock('@/lib/inbox/repository', () => ({ EVERY_INBOX_TYPE: 'every-type', countInboxBadge: vi.fn(async () => ({ pending: 3, unread: 0 })) }))
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg: vi.fn() }))
vi.mock('@/lib/tasks/repository', () => ({ listRunsInProject: vi.fn(async () => []) }))
vi.mock('@/lib/tasks/run-chat', () => ({ buildConversationRunBlock: vi.fn(async () => 'CONVERSATION_RUN v1') }))
vi.mock('@/lib/proposals/repository', () => ({ listConversationProposals: vi.fn(async () => []) }))
vi.mock('@/lib/base-knowledge/office/service', () => ({ baseKnowledgeForTurn: vi.fn(async () => null) }))
vi.mock('@/lib/base-knowledge/office/access', () => ({ officeStandardsEnabled: vi.fn(async () => false) }))
const { UNAVAILABLE } = vi.hoisted(() => ({
  UNAVAILABLE: {
    gate: { state: 'knowledge_unavailable', reason: null, leaves: [] },
    packs: [], chains: {}, date: '2026-12-14', procedures: [], uses: [], text: null, retrieval: { countries: [] },
  } as const,
}))
vi.mock('@/lib/base-knowledge/context/service', () => ({ knowledgeContextForTurn: vi.fn(async () => structuredClone(UNAVAILABLE)) }))
vi.mock('@/lib/bim/model-kinds-repository', () => ({ projectModelKinds: vi.fn(async () => ({ ifc: true, dxf: false, pdf: true })) }))
vi.mock('@/lib/db/tenant-context', async (original) => ({
  ...(await original<typeof import('@/lib/db/tenant-context')>()),
  withTenant: vi.fn(async (_scope: unknown, run: () => Promise<unknown>) => run()),
  withPlatformAccess: vi.fn(async (_reason: string, run: () => Promise<unknown>) => run()),
}))

import { resolvePinnedRequesterSessionStrict } from '@/lib/auth/pinned-session'
import { knowledgeContextForTurn } from '@/lib/base-knowledge/context/service'
import { baseKnowledgeForTurn } from '@/lib/base-knowledge/office/service'
import { officeStandardsEnabled } from '@/lib/base-knowledge/office/access'
import { requireProjectAccess } from '@/lib/authz/projects'
import { CHAT_PERMISSIONS } from '@/lib/authz/chat'
import { requireResourceAccess } from '@/lib/sharing/access'
import { findConversationStartedAt, findConversationTenancy } from '@/lib/conversations/repository'
import { withTenant, withPlatformAccess } from '@/lib/db/tenant-context'
import { loadProjectPromptView } from '@/lib/project-profile/prompt-view-load'
import { resolveOrgInstructions } from '@/lib/org-instructions/service'
import { buildMemoryDigests } from '@/lib/projects/memory-service'
import { buildPersonalMemoryDigest } from '@/lib/personal-memory/service'
import { isTemporaryConversation } from '@/lib/conversations/temporary'
import { buildProposalDecisionsBlock } from '@/lib/projects/proposal-decisions'
import { buildReviewDecisionsBlock } from '@/lib/documents/review-decisions'
import { drewOnOtherProjects } from '@/lib/conversations/cross-project-use'
import { isSoloAudience } from '@/lib/conversation-context/types'
import { closedContext } from '@/lib/conversation-context/context.fixtures'
import { decisionOf, signDecision, TURN_DECISION_HEADER, TURN_DECISION_SIGNATURE_HEADER } from '@/lib/conversation-context/wire'
import { markAnswerRestrictedUse, readConversationAudience } from '@/lib/conversations/restricted-use-repository'
import { recordDecidedAnswer } from '@/lib/conversation-context/record'
import { connectorsForTurn } from '@/lib/connectors/turn-facts'
import { serverInProject } from '@/lib/file-server/service'
import { countInboxBadge } from '@/lib/inbox/repository'
import { findProjectInOrg } from '@/lib/projects/repository'
import { listConversationProposals } from '@/lib/proposals/repository'
import type { ProposedChangeRow } from '@/lib/proposals/repository'
import { ForbiddenError, NotFoundError, ServiceUnavailableError } from '@/lib/api/errors'
import {
  buildRequestContextEnvelopeHeaders, REQUEST_CONTEXT_MAX_AGE_MS,
  type RequestContextInput,
} from '@/lib/request-context'
import { turnContextResponseSchema } from '@/lib/turn-context/wire'

const DIGESTS = {
  ranked: 'Digest',
  standingProject: 'Standing digest',
  standingOffice: 'Office digest',
  recalled: 'Recalled digest',
}
import { POST } from './route'

const SECRET = 'turn-context-test-token' // pragma: allowlist secret
const SESSION = {
  userId: 'user_1', organizationId: 'org_1', email: 'requester@example.test', name: null,
  organizationMembershipId: 'om_1', role: 'member', permissions: [],
  accessToken: '', featureFlags: null,
}
const LARGE_PROFILE = 'PROJECT_CONTEXT v1\n' + 'ä'.repeat(4000)

function signedHeaders(overrides: RequestContextInput = {}) {
  return buildRequestContextEnvelopeHeaders({
    organizationId: 'org_1', userId: 'user_1', projectId: 'proj_1',
    conversationId: 's_text-conversation', issuedAt: Date.now(), contextTransport: 'bff',
    ...overrides,
  }, SECRET)
}

function call(body: unknown = {}, headers: Record<string, string> = signedHeaders()) {
  return POST(new Request('https://grid.test/api/internal/turn-context', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-internal-token': SECRET, ...headers },
    body: JSON.stringify(body),
  }))
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('INTERNAL_API_TOKEN', SECRET)
  vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue(SESSION)
  vi.mocked(withTenant).mockImplementation(async (_scope, run) => run())
  vi.mocked(withPlatformAccess).mockImplementation(async (_reason, run) => run())
  vi.mocked(findConversationTenancy).mockResolvedValue({
    organizationId: 'org_1', projectId: 'proj_1', visibility: 'private',
    createdBy: 'user_1', deletedAt: null,
  })
  vi.mocked(loadProjectPromptView).mockResolvedValue(LARGE_PROFILE)
  vi.mocked(resolveOrgInstructions).mockResolvedValue('Standing instructions')
  vi.mocked(buildMemoryDigests).mockResolvedValue(DIGESTS)
  vi.mocked(buildPersonalMemoryDigest).mockResolvedValue(null)
  vi.mocked(isTemporaryConversation).mockResolvedValue(false)
  vi.mocked(buildProposalDecisionsBlock).mockResolvedValue('Proposal decisions')
  vi.mocked(buildReviewDecisionsBlock).mockResolvedValue('Review decisions')
  vi.mocked(isSoloAudience).mockReturnValue(true)
  vi.mocked(readConversationAudience).mockResolvedValue({} as never)
  vi.mocked(countInboxBadge).mockResolvedValue({ pending: 3, unread: 0 })
  vi.mocked(listConversationProposals).mockResolvedValue([])
  vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-editor', closed: false, readsBecauseClosed: false })
  vi.mocked(findProjectInOrg).mockResolvedValue(null)
})

function proposalRow(overrides: Partial<ProposedChangeRow>): ProposedChangeRow {
  return {
    id: 'prop-1', organizationId: 'org_1', projectId: 'proj_1', scope: 'project', kind: 'operation',
    payload: { operation: 'project-folder-create', input: {}, summary: 'Create a folder (name: Fotos)' },
    status: 'proposed', proposedByKind: 'agent', onBehalfOf: 'user_1', originConversationId: 's_text-conversation',
    originMessageId: null, originCardIndex: null, createdAt: new Date(), decidedBy: null, decidedAt: null,
    results: null, applyingBy: null, applyingSince: null, originTraceId: null,
    ...overrides,
  } as ProposedChangeRow
}

describe('POST /api/internal/turn-context', () => {
  it('says when the conversation drew on another project (ADR-0094), so the turn starts with its doors shut', async () => {
    vi.mocked(drewOnOtherProjects).mockResolvedValueOnce(true)

    const { data } = await (await call()).json()

    expect(data.drewOnOtherProjects).toBe(true)
    expect(drewOnOtherProjects).toHaveBeenCalledWith('s_text-conversation', 'org_1')
  })

  it('carries the office’s own standards only for an office with the office-standards entitlement', async () => {
    vi.mocked(officeStandardsEnabled).mockResolvedValue(true)
    vi.mocked(baseKnowledgeForTurn).mockResolvedValue({ block: 'OFFICE_BASE_KNOWLEDGE v1', labels: [] } as never)
    expect((await (await call()).json()).data.baseKnowledge).toBe('OFFICE_BASE_KNOWLEDGE v1')
    expect(officeStandardsEnabled).toHaveBeenCalledWith('org_1')
    expect(baseKnowledgeForTurn).toHaveBeenCalledWith('org_1', 'proj_1', expect.any(Promise), null)
    await expect(vi.mocked(baseKnowledgeForTurn).mock.calls[0]?.[2]).resolves.toEqual(UNAVAILABLE)

    vi.mocked(baseKnowledgeForTurn).mockClear()
    vi.mocked(officeStandardsEnabled).mockResolvedValue(false)
    const { data } = await (await call()).json()
    expect(data.baseKnowledge).toBeNull()
    expect(data.baseKnowledgeLabels).toEqual([])
    expect(baseKnowledgeForTurn).not.toHaveBeenCalled()
  })

  it('reads the law and the office standards on the day the conversation began, so a day passing changes nothing (ADR-0204)', async () => {
    vi.mocked(officeStandardsEnabled).mockResolvedValue(true)
    vi.mocked(findConversationStartedAt).mockResolvedValueOnce(new Date('2026-11-03T23:30:00Z'))
    await call()
    expect(knowledgeContextForTurn).toHaveBeenCalledWith('org_1', 'proj_1', expect.any(Function), 's_text-conversation', 'turn', '2026-11-04')
    expect(baseKnowledgeForTurn).toHaveBeenCalledWith('org_1', 'proj_1', expect.any(Promise), '2026-11-04')
  })

  it('fails the turn context when the day the conversation began cannot be read, never reading the law on another day', async () => {
    vi.mocked(findConversationStartedAt).mockRejectedValueOnce(new Error('db down'))
    expect((await call()).status).toBeGreaterThanOrEqual(500)
    expect(knowledgeContextForTurn).not.toHaveBeenCalled()
  })

  it('always carries the knowledge context, unreadable as knowledge_unavailable, never absent (ADR-0175)', async () => {
    const { data } = await (await call()).json()
    expect(data.knowledgeContext).toEqual(UNAVAILABLE)
    expect(knowledgeContextForTurn).toHaveBeenCalledWith('org_1', 'proj_1', expect.any(Function), 's_text-conversation', 'turn', null)
    const { knowledgeContext: _dropped, ...without } = data
    expect(turnContextResponseSchema.safeParse(without).success).toBe(false)
  })

  it('returns the complete >6200-byte profile through a body, with current memory and instructions', async () => {
    const response = await call({ query: '  fire safety  ' })
    expect(response.status).toBe(200)
    const { data } = await response.json()
    expect(turnContextResponseSchema.parse(data)).toEqual({
      projectContext: LARGE_PROFILE,
      projectMemory: 'Digest',
      standingProjectMemory: 'Standing digest',
      officeMemory: 'Office digest',
      recalledMemory: 'Recalled digest',
      decisionLog: 'Decision log',
      proposalDecisions: 'Proposal decisions',
      reviewDecisions: 'Review decisions',
      conversationRun: 'CONVERSATION_RUN v1',
      folderDescriptions: null,
      officeFolderDescriptions: null,
      orgInstructions: 'Standing instructions',
      personalMemory: null,
      temporary: false,
      drewOnOtherProjects: false,
      workspace: expect.stringContaining('WORKSPACE v1'),
      baseKnowledge: null,
      baseKnowledgeLabels: [],
      knowledgeContext: UNAVAILABLE,
      // The project holds a PDF, and the session does not hold `drawing-measure`: it is not stated (ADR-0190).
      projectModels: { ifc: true, dxf: false, pdf: false },
      unavailable: [],
    })
    expect(Buffer.byteLength(data.projectContext)).toBeGreaterThan(6200)
    expect(resolvePinnedRequesterSessionStrict).toHaveBeenCalledWith({
      userId: 'user_1', organizationId: 'org_1', email: null,
    })
    expect(withTenant).toHaveBeenCalledWith({ organizationId: 'org_1', userId: 'user_1' }, expect.any(Function))
    expect(requireProjectAccess).toHaveBeenCalledWith(SESSION, 'proj_1', CHAT_PERMISSIONS, { unavailableWhenUnread: true })
    expect(requireResourceAccess).toHaveBeenCalledWith(SESSION, 'conversation', 's_text-conversation', 'viewer', { unavailableWhenUnread: true })
    expect(withPlatformAccess).toHaveBeenCalledWith(expect.stringContaining('existence probe'), expect.any(Function))
    expect(loadProjectPromptView).toHaveBeenCalledWith('proj_1', 'org_1')
    expect(buildMemoryDigests).toHaveBeenCalledTimes(1)
    expect(buildMemoryDigests).toHaveBeenCalledWith('proj_1', 'org_1', expect.objectContaining({ query: 'fire safety' }))
    expect(buildReviewDecisionsBlock).toHaveBeenCalledWith('s_text-conversation', 'org_1')
    expect(resolveOrgInstructions).toHaveBeenCalledWith('org_1')
  })

  it('hands the turn the asker’s personal memory, read as the envelope’s person, and answers without it when it fails (ADR-0180)', async () => {
    vi.mocked(buildPersonalMemoryDigest).mockResolvedValueOnce('PERSONAL_MEMORY v1\n- [preference] "Answers in short paragraphs."')
    const { data } = await (await call()).json()
    expect(data.personalMemory).toBe('PERSONAL_MEMORY v1\n- [preference] "Answers in short paragraphs."')
    expect(buildPersonalMemoryDigest).toHaveBeenCalledWith({ organizationId: 'org_1', userId: 'user_1' })
    expect(withTenant).toHaveBeenCalledWith({ organizationId: 'org_1', userId: 'user_1' }, expect.any(Function))

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.mocked(buildPersonalMemoryDigest).mockRejectedValueOnce(new Error('db down'))
    const response = await call()
    expect(response.status).toBe(200)
    expect((await response.json()).data.personalMemory).toBeNull()
    warn.mockRestore()
  })

  it('keeps personal memory out of a conversation others read: the answer is theirs to read too', async () => {
    vi.mocked(buildPersonalMemoryDigest).mockResolvedValue('PERSONAL_MEMORY v1\n- [profile] "Leads the fire-safety reviews."')
    vi.mocked(isSoloAudience).mockReturnValue(false)

    const { data } = await (await call()).json()

    expect(data.personalMemory).toBeNull()
    expect(buildPersonalMemoryDigest).not.toHaveBeenCalled()
    expect(data.workspace).toContain('shared (others read it')
    expect(readConversationAudience).toHaveBeenCalledTimes(1)
  })

  it('delivers personal memory in a solo conversation, reading the audience once', async () => {
    vi.mocked(buildPersonalMemoryDigest).mockResolvedValue('PERSONAL_MEMORY v1\n- [profile] "Leads the fire-safety reviews."')

    const { data } = await (await call()).json()

    expect(data.personalMemory).toContain('Leads the fire-safety reviews.')
    expect(isSoloAudience).toHaveBeenCalledWith(expect.anything(), 'user_1')
    expect(readConversationAudience).toHaveBeenCalledTimes(1)
    expect(readConversationAudience).toHaveBeenCalledWith(expect.anything(), 'org_1', 's_text-conversation')
  })

  it('fails closed: no personal memory when the audience cannot be read', async () => {
    vi.mocked(buildPersonalMemoryDigest).mockResolvedValue('PERSONAL_MEMORY v1\n- [profile] "Leads the fire-safety reviews."')
    vi.mocked(readConversationAudience).mockRejectedValueOnce(new Error('db down'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const response = await call()

    expect(response.status).toBe(200)
    expect((await response.json()).data.personalMemory).toBeNull()
    expect(buildPersonalMemoryDigest).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it('narrows personal memory and the workspace line by the turn decision (ADR-0194)', async () => {
    vi.mocked(buildPersonalMemoryDigest).mockResolvedValue('PERSONAL_MEMORY v1\n- [profile] "Leads the fire-safety reviews."')
    const closed = closedContext('chat', 's_text-conversation')
    const decision = signDecision(
      decisionOf({ ...closed, audience: { ...closed.audience, solo: false, version: 4 }, may: { ...closed.may, workspaceRead: 'document+projectFacts' } }, { organizationId: 'org_1', userId: 'user_1' }, null, Date.now()),
      SECRET,
    )

    const { data } = await (
      await call({}, { ...signedHeaders(), [TURN_DECISION_HEADER]: decision.header, [TURN_DECISION_SIGNATURE_HEADER]: decision.signature })
    ).json()

    expect(data.personalMemory).toBeNull()
    expect(data.workspace).toContain("shared (others read it, so a workspace read runs only on a document or a project's facts")
  })

  it('withholds personal memory once the chat was shared after the turn was decided solo', async () => {
    vi.mocked(buildPersonalMemoryDigest).mockResolvedValue('PERSONAL_MEMORY v1')
    vi.mocked(isSoloAudience).mockReturnValue(false)
    const closed = closedContext('chat', 's_text-conversation')
    const decision = signDecision(
      decisionOf(
        { ...closed, audience: { ...closed.audience, solo: true, version: 1 }, may: { ...closed.may, personalMemory: true, workspaceRead: 'all' } },
        { organizationId: 'org_1', userId: 'user_1' },
        null,
        Date.now(),
      ),
      SECRET,
    )

    const { data } = await (
      await call({}, { ...signedHeaders(), [TURN_DECISION_HEADER]: decision.header, [TURN_DECISION_SIGNATURE_HEADER]: decision.signature })
    ).json()

    expect(data.personalMemory).toBeNull()
    expect(buildPersonalMemoryDigest).not.toHaveBeenCalled()
    expect(data.workspace).toContain('shared (others read it')
  })

  it('writes the answer’s record and its restricted-use mark beside the prompt blocks, off the decision’s path', async () => {
    const answerId = '5a5a5a5a-0000-4000-8000-000000000001'
    const closed = closedContext('chat', 's_text-conversation')
    const body = decisionOf(closed, { organizationId: 'org_1', userId: 'user_1' }, answerId, Date.now())
    const decision = signDecision(body, SECRET)

    const response = await call({}, { ...signedHeaders(), [TURN_DECISION_HEADER]: decision.header, [TURN_DECISION_SIGNATURE_HEADER]: decision.signature })

    expect(response.status).toBe(200)
    expect(recordDecidedAnswer).toHaveBeenCalledWith(body, 'proj_1')
    expect(markAnswerRestrictedUse).toHaveBeenCalledWith(expect.anything(), 'org_1', 's_text-conversation', answerId)
    expect(response.headers.get('Server-Timing')).toContain('answer-record')
  })

  it('refuses a turn decision that is not signed by the BFF', async () => {
    const closed = closedContext('chat', 's_text-conversation')
    const decision = signDecision(decisionOf({ ...closed, may: { ...closed.may, personalMemory: true } }, { organizationId: 'org_1', userId: 'user_1' }, null, Date.now()), 'forged')

    const response = await call({}, { ...signedHeaders(), [TURN_DECISION_HEADER]: decision.header, [TURN_DECISION_SIGNATURE_HEADER]: decision.signature })

    expect(response.status).toBe(401)
    expect(buildPersonalMemoryDigest).not.toHaveBeenCalled()
  })

  it.each([
    ['another asker', { organizationId: 'org_1', userId: 'user_2' }],
    ['another organisation', { organizationId: 'org_2', userId: 'user_1' }],
  ])('closes a turn whose decision was made for %s, and gives it no project block', async (_, asker) => {
    vi.mocked(buildPersonalMemoryDigest).mockResolvedValue('PERSONAL_MEMORY v1')
    const closed = closedContext('chat', 's_text-conversation')
    const decision = signDecision(
      decisionOf({ ...closed, may: { ...closed.may, personalMemory: true, workspaceRead: 'all' } }, asker, null, Date.now()),
      SECRET,
    )

    const { data } = await (
      await call({}, { ...signedHeaders(), [TURN_DECISION_HEADER]: decision.header, [TURN_DECISION_SIGNATURE_HEADER]: decision.signature })
    ).json()

    expect(data.personalMemory).toBeNull()
    expect(data.workspace).toContain('no workspace read runs here')
    expect(data.projectContext).toBeNull()
    expect(loadProjectPromptView).not.toHaveBeenCalled()
    expect(buildMemoryDigests).toHaveBeenCalledWith(undefined, 'org_1', expect.anything())
    expect(buildReviewDecisionsBlock).not.toHaveBeenCalled()
    expect(data.reviewDecisions).toBeNull()
  })

  it('closes a turn whose decision names another conversation', async () => {
    vi.mocked(buildPersonalMemoryDigest).mockResolvedValue('PERSONAL_MEMORY v1')
    const other = closedContext('chat', 's_other')
    const decision = signDecision(decisionOf({ ...other, may: { ...other.may, personalMemory: true, workspaceRead: 'all' } }, { organizationId: 'org_1', userId: 'user_1' }, null, Date.now()), SECRET)

    const { data } = await (
      await call({}, { ...signedHeaders(), [TURN_DECISION_HEADER]: decision.header, [TURN_DECISION_SIGNATURE_HEADER]: decision.signature })
    ).json()

    expect(data.personalMemory).toBeNull()
    expect(data.workspace).toContain('no workspace read runs here')
  })

  it('withholds personal memory from a turn without a conversation, asking for no audience (ADR-0194)', async () => {
    vi.mocked(buildPersonalMemoryDigest).mockResolvedValue('PERSONAL_MEMORY v1\n- [profile] "Leads the fire-safety reviews."')

    const { data } = await (await call({}, signedHeaders({ conversationId: null }))).json()

    expect(data.personalMemory).toBeNull()
    expect(buildPersonalMemoryDigest).not.toHaveBeenCalled()
    expect(readConversationAudience).not.toHaveBeenCalled()
  })

  it('says a temporary conversation is temporary, and still delivers both memories for reading (ADR-0180 rule 2)', async () => {
    vi.mocked(isTemporaryConversation).mockResolvedValue(true)
    vi.mocked(buildPersonalMemoryDigest).mockResolvedValue('PERSONAL_MEMORY v1\n- [profile] "Leads the fire-safety reviews."')

    const { data } = await (await call()).json()

    expect(data.temporary).toBe(true)
    expect(isTemporaryConversation).toHaveBeenCalledWith('s_text-conversation', 'org_1')
    expect(data.projectMemory).toContain('Digest')
    expect(data.personalMemory).toContain('Leads the fire-safety reviews.')
    expect(buildMemoryDigests).toHaveBeenCalled()
  })

  it('fails the turn context when it cannot tell whether the conversation is temporary', async () => {
    vi.mocked(isTemporaryConversation).mockRejectedValueOnce(new Error('db down'))
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await call()).status).toBe(500)
    error.mockRestore()
  })

  it('hands the turn the WORKSPACE block: roles, audience, what waits, and every proposal of this conversation', async () => {
    vi.mocked(listConversationProposals).mockResolvedValueOnce([
      proposalRow({ id: 'prop-2', status: 'failed', results: [{ label: 'x', ok: false, reason: 'folder exists' }] }),
      proposalRow({ id: 'prop-1' }),
    ])
    const { data } = await (await call()).json()
    expect(data.workspace).toContain('organization role member · project role project-editor')
    expect(data.workspace).toContain('conversation: s_text-conversation · solo')
    expect(data.workspace).toContain('inbox: 3 item(s) wait for the asker')
    expect(data.workspace).toContain('- prop-2 · failed · operation: Create a folder (name: Fotos) · failed: "folder exists"')
    expect(data.workspace).toContain('- prop-1 · waiting for the person · operation: Create a folder (name: Fotos)')
    expect(listConversationProposals).toHaveBeenCalledWith('org_1', 's_text-conversation', 9)
  })

  const decided = (kind: 'chat' | 'run', solo = true, workspaceRead: 'all' | 'document+projectFacts' = 'all') => {
    const closed = closedContext(kind, 's_text-conversation')
    const context = { ...closed, audience: { ...closed.audience, solo }, may: { ...closed.may, workspaceRead } }
    const { header, signature } = signDecision(decisionOf(context, { organizationId: 'org_1', userId: 'user_1' }, null, Date.now()), SECRET)
    return { ...signedHeaders(), [TURN_DECISION_HEADER]: header, [TURN_DECISION_SIGNATURE_HEADER]: signature }
  }
  const workspaceOf = async (headers: Record<string, string>) => (await (await call({}, headers)).json()).data.workspace as string

  describe('the connectors of the chat', () => {
    beforeEach(() => {
      vi.stubEnv('REQUIRE_AUTH', 'true')
      vi.mocked(connectorsForTurn).mockResolvedValue([{ name: 'Google Drive', signedIn: true }])
      vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue({ ...SESSION, featureFlags: ['connectors'] })
    })

    it('are named in a chat only the asker reads', async () => {
      expect(await workspaceOf(decided('chat'))).toContain('Google Drive')
      expect(connectorsForTurn).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user_1' }), 's_text-conversation')
    })

    it('are not read for a shared chat, a run, a turn without a decision or an office without the feature', async () => {
      expect(await workspaceOf(decided('chat', false))).not.toContain('Google Drive')
      expect(await workspaceOf(decided('run'))).not.toContain('Google Drive')
      expect(await workspaceOf(signedHeaders())).not.toContain('Google Drive')
      vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue({ ...SESSION, featureFlags: [] })
      expect(await workspaceOf(decided('chat'))).not.toContain('Google Drive')
      expect(connectorsForTurn).not.toHaveBeenCalled()
    })

    it('leave the turn standing when they cannot be read', async () => {
      vi.mocked(connectorsForTurn).mockRejectedValue(new Error('db down'))
      expect(await workspaceOf(decided('chat'))).toContain('WORKSPACE v1')
    })
  })

  describe('the folders on the office’s server', () => {
    const folder = { path: '/server/2024 Lindengasse', connected: true, problem: null }

    beforeEach(() => {
      vi.stubEnv('REQUIRE_AUTH', 'true')
      vi.mocked(serverInProject).mockReset().mockResolvedValue({ folders: [folder], missing: null, mayLink: false } as never)
      vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue({ ...SESSION, featureFlags: ['file-server'] })
    })

    it('are named in a chat only the asker reads', async () => {
      expect(await workspaceOf(decided('chat'))).toContain(folder.path)
    })

    it('are not read for a shared chat or an office without the feature', async () => {
      expect(await workspaceOf(decided('chat', false, 'document+projectFacts'))).not.toContain('/server/')
      vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue({ ...SESSION, featureFlags: [] })
      expect(await workspaceOf(decided('chat'))).not.toContain('/server/')
      expect(serverInProject).not.toHaveBeenCalled()
    })

    it('leave the turn standing when they cannot be read', async () => {
      vi.mocked(serverInProject).mockRejectedValue(new Error('db down'))
      expect(await workspaceOf(decided('chat'))).toContain('WORKSPACE v1')
    })
  })

  it('says a shared conversation is shared, and answers without the parts it could not read', async () => {
    vi.mocked(isSoloAudience).mockReturnValueOnce(false)
    vi.mocked(countInboxBadge).mockRejectedValueOnce(new Error('db down'))
    const response = await call()
    expect(response.status).toBe(200)
    const { data } = await response.json()
    expect(data.workspace).toContain("shared (others read it, so a workspace read runs only on a document or a project's facts")
    expect(data.workspace).not.toContain('inbox:')
  })

  it.each(['organizationId', 'userId', 'projectId', 'conversationId'])('refuses a body %s override', async (field) => {
    expect((await call({ [field]: 'attacker-choice' })).status).toBe(400)
    expect(loadProjectPromptView).not.toHaveBeenCalled()
    expect(resolvePinnedRequesterSessionStrict).not.toHaveBeenCalled()
  })

  it('refuses unsigned, tampered, expired and anonymous capsules', async () => {
    for (const headers of [
      {},
      { ...signedHeaders(), 'X-Request-Context-Sig': 'f'.repeat(64) },
      signedHeaders({ issuedAt: Date.now() - REQUEST_CONTEXT_MAX_AGE_MS - 1000 }),
      signedHeaders({ organizationId: null, userId: null }),
    ]) expect((await call({}, headers)).status).toBe(401)
    expect(loadProjectPromptView).not.toHaveBeenCalled()
  })

  it('checks current membership again on each turn', async () => {
    expect((await call()).status).toBe(200)
    vi.mocked(resolvePinnedRequesterSessionStrict).mockResolvedValue(null)
    vi.mocked(loadProjectPromptView).mockClear()
    expect((await call()).status).toBe(403)
    expect(loadProjectPromptView).not.toHaveBeenCalled()
  })

  it('answers a server error, never a refusal, while the membership cannot be read', async () => {
    vi.mocked(resolvePinnedRequesterSessionStrict).mockRejectedValue(new Error('WorkOS 503'))
    vi.mocked(loadProjectPromptView).mockClear()
    expect((await call()).status).toBe(500)
    expect(requireProjectAccess).not.toHaveBeenCalled()
    expect(loadProjectPromptView).not.toHaveBeenCalled()
  })

  it.each([['project', requireProjectAccess], ['conversation', requireResourceAccess]])(
    'answers a server error, never a refusal, while the access to the %s cannot be read',
    async (_what, check) => {
      vi.mocked(check).mockRejectedValue(new ServiceUnavailableError())
      expect((await call()).status).toBe(503)
      expect(loadProjectPromptView).not.toHaveBeenCalled()
    },
  )

  it('does not mistake a deleted conversation for a new initial turn', async () => {
    vi.mocked(findConversationTenancy).mockResolvedValue({
      organizationId: 'org_1', projectId: 'proj_1', visibility: 'private',
      createdBy: 'user_1', deletedAt: new Date(),
    })
    expect((await call()).status).toBe(404)
    expect(loadProjectPromptView).not.toHaveBeenCalled()
  })

  it('refuses lost project access before reading any prompt data', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(new NotFoundError())
    expect((await call()).status).toBe(404)
    expect(loadProjectPromptView).not.toHaveBeenCalled()
    expect(resolveOrgInstructions).not.toHaveBeenCalled()
  })

  it('refuses lost conversation access rather than treating it as a first turn', async () => {
    vi.mocked(requireResourceAccess).mockRejectedValue(new NotFoundError())
    expect((await call()).status).toBe(404)
    expect(buildReviewDecisionsBlock).not.toHaveBeenCalled()
    expect(loadProjectPromptView).not.toHaveBeenCalled()
  })

  it('refuses a foreign conversation even if the tenant-scoped lookup would hide it', async () => {
    vi.mocked(findConversationTenancy).mockResolvedValue({
      organizationId: 'org_foreign', projectId: null, visibility: 'private',
      createdBy: 'user_foreign', deletedAt: null,
    })
    expect((await call()).status).toBe(404)
    expect(loadProjectPromptView).not.toHaveBeenCalled()
  })

  it('permits a genuinely not-yet-created conversation for the initial turn', async () => {
    vi.mocked(findConversationTenancy).mockResolvedValue(null)
    expect((await call()).status).toBe(200)
    expect(requireResourceAccess).not.toHaveBeenCalled()
    expect(requireProjectAccess).toHaveBeenCalled()
  })

  it('preserves org-wide context when the capsule has no project or conversation', async () => {
    vi.mocked(buildProposalDecisionsBlock).mockClear()
    const response = await call({}, signedHeaders({ projectId: null, conversationId: null }))
    expect(response.status).toBe(200)
    expect((await response.json()).data.projectContext).toBeNull()
    expect(loadProjectPromptView).not.toHaveBeenCalled()
    expect(requireProjectAccess).not.toHaveBeenCalled()
    expect(buildProposalDecisionsBlock).not.toHaveBeenCalled()
    expect(buildMemoryDigests).toHaveBeenCalledWith(undefined, 'org_1', expect.objectContaining({ query: undefined }))
  })

  it('rejects malformed query types and trimmed queries exceeding 2000 characters', async () => {
    expect((await call({ query: 'a'.repeat(2001) })).status).toBe(400)
    expect((await call({ query: 42 })).status).toBe(400)
    expect((await call({ query: ' ' + 'a'.repeat(2000) + ' ' })).status).toBe(200)
  })

  it('never turns prompt authorization or read failures into a success fallback', async () => {
    vi.mocked(loadProjectPromptView).mockRejectedValue(new ForbiddenError())
    expect((await call()).status).toBe(403)
    vi.mocked(loadProjectPromptView).mockRejectedValue(new Error('Database unavailable'))
    expect((await call()).status).toBe(500)
  })

  it('keeps proposal/review decisions best-effort without losing the memory digest', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.mocked(buildProposalDecisionsBlock).mockRejectedValue(new Error('scan failed'))
    vi.mocked(buildReviewDecisionsBlock).mockRejectedValue(new Error('scan failed'))
    const response = await call()
    expect(response.status).toBe(200)
    const { data } = await response.json()
    expect(data.projectMemory).toBe('Digest')
    expect(data.standingProjectMemory).toBe('Standing digest')
    expect([data.proposalDecisions, data.reviewDecisions]).toEqual([null, null])
    expect(data.unavailable).toEqual(['proposalDecisions', 'reviewDecisions'])
    expect(warn.mock.calls.map(([message]) => message)).toEqual(expect.arrayContaining([
      '[Turn Context API] Failed to load proposal decisions:',
      '[Turn Context API] Failed to load review decisions:',
    ]))
    warn.mockRestore()
  })
})
