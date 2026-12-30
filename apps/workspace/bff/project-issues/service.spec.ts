/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/agent-api/acting-session', () => ({ actingReaderIsAgent: vi.fn(() => false) }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/authz/project-membership', () => ({ PERMISSION_CHECKS_AT_ONCE: 4, userHoldsProjectPermission: vi.fn() }))
vi.mock('@/lib/conversations/audience-widening', () => ({ assertMayWidenConversation: vi.fn() }))
vi.mock('@/lib/conversations/repository', () => ({ findMessageInConversation: vi.fn() }))
vi.mock('@/lib/sharing/access', () => ({ requireResourceAccess: vi.fn(), resolveResourceAccess: vi.fn() }))
vi.mock('@/lib/sharing/registry', () => ({
  roleSatisfies: (role: string, minimum: string) => ['viewer', 'collaborator', 'owner'].indexOf(role) >= ['viewer', 'collaborator', 'owner'].indexOf(minimum),
}))
vi.mock('@/lib/sharing/directory', () => ({
  loadOrganizationDirectory: vi.fn(async () => new Map([
    ['anna', { userId: 'anna', name: 'Anna', email: 'a@x', profilePictureUrl: null }],
    ['bert', { userId: 'bert', name: 'Bert', email: 'b@x', profilePictureUrl: null }],
  ])),
}))
vi.mock('@/lib/authz/folder-access', () => ({ getHiddenFolderIds: vi.fn() }))
vi.mock('@/lib/documents/repository', () => ({ findDocumentTenancy: vi.fn() }))
vi.mock('./notices', () => ({ onIssueHeld: vi.fn(), onIssueClosed: vi.fn(), onIssueReplied: vi.fn(), onIssueReworded: vi.fn() }))
vi.mock('./repository', () => ({
  AnswerAlreadyHandedOverError: class extends Error {},
  TooManyOpenIssuesError: class extends Error {},
  TooManyRepliesError: class extends Error {},
  findProjectIssue: vi.fn(),
  insertIssueReply: vi.fn(),
  listIssueReplies: vi.fn(),
  listIssuesOfConversation: vi.fn(),
  insertProjectIssue: vi.fn(),
  listProjectIssues: vi.fn(),
  updateProjectIssue: vi.fn(),
}))

import { ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { userHoldsProjectPermission } from '@/lib/authz/project-membership'
import { getHiddenFolderIds } from '@/lib/authz/folder-access'
import { findDocumentTenancy } from '@/lib/documents/repository'
import { requireProjectAccess } from '@/lib/authz/projects'
import { assertMayWidenConversation } from '@/lib/conversations/audience-widening'
import { findMessageInConversation } from '@/lib/conversations/repository'
import type { ProjectIssueRow } from '@/lib/db/schema/project-issues'
import type { Message } from '@/lib/db/schema/messages'
import { requireResourceAccess, resolveResourceAccess, type ResourceAccess } from '@/lib/sharing/access'
import { onIssueClosed, onIssueHeld, onIssueReplied, onIssueReworded } from './notices'
import {
  AnswerAlreadyHandedOverError,
  findProjectIssue,
  insertIssueReply,
  insertProjectIssue,
  listIssueReplies,
  listIssuesOfConversation,
  updateProjectIssue,
} from './repository'
import { changeProjectIssue, handOverAnswer, listIssuesOfChat, readProjectIssue, replyToIssue } from './service'

const sessionOf = (userId: string) => ({ userId, organizationId: 'org' }) as AuthorizedSession
const access = (role: ResourceAccess['role'], projectId = 'p1'): ResourceAccess => ({
  role, reason: 'grant', visibility: 'private', container: { organizationId: 'org', projectId }, contentLocked: false, canEscalate: false,
})
const ANSWER = {
  id: 'm1',
  role: 'assistant',
  content: 'Der Fluchtweg ist **3 m zu lang** [1].\n\nMehr dazu.',
  createdAt: new Date('2026-12-20T10:00:00Z'),
  metadata: { citations: { v: 1, sources: [] }, provenance: { thinkingSteps: ['private'] } },
} as unknown as Message
const ROW: ProjectIssueRow = {
  id: 'i1', organizationId: 'org', projectId: 'p1', number: 1, body: 'Fluchtweg', status: 'open', assigneeUserId: 'bert', dueOn: '2027-01-15',
  conversationId: 'c1', answerMessageId: 'm1', answer: { content: 'A', answeredAt: '2026-12-20T10:00:00.000Z', metadata: {} },
  createdBy: 'anna', createdAt: new Date(), updatedAt: new Date(), closedBy: null, closedAt: null,
}
const FROM = { conversationId: 'c1', messageId: 'm1' }

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-editor', closed: false, readsBecauseClosed: false })
  vi.mocked(getHiddenFolderIds).mockResolvedValue([])
  vi.mocked(requireResourceAccess).mockResolvedValue(access('owner'))
  vi.mocked(resolveResourceAccess).mockResolvedValue(access('owner'))
  vi.mocked(assertMayWidenConversation).mockResolvedValue(undefined)
  vi.mocked(findMessageInConversation).mockResolvedValue(ANSWER)
  vi.mocked(userHoldsProjectPermission).mockResolvedValue(true)
  vi.mocked(insertProjectIssue).mockImplementation(async (values) => ({ ...ROW, ...values }))
  vi.mocked(findProjectIssue).mockResolvedValue(ROW)
  vi.mocked(listIssueReplies).mockResolvedValue([])
  vi.mocked(insertIssueReply).mockImplementation(async (values) => ({ ...values, id: 'r9', createdAt: new Date() }))
  vi.mocked(updateProjectIssue).mockImplementation(async (_o, _p, _i, _s, changes) => ({ ...ROW, ...changes }))
})

describe('handing an answer over', () => {
  it('keeps the answer’s point, its text and sources, and nothing else of the chat, and tells the assignee', async () => {
    const { issue } = await handOverAnswer(sessionOf('anna'), 'p1', { ...FROM, assigneeUserId: 'bert', dueOn: '2027-01-15' })
    expect(issue).toMatchObject({ body: 'Der Fluchtweg ist 3 m zu lang.', assigneeName: 'Bert', dueOn: '2027-01-15' })
    expect(vi.mocked(insertProjectIssue).mock.calls[0][0].answer).toEqual({
      content: ANSWER.content,
      answeredAt: '2026-12-20T10:00:00.000Z',
      metadata: { citations: { v: 1, sources: [] } },
    })
    expect(onIssueHeld).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ assigneeUserId: 'bert', previous: null }))
  })

  it('hands it to the caller for "me"', async () => {
    await handOverAnswer(sessionOf('bert'), 'p1', { ...FROM, assigneeUserId: 'me' })
    expect(vi.mocked(insertProjectIssue).mock.calls[0][0]).toMatchObject({ assigneeUserId: 'bert', createdBy: 'bert' })
    await changeProjectIssue(sessionOf('anna'), 'p1', 'i1', { assigneeUserId: 'me' })
    expect(vi.mocked(updateProjectIssue).mock.calls[0][4]).toMatchObject({ assigneeUserId: 'anna' })
  })

  const refusals: [string, () => void, object][] = [
    ['someone who only reads the chat', () => vi.mocked(requireResourceAccess).mockResolvedValue(access('viewer')), { status: 403 }],
    ['someone who may not open the chat', () => vi.mocked(requireResourceAccess).mockRejectedValue(new NotFoundError()), { status: 404 }],
    ['a chat of another project', () => vi.mocked(requireResourceAccess).mockResolvedValue(access('owner', 'p2')), { status: 404 }],
    ['a question instead of an answer', () => vi.mocked(findMessageInConversation).mockResolvedValue({ ...ANSWER, role: 'user' }), { status: 404 }],
    ['an answer from material not everyone may open', () => vi.mocked(assertMayWidenConversation).mockRejectedValue(new ConflictError('restricted')), { status: 409, details: { reason: 'answer-not-for-the-project' } }],
    ['an assignee who cannot work in the project', () => vi.mocked(userHoldsProjectPermission).mockResolvedValue(false), { status: 422 }],
    ['someone who may not write in the project', () => vi.mocked(requireProjectAccess).mockRejectedValue(new NotFoundError()), { status: 404 }],
  ]
  it.each(refusals)('refuses %s and stores nothing', async (_who, arrange, refusal) => {
    arrange()
    await expect(handOverAnswer(sessionOf('anna'), 'p1', { ...FROM, assigneeUserId: 'bert' })).rejects.toMatchObject(refusal)
    expect(insertProjectIssue).not.toHaveBeenCalled()
  })
})

describe('reading a handed-over answer', () => {
  it('shows a colleague the answer without a way into a chat they may not open', async () => {
    vi.mocked(resolveResourceAccess).mockResolvedValue(access(null))
    const detail = await readProjectIssue(sessionOf('bert'), 'p1', 'i1')
    expect(detail.answer?.content).toBe('A')
    expect(detail.chat).toBeNull()
  })

  it('withholds an answer citing a file in a folder closed to this reader since, and only from them', async () => {
    const cited = { v: 1, sources: [{ stored_document_id: '11111111-1111-4111-8111-111111111111' }] }
    vi.mocked(findProjectIssue).mockResolvedValue({ ...ROW, answer: { content: 'Gehalt', answeredAt: '2026-12-20T10:00:00.000Z', metadata: { citations: cited } } })
    vi.mocked(findDocumentTenancy).mockResolvedValue({ projectId: 'p1', folderId: 'f1' } as Awaited<ReturnType<typeof findDocumentTenancy>>)
    expect((await readProjectIssue(sessionOf('anna'), 'p1', 'i1')).answer?.content).toBe('Gehalt')

    vi.mocked(getHiddenFolderIds).mockResolvedValue(['f1'])
    expect(await readProjectIssue(sessionOf('bert'), 'p1', 'i1')).toMatchObject({ answer: null, answerWithheld: true, issue: { body: 'Fluchtweg' } })
  })

  it('leads someone who may open the chat back to the answer', async () => {
    expect((await readProjectIssue(sessionOf('anna'), 'p1', 'i1')).chat).toEqual(FROM)
  })

  it('shows a person without access to the project neither the point nor the answer', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(new NotFoundError())
    await expect(readProjectIssue(sessionOf('eve'), 'p1', 'i1')).rejects.toMatchObject({ status: 404 })
    expect(findProjectIssue).not.toHaveBeenCalled()
  })
})

describe('changing a point', () => {
  it('closes it as the person and tells who handed it over', async () => {
    const { issue } = await changeProjectIssue(sessionOf('bert'), 'p1', 'i1', { status: 'resolved', expectedStatus: 'open' })
    expect(issue).toMatchObject({ status: 'resolved', closedByName: 'Bert' })
    expect(onIssueClosed).toHaveBeenCalledWith(expect.objectContaining({ createdBy: 'anna' }), 'resolved', 'bert')
  })

  it('has the holder’s entry say the new wording, and stays quiet when the text is the same', async () => {
    await changeProjectIssue(sessionOf('anna'), 'p1', 'i1', { body: 'Fluchtweg um 3 m kürzen' })
    expect(onIssueReworded).toHaveBeenCalledWith(expect.objectContaining({ id: 'i1', body: 'Fluchtweg um 3 m kürzen' }))
    expect(onIssueHeld).not.toHaveBeenCalled()
    vi.mocked(onIssueReworded).mockClear()
    await changeProjectIssue(sessionOf('anna'), 'p1', 'i1', { body: ROW.body })
    expect(onIssueReworded).not.toHaveBeenCalled()
  })

  it('refuses a change on a status somebody moved meanwhile', async () => {
    vi.mocked(updateProjectIssue).mockResolvedValue(null)
    await expect(changeProjectIssue(sessionOf('bert'), 'p1', 'i1', { status: 'resolved' })).rejects.toMatchObject({ status: 409 })
    await expect(changeProjectIssue(sessionOf('bert'), 'p1', 'i1', { dueOn: null, expectedStatus: 'resolved' })).rejects.toMatchObject({ status: 409 })
  })

  it('refuses a person who may not write in the project', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(new NotFoundError())
    await expect(changeProjectIssue(sessionOf('eve'), 'p1', 'i1', { status: 'resolved' })).rejects.toMatchObject({ status: 404 })
    expect(updateProjectIssue).not.toHaveBeenCalled()
  })
})

describe('an answer that already became a point', () => {
  it('is refused with the reason the dialog and the agent ask about, and passes once it is meant', async () => {
    vi.mocked(insertProjectIssue).mockRejectedValueOnce(new AnswerAlreadyHandedOverError())
    await expect(handOverAnswer(sessionOf('anna'), 'p1', FROM)).rejects.toMatchObject({ status: 409, details: { reason: 'answer-already-handed-over' } })
    expect(vi.mocked(insertProjectIssue).mock.calls[0][1]).toEqual({ again: false })
    await handOverAnswer(sessionOf('anna'), 'p1', { ...FROM, again: true })
    expect(vi.mocked(insertProjectIssue).mock.calls[1][1]).toEqual({ again: true })
  })

  it('is listed with its answer for whoever may open the chat, and for nobody else', async () => {
    vi.mocked(listIssuesOfConversation).mockResolvedValue([ROW])
    expect(await listIssuesOfChat(sessionOf('anna'), 'p1', 'c1')).toMatchObject([{ number: 1, messageId: 'm1', assigneeName: 'Bert' }])
    vi.mocked(requireResourceAccess).mockRejectedValue(new NotFoundError())
    await expect(listIssuesOfChat(sessionOf('bert'), 'p1', 'c1')).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('replying on a point', () => {
  it('tells who handed it over, its assignee and earlier repliers, but neither the author nor somebody who left the project', async () => {
    const replyOf = (createdBy: string) => ({ id: createdBy, organizationId: 'org', issueId: 'i1', body: 'x', createdBy, byAgent: false, createdAt: new Date() })
    vi.mocked(listIssueReplies).mockResolvedValue([replyOf('cleo'), replyOf('left'), replyOf('bert')])
    vi.mocked(userHoldsProjectPermission).mockImplementation(async (_o, _p, userId) => userId !== 'left')
    const { reply } = await replyToIssue(sessionOf('bert'), 'p1', 'i1', { body: 'Welche Tür?' })
    expect(reply).toMatchObject({ body: 'Welche Tür?', createdByName: 'Bert', byAgent: false })
    expect(onIssueReplied).toHaveBeenCalledWith(ROW, { text: 'Welche Tür?', recipients: ['anna', 'cleo'], actorUserId: 'bert', byAgent: false })
  })

  it('is closed to a person who may not work on the project', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(new NotFoundError())
    await expect(replyToIssue(sessionOf('bert'), 'p1', 'i1', { body: 'x' })).rejects.toBeInstanceOf(NotFoundError)
    expect(insertIssueReply).not.toHaveBeenCalled()
  })
})
