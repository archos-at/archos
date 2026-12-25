import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/authz/folder-access', () => ({
  isFolderVisibleTo: vi.fn(),
  requireFolderWrite: vi.fn(),
  canWriteFolder: vi.fn(),
}))
vi.mock('@/lib/documents/repository', () => ({
  findDocumentInOrg: vi.fn(),
  folderIsInBin: vi.fn().mockResolvedValue(false),
  listQuarantinedDocuments: vi.fn(),
  markScreeningReleased: vi.fn(),
  QUARANTINE_LIST_LIMIT: 3,
}))
vi.mock('../files/declaration', () => ({ declareDocuments: vi.fn().mockResolvedValue([]) }))
vi.mock('@/lib/documents/quarantine-reviewers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/documents/quarantine-reviewers')>()),
  isQuarantineReviewer: vi.fn(),
}))
vi.mock('@/lib/upload-batches/settle', () => ({ quarantineReviewersOf: vi.fn() }))
vi.mock('@/lib/inbox/service', () => ({
  emitInboxItems: vi.fn().mockResolvedValue(0),
  resolveInboxItemsAnchoredOn: vi.fn().mockResolvedValue(0),
  openRecipientsOf: vi.fn().mockResolvedValue([]),
  resolveInboxItemsFor: vi.fn().mockResolvedValue(0),
}))

import { recordAuditEvent } from '@/lib/audit/service'
import { DOCUMENT_NAME_KEYS } from '@/lib/audit/document-names'
import { canWriteFolder, isFolderVisibleTo, requireFolderWrite } from '@/lib/authz/folder-access'
import { folderReadOnlyError } from '@/lib/authz/folder-access-rule'
import { requireProjectAccess } from '@/lib/authz/projects'
import { findDocumentInOrg, listQuarantinedDocuments, markScreeningReleased } from '@/lib/documents/repository'
import { mayReadDocument } from '@/lib/documents/document-reader'
import { declareDocuments } from '../files/declaration'
import { isQuarantineReviewer } from '@/lib/documents/quarantine-reviewers'
import { emitInboxItems, openRecipientsOf, resolveInboxItemsAnchoredOn, resolveInboxItemsFor } from '@/lib/inbox/service'
import { quarantineReviewersOf } from '@/lib/upload-batches/settle'
import { ConflictError, ForbiddenError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { makeDocument } from '@/test-utils/db-fixtures'
import {
  listQuarantineQueue,
  mayReviewQuarantine,
  quarantineReviewAccess,
  releaseQuarantinedDocument,
  requestQuarantineRelease,
  settleQuarantineNotices,
} from './review'

const member: AuthorizedSession = {
  userId: 'user-member',
  email: 'm@example.com',
  name: 'Member',
  accessToken: 't',
  organizationId: 'org-1',
  organizationMembershipId: 'om-1',
  role: 'member',
  permissions: [],
  featureFlags: null,
}
const orgAdmin: AuthorizedSession = { ...member, userId: 'user-admin', permissions: ['org:projects:administer'] }
const archivist: AuthorizedSession = { ...member, userId: 'user-arch', permissions: ['org:office_shelf:manage'] }

const verdict = {
  reasons: [
    { kind: 'term', term: 'Lohnzettel', count: 1, pages: [1] },
    { kind: 'iban', count: 1, sample: 'AT61 •••• 1234' },
  ],
  checked: 'full' as const,
}
const quarantined = makeDocument({
  id: 'doc-q',
  status: 'quarantined' as const,
  quarantine: verdict,
  contentHash: 'sha256:abc',
  filename: 'Lohnzettel 03.pdf',
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(isFolderVisibleTo).mockResolvedValue(true)
  vi.mocked(requireFolderWrite).mockResolvedValue(undefined)
  vi.mocked(canWriteFolder).mockResolvedValue(true)
  vi.mocked(findDocumentInOrg).mockImplementation(async (_id, _org, reader) =>
    mayReadDocument(quarantined, reader) ? quarantined : null
  )
  vi.mocked(markScreeningReleased).mockResolvedValue(true)
  vi.mocked(requireProjectAccess).mockRejectedValue(new NotFoundError('Project not found'))
})

describe('mayReviewQuarantine', () => {
  it('lets an org admin review anything', async () => {
    expect(await mayReviewQuarantine(orgAdmin, { scope: 'session', projectId: null, folderId: null })).toBe(true)
  })

  it("lets a project's admins review that project's documents, and nobody else's", async () => {
    vi.mocked(requireProjectAccess).mockImplementation(async (_s, projectId) => {
      if (projectId !== 'proj-1') throw new NotFoundError('Project not found')
      return { role: 'project-admin' } as Awaited<ReturnType<typeof requireProjectAccess>>
    })
    expect(await mayReviewQuarantine(member, { scope: 'project', projectId: 'proj-1', folderId: null })).toBe(true)
    expect(await mayReviewQuarantine(member, { scope: 'project', projectId: 'proj-2', folderId: null })).toBe(false)
    expect(requireProjectAccess).toHaveBeenCalledWith(member, 'proj-1', 'project:manage')
  })

  it('leaves the Bürobibliothek to whoever curates it, and a chat attachment to org admins', async () => {
    expect(await mayReviewQuarantine(archivist, { scope: 'office_shelf', projectId: null, folderId: null })).toBe(true)
    expect(await mayReviewQuarantine(member, { scope: 'office_shelf', projectId: null, folderId: null })).toBe(false)
    expect(await mayReviewQuarantine(archivist, { scope: 'session', projectId: null, folderId: null })).toBe(false)
  })
})

describe('mayReviewQuarantine and restricted folders (ADR-0087)', () => {
  it("does not let a project admin review a document in a folder they are not cleared for", async () => {
    vi.mocked(requireProjectAccess).mockResolvedValue({ role: 'project-admin' } as Awaited<
      ReturnType<typeof requireProjectAccess>
    >)
    vi.mocked(isFolderVisibleTo).mockImplementation(async (_s, _p, folderId) => folderId !== 'f-hidden')

    expect(await mayReviewQuarantine(member, { scope: 'project', projectId: 'proj-1', folderId: 'f-hidden' })).toBe(false)
    expect(await mayReviewQuarantine(member, { scope: 'project', projectId: 'proj-1', folderId: 'f-open' })).toBe(true)
  })
})

describe('releaseQuarantinedDocument', () => {
  it('releases the exact bytes, declares them to be read again, and audits kinds and terms only', async () => {
    vi.mocked(findDocumentInOrg)
      .mockResolvedValueOnce(quarantined)
      .mockResolvedValueOnce({ ...quarantined, status: 'pending' as const, quarantine: null })

    const result = await releaseQuarantinedDocument(orgAdmin, 'doc-q', new Request('http://x'))

    expect(result).toEqual({ id: 'doc-q', status: 'pending' as const })
    expect(markScreeningReleased).toHaveBeenCalledWith(
      'doc-q',
      'org-1',
      expect.objectContaining({ contentHash: 'sha256:abc', releasedBy: 'user-admin' })
    )
    expect(declareDocuments).toHaveBeenCalledWith('org-1', ['doc-q'], { readAgain: true })
    const audit = vi.mocked(recordAuditEvent).mock.calls[0]?.[0]
    expect(audit).toMatchObject({
      action: 'document.quarantine_released',
      metadata: { reasons: 'term,iban', terms: 'Lohnzettel' },
    })
    expect(JSON.stringify(audit)).not.toContain('AT61')
    expect(resolveInboxItemsAnchoredOn).toHaveBeenCalledWith({
      organizationId: 'org-1',
      types: ['document.release_requested'],
      anchorId: 'doc-q',
    })
  })

  it('keeps the words found in the text under a key withheld with the name (ADR-0087)', async () => {
    const inFolder = { ...quarantined, scope: 'project' as const, projectId: 'proj-1', folderId: 'f-lohn' }
    vi.mocked(findDocumentInOrg).mockResolvedValue(inFolder)

    await releaseQuarantinedDocument(orgAdmin, 'doc-q', new Request('http://x'))

    const audit = vi.mocked(recordAuditEvent).mock.calls[0]?.[0]
    expect(audit?.filedIn).toEqual({ projectId: 'proj-1', folderId: 'f-lohn' })
    const kept = Object.entries(audit?.metadata ?? {}).filter(
      ([key]) => !(DOCUMENT_NAME_KEYS as readonly string[]).includes(key)
    )
    expect(JSON.stringify(kept)).not.toMatch(/Lohnzettel/i)
  })

  it('asks for a write in the document\'s folder, and a reviewer who may only read it cannot release (ADR-0088)', async () => {
    const inFolder = { ...quarantined, scope: 'project' as const, projectId: 'proj-1', folderId: 'f-read-only' }
    vi.mocked(findDocumentInOrg).mockResolvedValue(inFolder)
    vi.mocked(requireFolderWrite).mockRejectedValueOnce(folderReadOnlyError())

    await expect(releaseQuarantinedDocument(orgAdmin, 'doc-q', new Request('http://x'))).rejects.toMatchObject({
      status: 403,
      details: { reason: 'folder-read-only' },
    })
    expect(requireFolderWrite).toHaveBeenCalledWith(orgAdmin, 'proj-1', ['f-read-only'])
    expect(markScreeningReleased).not.toHaveBeenCalled()
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('answers a non-reviewer as if the document did not exist', async () => {
    await expect(releaseQuarantinedDocument(member, 'doc-q', new Request('http://x'))).rejects.toBeInstanceOf(NotFoundError)
    expect(markScreeningReleased).not.toHaveBeenCalled()
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('refuses a document that is not quarantined', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({ ...quarantined, status: 'completed' as const, quarantine: null })
    await expect(releaseQuarantinedDocument(orgAdmin, 'doc-q', new Request('http://x'))).rejects.toMatchObject({
      status: 409,
    })
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it.each([
    ['whose reading failed', { status: 'failed' as const, errorMessage: 'IFC zu groß', quarantine: null }],
    ['stranded before its dispatch', { status: 'uploaded' as const, quarantine: null }],
    ['whose bytes were swapped after its verdict', { status: 'completed' as const, screeningOutcome: 'clean' as const, screenedHash: 'sha256:earlier' }],
  ])('releases a file %s, which waits on a reviewer as a quarantine does', async (_label, fields) => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({ ...quarantined, quarantine: null, ...fields })
    await expect(releaseQuarantinedDocument(orgAdmin, 'doc-q', new Request('http://x'))).resolves.toMatchObject({
      id: 'doc-q',
    })
    expect(markScreeningReleased).toHaveBeenCalledWith('doc-q', 'org-1', expect.objectContaining({ contentHash: 'sha256:abc' }))
    expect(declareDocuments).toHaveBeenCalled()
  })

  it('refuses a held file still in flight: its own job decides it', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({ ...quarantined, status: 'processing' as const, quarantine: null })
    await expect(releaseQuarantinedDocument(orgAdmin, 'doc-q', new Request('http://x'))).rejects.toMatchObject({
      status: 409,
    })
    expect(markScreeningReleased).not.toHaveBeenCalled()
  })

  it('refuses a document with no digest, because a release must name its bytes', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({ ...quarantined, contentHash: null })
    await expect(releaseQuarantinedDocument(orgAdmin, 'doc-q', new Request('http://x'))).rejects.toMatchObject({
      status: 409,
    })
  })

  it('does not declare when a re-upload replaced the bytes in the meantime', async () => {
    vi.mocked(markScreeningReleased).mockResolvedValue(false)
    await expect(releaseQuarantinedDocument(orgAdmin, 'doc-q', new Request('http://x'))).rejects.toMatchObject({
      status: 409,
    })
    expect(declareDocuments).not.toHaveBeenCalled()
  })
})

describe('listQuarantineQueue', () => {
  it('reads past a page of other projects\' quarantine until the reviewer\'s own list is full', async () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 9, 1, 10, minute))
    const other = [1, 2, 3].map((n) => ({ ...quarantined, id: `other-${n}`, projectId: 'proj-2', updatedAt: at(60 - n) }))
    const mine = [1, 2].map((n) => ({ ...quarantined, id: `mine-${n}`, projectId: 'proj-1', updatedAt: at(30 - n) }))
    vi.mocked(listQuarantinedDocuments).mockReset()
    vi.mocked(listQuarantinedDocuments).mockResolvedValueOnce(other).mockResolvedValueOnce(mine)
    vi.mocked(requireProjectAccess).mockImplementation(async (_s, projectId) => {
      if (projectId !== 'proj-1') throw new NotFoundError('Project not found')
      return { role: 'project-admin' } as Awaited<ReturnType<typeof requireProjectAccess>>
    })

    const { items } = await listQuarantineQueue(member)

    expect(items.map((item) => item.id)).toEqual(['mine-1', 'mine-2'])
    expect(vi.mocked(listQuarantinedDocuments).mock.calls[1]?.[1]).toEqual({ updatedAt: at(57), id: 'other-3' })
  })

  it("shows a project admin only their projects' part of the queue, with the reasons read", async () => {
    vi.mocked(listQuarantinedDocuments)
      .mockResolvedValueOnce([
        { ...quarantined, id: 'a', projectId: 'proj-1' },
        { ...quarantined, id: 'b', projectId: 'proj-2' },
        { ...quarantined, id: 'c', projectId: 'proj-1' },
      ])
      .mockResolvedValue([])
    vi.mocked(requireProjectAccess).mockImplementation(async (_s, projectId) => {
      if (projectId !== 'proj-1') throw new NotFoundError('Project not found')
      return { role: 'project-admin' } as Awaited<ReturnType<typeof requireProjectAccess>>
    })

    const { items } = await listQuarantineQueue(member)

    expect(items.map((item) => item.id)).toEqual(['a', 'c'])
    expect(items[0]?.verdict?.reasons[0]).toMatchObject({ kind: 'term', term: 'Lohnzettel' })
    expect(requireProjectAccess).toHaveBeenCalledTimes(2)
  })

  it('lists a file whose reading ended without a verdict as unscreened, not as a reasonless quarantine', async () => {
    vi.mocked(listQuarantinedDocuments)
      .mockResolvedValueOnce([quarantined, { ...quarantined, id: 'doc-f', status: 'failed' as const, errorMessage: 'IFC zu groß', quarantine: null }])
      .mockResolvedValue([])
    const { items } = await listQuarantineQueue(orgAdmin)
    expect(items.map((item) => [item.id, item.held])).toEqual([
      ['doc-q', 'quarantined'],
      ['doc-f', 'unscreened'],
    ])
    expect(items[1]?.verdict).toBeNull()
  })

  it('says that held files are left once the list is full, and only then', async () => {
    const page = (...ids: string[]) => ids.map((id) => ({ ...quarantined, id }))
    vi.mocked(listQuarantinedDocuments).mockReset()
    vi.mocked(listQuarantinedDocuments).mockResolvedValueOnce(page('a', 'b', 'c')).mockResolvedValueOnce(page('d'))
    const cut = await listQuarantineQueue(orgAdmin)
    expect([cut.items.map((item) => item.id), cut.more]).toEqual([['a', 'b', 'c'], true])

    vi.mocked(listQuarantinedDocuments).mockResolvedValueOnce(page('a', 'b', 'c')).mockResolvedValueOnce([])
    const whole = await listQuarantineQueue(orgAdmin)
    expect([whole.items.length, whole.more]).toEqual([3, false])
  })

  it('gives a member who reviews nothing an empty queue', async () => {
    vi.mocked(listQuarantinedDocuments).mockResolvedValue([quarantined])
    expect(await listQuarantineQueue(member)).toEqual({ items: [], more: false })
  })
})

describe('requestQuarantineRelease („Freigabe anfragen")', () => {
  const uploader: AuthorizedSession = { ...member, userId: 'user-1' }

  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockImplementation(async (_s, _projectId, permission) => {
      if (permission === 'project:manage') throw new NotFoundError('Project not found')
      return { role: 'project-viewer' } as Awaited<ReturnType<typeof requireProjectAccess>>
    })
    vi.mocked(quarantineReviewersOf).mockResolvedValue(['user-admin', 'user-pa'])
  })

  it("tells the file's reviewers through the inbox, one row per file, naming it", async () => {
    await expect(requestQuarantineRelease(uploader, 'doc-q')).resolves.toEqual({ id: 'doc-q', notified: 2 })

    expect(quarantineReviewersOf).toHaveBeenCalledWith('org-1', quarantined)
    const emitted = vi.mocked(emitInboxItems).mock.calls[0]?.[0] ?? []
    expect(emitted.map((row) => row.recipientUserId)).toEqual(['user-admin', 'user-pa'])
    expect(emitted[0]).toMatchObject({
      type: 'document.release_requested',
      resourceType: 'organization',
      resourceId: 'org-1',
      anchorId: 'doc-q',
      actorUserId: 'user-1',
      groupKey: 'document.release_requested:organization:org-1:doc-q',
      payload: { subject: 'Lohnzettel 03.pdf' },
    })
    expect(markScreeningReleased).not.toHaveBeenCalled()
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('says the reviewers could not be looked up, instead of that there are none', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.mocked(quarantineReviewersOf).mockRejectedValue(new Error('directory down'))
    await expect(requestQuarantineRelease(uploader, 'doc-q')).rejects.toMatchObject({ status: 503 })
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('does not count the uploader among the reviewers it told', async () => {
    vi.mocked(quarantineReviewersOf).mockResolvedValue(['user-1'])
    await expect(requestQuarantineRelease(uploader, 'doc-q')).resolves.toEqual({ id: 'doc-q', notified: 0 })
  })

  it('does not exist for a member who did not upload it', async () => {
    await expect(requestQuarantineRelease(member, 'doc-q')).rejects.toBeInstanceOf(NotFoundError)
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('refuses a reviewer who did not upload it: they release it themselves', async () => {
    await expect(requestQuarantineRelease(orgAdmin, 'doc-q')).rejects.toBeInstanceOf(ForbiddenError)
    expect(emitInboxItems).not.toHaveBeenCalled()
  })

  it('lets the uploader ask about a file whose reading failed before a verdict', async () => {
    vi.mocked(findDocumentInOrg).mockImplementation(async (_id, _org, reader) => {
      const failed = { ...quarantined, status: 'failed' as const, errorMessage: 'IFC zu groß', quarantine: null }
      return mayReadDocument(failed, reader) ? failed : null
    })
    await expect(requestQuarantineRelease(uploader, 'doc-q')).resolves.toEqual({ id: 'doc-q', notified: 2 })
  })

  it('refuses a file that is no longer in quarantine', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({ ...quarantined, status: 'completed' as const, quarantine: null })
    await expect(requestQuarantineRelease(uploader, 'doc-q')).rejects.toBeInstanceOf(ConflictError)
    expect(emitInboxItems).not.toHaveBeenCalled()
  })
})

describe('quarantineReviewAccess (what the Files preview offers)', () => {
  const uploader: AuthorizedSession = { ...member, userId: 'user-1' }

  beforeEach(() => {
    vi.mocked(requireProjectAccess).mockImplementation(async (_s, _projectId, permission) => {
      if (permission === 'project:manage') throw new NotFoundError('Project not found')
      return { role: 'project-viewer' } as Awaited<ReturnType<typeof requireProjectAccess>>
    })
  })

  it('lets a reviewer decide, and does not offer them the request', async () => {
    await expect(quarantineReviewAccess(orgAdmin, 'doc-q')).resolves.toEqual({ canReview: true, canAskForReview: false })
    expect(canWriteFolder).toHaveBeenCalledWith(orgAdmin, 'proj-1', null)
  })

  it('offers the uploader who may not decide the request instead', async () => {
    await expect(quarantineReviewAccess(uploader, 'doc-q')).resolves.toEqual({ canReview: false, canAskForReview: true })
  })

  it('offers the owner of a personal upload no request, since nobody else may see it', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({ ...quarantined, scope: 'personal' as const, projectId: null, ownerUserId: uploader.userId })
    await expect(quarantineReviewAccess(uploader, 'doc-q')).resolves.toEqual({ canReview: false, canAskForReview: false })
  })

  it('does not let a reviewer who may only read the folder decide, as release would refuse them (ADR-0088)', async () => {
    vi.mocked(canWriteFolder).mockResolvedValue(false)
    await expect(quarantineReviewAccess(orgAdmin, 'doc-q')).resolves.toEqual({ canReview: false, canAskForReview: false })
  })

  it('answers no to both for a document that is not held', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue({ ...quarantined, status: 'completed' as const, quarantine: null })
    await expect(quarantineReviewAccess(orgAdmin, 'doc-q')).resolves.toEqual({ canReview: false, canAskForReview: false })
  })

  it('does not exist for a member who neither uploaded nor reviews it', async () => {
    await expect(quarantineReviewAccess(member, 'doc-q')).rejects.toBeInstanceOf(NotFoundError)
  })
})

describe('settleQuarantineNotices', () => {
  const groupKey = 'document.quarantined:organization:org-1'

  it('settles the notice of a reviewer with nothing held left, and leaves it with one who still has something to decide', async () => {
    vi.mocked(openRecipientsOf).mockResolvedValueOnce(['done', 'busy'])
    vi.mocked(listQuarantinedDocuments).mockResolvedValueOnce([makeDocument({ id: 'still-held' })])
    vi.mocked(isQuarantineReviewer).mockImplementation(async (_org, _document, userId) => userId === 'busy')
    await settleQuarantineNotices('org-1', 'doc-q')
    expect(openRecipientsOf).toHaveBeenCalledWith('org-1', groupKey)
    expect(resolveInboxItemsFor).toHaveBeenCalledExactlyOnceWith([{ organizationId: 'org-1', recipientUserId: 'done', groupKey }])
  })

  it('settles nobody while more is held than one page shows', async () => {
    vi.mocked(openRecipientsOf).mockResolvedValueOnce(['done'])
    vi.mocked(listQuarantinedDocuments).mockResolvedValueOnce(['a', 'b', 'c'].map((id) => makeDocument({ id })))
    await settleQuarantineNotices('org-1', 'doc-q')
    expect(resolveInboxItemsFor).not.toHaveBeenCalled()
  })

  it('does not fail the decision when the notices cannot be read', async () => {
    vi.mocked(openRecipientsOf).mockRejectedValueOnce(new Error('down'))
    await expect(settleQuarantineNotices('org-1', 'doc-q')).resolves.toBeUndefined()
  })
})
