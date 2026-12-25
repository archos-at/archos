/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import type { Document } from '@/lib/db/schema/documents'
import { makeDocument } from '@/test-utils/db-fixtures'

vi.mock('./access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('./version-repository', () => ({
  latestRoundOf: vi.fn().mockResolvedValue(null),
  latestRoundsFor: vi.fn().mockResolvedValue(new Map()),
  lastRefusalOf: vi.fn().mockResolvedValue(null),
  findDocumentVersion: vi.fn(),
  findOpenVersion: vi.fn(),
  findPreviousVersion: vi.fn().mockResolvedValue(null),
  findPublishedVersion: vi.fn(),
  insertDocumentVersion: vi.fn(),
  insertPublishedVersion: vi.fn(),
  listDocumentVersions: vi.fn(),
  nextVersionNumber: vi.fn().mockResolvedValue(2),
  compareAndSwapVersionState: vi.fn(),
  promoteVersionToPublished: vi.fn(),
  setDocumentLifecycle: vi.fn(),
  listDocumentVersionObjects: vi.fn().mockResolvedValue([]),
  listDocumentVersionSummaries: vi.fn().mockResolvedValue([]),
}))
vi.mock('./repository', () => ({
  findDocumentInOrg: vi.fn(),
  findFolderPathInProject: vi.fn().mockResolvedValue('Berichte'),
}))
vi.mock('../files/declaration', () => ({ declareDocuments: vi.fn().mockResolvedValue([]) }))
vi.mock('@/lib/sharing/directory', () => ({ resolvePeople: vi.fn() }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/events/bus', () => ({ publishToUsers: vi.fn() }))
vi.mock('@/lib/inbox/service', () => ({
  emitInboxItems: vi.fn(),
  resolveInboxItemsAnchoredOn: vi.fn(),
}))
vi.mock('./reviewers', () => ({
  listReviewCandidates: vi.fn(),
  resolveReviewers: vi.fn(),
}))
vi.mock('@/lib/tasks/delegation', () => ({ delegateTask: vi.fn() }))
vi.mock('./version-content', () => ({
  readVersionTextForTask: vi.fn().mockResolvedValue('# Aktenvermerk'),
  renderVersionBytes: vi.fn(),
  versionBytesReadableBy: vi.fn(),
  writeVersionContent: vi.fn(),
}))
vi.mock('./revision-notify', () => ({ announceNewRevision: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/conversations/restricted-egress', async () => {
  const { ConversationConfinedError } = await import('@/lib/api/errors')
  return {
    AGENT_REFUSAL_LOCALE: 'de',
    requireMayFileFrom: vi.fn(),
    folderRestrictsReading: vi.fn(),
    confinementRefusal: (action: 'revision', locale: string) =>
      new ConversationConfinedError(action, `refused (${locale})`),
  }
})

import { getAccessibleDocument } from './access'
import { declareDocuments } from '../files/declaration'
import { agentProvenance } from './version-ingest'
import { announceNewRevision } from './revision-notify'
import { resolvePeople } from '@/lib/sharing/directory'
import { requireProjectAccess } from '@/lib/authz/projects'
import { recordAuditEvent } from '@/lib/audit/service'
import { captureServer } from '@/lib/analytics/posthog-server'
import { publishToUsers } from '@/lib/events/bus'
import { listReviewCandidates, resolveReviewers } from './reviewers'
import {
  compareAndSwapVersionState,
  findDocumentVersion,
  findOpenVersion,
  findPublishedVersion,
  promoteVersionToPublished,
} from './version-repository'
import { renderVersionBytes, writeVersionContent } from './version-content'
import { replaceVersionContent, transitionDocumentVersion } from './lifecycle'
import { session, document, version, approvedInOneStep } from './lifecycle.fixtures'

const agentDocument: Document = makeDocument({
  id: 'doc_1',
  projectId: 'proj_1',
  authoredBy: 'agent',
  authoredByProducer: 'agent_document',
  authoredByRef: 'conv_1-aktenvermerk',
  authoredByRefKind: 'answer_artifact',
  filename: 'piloti/doc_1/aktenvermerk-2026-09-01.md',
  publishedVersionId: 'ver_1',
  folderId: 'folder_1',
  contentType: 'text/markdown',
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(resolvePeople).mockResolvedValue(
    new Map([
      ['user_approver', { userId: 'user_approver', email: null, name: 'Maria Huber', profilePictureUrl: null }],
    ]),
  )
  vi.mocked(getAccessibleDocument).mockResolvedValue(document)
  vi.mocked(listReviewCandidates).mockResolvedValue([
    { userId: 'user_other', name: 'Anna Berger', email: null },
  ])
  vi.mocked(resolveReviewers).mockImplementation(async (_session, _document, named) => ({
    reviewers: named && named.length > 0 ? [...named] : ['user_anna'],
    selfReview: false,
  }))
  vi.mocked(findPublishedVersion).mockResolvedValue(null)
  vi.mocked(findOpenVersion).mockResolvedValue(null)
  vi.mocked(writeVersionContent).mockReset()
  vi.mocked(writeVersionContent).mockImplementation(async ({ version: read, stamp }) => ({
    ...read,
    ...stamp,
  }) as DocumentVersion)
  vi.mocked(renderVersionBytes).mockResolvedValue({
    bytes: Buffer.from('# Aktenvermerk', 'utf8'),
    contentType: 'text/markdown',
    contentHash: `sha256:${'a'.repeat(64)}`,
  })
})

describe('transitionDocumentVersion — guards', () => {
  it('refuses an op the version’s state has no row for, as a conflict', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(version({ state: 'published' }))
    await expect(
      transitionDocumentVersion(session, 'doc_1', 'ver_1', 'approve'),
    ).rejects.toMatchObject({ status: 409 })
    expect(compareAndSwapVersionState).not.toHaveBeenCalled()
  })

  it('refuses a human-only op for a machine caller, before any permission is read', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(version())
    await expect(
      transitionDocumentVersion(session, 'doc_1', 'ver_1', 'approve', { actingHuman: false }),
    ).rejects.toMatchObject({ status: 403 })
    expect(requireProjectAccess).not.toHaveBeenCalled()
  })

  it('refuses the submitter approving their own version', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(
      version({ submittedBy: session.userId, submittedByActor: 'human' }),
    )
    await expect(
      transitionDocumentVersion(session, 'doc_1', 'ver_1', 'approve'),
    ).rejects.toMatchObject({ status: 403 })
  })

  it('lets the commissioner approve a version a RUN submitted in their session', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(
      version({ submittedBy: session.userId, submittedByActor: 'agent' }),
    )
    approvedInOneStep()

    await expect(
      transitionDocumentVersion(session, 'doc_1', 'ver_1', 'approve'),
    ).resolves.toMatchObject({ state: 'published' })
  })

  it('waives the guard for a sole editor, and says so on the trail', async () => {
    vi.mocked(listReviewCandidates).mockResolvedValue([])
    vi.mocked(findDocumentVersion).mockResolvedValue(
      version({ submittedBy: session.userId, submittedByActor: 'human' }),
    )
    approvedInOneStep()

    await transitionDocumentVersion(session, 'doc_1', 'ver_1', 'approve')

    expect(recordAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({ metadata: expect.objectContaining({ selfReview: true }) }),
    )
  })

  it('refuses a refusal with no words', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(version())
    await expect(
      transitionDocumentVersion(session, 'doc_1', 'ver_1', 'reject', { comment: '   ' }),
    ).rejects.toMatchObject({ status: 422 })
  })

  it.each([[undefined], [null], ['']])(
    'treats a version with NO stored digest as having no If-Match to satisfy (%s)',
    async (ifMatch) => {
      vi.mocked(findDocumentVersion).mockResolvedValue(
        version({ state: 'draft', contentHash: null }),
      )

      await expect(
        replaceVersionContent(session, 'doc_1', 'ver_1', 'neu', ifMatch),
      ).resolves.toMatchObject({ state: 'draft' })
    },
  )

  it('reports a lost compare-and-swap as a conflict rather than a lost update', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(version())
    vi.mocked(compareAndSwapVersionState).mockResolvedValue(null)
    await expect(
      transitionDocumentVersion(session, 'doc_1', 'ver_1', 'reject', { comment: 'GK stimmt nicht' }),
    ).rejects.toMatchObject({ status: 409 })
  })

  it('swaps on the state it read, which is what makes the race decidable', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(version())
    vi.mocked(compareAndSwapVersionState).mockResolvedValue(version({ state: 'changes_requested' }))
    await transitionDocumentVersion(session, 'doc_1', 'ver_1', 'request_changes', { comment: 'GK stimmt nicht' })
    expect(compareAndSwapVersionState).toHaveBeenCalledWith(
      'ver_1',
      'org_1',
      { state: 'in_review', round: 'open', contentHash: 'sha256:abc' },
      expect.objectContaining({ state: 'draft', reviewedBy: session.userId }),
      { kind: 'decide', outcome: 'changes_requested', decidedBy: session.userId, comment: 'GK stimmt nicht' },
    )
  })

  it('approves and publishes in one step, deciding the round in the promoting transaction', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(version())
    approvedInOneStep()

    const result = await transitionDocumentVersion(session, 'doc_1', 'ver_1', 'approve')

    expect(result.state).toBe('published')
    expect(promoteVersionToPublished).toHaveBeenCalledWith(
      'ver_1',
      'doc_1',
      'org_1',
      { state: 'in_review', round: 'open', contentHash: 'sha256:abc' },
      expect.objectContaining({
        state: 'published',
        approvedBy: session.userId,
        publishedBy: session.userId,
        reviewedBy: session.userId,
      }),
      { kind: 'decide', outcome: 'approved', decidedBy: session.userId, comment: null },
      null,
    )
    expect(compareAndSwapVersionState).not.toHaveBeenCalled()
  })

  it('sends document_release_changed for a decision, with the document id and the state it reached, no names', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(version())
    vi.mocked(compareAndSwapVersionState).mockResolvedValue(version({ state: 'changes_requested' }))

    await transitionDocumentVersion(session, 'doc_1', 'ver_1', 'request_changes', { comment: 'GK stimmt nicht' })

    expect(captureServer).toHaveBeenCalledTimes(1)
    expect(captureServer).toHaveBeenCalledWith({
      event: 'document_release_changed',
      distinctId: session.userId,
      organizationId: 'org_1',
      properties: { document_id: 'doc_1', change: 'request_changes', state: 'changes_requested', by: 'person' },
    })
    expect(JSON.stringify(vi.mocked(captureServer).mock.calls)).not.toContain('GK stimmt')
  })

  it('sends nothing for a move that is not part of the release flow, or for a refused one', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(version({ state: 'draft', contentHash: null }))
    await replaceVersionContent(session, 'doc_1', 'ver_1', 'neu', null)
    vi.mocked(findDocumentVersion).mockResolvedValue(version())
    vi.mocked(promoteVersionToPublished).mockResolvedValue(null)
    await expect(transitionDocumentVersion(session, 'doc_1', 'ver_1', 'approve')).rejects.toMatchObject({ status: 409 })

    expect(captureServer).not.toHaveBeenCalled()
  })

  it('reports a lost race on approval as a conflict, with nothing promoted', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(version())
    vi.mocked(promoteVersionToPublished).mockResolvedValue(null)
    await expect(transitionDocumentVersion(session, 'doc_1', 'ver_1', 'approve')).rejects.toMatchObject({
      status: 409,
    })
  })
})

describe('transitionDocumentVersion — effects', () => {
  it('publish announces a new Fassung to the people who follow the document, as the publisher, when it replaces a version', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(version({ state: 'draft' }))
    vi.mocked(promoteVersionToPublished).mockResolvedValue({
      version: version({ state: 'published' }),
      superseded: [version({ id: 'ver_0', state: 'superseded', createdBy: 'user_first' })],
    })

    await transitionDocumentVersion(session, 'doc_1', 'ver_1', 'file')

    expect(announceNewRevision).toHaveBeenCalledTimes(1)
    expect(announceNewRevision).toHaveBeenCalledWith({
      organizationId: 'org_1',
      actorUserId: session.userId,
      newerId: 'doc_1',
      olderId: 'doc_1',
      versionId: 'ver_1',
      previousUploaderIds: ['user_first'],
      approvedBy: null,
    })
  })

  it('publish of a first version announces nothing: there is no earlier Fassung to follow', async () => {
    vi.mocked(findDocumentVersion).mockResolvedValue(version({ state: 'draft' }))
    vi.mocked(promoteVersionToPublished).mockResolvedValue({ version: version({ state: 'published' }), superseded: [] })

    await transitionDocumentVersion(session, 'doc_1', 'ver_1', 'file')

    expect(announceNewRevision).not.toHaveBeenCalled()
  })

  it('files a draft as the person: it becomes current with nobody else asked, the round untouched', async () => {
    const published = version({ state: 'published' })
    vi.mocked(findDocumentVersion).mockResolvedValue(version({ state: 'draft' }))
    vi.mocked(promoteVersionToPublished).mockResolvedValue({
      version: published,
      superseded: [version({ id: 'ver_0', state: 'superseded' })],
    })

    const result = await transitionDocumentVersion(session, 'doc_1', 'ver_1', 'file')

    expect(result.state).toBe('published')
    expect(promoteVersionToPublished).toHaveBeenCalledWith(
      'ver_1',
      'doc_1',
      'org_1',
      { state: 'draft', round: 'none', contentHash: 'sha256:abc' },
      expect.objectContaining({ state: 'published', publishedBy: session.userId, origin: 'filing' }),
      undefined,
      null,
    )
    expect(compareAndSwapVersionState).not.toHaveBeenCalled()
  })

  it('declares nothing on publish for bytes of a PERSON\'s document the gate already judged', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(
      makeDocument({ id: 'doc_1', projectId: 'proj_1', contentHash: 'sha256:abc', screeningOutcome: 'clean' }),
    )
    const published = version({ state: 'published' })
    vi.mocked(findDocumentVersion).mockResolvedValue(version({ state: 'draft' }))
    vi.mocked(promoteVersionToPublished).mockResolvedValue({ version: published, superseded: [] })

    await transitionDocumentVersion(session, 'doc_1', 'ver_1', 'file')

    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('screens and indexes the new bytes of a PERSON\'s document published from a draft', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(
      makeDocument({ id: 'doc_1', projectId: 'proj_1', contentHash: 'sha256:before', screeningOutcome: 'clean' }),
    )
    const published = version({ state: 'published', contentHash: 'sha256:edited' })
    vi.mocked(findDocumentVersion).mockResolvedValue(version({ state: 'draft', contentHash: 'sha256:edited' }))
    vi.mocked(promoteVersionToPublished).mockResolvedValue({ version: published, superseded: [] })

    await transitionDocumentVersion(session, 'doc_1', 'ver_1', 'file')

    expect(declareDocuments).toHaveBeenCalledTimes(1)
    expect(declareDocuments).toHaveBeenCalledWith('org_1', ['doc_1'], {})
  })
})

describe('ingestPublished — what publishing an agent document does to the index', () => {
  const approved = () =>
    version({ state: 'in_review', baseVersionId: 'ver_0', approvedBy: 'user_approver', approvedAt: new Date('2026-09-01T10:00:00Z') })
  const publishedVersion = () =>
    version({ state: 'published', approvedBy: 'user_approver', approvedAt: new Date('2026-09-01T10:00:00Z') })

  beforeEach(() => {
    vi.mocked(getAccessibleDocument).mockResolvedValue({ ...agentDocument, publishedVersionId: 'ver_0' })
    vi.mocked(findDocumentVersion).mockResolvedValue(approved())
  })

  it('declares the document again so the file service reads the published version afresh', async () => {
    vi.mocked(promoteVersionToPublished).mockResolvedValue({
      version: publishedVersion(),
      superseded: [version({ id: 'ver_0', state: 'superseded' })],
    })

    await transitionDocumentVersion(session, 'doc_1', 'ver_1', 'approve')

    expect(declareDocuments).toHaveBeenCalledWith('org_1', ['doc_1'], { readAgain: true })
  })

  it('refuses to index a row of a producer that is never indexed, and still publishes it', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(
      makeDocument({ ...agentDocument, publishedVersionId: 'ver_0', authoredByProducer: 'deep_research', authoredByRefKind: 'agent_run' }),
    )
    vi.mocked(promoteVersionToPublished).mockResolvedValue({
      version: publishedVersion(),
      superseded: [version({ id: 'ver_0', state: 'superseded' })],
    })

    const result = await transitionDocumentVersion(session, 'doc_1', 'ver_1', 'approve')

    expect(declareDocuments).not.toHaveBeenCalled()
    expect(result.state).toBe('published')
  })

  it('names the approver and the producer as the agent authorship the file service reads', async () => {
    await expect(agentProvenance('org_1', agentDocument, publishedVersion())).resolves.toEqual({
      approved_by: 'Maria Huber',
      approved_at: '2026-09-01T10:00:00.000Z',
      producer: 'agent_document',
    })
  })

  it('degrades to no approver name rather than printing a WorkOS id', async () => {
    vi.mocked(resolvePeople).mockResolvedValue(new Map())

    await expect(agentProvenance('org_1', agentDocument, publishedVersion())).resolves.toMatchObject({
      approved_by: null,
      approved_at: '2026-09-01T10:00:00.000Z',
    })
  })

  it.each([
    ['an agent’s document', { ...agentDocument, publishedVersionId: 'ver_0' }],
    ['a PERSON’s document', makeDocument({ id: 'doc_1', projectId: 'proj_1', contentHash: 'sha256:before', screeningOutcome: 'clean' })],
  ])('finishes publishing %s while the file service is away: audited, hinted and announced', async (_label, published) => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(published)
    vi.mocked(declareDocuments).mockRejectedValueOnce(new Error('file service unreachable'))
    vi.mocked(promoteVersionToPublished).mockResolvedValue({
      version: publishedVersion(),
      superseded: [version({ id: 'ver_0', state: 'superseded' })],
    })

    const result = await transitionDocumentVersion(session, 'doc_1', 'ver_1', 'approve')

    expect(result.state).toBe('published')
    expect(declareDocuments).toHaveBeenCalledTimes(1)
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: 'document.version.approved' }))
    expect(publishToUsers).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining({ kind: 'document.version.changed' }))
    expect(announceNewRevision).toHaveBeenCalledTimes(1)
  })
})
