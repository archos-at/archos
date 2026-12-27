/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const files = vi.hoisted(() => ({ forgetFile: vi.fn() }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<typeof import('@/lib/files/client')>()), files }))

vi.mock('./access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('./repository', () => ({ findDocumentInOrg: vi.fn(), insertDocument: vi.fn() }))
vi.mock('./version-repository', () => ({
  MAX_CHANGE_NOTE_CHARS: 500,
  latestRoundOf: vi.fn().mockResolvedValue(null),
  latestRoundsFor: vi.fn().mockResolvedValue(new Map()),
  lastRefusalOf: vi.fn().mockResolvedValue(null),
  findOpenVersion: vi.fn(),
  findPublishedVersion: vi.fn(),
  insertDocumentVersion: vi.fn(),
  insertPublishedVersion: vi.fn(),
}))
vi.mock('./version-effects', () => ({ runEffects: vi.fn() }))
vi.mock('./version-transition-rules', () => ({ requireTransitionPermission: vi.fn() }))
vi.mock('./shelf-live', () => ({ publishShelfChanged: vi.fn() }))
vi.mock('./conversation-write', () => ({ requireMayWriteFromConversation: vi.fn() }))
vi.mock('@/lib/storage/service', () => ({ getStorageQuotaBytes: vi.fn(), STORAGE_QUOTA_EXCEEDED_MESSAGE: 'no storage space left' }))

import type { AuthorizedSession } from '@/lib/auth/types'
import type { DocumentVersion } from '@/lib/db/schema/document-versions'
import { makeDocument } from '@/test-utils/db-fixtures'
import { getAccessibleDocument } from './access'
import { findDocumentInOrg } from './repository'
import { ConversationConfinedError } from '@/lib/api/errors'
import { requireMayWriteFromConversation } from './conversation-write'
import { DocumentDeletedError } from './unique-conflicts'
import { createDocumentVersion, forkDraftVersion, recordUploadedVersionOrForget } from './version-creation'
import { runEffects } from './version-effects'
import { findOpenVersion, findPublishedVersion, insertDocumentVersion, insertPublishedVersion } from './version-repository'

const session = {
  userId: 'user_1',
  email: 'lena@example.test',
  name: 'Lena',
  accessToken: '',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  featureFlags: null,
} satisfies AuthorizedSession

const ITEM_FILE = '00000000-0000-4000-8000-0000000000a1'
const PUBLISHED_FILE = '00000000-0000-4000-8000-0000000000a2'
const UPLOADED_FILE = '00000000-0000-4000-8000-0000000000a3'

const document = makeDocument({ id: 'doc_1', projectId: 'proj_1', fileId: ITEM_FILE, contentType: 'text/markdown', fileSize: 12, contentHash: 'sha256:item' })

const versionOf = (values: Partial<DocumentVersion>): DocumentVersion => ({ id: 'ver_new', versionNumber: 2, ...values }) as DocumentVersion

const uploaded = { fileId: UPLOADED_FILE, contentType: 'application/pdf', fileSize: 1234, contentHash: 'sha256:new' }

beforeEach(() => {
  vi.clearAllMocks()
  files.forgetFile.mockResolvedValue(undefined)
  vi.mocked(getAccessibleDocument).mockResolvedValue(document)
  vi.mocked(findDocumentInOrg).mockResolvedValue(document)
  vi.mocked(findOpenVersion).mockResolvedValue(null)
  vi.mocked(findPublishedVersion).mockResolvedValue(null)
  vi.mocked(insertDocumentVersion).mockImplementation(async (values) => versionOf(values as Partial<DocumentVersion>))
  vi.mocked(insertPublishedVersion).mockImplementation(async (values) => ({
    version: versionOf(values as Partial<DocumentVersion>),
    superseded: [],
  }))
})

describe('createDocumentVersion', () => {
  it('names the file the upload stored, with the size and the hash the service measured, and no key', async () => {
    await createDocumentVersion(session, { document, op: 'upload', ...uploaded })

    const values = vi.mocked(insertPublishedVersion).mock.calls[0][0]
    expect(values).toMatchObject({ documentId: 'doc_1', state: 'published', origin: 'upload', ...uploaded })
    expect(values).not.toHaveProperty('storageKey')
    expect(values).not.toHaveProperty('storageBucket')
  })

  it('runs the effects of the new version after its row is written', async () => {
    await createDocumentVersion(session, { document, op: 'upload', ...uploaded })

    expect(vi.mocked(insertPublishedVersion).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(runEffects).mock.invocationCallOrder[0])
    expect(vi.mocked(runEffects).mock.calls[0][0]).toMatchObject({ document, version: { fileId: UPLOADED_FILE }, previous: null })
  })

  it('says what changed on a version nobody filed by hand, and announces only the one a person filed', async () => {
    await createDocumentVersion(session, { document, op: 'upload', ...uploaded })
    await createDocumentVersion(session, { document, op: 'upload', ...uploaded, automatic: { changeNote: 'Fire doors on level 2' } })

    expect(vi.mocked(insertPublishedVersion).mock.calls.map(([values]) => values.changeNote)).toEqual([null, 'Fire doors on level 2'])
    const [byHand, byItself] = vi.mocked(runEffects).mock.calls.map(([{ transition }]) => transition.effects)
    expect(byHand).toContain('announceNewRevision')
    expect(byItself).toEqual(byHand.filter((effect) => effect !== 'announceNewRevision'))
  })
})

describe('recordUploadedVersionOrForget', () => {
  it('records the version of the row the upload just wrote, and keeps its file', async () => {
    const version = await recordUploadedVersionOrForget(session, 'doc_1', undefined, uploaded)

    expect(version.fileId).toBe(UPLOADED_FILE)
    expect(files.forgetFile).not.toHaveBeenCalled()
  })

  it('records the chat an agent filed it from on the version, and nothing for a person’s own upload', async () => {
    await recordUploadedVersionOrForget(session, 'doc_1', undefined, { ...uploaded, originConversationId: 's_turn' })
    await recordUploadedVersionOrForget(session, 'doc_1', undefined, uploaded)

    expect(vi.mocked(insertPublishedVersion).mock.calls.map(([values]) => values.originConversationId)).toEqual(['s_turn', null])
  })

  it('refuses with a 409 and forgets the stored file when the document is already gone', async () => {
    vi.mocked(findDocumentInOrg).mockResolvedValue(null)

    const refused = await recordUploadedVersionOrForget(session, 'doc_1', undefined, uploaded).catch((error: unknown) => error)

    expect(refused).toBeInstanceOf(DocumentDeletedError)
    expect(refused).toMatchObject({ status: 409, details: { reason: 'deleted_during_upload' } })
    expect(files.forgetFile).toHaveBeenCalledWith('org_1', UPLOADED_FILE)
    expect(insertPublishedVersion).not.toHaveBeenCalled()
  })

  it('forgets the stored file when the document is deleted while its version is written', async () => {
    vi.mocked(insertPublishedVersion).mockRejectedValue(new DocumentDeletedError('doc_1'))

    await expect(recordUploadedVersionOrForget(session, 'doc_1', undefined, uploaded)).rejects.toBeInstanceOf(DocumentDeletedError)

    expect(files.forgetFile).toHaveBeenCalledWith('org_1', UPLOADED_FILE)
  })

  it('keeps the file and lets any other failure through, for a caller that may retry', async () => {
    const failure = new Error('deadlock detected')
    vi.mocked(insertPublishedVersion).mockRejectedValue(failure)

    await expect(recordUploadedVersionOrForget(session, 'doc_1', undefined, uploaded)).rejects.toBe(failure)

    expect(files.forgetFile).not.toHaveBeenCalled()
  })
})

describe('forkDraftVersion', () => {
  it('opens a draft that names the file of the published version, and stores no byte', async () => {
    vi.mocked(findPublishedVersion).mockResolvedValue(
      versionOf({ id: 'ver_live', state: 'published', fileId: PUBLISHED_FILE, contentType: 'text/markdown', fileSize: 40, contentHash: 'sha256:live' }),
    )

    const draft = await forkDraftVersion(session, 'doc_1')

    expect(insertDocumentVersion).toHaveBeenCalledWith(
      expect.objectContaining({ state: 'draft', origin: 'draft', fileId: PUBLISHED_FILE, fileSize: 40, contentHash: 'sha256:live' }),
    )
    expect(draft.fileId).toBe(PUBLISHED_FILE)
  })

  it('names the file of the document itself when no version was published yet', async () => {
    await forkDraftVersion(session, 'doc_1')

    expect(insertDocumentVersion).toHaveBeenCalledWith(expect.objectContaining({ state: 'draft', fileId: ITEM_FILE, contentHash: 'sha256:item' }))
  })

  it('holds an agent’s fork to its chat’s filing confinement before it opens anything, so a confined chat leaves no empty draft', async () => {
    const origin = { conversationId: 'conv_1', locale: 'de' as const }
    vi.mocked(requireMayWriteFromConversation).mockRejectedValue(new ConversationConfinedError('filing', 'confined'))

    await expect(forkDraftVersion(session, 'doc_1', undefined, { actingHuman: false, conversationId: 'conv_1', origin })).rejects.toBeInstanceOf(
      ConversationConfinedError,
    )

    expect(requireMayWriteFromConversation).toHaveBeenCalledWith(session, document, origin)
    expect(insertDocumentVersion).not.toHaveBeenCalled()
  })
})
