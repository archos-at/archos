/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/conversations/draft-backend', () => ({ listDraftPathsInBackend: vi.fn() }))
vi.mock('@/lib/conversations/draft-filing', () => ({ fileConversationDraft: vi.fn() }))
vi.mock('@/lib/inbox/service', () => ({ emitInboxItems: vi.fn(), resolveInboxItemsFor: vi.fn() }))
vi.mock('@/lib/authz/project-membership', () => ({ userHoldsProjectPermission: vi.fn(), userHoldsProjectPermissionStrict: vi.fn() }))

import { ConflictError, ForbiddenError, UnprocessableError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { listDraftPathsInBackend } from '@/lib/conversations/draft-backend'
import { fileConversationDraft } from '@/lib/conversations/draft-filing'
import type { TaskRun } from '@/lib/db/schema/task-model'
import { emitInboxItems, resolveInboxItemsFor } from '@/lib/inbox/service'
import { userHoldsProjectPermissionStrict } from '@/lib/authz/project-membership'
import { announceApproval, resultWaitsForApproval, withoutGoneApprover } from './approval'
import type { TaskBrief } from './brief'
import { decideApproval } from './review'

const brief = (patch: Partial<TaskBrief> = {}): TaskBrief => ({
  output: { format: 'excel', structure: [] },
  rules: [],
  criteria: [],
  missing: [],
  folder: 'Protokolle',
  scope: 'project',
  ...patch,
})

const run = (patch: Partial<TaskRun> = {}): TaskRun =>
  ({
    id: 'run-1',
    organizationId: 'org_1',
    projectId: 'project-1',
    definitionId: 'def-1',
    conversationId: 's_run_1',
    requesterUserId: 'user_creator',
    title: 'Offene Punkte',
    filingStatus: 'awaiting_approval',
    review: null,
    plan: { brief: brief() },
    createdAt: new Date('2026-12-22T08:00:00.000Z'),
    ...patch,
  }) as unknown as TaskRun

const as = (userId: string) => ({ userId, organizationId: 'org_1' }) as AuthorizedSession

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(listDraftPathsInBackend).mockResolvedValue(['/drafts/Punkteliste.xlsx', '/drafts/Notiz.md'])
  vi.mocked(fileConversationDraft).mockResolvedValue({ documentId: 'doc-1' } as never)
  vi.mocked(userHoldsProjectPermissionStrict).mockResolvedValue(true)
})

describe('which result waits', () => {
  it('a file of the agreed format waits, an answer in the chat does not', async () => {
    expect(await resultWaitsForApproval(run())).toBe(true)
    expect(await resultWaitsForApproval(run({ plan: { brief: brief({ output: { format: 'answer', structure: [] } }) } } as never))).toBe(false)
    vi.mocked(listDraftPathsInBackend).mockResolvedValue(['/drafts/Notiz.md'])
    expect(await resultWaitsForApproval(run())).toBe(false)
  })

  it('tells the approver, not the creator, when the card names someone else', async () => {
    await announceApproval(run({ plan: { brief: brief({ approverUserId: 'user_anna' }) } } as never))
    expect(vi.mocked(emitInboxItems).mock.calls[0][0]).toMatchObject([{ recipientUserId: 'user_anna', payload: { variant: 'approval' } }])
  })
})

describe('an approver who can no longer file in the project', () => {
  const annas = run({ plan: { brief: brief({ approverUserId: 'user_anna' }) } } as never)

  it('is replaced by the creator', async () => {
    vi.mocked(userHoldsProjectPermissionStrict).mockResolvedValue(false)
    expect(await withoutGoneApprover(annas)).toEqual({ plan: { brief: brief({ approverUserId: 'user_creator' }) } })
  })

  it('stays when that cannot be read, or when they still can', async () => {
    expect(await withoutGoneApprover(annas)).toEqual({})
    vi.mocked(userHoldsProjectPermissionStrict).mockRejectedValue(new Error('directory down'))
    expect(await withoutGoneApprover(annas)).toEqual({})
  })
})

describe('deciding', () => {
  it('files only the result in the agreed folder and settles the notice', async () => {
    await expect(decideApproval(as('user_creator'), run(), 'accepted')).resolves.toMatchObject({ filingStatus: 'filed', filedDocumentId: 'doc-1' })
    expect(vi.mocked(fileConversationDraft).mock.calls.map(([, , file]) => file)).toEqual([{ path: '/drafts/Punkteliste.xlsx', folder: 'Protokolle', release: undefined }])
    expect(resolveInboxItemsFor).toHaveBeenCalledOnce()
  })

  it('files nothing when the result is rejected', async () => {
    await expect(decideApproval(as('user_creator'), run(), 'rejected')).resolves.toBeNull()
    expect(fileConversationDraft).not.toHaveBeenCalled()
  })

  it('gives a later result the date of its run when the folder already has the name', async () => {
    vi.mocked(fileConversationDraft).mockRejectedValueOnce(new ConflictError('taken', { reason: 'same-name' }))
    await decideApproval(as('user_creator'), run(), 'accepted')
    expect(vi.mocked(fileConversationDraft).mock.calls[1][2]).toMatchObject({ name: 'Punkteliste 2026-12-22.xlsx', force: true })
  })

  it('is for the approver alone, and for the creator once that person may no longer file there', async () => {
    const annas = run({ plan: { brief: brief({ approverUserId: 'user_anna' }) } } as never)
    await expect(decideApproval(as('user_creator'), annas, 'accepted')).rejects.toBeInstanceOf(ForbiddenError)
    expect(fileConversationDraft).not.toHaveBeenCalled()
    vi.mocked(userHoldsProjectPermissionStrict).mockRejectedValueOnce(new Error('directory down'))
    await expect(decideApproval(as('user_creator'), annas, 'accepted')).rejects.toThrow('directory down')
    expect(fileConversationDraft).not.toHaveBeenCalled()
    vi.mocked(userHoldsProjectPermissionStrict).mockResolvedValue(false)
    await expect(decideApproval(as('user_creator'), annas, 'accepted')).resolves.toMatchObject({ filingStatus: 'filed' })
    await expect(decideApproval(as('user_other'), annas, 'accepted')).rejects.toBeInstanceOf(ForbiddenError)
  })

  it('passes on that the approver released a result drawn from restricted folders', async () => {
    await decideApproval(as('user_creator'), run(), 'accepted', { release: true })
    expect(vi.mocked(fileConversationDraft).mock.calls[0][2]).toMatchObject({ release: true })
  })

  it('goes into the project files when the approver says so because the folder is gone', async () => {
    const filing = await decideApproval(as('user_creator'), run(), 'accepted', { intoProjectFiles: true })
    expect(vi.mocked(fileConversationDraft).mock.calls[0][2]).toMatchObject({ folder: undefined })
    expect(filing?.plan?.brief?.folder).toBeNull()
  })

  it('is not taken back once the result is filed', async () => {
    const filed = run({ review: 'accepted', filingStatus: 'filed' })
    await expect(decideApproval(as('user_other'), filed, 'rejected')).rejects.toBeInstanceOf(ConflictError)
  })

  it('happens once, and says so when the file is gone', async () => {
    await expect(decideApproval(as('user_creator'), run({ review: 'accepted' }), 'accepted')).rejects.toBeInstanceOf(ConflictError)
    vi.mocked(listDraftPathsInBackend).mockResolvedValue([])
    await expect(decideApproval(as('user_creator'), run(), 'accepted')).rejects.toBeInstanceOf(UnprocessableError)
  })
})
