import { isFolderVisibleToMember } from '@/lib/authz/folder-access'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./repository', () => ({
  batchIdsOfDocuments: vi.fn(),
  completeSettledBatches: vi.fn(),
  latestBatchDocumentAt: vi.fn(),
  reopenCompletedBatches: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/inbox/service', () => ({ emitInboxItems: vi.fn().mockResolvedValue(1) }))
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg: vi.fn() }))
vi.mock('@/lib/documents/repository', () => ({ findDocumentInOrg: vi.fn() }))
vi.mock('@/lib/documents/revision-notify', () => ({ announceSettledVersions: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectoryStrict: vi.fn() }))
vi.mock('@/lib/authz/project-membership', () => ({ PERMISSION_CHECKS_AT_ONCE: 8,
  lookupSubjectMembership: vi.fn(),
  resolveSubjectMembership: vi.fn(),
  userHoldsProjectPermissionStrict: vi.fn(),
}))
vi.mock('@/lib/authz/org-role-permissions', () => ({ rolesHoldPermission: vi.fn() }))
vi.mock('@/lib/authz/folder-access', () => ({ isFolderVisibleToMember: vi.fn().mockResolvedValue(true) }))
vi.mock('@/lib/upload-screening/repository', () => ({
  listUntoldQuarantineDecisions: vi.fn(),
  markQuarantineReviewersTold: vi.fn(),
}))
vi.mock('@/lib/upload-screening/quarantine-audit', () => ({
  QUARANTINE_AUDIT_GRACE_MS: 60_000,
  QUARANTINE_AUDIT_WINDOW_MS: 7 * 24 * 60 * 60_000,
  auditOwedQuarantines: vi.fn().mockResolvedValue(undefined),
}))
vi.mock('@/lib/db/tenant-context', () => ({
  withSystemReader: vi.fn(async (_organizationId: string, _reader: string, run: () => Promise<unknown>) => run()),
}))
vi.mock('./upload-report-service', () => ({ uploadReportFor: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/project-intake/trigger', () => ({ queueIntakeReadsAfterUpload: vi.fn().mockResolvedValue([]) }))

import { auditOwedQuarantines } from '@/lib/upload-screening/quarantine-audit'
import { rolesHoldPermission } from '@/lib/authz/org-role-permissions'
import { lookupSubjectMembership, userHoldsProjectPermissionStrict } from '@/lib/authz/project-membership'
import { DEFAULT_UPLOAD_BATCH_EFFECTS, type UploadBatch } from '@/lib/db/schema/upload-batches'
import { announceSettledVersions } from '@/lib/documents/revision-notify'
import { findDocumentInOrg } from '@/lib/documents/repository'
import { emitInboxItems } from '@/lib/inbox/service'
import { findProjectInOrg } from '@/lib/projects/repository'
import { loadOrganizationDirectoryStrict } from '@/lib/sharing/directory'
import { queueIntakeReadsAfterUpload } from '@/lib/project-intake/trigger'
import type { DocumentQuarantineDecision } from '@/lib/db/schema/document-quarantine-decisions'
import { makeDocument, makeProject } from '@/test-utils/db-fixtures'
import { batchIdsOfDocuments, completeSettledBatches, latestBatchDocumentAt, reopenCompletedBatches } from './repository'
import { onDocumentsSettled, sendOwedQuarantineNotices, settleUploadBatches } from './settle'
import { listUntoldQuarantineDecisions, markQuarantineReviewersTold } from '@/lib/upload-screening/repository'
import { InProcessStore, setCacheStore } from '@/lib/cache'
import { uploadReportFor } from './upload-report-service'

const batch = (overrides: Partial<UploadBatch> = {}): UploadBatch => ({
  id: 'batch-1',
  organizationId: 'org-1',
  createdBy: 'uploader',
  scope: 'project',
  projectId: 'proj-1',
  conversationId: null,
  expectedCount: 3,
  excluded: [],
  unchangedCount: 0,
  failedCount: 0,
  sealedAt: new Date('2026-10-01T10:00:00Z'),
  completedAt: new Date('2026-10-01T10:05:00Z'),
  createdAt: new Date('2026-10-01T09:59:00Z'),
  lastActivityAt: null,
  ...DEFAULT_UPLOAD_BATCH_EFFECTS,
  ...overrides,
})

const person = (userId: string) => ({ userId, email: null, name: userId, profilePictureUrl: null })

beforeEach(() => {
  vi.clearAllMocks()
  setCacheStore(new InProcessStore())
  vi.mocked(findProjectInOrg).mockResolvedValue(makeProject({ name: 'Wohnbau Nord' }))
  vi.mocked(completeSettledBatches).mockResolvedValue([])
  vi.mocked(latestBatchDocumentAt).mockResolvedValue(new Date('2026-10-01T10:00:00Z'))
  vi.mocked(batchIdsOfDocuments).mockResolvedValue([])
})

describe('settleUploadBatches', () => {
  it('writes the row without a report when the report fails', async () => {
    vi.mocked(completeSettledBatches).mockResolvedValue([batch()])
    vi.mocked(uploadReportFor).mockRejectedValueOnce(new Error('listing down'))

    await settleUploadBatches('org-1', ['batch-1'])

    expect(vi.mocked(emitInboxItems).mock.calls[0][0][0]?.payload).toEqual({ subject: 'Wohnbau Nord' })
    expect(reopenCompletedBatches).not.toHaveBeenCalled()
  })

  it('tells the uploader once per batch this call completed, naming where it went', async () => {
    vi.mocked(completeSettledBatches).mockResolvedValue([batch()])

    await settleUploadBatches('org-1', ['batch-1', 'batch-2'])

    expect(emitInboxItems).toHaveBeenCalledWith([
      expect.objectContaining({
        recipientUserId: 'uploader',
        type: 'upload.completed',
        resourceType: 'upload_batch',
        resourceId: 'batch-1',
        anchorId: 'batch-1',
        actorUserId: null,
        payload: { subject: 'Wohnbau Nord' },
      }),
    ])
  })

  it('names no place for the Bürobibliothek or a chat: the payload is rendered in every language as it is', async () => {
    vi.mocked(completeSettledBatches).mockResolvedValue([
      batch({ id: 'batch-a', scope: 'office_shelf', projectId: null }),
      batch({ id: 'batch-s', scope: 'session', projectId: null, conversationId: 'conv-1' }),
    ])

    await settleUploadBatches('org-1', ['batch-a', 'batch-s'])

    const emitted = vi.mocked(emitInboxItems).mock.calls[0][0]
    expect(emitted.map((item) => item.payload)).toEqual([{}, {}])
  })

  it('sends no "has been read" when nothing arrived: the uploader saw each file fail', async () => {
    vi.mocked(completeSettledBatches).mockResolvedValue([batch({ expectedCount: 1, failedCount: 1 })])
    vi.mocked(latestBatchDocumentAt).mockResolvedValue(null)

    await settleUploadBatches('org-1', ['batch-1'])

    expect(emitInboxItems).not.toHaveBeenCalled()
    expect(reopenCompletedBatches).not.toHaveBeenCalled()
  })

  it('emits nothing when no batch completed (another reader got there first)', async () => {
    await settleUploadBatches('org-1', ['batch-1'])
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('reopens what it completed when the uploader cannot be told, and says so', async () => {
    vi.mocked(completeSettledBatches).mockResolvedValue([batch(), batch({ id: 'batch-2' })])
    vi.mocked(emitInboxItems).mockRejectedValueOnce(new Error('inbox upsert refused'))

    await expect(settleUploadBatches('org-1', ['batch-1', 'batch-2'])).rejects.toThrow('inbox upsert refused')

    const completedAt = vi.mocked(completeSettledBatches).mock.calls[0][2]
    expect(reopenCompletedBatches).toHaveBeenCalledWith('org-1', ['batch-1', 'batch-2'], completedAt)
  })

  it('reopens nothing when the uploader was told', async () => {
    vi.mocked(completeSettledBatches).mockResolvedValue([batch()])
    await settleUploadBatches('org-1', ['batch-1'])
    expect(reopenCompletedBatches).not.toHaveBeenCalled()
  })
})

describe('settleUploadBatches — a batch opened quiet (migration 0195)', () => {
  it('tells nobody for a batch opened without its completion, and still completes it', async () => {
    vi.mocked(completeSettledBatches).mockResolvedValue([batch({ announcesCompletion: false })])

    await expect(settleUploadBatches('org-1', ['batch-1'])).resolves.toHaveLength(1)

    expect(emitInboxItems).not.toHaveBeenCalled()
    expect(reopenCompletedBatches).not.toHaveBeenCalled()
  })

  it('tells the uploaders of the other batches settled with it', async () => {
    vi.mocked(completeSettledBatches).mockResolvedValue([
      batch({ id: 'batch-quiet', announcesCompletion: false }),
      batch({ id: 'batch-loud' }),
    ])

    await settleUploadBatches('org-1', ['batch-quiet', 'batch-loud'])

    expect(vi.mocked(emitInboxItems).mock.calls[0][0].map((item) => item.resourceId)).toEqual(['batch-loud'])
  })

  it('still hands a batch without its completion to the intake trigger', async () => {
    const completed = [batch({ announcesCompletion: false, startsIntake: true })]
    vi.mocked(completeSettledBatches).mockResolvedValue(completed)

    await settleUploadBatches('org-1', ['batch-1'])

    expect(queueIntakeReadsAfterUpload).toHaveBeenCalledWith('org-1', completed)
  })
})

describe('settleUploadBatches — the intake reads what arrived (ADR-0111)', () => {
  it('hands the completed batches to the intake trigger after the uploader was told', async () => {
    const completed = [batch()]
    vi.mocked(completeSettledBatches).mockResolvedValue(completed)

    await settleUploadBatches('org-1', ['batch-1'])

    expect(queueIntakeReadsAfterUpload).toHaveBeenCalledWith('org-1', completed)
    expect(vi.mocked(emitInboxItems).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(queueIntakeReadsAfterUpload).mock.invocationCallOrder[0]
    )
  })

  it('keeps the completion when the reading cannot be queued', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.mocked(completeSettledBatches).mockResolvedValue([batch()])
    vi.mocked(queueIntakeReadsAfterUpload).mockRejectedValue(new Error('queue down'))

    await expect(settleUploadBatches('org-1', ['batch-1'])).resolves.toHaveLength(1)
    expect(reopenCompletedBatches).not.toHaveBeenCalled()
  })

  it('queues nothing when no batch completed, nor when the uploader could not be told', async () => {
    await settleUploadBatches('org-1', ['batch-1'])
    vi.mocked(completeSettledBatches).mockResolvedValue([batch()])
    vi.mocked(emitInboxItems).mockRejectedValueOnce(new Error('inbox down'))
    await expect(settleUploadBatches('org-1', ['batch-1'])).rejects.toThrow('inbox down')

    expect(queueIntakeReadsAfterUpload).not.toHaveBeenCalled()
  })
})

describe('onDocumentsSettled', () => {
  it('settles the batches the moved documents belong to', async () => {
    vi.mocked(batchIdsOfDocuments).mockResolvedValue(['batch-1'])
    await onDocumentsSettled('org-1', [{ id: 'doc-1', status: 'completed' }])
    expect(completeSettledBatches).toHaveBeenCalledWith('org-1', ['batch-1'], expect.any(Date))
  })

  it("tells a quarantined project document's reviewers: org admins and that project's admins, nobody else", async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(
      makeDocument({
        id: 'doc-q',
        status: 'quarantined',
        projectId: 'proj-1',
        createdBy: 'uploader',
        filename: 'Lohnzettel_März.pdf',
        quarantine: { reasons: [{ kind: 'iban', count: 1, pages: [2], sample: 'AT61 •••• •••• •••• 3201' }] },
      })
    )
    vi.mocked(loadOrganizationDirectoryStrict).mockResolvedValue(
      new Map([
        ['admin', person('admin')],
        ['lead', person('lead')],
        ['intern', person('intern')],
      ])
    )
    vi.mocked(lookupSubjectMembership).mockImplementation(async (_org, userId) => ({
      organizationMembershipId: `om-${userId}`,
      role: userId === 'admin' ? 'admin' : 'member',
      roles: [userId === 'admin' ? 'admin' : 'member'],
    }))
    vi.mocked(rolesHoldPermission).mockImplementation(async (_org, roles) => roles.includes('admin'))
    vi.mocked(userHoldsProjectPermissionStrict).mockImplementation(async (_s, _p, userId) => userId === 'lead')

    await onDocumentsSettled('org-1', [{ id: 'doc-q', status: 'quarantined' }])

    const emitted = vi.mocked(emitInboxItems).mock.calls[0]?.[0] ?? []
    expect(emitted.map((emission) => emission.recipientUserId).sort()).toEqual(['admin', 'lead'])
    expect(emitted[0]).toMatchObject({
      type: 'document.quarantined',
      resourceType: 'organization',
      resourceId: 'org-1',
      groupKey: 'document.quarantined:organization:org-1',
    })
    expect(emitted[0]?.payload).toEqual({ subject: 'Lohnzettel_März.pdf', variant: 'iban' })
    expect(JSON.stringify(emitted)).not.toContain('3201')
  })

  it('leaves out a project admin the quarantined document\'s folder is hidden from (ADR-0087)', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(
      makeDocument({ id: 'doc-q', status: 'quarantined', projectId: 'proj-1', folderId: 'f-honorare', createdBy: 'uploader' })
    )
    vi.mocked(loadOrganizationDirectoryStrict).mockResolvedValue(
      new Map([
        ['lead', person('lead')],
        ['gf', person('gf')],
      ])
    )
    vi.mocked(lookupSubjectMembership).mockImplementation(async (_org, userId) => ({
      organizationMembershipId: `om-${userId}`,
      role: 'member',
      roles: ['member'],
    }))
    vi.mocked(rolesHoldPermission).mockResolvedValue(false)
    vi.mocked(userHoldsProjectPermissionStrict).mockResolvedValue(true)
    vi.mocked(isFolderVisibleToMember).mockImplementation(async (_o, _p, _f, userId) => userId === 'gf')

    await onDocumentsSettled('org-1', [{ id: 'doc-q', status: 'quarantined' }])

    const emitted = vi.mocked(emitInboxItems).mock.calls[0]?.[0] ?? []
    expect(emitted.map((emission) => emission.recipientUserId)).toEqual(['gf'])
    expect(isFolderVisibleToMember).toHaveBeenCalledWith('org-1', 'proj-1', 'f-honorare', 'lead')
  })

  it("sends the content gate's owed decisions to the audit trail before telling the reviewers", async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(makeDocument({ id: 'doc-q', status: 'quarantined', projectId: 'proj-1' }))
    vi.mocked(loadOrganizationDirectoryStrict).mockResolvedValue(new Map())

    await onDocumentsSettled('org-1', [
      { id: 'doc-q', status: 'quarantined' },
      { id: 'doc-ok', status: 'completed' },
    ])

    expect(auditOwedQuarantines).toHaveBeenCalledTimes(1)
    expect(auditOwedQuarantines).toHaveBeenCalledWith('org-1', ['doc-q'])
  })

  it('audits nothing for a document that came to rest any other way', async () => {
    await onDocumentsSettled('org-1', [
      { id: 'doc-1', status: 'completed' },
      { id: 'doc-2', status: 'failed' },
    ])
    expect(auditOwedQuarantines).not.toHaveBeenCalled()
  })

  it('hands the documents that came to rest to the new-Fassung announcement, the quarantined ones left out', async () => {
    await onDocumentsSettled('org-1', [
      { id: 'doc-1', status: 'completed' },
      { id: 'doc-q', status: 'quarantined' },
      { id: 'doc-2', status: 'completed' },
    ])
    expect(announceSettledVersions).toHaveBeenCalledWith('org-1', ['doc-1', 'doc-2'])
  })

  it('announces no Fassung and queues no check for a correction, but still settles its batch', async () => {
    vi.mocked(batchIdsOfDocuments).mockResolvedValue(['batch-1'])
    await onDocumentsSettled('org-1', [
      { id: 'doc-1', status: 'completed' },
      { id: 'doc-healed', status: 'completed', correction: true },
    ])
    expect(announceSettledVersions).toHaveBeenCalledWith('org-1', ['doc-1'])
    expect(batchIdsOfDocuments).toHaveBeenCalledWith('org-1', ['doc-1', 'doc-healed'])
  })

  it('announces the new Fassungen even when the batch could not be settled, for the sweep settles only the batch', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.mocked(batchIdsOfDocuments).mockResolvedValue(['batch-1'])
    vi.mocked(completeSettledBatches).mockResolvedValue([batch()])
    vi.mocked(emitInboxItems).mockRejectedValueOnce(new Error('inbox upsert refused'))

    await onDocumentsSettled('org-1', [{ id: 'doc-1', status: 'completed' }])

    expect(announceSettledVersions).toHaveBeenCalledWith('org-1', ['doc-1'])
  })

  it('does not fail the read when the announcement rejects', async () => {
    vi.mocked(announceSettledVersions).mockRejectedValueOnce(new Error('directory down'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await expect(onDocumentsSettled('org-1', [{ id: 'doc-1', status: 'completed' }])).resolves.toBeUndefined()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('never throws into the read that reconciled', async () => {
    vi.mocked(batchIdsOfDocuments).mockRejectedValue(new Error('db down'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await expect(onDocumentsSettled('org-1', [{ id: 'doc-1', status: 'completed' }])).resolves.toBeUndefined()
    warn.mockRestore()
  })
})

describe('a held document whose reviewers cannot be looked up', () => {
  const lead = () => {
    vi.mocked(lookupSubjectMembership).mockResolvedValue({ organizationMembershipId: 'om-lead', role: 'admin', roles: ['admin'] })
    vi.mocked(rolesHoldPermission).mockResolvedValue(true)
    return new Map([['lead', person('lead')]])
  }
  const held = [
    { id: 'doc-a', status: 'quarantined' },
    { id: 'doc-b', status: 'quarantined' },
  ]

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) =>
      makeDocument({ id, status: 'quarantined', projectId: 'proj-1', createdBy: 'uploader', filename: `${id}.pdf` })
    )
  })

  const untold = new Set<string>()

  beforeEach(() => {
    untold.clear()
    held.forEach((document) => untold.add(document.id))
    vi.mocked(listUntoldQuarantineDecisions).mockImplementation(async () =>
      [...untold].map((documentId) => ({ organizationId: 'org-1', documentId }) as DocumentQuarantineDecision)
    )
    vi.mocked(markQuarantineReviewersTold).mockImplementation(async (_organizationId, documentIds) => {
      documentIds.forEach((documentId) => untold.delete(documentId))
    })
  })

  it('stays owed until the sweep can tell them, once', async () => {
    vi.mocked(loadOrganizationDirectoryStrict).mockRejectedValue(new Error('directory down'))
    await onDocumentsSettled('org-1', held)
    expect(await sendOwedQuarantineNotices()).toBe(0)
    expect(vi.mocked(emitInboxItems).mock.calls.flatMap(([emissions]) => emissions)).toEqual([])
    expect([...untold]).toEqual(['doc-a', 'doc-b'])

    vi.mocked(loadOrganizationDirectoryStrict).mockResolvedValue(lead())
    expect(await sendOwedQuarantineNotices()).toBe(2)
    expect(await sendOwedQuarantineNotices()).toBe(0)

    const told = vi.mocked(emitInboxItems).mock.calls.flatMap(([emissions]) => emissions)
    expect(told.map((emission) => [emission.recipientUserId, emission.payload?.subject])).toEqual([
      ['lead', 'doc-a.pdf'],
      ['lead', 'doc-b.pdf'],
    ])
  })

  it('does not keep the reviewers of the other held documents from being told', async () => {
    vi.mocked(loadOrganizationDirectoryStrict).mockRejectedValueOnce(new Error('directory down')).mockResolvedValue(lead())

    await onDocumentsSettled('org-1', held)

    expect(vi.mocked(emitInboxItems).mock.calls[0][0].map((emission) => emission.payload?.subject)).toEqual(['doc-b.pdf'])
    expect([...untold]).toEqual(['doc-a'])
  })

  it('is forgotten when the document was decided in the meantime', async () => {
    vi.mocked(loadOrganizationDirectoryStrict).mockRejectedValueOnce(new Error('directory down')).mockResolvedValue(lead())
    await onDocumentsSettled('org-1', [held[0]])
    untold.delete('doc-b')
    vi.mocked(findDocumentInOrg).mockResolvedValue(makeDocument({ id: 'doc-a', status: 'completed', projectId: 'proj-1' }))

    expect(await sendOwedQuarantineNotices()).toBe(1)

    expect(vi.mocked(emitInboxItems).mock.calls.flatMap(([emissions]) => emissions)).toEqual([])
    expect([...untold]).toEqual([])
  })
})
