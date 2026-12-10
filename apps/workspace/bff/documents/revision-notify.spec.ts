/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'

vi.mock('@/lib/assignments/repository', () => ({ listAssignmentsForResources: vi.fn() }))
vi.mock('@/lib/annotations/repository', () => ({ listDocumentAnnotations: vi.fn(), findDocumentAnnotation: vi.fn() }))
vi.mock('@/lib/authz/folder-access', () => ({ filterUsersWhoMayReadFolder: vi.fn() }))
vi.mock('@/lib/authz/project-membership', () => ({
  PERMISSION_CHECKS_AT_ONCE: 8,
  userHoldsProjectPermission: vi.fn(),
}))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn() }))
vi.mock('@/lib/inbox/repository', () => ({ recipientsHoldingGroup: vi.fn() }))
vi.mock('@/lib/inbox/service', () => ({ emitInboxItems: vi.fn().mockResolvedValue(0) }))
vi.mock('./repository', () => ({ findDocumentInOrg: vi.fn(), findRevisionCounterparts: vi.fn() }))
vi.mock('./revision-link-names', () => ({ readRevisionLinkNames: vi.fn(), refreshRevisionLinkNames: vi.fn() }))
vi.mock('./version-repository', () => ({ findPublishedVersion: vi.fn(), findPreviousVersion: vi.fn() }))
vi.mock('@/lib/revision-notice/queue', () => ({ planRevisionNotice: vi.fn(), insertRevisionNotice: vi.fn() }))
vi.mock('@/lib/drawing-reviews/changes-queue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/drawing-reviews/changes-queue')>()),
  insertRevisionChanges: vi.fn(),
}))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_scope: unknown, fn: () => unknown) => fn() }))
const committedClaims: string[] = []
const toldJobs: Array<{ kind: string; organizationId: string; payload: unknown }> = []
vi.mock('@/lib/jobs-queue/repository', () => ({
  insertJobIfAbsent: vi.fn(async (job: { kind: string; organizationId: string; payload: unknown }) => {
    toldJobs.push(job)
    return true
  }),
}))
vi.mock('@/lib/db', () => ({
  getDb: () => ({
    transaction: async (fn: (tx: { writes: string[] }) => Promise<unknown>) => {
      const tx = { writes: [] as string[] }
      toldJobs.length = 0
      const result = await fn(tx)
      committedClaims.push(...tx.writes)
      await tellLater(toldJobs.splice(0))
      return result
    },
  }),
}))

async function tellLater(jobs: ReadonlyArray<{ organizationId: string; payload: unknown }>): Promise<void> {
  const { runRevisionTold } = await import('./revision-told')
  for (const job of jobs) await runRevisionTold(job.organizationId, job.payload as RevisionToldPayload, { last: true })
}
vi.mock('@/lib/document-check/queue', () => ({ queueDocumentCheck: vi.fn().mockResolvedValue(true) }))
vi.mock('@/lib/annotations/site-photo-queue', () => ({ queueSitePhotoCheck: vi.fn().mockResolvedValue(false) }))
vi.mock('@/lib/upload-batches/repository', () => ({ findBatchSettleEffects: vi.fn() }))
vi.mock('./revision-announcement-repository', () => ({
  claimRevisionAnnouncement: vi.fn(),
  releaseRevisionAnnouncement: vi.fn(),
}))

import { listDocumentAnnotations, type AnnotationRecord } from '@/lib/annotations/repository'
import { listAssignmentsForResources } from '@/lib/assignments/repository'
import { filterUsersWhoMayReadFolder } from '@/lib/authz/folder-access'
import { userHoldsProjectPermission } from '@/lib/authz/project-membership'
import { recipientsHoldingGroup } from '@/lib/inbox/repository'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import type { DirectoryPerson } from '@/lib/sharing/types'
import { emitInboxItems } from '@/lib/inbox/service'
import { queueDocumentCheck } from '@/lib/document-check/queue'
import { queueSitePhotoCheck } from '@/lib/annotations/site-photo-queue'
import { insertRevisionNotice, planRevisionNotice, type RevisionNoticeJob } from '@/lib/revision-notice/queue'
import { insertRevisionChanges } from '@/lib/drawing-reviews/changes-queue'
import { BFF_JOB_PRIORITY, type RevisionToldPayload } from '@/lib/jobs-queue/types'
import { insertJobIfAbsent } from '@/lib/jobs-queue/repository'
import { findBatchSettleEffects } from '@/lib/upload-batches/repository'
import { SCREENED_ONLY } from './document-reader'
import { claimRevisionAnnouncement, releaseRevisionAnnouncement } from './revision-announcement-repository'
import {
  announceNewRevision,
  announceSettledVersions,
  revisionRecipients,
  revisionRowNames,
  notifyNewRevision,
  openMarksFacts,
} from './revision-notify'
import { readRevisionLinkNames, refreshRevisionLinkNames } from './revision-link-names'
import { findDocumentInOrg, findRevisionCounterparts } from './repository'
import { findPreviousVersion, findPublishedVersion } from './version-repository'

const doc = (overrides: Partial<Document>): Document =>
  ({
    id: 'doc-a',
    filename: 'Grundriss_A.pdf',
    displayName: null,
    scope: 'project',
    projectId: 'p1',
    folderId: null,
    lifecycle: 'active',
    authoredBy: 'user',
    collectionName: 'proj_abc',
    publishedVersionId: null,
    status: 'completed',
    screeningOutcome: 'clean',
    contentHash: 'h',
    screenedHash: 'h',
    createdBy: 'uploader',
    ...overrides,
  }) as Document

const OLDER = doc({ id: 'doc-a', filename: 'Grundriss_A.pdf', createdBy: 'uploader' })
const NEWER = doc({ id: 'doc-b', filename: 'Grundriss_B.pdf', createdBy: 'editor' })

function assignedTo(...userIds: string[]) {
  vi.mocked(listAssignmentsForResources).mockResolvedValue(
    userIds.map((subjectUserId) => ({
      resourceType: 'document',
      resourceId: 'doc-a',
      subjectUserId,
      assignedBy: 'someone',
      createdAt: new Date(),
    })),
  )
}

function emitted() {
  return vi.mocked(emitInboxItems).mock.calls.flatMap(([items]) => items)
}

const link = {
  organizationId: 'org-1',
  actorUserId: 'editor',
  newerId: 'doc-b',
  olderId: 'doc-a',
} as const

const openMark = (fields: Partial<AnnotationRecord>): AnnotationRecord =>
  ({
    id: 'ann-1',
    documentId: 'doc-a',
    versionId: 'v1',
    revisionNumber: 1,
    status: 'open',
    authorKind: 'person',
    createdBy: 'author',
    acceptedBy: null,
    assigneeUserId: null,
    delegatedBy: null,
    mentions: [],
    replies: [],
    ...fields,
  }) as AnnotationRecord

beforeEach(() => {
  vi.mocked(queueDocumentCheck).mockClear()
  vi.mocked(queueSitePhotoCheck).mockClear()
  vi.mocked(listDocumentAnnotations).mockReset()
  vi.mocked(listDocumentAnnotations).mockResolvedValue([])
  vi.mocked(emitInboxItems).mockReset()
  vi.mocked(emitInboxItems).mockResolvedValue(0)
  vi.mocked(findDocumentInOrg).mockReset()
  vi.mocked(findDocumentInOrg).mockImplementation(async (id) => [OLDER, NEWER].find((d) => d.id === id) ?? null)
  vi.mocked(listAssignmentsForResources).mockReset()
  assignedTo()
  vi.mocked(userHoldsProjectPermission).mockReset()
  vi.mocked(userHoldsProjectPermission).mockResolvedValue(true)
  vi.mocked(filterUsersWhoMayReadFolder).mockReset()
  vi.mocked(filterUsersWhoMayReadFolder).mockImplementation(async (_org, _project, _folder, ids) => new Set(ids))
  vi.mocked(loadOrganizationDirectory).mockReset()
  vi.mocked(recipientsHoldingGroup).mockReset()
  vi.mocked(recipientsHoldingGroup).mockResolvedValue(new Set())
  vi.mocked(findPublishedVersion).mockReset()
  vi.mocked(findPreviousVersion).mockReset()
  vi.mocked(readRevisionLinkNames).mockReset()
  vi.mocked(readRevisionLinkNames).mockResolvedValue(null)
  vi.mocked(refreshRevisionLinkNames).mockReset()
  vi.mocked(refreshRevisionLinkNames).mockResolvedValue(undefined)
  vi.mocked(findRevisionCounterparts).mockReset()
  vi.mocked(findRevisionCounterparts).mockResolvedValue([])
  committedClaims.length = 0
  vi.mocked(claimRevisionAnnouncement).mockReset()
  vi.mocked(claimRevisionAnnouncement).mockImplementation(async (_key, tx) => {
    ;(tx as unknown as { writes: string[] }).writes.push('claim')
    return true
  })
  vi.mocked(planRevisionNotice).mockReset()
  vi.mocked(planRevisionNotice).mockResolvedValue(NOTICE_JOB)
  vi.mocked(insertRevisionNotice).mockReset()
  vi.mocked(insertRevisionNotice).mockResolvedValue(true)
  vi.mocked(insertRevisionChanges).mockReset()
  vi.mocked(insertRevisionChanges).mockResolvedValue(true)
  vi.mocked(releaseRevisionAnnouncement).mockReset()
  vi.mocked(releaseRevisionAnnouncement).mockResolvedValue(undefined)
  vi.mocked(findBatchSettleEffects).mockReset()
  vi.mocked(findBatchSettleEffects).mockResolvedValue(new Map())
})

const NOTICE_JOB: RevisionNoticeJob = { kind: 'revision_notice', organizationId: 'org-1', priority: BFF_JOB_PRIORITY.bulk, jobId: 'n1', payload: {} }

describe('revisionRecipients', () => {
  it('is the assignees and the uploaders, once each, without the person who made the change', () => {
    expect(
      revisionRecipients({
        assigneeIds: ['anna', 'bernd', 'editor'],
        uploaderIds: ['anna', 'carla', null, undefined],
        actorUserId: 'editor',
      }),
    ).toEqual(['anna', 'bernd', 'carla'])
  })

  it('keeps only the mark participants for `marks_only`, still without the actor', () => {
    expect(
      revisionRecipients({
        assigneeIds: ['anna'],
        uploaderIds: ['carla'],
        participantIds: ['marker', 'anna', 'editor'],
        actorUserId: 'editor',
        audience: 'marks_only',
      }),
    ).toEqual(['marker', 'anna'])
  })

  it('tells everyone when no person made the change', () => {
    expect(revisionRecipients({ assigneeIds: ['anna'], uploaderIds: ['editor'], actorUserId: null })).toEqual([
      'anna',
      'editor',
    ])
  })
})

describe('revisionRowNames', () => {
  it('keeps a label that carries no extension whole, digits and dots included', () => {
    expect(revisionRowNames({ filename: 'x.pdf', displayName: 'Stand 14.08.2026' }, null)).toEqual({
      subject: 'Stand 14.08.2026',
    })
  })

  it('keeps the extensions when they are all that tells the two apart', () => {
    expect(revisionRowNames({ filename: 'Grundriss.pdf' }, { filename: 'Grundriss.dwg' })).toEqual({
      subject: 'Grundriss.pdf',
      related: 'Grundriss.dwg',
    })
  })
})

describe('notifyNewRevision — a confirmed link', () => {
  it('tells the older document\'s assignees and uploader, not the person who linked, pointing at the newer document', async () => {
    assignedTo('anna', 'editor')

    expect(await notifyNewRevision({ ...link, changeSummary: 'Wand verschoben.\nTür neu.' })).toBe(0)

    const items = emitted()
    expect(items.map((item) => item.recipientUserId).sort()).toEqual(['anna', 'uploader'])
    for (const item of items) {
      expect(item).toMatchObject({
        organizationId: 'org-1',
        type: 'document.new_revision',
        resourceType: 'document',
        resourceId: 'doc-b',
        anchorId: 'doc-a',
        actorUserId: 'editor',
        payload: { subject: 'Grundriss_A', related: 'Grundriss_B', excerpt: 'Wand verschoben.' },
      })
      expect(item.groupKey).toContain('doc-b')
    }
  })

  it('names the documents as people see them: a renamed one by its label', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) =>
      id === 'doc-b' ? doc({ ...NEWER, displayName: 'EG Index C' }) : OLDER,
    )

    await notifyNewRevision(link)

    expect(emitted()[0].payload).toMatchObject({ related: 'EG Index C' })
  })

  it('queues the comparison of the replacing document with the one it replaces (ADR-0215)', async () => {
    assignedTo('anna')

    await notifyNewRevision(link)

    expect(insertRevisionChanges).toHaveBeenCalledWith(
      expect.objectContaining({ payload: expect.objectContaining({ documentId: 'doc-b', olderDocumentId: 'doc-a' }) }),
      expect.anything()
    )
  })

  it('asks both documents through the screened-only reader, so a held one is never read', async () => {
    await notifyNewRevision(link)

    expect(findDocumentInOrg).toHaveBeenCalledWith('doc-b', 'org-1', SCREENED_ONLY)
    expect(findDocumentInOrg).toHaveBeenCalledWith('doc-a', 'org-1', SCREENED_ONLY)
  })

  it('says nothing about a held newer document', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => (id === 'doc-a' ? OLDER : null))
    assignedTo('anna')

    expect(await notifyNewRevision(link)).toBe(0)
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('says nothing when the older document is held either', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => (id === 'doc-b' ? NEWER : null))

    expect(await notifyNewRevision(link)).toBe(0)
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('says nothing about an archived newer document or a chat attachment', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) =>
      id === 'doc-b' ? doc({ ...NEWER, lifecycle: 'archived' }) : OLDER,
    )
    expect(await notifyNewRevision(link)).toBe(0)

    vi.mocked(findDocumentInOrg).mockImplementation(async (id) =>
      id === 'doc-b' ? doc({ ...NEWER, scope: 'session', projectId: null }) : OLDER,
    )
    expect(await notifyNewRevision(link)).toBe(0)
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('drops a recipient who is not in the project of the newer document', async () => {
    assignedTo('anna', 'outsider')
    vi.mocked(userHoldsProjectPermission).mockImplementation(async (_org, _project, userId) => userId !== 'outsider')

    await notifyNewRevision(link)

    expect(emitted().map((item) => item.recipientUserId).sort()).toEqual(['anna', 'uploader'])
    expect(userHoldsProjectPermission).toHaveBeenCalledWith({ organizationId: 'org-1' }, 'p1', 'outsider', 'project:view')
  })

  it('drops a recipient who may not open the folder the newer document is filed in', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) =>
      id === 'doc-b' ? doc({ ...NEWER, folderId: 'f-restricted' }) : OLDER,
    )
    assignedTo('anna')
    vi.mocked(filterUsersWhoMayReadFolder).mockImplementation(async (_org, _project, folderId, ids) =>
      folderId === 'f-restricted' ? new Set(ids.filter((id) => id === 'anna')) : new Set(ids),
    )

    await notifyNewRevision(link)

    expect(emitted().map((item) => item.recipientUserId)).toEqual(['anna'])
  })

  it('drops a recipient who may not open the older document either', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) =>
      id === 'doc-a' ? doc({ ...OLDER, folderId: 'f-old' }) : NEWER,
    )
    assignedTo('anna')
    vi.mocked(filterUsersWhoMayReadFolder).mockImplementation(async (_org, _project, folderId, ids) =>
      folderId === 'f-old' ? new Set(ids.filter((id) => id !== 'anna')) : new Set(ids),
    )

    await notifyNewRevision(link)

    expect(emitted().map((item) => item.recipientUserId)).toEqual(['uploader'])
  })

  it('tells nobody when nobody may open the newer document', async () => {
    assignedTo('anna')
    vi.mocked(userHoldsProjectPermission).mockResolvedValue(false)

    expect(await notifyNewRevision(link)).toBe(0)
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('reads the Bürobibliothek as organization membership', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) =>
      doc({ ...(id === 'doc-b' ? NEWER : OLDER), scope: 'office_shelf', projectId: null }),
    )
    assignedTo('anna', 'gone')
    const member = (userId: string): [string, DirectoryPerson] => [
      userId,
      { userId, email: null, name: userId, profilePictureUrl: null },
    ]
    vi.mocked(loadOrganizationDirectory).mockResolvedValue(new Map([member('anna'), member('uploader')]))

    await notifyNewRevision(link)

    expect(emitted().map((item) => item.recipientUserId).sort()).toEqual(['anna', 'uploader'])
    expect(userHoldsProjectPermission).not.toHaveBeenCalled()
  })

  it('does not tell someone who already holds the item again', async () => {
    assignedTo('anna')
    vi.mocked(recipientsHoldingGroup).mockResolvedValue(new Set(['anna']))

    await notifyNewRevision(link)

    expect(emitted().map((item) => item.recipientUserId)).toEqual(['uploader'])
  })

  it('writes nothing when there is nobody to tell', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) =>
      id === 'doc-b' ? NEWER : doc({ ...OLDER, createdBy: 'editor' }),
    )

    expect(await notifyNewRevision(link)).toBe(0)
    expect(emitInboxItems).not.toHaveBeenCalled()
  })
})

describe('openMarksFacts', () => {
  it('counts the open marks, and names their Fassung when they all sit on one of the same document', () => {
    expect(openMarksFacts([{ revisionNumber: 2 }, { revisionNumber: 2 }], { sameDocument: true })).toEqual({
      variant: 'marks',
      openMarks: 2,
      marksRevision: 2,
    })
    expect(openMarksFacts([{ revisionNumber: 2 }], { sameDocument: true })).toMatchObject({ variant: 'mark', marksRevision: 2 })
  })

  it('says „the previous Fassung" for marks on several, or on another document', () => {
    expect(openMarksFacts([{ revisionNumber: 1 }, { revisionNumber: 2 }], { sameDocument: true })).toMatchObject({
      variant: 'marks_earlier',
      marksRevision: null,
    })
    expect(openMarksFacts([{ revisionNumber: 3 }], { sameDocument: false })).toMatchObject({
      variant: 'mark_earlier',
      marksRevision: null,
    })
    expect(openMarksFacts([], { sameDocument: true })).toBeNull()
  })
})

describe('notifyNewRevision — the people working on its marks', () => {
  const sameName = {
    organizationId: 'org-1',
    actorUserId: 'editor',
    newerId: 'doc-a',
    olderId: 'doc-a',
    versionId: 'v3',
  } as const

  it('tells everyone working on an open mark the new Fassung leaves behind, and how many to check', async () => {
    vi.mocked(listDocumentAnnotations).mockResolvedValue([
      openMark({ id: 'm1', assigneeUserId: 'zustaendig', revisionNumber: 2, versionId: 'v2' }),
      openMark({
        id: 'm2',
        replies: [{ authorKind: 'person', createdBy: 'replier' }] as AnnotationRecord['replies'],
        revisionNumber: 2,
        versionId: 'v2',
      }),
      openMark({ id: 'm3', createdBy: 'fresh', versionId: 'v3', revisionNumber: 3 }),
      openMark({ id: 'm4', createdBy: 'closer', status: 'resolved', versionId: 'v2' }),
    ])

    await notifyNewRevision(sameName)

    const items = emitted()
    expect(items.map((item) => item.recipientUserId).sort()).toEqual(['author', 'replier', 'uploader', 'zustaendig'])
    expect(items[0].payload).toMatchObject({ variant: 'marks', openMarks: 2, marksRevision: 2 })
    expect(listDocumentAnnotations).toHaveBeenCalledWith('org-1', 'doc-a')
  })

  it('asks every one of them whether they may open the document, and leaves the actor out', async () => {
    vi.mocked(listDocumentAnnotations).mockResolvedValue([openMark({ createdBy: 'editor', assigneeUserId: 'outsider', versionId: 'v2' })])
    vi.mocked(userHoldsProjectPermission).mockImplementation(async (_org, _project, userId) => userId !== 'outsider')

    await notifyNewRevision(sameName)

    expect(emitted().map((item) => item.recipientUserId)).toEqual(['uploader'])
  })

  it('counts every open mark of a document another one replaced, as from the previous Fassung', async () => {
    vi.mocked(listDocumentAnnotations).mockResolvedValue([openMark({ createdBy: 'author', revisionNumber: 4 })])

    await notifyNewRevision(link)

    expect(emitted().find((item) => item.recipientUserId === 'author')?.payload).toMatchObject({
      variant: 'mark_earlier',
      openMarks: 1,
      marksRevision: null,
    })
  })

  it('says nothing about marks when none are open', async () => {
    await notifyNewRevision(sameName)

    expect(emitted()[0].payload).not.toHaveProperty('openMarks')
  })

  it('reaches only the mark participants for `marks_only`: not the assignees, not the uploaders', async () => {
    assignedTo('anna')
    vi.mocked(listDocumentAnnotations).mockResolvedValue([
      openMark({ id: 'm1', createdBy: 'author', assigneeUserId: 'zustaendig', revisionNumber: 2, versionId: 'v2' }),
    ])

    await notifyNewRevision({ ...sameName, previousUploaderIds: ['first-uploader'], audience: 'marks_only' })

    const items = emitted()
    expect(items.map((item) => item.recipientUserId).sort()).toEqual(['author', 'zustaendig'])
    expect(items[0].payload).toMatchObject({ variant: 'mark', openMarks: 1, marksRevision: 2 })
    expect(listAssignmentsForResources).not.toHaveBeenCalled()
  })

  it('tells nobody for `marks_only` when no mark is open, and still claims the Fassung once', async () => {
    assignedTo('anna')

    expect(await notifyNewRevision({ ...sameName, audience: 'marks_only' })).toBe(0)
    expect(emitInboxItems).not.toHaveBeenCalled()
    expect(claimRevisionAnnouncement).toHaveBeenCalledTimes(1)
    expect(releaseRevisionAnnouncement).not.toHaveBeenCalled()
  })
})

describe('notifyNewRevision — a same-name version', () => {
  const sameName = {
    organizationId: 'org-1',
    actorUserId: 'editor',
    newerId: 'doc-a',
    olderId: 'doc-a',
    versionId: 'v2',
    previousUploaderIds: ['first-uploader'],
  } as const

  it('tells the document\'s followers, anchored on the new version, naming no second document', async () => {
    assignedTo('anna')

    await notifyNewRevision(sameName)

    const items = emitted()
    expect(items.map((item) => item.recipientUserId).sort()).toEqual(['anna', 'first-uploader', 'uploader'])
    expect(items[0]).toMatchObject({
      type: 'document.new_revision',
      resourceType: 'document',
      resourceId: 'doc-a',
      anchorId: 'v2',
      payload: { subject: 'Grundriss_A' },
    })
    expect(items[0].payload).not.toHaveProperty('related')
  })

  it('queues the comparison of the new version with the one before it, with the claim (ADR-0215)', async () => {
    await notifyNewRevision(sameName)

    expect(insertRevisionChanges).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'revision_changes',
        payload: expect.objectContaining({ documentId: 'doc-a', versionId: 'v2', olderDocumentId: 'doc-a' }),
      }),
      expect.anything()
    )
  })

  it('makes a second version a second row', async () => {
    await notifyNewRevision(sameName)
    await notifyNewRevision({ ...sameName, versionId: 'v3' })

    const keys = emitted().map((item) => item.groupKey)
    expect(new Set(keys).size).toBe(2)
  })

  it('says nothing while the document is still held', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(null)

    expect(await notifyNewRevision(sameName)).toBe(0)
    expect(emitInboxItems).not.toHaveBeenCalled()
  })
})

describe('announceNewRevision', () => {
  it('logs and resolves when the announcement fails: it never fails its caller', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.mocked(findDocumentInOrg).mockRejectedValue(new Error('db down'))

    await expect(announceNewRevision(link)).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('announceSettledVersions', () => {
  const version = (overrides: Partial<DocumentVersion>): DocumentVersion =>
    ({ id: 'v2', versionNumber: 2, createdBy: 'editor', ...overrides }) as DocumentVersion

  it('announces a document whose published version is not its first, as its uploader', async () => {
    vi.mocked(findPublishedVersion).mockResolvedValue(version({}))
    vi.mocked(findPreviousVersion).mockResolvedValue(version({ id: 'v1', versionNumber: 1, createdBy: 'first-uploader' }))

    await announceSettledVersions('org-1', ['doc-a'])

    expect(emitted().map((item) => item.recipientUserId).sort()).toEqual(['first-uploader', 'uploader'])
    expect(emitted()[0]).toMatchObject({ anchorId: 'v2', actorUserId: 'editor', resourceId: 'doc-a' })
  })

  it('queues the check of a document against the project, a first upload included, as its uploader', async () => {
    vi.mocked(findPublishedVersion).mockResolvedValue(version({ id: 'v1', versionNumber: 1 }))

    await announceSettledVersions('org-1', ['doc-a'])

    expect(queueDocumentCheck).toHaveBeenCalledWith({
      organizationId: 'org-1',
      actorUserId: 'uploader',
      documentId: 'doc-a',
      versionId: 'v1',
    })
  })

  it('queues no check when one settle batch announces more than ten documents (a bulk import)', async () => {
    const ids = Array.from({ length: 11 }, (_, index) => `bulk-${index}`)
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => doc({ id }))
    vi.mocked(findPublishedVersion).mockResolvedValue(version({ versionNumber: 1 }))

    await announceSettledVersions('org-1', ids)

    expect(queueDocumentCheck).not.toHaveBeenCalled()
  })

  it('still checks a batch of ten', async () => {
    const ids = Array.from({ length: 10 }, (_, index) => `few-${index}`)
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => doc({ id }))
    vi.mocked(findPublishedVersion).mockResolvedValue(version({ versionNumber: 1 }))

    await announceSettledVersions('org-1', ids)

    expect(queueDocumentCheck).toHaveBeenCalledTimes(10)
  })

  it('hands every settled document to the site photo check, a bulk upload of photos included', async () => {
    const ids = Array.from({ length: 11 }, (_, index) => `photo-${index}`)
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => doc({ id }))
    vi.mocked(findPublishedVersion).mockResolvedValue(version({ versionNumber: 1 }))

    await announceSettledVersions('org-1', ids)

    expect(vi.mocked(queueSitePhotoCheck).mock.calls.map(([org, document]) => [org, document.id])).toEqual(
      ids.map((id) => ['org-1', id])
    )
  })

  it('queues no check for a document that is not a project\'s', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(doc({ id: 'shelf', scope: 'office_shelf', projectId: null }))

    await announceSettledVersions('org-1', ['shelf'])

    expect(queueDocumentCheck).not.toHaveBeenCalled()
  })

  it('reads who hears from the batch that brought the document: `marks_only` keeps the uploaders out', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) =>
      id === 'doc-a' ? doc({ id: 'doc-a', uploadBatchId: 'batch-quiet' }) : doc({ id, uploadBatchId: 'batch-loud' }),
    )
    vi.mocked(findBatchSettleEffects).mockResolvedValue(
      new Map([
        ['batch-quiet', { revisionNotice: 'marks_only', runsDocumentCheck: true }],
        ['batch-loud', { revisionNotice: 'all', runsDocumentCheck: true }],
      ])
    )
    vi.mocked(findPublishedVersion).mockResolvedValue(version({}))
    vi.mocked(findPreviousVersion).mockResolvedValue(version({ id: 'v1', versionNumber: 1, createdBy: 'first-uploader' }))
    vi.mocked(listDocumentAnnotations).mockImplementation(async (_org, documentId) =>
      documentId === 'doc-a' ? [openMark({ createdBy: 'marker', versionId: 'v1' })] : [],
    )

    await announceSettledVersions('org-1', ['doc-a', 'doc-c'])

    expect(findBatchSettleEffects).toHaveBeenCalledWith('org-1', ['batch-quiet', 'batch-loud'])
    const byDocument = (id: string) => emitted().filter((item) => item.resourceId === id).map((item) => item.recipientUserId).sort()
    expect(byDocument('doc-a')).toEqual(['marker'])
    expect(byDocument('doc-c')).toEqual(['first-uploader', 'uploader'])
  })

  it('asks for no batch when no settled document carries one', async () => {
    vi.mocked(findPublishedVersion).mockResolvedValue(version({}))

    await announceSettledVersions('org-1', ['doc-a'])

    expect(findBatchSettleEffects).not.toHaveBeenCalled()
  })

  it('checks only the documents whose batch keeps the document check', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) =>
      doc({ id, uploadBatchId: id === 'thread' ? 'batch-thread' : 'batch-attachments' }),
    )
    vi.mocked(findBatchSettleEffects).mockResolvedValue(
      new Map([
        ['batch-thread', { revisionNotice: 'marks_only', runsDocumentCheck: false }],
        ['batch-attachments', { revisionNotice: 'all', runsDocumentCheck: true }],
      ])
    )
    vi.mocked(findPublishedVersion).mockResolvedValue(version({ versionNumber: 1 }))

    await announceSettledVersions('org-1', ['thread', 'drawing'])

    expect(vi.mocked(queueDocumentCheck).mock.calls.map(([input]) => input.documentId)).toEqual(['drawing'])
  })

  it('checks a document whose batch is not found, as a person\'s upload', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(doc({ id: 'doc-a', uploadBatchId: 'batch-gone' }))
    vi.mocked(findPublishedVersion).mockResolvedValue(version({ versionNumber: 1 }))

    await announceSettledVersions('org-1', ['doc-a'])

    expect(queueDocumentCheck).toHaveBeenCalledTimes(1)
  })

  it('says nothing for a first version', async () => {
    vi.mocked(findPublishedVersion).mockResolvedValue(version({ versionNumber: 1 }))

    await announceSettledVersions('org-1', ['doc-a'])

    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('says nothing for a document that is still held, an agent document or a missing one', async () => {
    vi.mocked(findPublishedVersion).mockResolvedValue(version({}))
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) =>
      id === 'held' ? null : id === 'agent' ? doc({ id: 'agent', authoredBy: 'agent' }) : null,
    )

    await announceSettledVersions('org-1', ['held', 'agent', 'unknown'])

    expect(findDocumentInOrg).toHaveBeenCalledWith('held', 'org-1', SCREENED_ONLY)
    expect(findPublishedVersion).not.toHaveBeenCalled()
    expect(emitInboxItems).not.toHaveBeenCalled()
  })
})

describe('announceSettledVersions — a link written at ingestion', () => {
  const written = (change: string | null = 'Wand verschoben.\nTür neu.', basis: string | null = 'Grundriss_A.pdf') => ({
    supersededBy: null,
    supersedes: ['Grundriss_A.pdf'],
    suggestion: null,
    change: change ? { text: change, basis } : null,
  })

  beforeEach(() => {
    vi.mocked(readRevisionLinkNames).mockResolvedValue(written())
    vi.mocked(findRevisionCounterparts).mockResolvedValue([
      { id: 'doc-a', filename: 'Grundriss_A.pdf', projectId: 'p1', folderId: null, createdAt: new Date() },
    ])
    vi.mocked(findPublishedVersion).mockResolvedValue(null)
    assignedTo('anna')
  })

  it('announces once on settle: the older document\'s followers, as the newer document\'s uploader, with the first line of what changed', async () => {
    await announceSettledVersions('org-1', ['doc-b'])

    expect(findRevisionCounterparts).toHaveBeenCalledWith('org-1', 'proj_abc', ['Grundriss_A.pdf'], SCREENED_ONLY)
    expect(emitted().map((item) => item.recipientUserId).sort()).toEqual(['anna', 'uploader'])
    expect(emitted()[0]).toMatchObject({
      type: 'document.new_revision',
      resourceId: 'doc-b',
      anchorId: 'doc-a',
      actorUserId: 'editor',
      payload: { subject: 'Grundriss_A', related: 'Grundriss_B', excerpt: 'Wand verschoben.' },
    })
  })

  it('announces nothing on a second settle: those who hold the item are skipped', async () => {
    vi.mocked(recipientsHoldingGroup).mockResolvedValue(new Set(['anna', 'uploader']))

    await announceSettledVersions('org-1', ['doc-b'])

    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('reads the collection listing fresh, once per collection, before it looks at the names', async () => {
    await announceSettledVersions('org-1', ['doc-b', 'doc-b'])

    expect(refreshRevisionLinkNames).toHaveBeenCalledTimes(1)
    expect(refreshRevisionLinkNames).toHaveBeenCalledWith('proj_abc')
  })

  it('says nothing when the backend lists no replaced document, or the name resolves to nothing screened', async () => {
    vi.mocked(readRevisionLinkNames).mockResolvedValue(null)
    await announceSettledVersions('org-1', ['doc-b'])
    vi.mocked(readRevisionLinkNames).mockResolvedValue(written())
    vi.mocked(findRevisionCounterparts).mockResolvedValue([])
    await announceSettledVersions('org-1', ['doc-b'])

    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('never reads the names of a held document, an agent document or a chat attachment', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) =>
      id === 'agent' ? doc({ id: 'agent', authoredBy: 'agent' }) : id === 'chat' ? doc({ id: 'chat', scope: 'session' }) : null,
    )

    await announceSettledVersions('org-1', ['held', 'agent', 'chat'])

    expect(readRevisionLinkNames).not.toHaveBeenCalled()
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('is bounded: only the first 50 documents are looked at', async () => {
    await announceSettledVersions('org-1', Array.from({ length: 80 }, (_, i) => `doc-${i}`))

    expect(findDocumentInOrg).toHaveBeenCalledTimes(50)
  })

  it.each([
    ['the earlier upload under the newer document\'s own name', null],
    ['a third document', 'Geheim_Lohnliste.pdf'],
  ])('sends no excerpt when the change line was written against %s, not the older document', async (_label, basis) => {
    vi.mocked(readRevisionLinkNames).mockResolvedValue(written('Lohnsummen entfernt.', basis))

    await announceSettledVersions('org-1', ['doc-b'])

    expect(emitted().length).toBeGreaterThan(0)
    for (const item of emitted()) expect(item.payload).not.toHaveProperty('excerpt')
  })

  it('a re-read announces nothing again, not even to a person assigned since the first settle', async () => {
    await announceSettledVersions('org-1', ['doc-b'])
    expect(claimRevisionAnnouncement).toHaveBeenCalledWith({ organizationId: 'org-1', documentId: 'doc-b', anchorId: 'doc-a' }, expect.anything())
    vi.mocked(emitInboxItems).mockClear()

    vi.mocked(claimRevisionAnnouncement).mockResolvedValue(false)
    assignedTo('anna', 'bernd')
    await announceSettledVersions('org-1', ['doc-b'])

    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('does not tell the older document\'s own followers about a link to itself', async () => {
    vi.mocked(readRevisionLinkNames).mockResolvedValue({ ...written(), supersedes: ['doc-b', 'Grundriss_B.pdf'] })
    vi.mocked(findRevisionCounterparts).mockResolvedValue([
      { id: 'doc-b', filename: 'Grundriss_B.pdf', projectId: 'p1', folderId: null, createdAt: new Date() },
    ])

    await announceSettledVersions('org-1', ['doc-b'])

    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  describe('with a same-named document in another folder', () => {
    const DRAFT = { id: 'doc-a', filename: 'Grundriss_A.pdf', projectId: 'p1', folderId: 'folder-entwurf', createdAt: new Date() }
    const BESTAND = { id: 'doc-c', filename: 'Grundriss_A.pdf', projectId: 'p1', folderId: 'folder-bestand', createdAt: new Date() }

    it('announces to the followers of the document the link names by id, with the excerpt written against it', async () => {
      vi.mocked(readRevisionLinkNames).mockResolvedValue({ ...written('Wand verschoben.', 'doc-a'), supersedes: ['doc-a'] })
      vi.mocked(findRevisionCounterparts).mockResolvedValue([DRAFT, BESTAND])

      await announceSettledVersions('org-1', ['doc-b'])

      expect(new Set(emitted().map((item) => item.anchorId))).toEqual(new Set(['doc-a']))
      expect(emitted()[0]?.payload).toMatchObject({ excerpt: 'Wand verschoben.' })
    })

    it('announces nothing for a name both carry, rather than telling the followers of both', async () => {
      vi.mocked(findRevisionCounterparts).mockResolvedValue([DRAFT, BESTAND])

      await announceSettledVersions('org-1', ['doc-b'])

      expect(emitInboxItems).not.toHaveBeenCalled()
    })
  })
})

describe('notifyNewRevision — announced once', () => {
  it('claims the Fassung (newer document and anchor) before anything is written', async () => {
    assignedTo('anna')

    await notifyNewRevision(link)

    expect(claimRevisionAnnouncement).toHaveBeenCalledWith({ organizationId: 'org-1', documentId: 'doc-b', anchorId: 'doc-a' }, expect.anything())
    expect(vi.mocked(claimRevisionAnnouncement).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(emitInboxItems).mock.invocationCallOrder[0],
    )
  })

  it('anchors a same-name Fassung on its version', async () => {
    await notifyNewRevision({ ...link, newerId: 'doc-a', olderId: 'doc-a', versionId: 'v2' })

    expect(claimRevisionAnnouncement).toHaveBeenCalledWith({ organizationId: 'org-1', documentId: 'doc-a', anchorId: 'v2' }, expect.anything())
  })

  it('tells nobody about a Fassung announced before, and reads no recipient for it', async () => {
    vi.mocked(claimRevisionAnnouncement).mockResolvedValue(false)
    assignedTo('anna')

    expect(await notifyNewRevision(link)).toBe(0)
    expect(listAssignmentsForResources).not.toHaveBeenCalled()
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('claims nothing while a document is held, so it is announced when it passes', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (id) => (id === 'doc-a' ? OLDER : null))

    expect(await notifyNewRevision(link)).toBe(0)
    expect(claimRevisionAnnouncement).not.toHaveBeenCalled()
  })

  it('gives the claim back when an announcement no comparison waits for fails, so the next settle tries again', async () => {
    assignedTo('anna')
    vi.mocked(emitInboxItems).mockRejectedValue(new Error('db down'))

    await expect(notifyNewRevision({ ...link, actorUserId: null })).rejects.toThrow('db down')
    expect(releaseRevisionAnnouncement).toHaveBeenCalledWith({ organizationId: 'org-1', documentId: 'doc-b', anchorId: 'doc-a' })
  })
})

describe('notifyNewRevision — the agent notices the Fassung (ADR-0130)', () => {
  it('stores one notice job of a Fassung under another name, as the person who made it, in the claim\'s transaction', async () => {
    await notifyNewRevision(link)

    expect(planRevisionNotice).toHaveBeenCalledWith({
      organizationId: 'org-1',
      actorUserId: 'editor',
      newerId: 'doc-b',
      olderId: 'doc-a',
    })
    const claimTx = vi.mocked(claimRevisionAnnouncement).mock.calls[0][1]
    expect(claimTx).toBeDefined()
    expect(insertRevisionNotice).toHaveBeenCalledWith(NOTICE_JOB, claimTx)
    expect(committedClaims).toEqual(['claim'])
  })

  it('leaves no claim behind when the job cannot be stored, so the next settle queues the notice', async () => {
    vi.mocked(insertRevisionNotice).mockRejectedValue(new Error('queue down'))

    await expect(notifyNewRevision(link)).rejects.toThrow('queue down')

    expect(committedClaims).toEqual([])
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('claims nothing when the notice flag cannot be read', async () => {
    vi.mocked(planRevisionNotice).mockRejectedValue(new Error('workos down'))

    await expect(notifyNewRevision(link)).rejects.toThrow('workos down')

    expect(claimRevisionAnnouncement).not.toHaveBeenCalled()
  })

  it('claims without a job where the office has not switched notices on', async () => {
    vi.mocked(planRevisionNotice).mockResolvedValue(null)

    await notifyNewRevision(link)

    expect(insertRevisionNotice).not.toHaveBeenCalled()
    expect(committedClaims).toEqual(['claim'])
  })

  it('stores no job for a Fassung announced before', async () => {
    vi.mocked(claimRevisionAnnouncement).mockResolvedValue(false)

    await notifyNewRevision(link)

    expect(insertRevisionNotice).not.toHaveBeenCalled()
  })

  it('plans no notice for a same-name version, whose older bytes the index no longer holds', async () => {
    await notifyNewRevision({ organizationId: 'org-1', actorUserId: 'editor', newerId: 'doc-a', olderId: 'doc-a', versionId: 'v2' })

    expect(planRevisionNotice).not.toHaveBeenCalled()
    expect(insertRevisionNotice).not.toHaveBeenCalled()
  })

  it('plans no notice for a held document', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(null)

    await notifyNewRevision(link)

    expect(planRevisionNotice).not.toHaveBeenCalled()
  })
})

describe('notifyNewRevision — told after the comparison (ADR-0218)', () => {
  it('writes no row while the comparison runs: it queues the comparison with what to tell, and a row without numbers for ten minutes later', async () => {
    assignedTo('anna')
    vi.mocked(insertJobIfAbsent).mockClear()
    const now = Date.now()

    await notifyNewRevision({ ...link, changeSummary: 'Wand verschoben.', previousUploaderIds: ['ben', null, 'ben'] })

    const tell = { anchorId: 'doc-a', actorUserId: 'editor', versionId: null, previousUploaderIds: ['ben'], changeSummary: 'Wand verschoben.' }
    expect(insertRevisionChanges).toHaveBeenCalledWith(expect.objectContaining({ payload: expect.objectContaining({ tell }) }), expect.anything())
    const [told] = vi.mocked(insertJobIfAbsent).mock.calls[0]
    expect(told).toMatchObject({ kind: 'revision_told', payload: { newerId: 'doc-b', olderId: 'doc-a', tell } })
    expect((told.notBefore as Date).getTime() - now).toBeGreaterThanOrEqual(10 * 60_000 - 1000)
  })

  it('says it has not compared yet when the row goes out without numbers', async () => {
    assignedTo('anna')

    await notifyNewRevision(link)

    expect(emitted()[0].payload).toMatchObject({ variant: 'not_compared' })
  })

  it('says what the comparison found, and tells the fire rating changes in a row of their own', async () => {
    const { tellNewRevision } = await import('./revision-told')
    assignedTo('anna')
    const tell = { anchorId: 'doc-a', actorUserId: 'editor', versionId: null, previousUploaderIds: [], changeSummary: null }

    expect(await tellNewRevision('org-1', 'doc-b', 'doc-a', tell, { changes: 4, guarded: 1 })).toBe(4)

    const rows = emitted()
    expect(rows.filter((row) => row.type === 'document.new_revision').map((row) => row.payload)).toEqual([
      expect.objectContaining({ variant: 'compared_guarded', changes: 4, guarded: 1 }),
      expect.objectContaining({ variant: 'compared_guarded', changes: 4, guarded: 1 }),
    ])
    const fire = rows.filter((row) => row.type === 'document.fire_rating_changed')
    expect(fire.map((row) => row.recipientUserId).sort()).toEqual(['anna', 'uploader'])
    for (const row of fire) expect(row).toMatchObject({ resourceId: 'doc-b', anchorId: 'doc-a', payload: { subject: 'Grundriss_B', guarded: 1 } })
  })

  it('says nothing changed when the comparison found nothing, and sends no fire rating row', async () => {
    const { tellNewRevision } = await import('./revision-told')
    assignedTo('anna')
    const tell = { anchorId: 'doc-a', actorUserId: 'editor', versionId: null, previousUploaderIds: [], changeSummary: null }

    await tellNewRevision('org-1', 'doc-b', 'doc-a', tell, { changes: 0, guarded: 0 })

    expect(emitted().map((row) => [row.type, row.payload?.variant])).toEqual([
      ['document.new_revision', 'compared_none'],
      ['document.new_revision', 'compared_none'],
    ])
  })
})
