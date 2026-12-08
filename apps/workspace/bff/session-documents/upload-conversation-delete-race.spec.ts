/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const files = vi.hoisted(() => ({ upload: vi.fn(), forgetFile: vi.fn() }))
vi.mock('@/lib/files/client', async (original) => ({ ...(await original<typeof import('@/lib/files/client')>()), files }))
vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))
const purgeSessionDocuments = vi.fn()
vi.mock('./cleanup', () => ({
  purgeSessionDocuments: (...args: unknown[]) => purgeSessionDocuments(...args),
  deleteSessionCollection: vi.fn(async () => ({ ok: true })),
}))
vi.mock('@/lib/documents/version-effects', () => ({ runEffects: vi.fn() }))
vi.mock('@/lib/documents/version-creation', () => ({ recordUploadedVersionOrForget: vi.fn().mockResolvedValue({ id: 'version_1' }) }))
vi.mock('@/lib/documents/shelf-live', () => ({ publishShelfChanged: vi.fn() }))

vi.mock('@/lib/compliance/repository', () => ({
  isCoveredByActiveHold: vi.fn().mockResolvedValue(false),
}))

const CONVERSATION_ID = 's_11111111-2222-3333-4444-555555555555'
const ORG_ID = 'org_1'
const USER_ID = 'user_me'
const PROJECT_ID = '3f2504e0-4f89-11d3-9a0c-0305e82c3301'

interface ConversationRow {
  id: string
  organizationId: string
  createdBy: string
  projectId: string | null
  visibility: 'private' | 'project' | 'organization'
  deletedAt: Date | null
  title: string | null
  tags: string[]
  engagement: null
}

let conversation: ConversationRow | null = null

vi.mock('@/lib/authz/projects', () => ({
  requireProjectAccess: vi.fn().mockResolvedValue({ role: 'project-editor' }),
}))

vi.mock('@/lib/conversations/restricted-use', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/conversations/restricted-use')>()),
  peopleWhoMayRead: vi.fn(async (_org: string, _id: string, userIds: readonly string[]) => new Set(userIds)),
  lockedConversationIds: vi.fn(async () => new Set<string>()),
}))

vi.mock('@/lib/conversations/repository', () => ({
  deleteConversationInOrg: vi.fn(async () => {
    conversation = null
  }),
  findConversationInOrg: vi.fn(async () => conversation),
  findConversationRead: vi.fn().mockResolvedValue(null),
  findConversationTenancy: vi.fn(async () =>
    conversation
      ? {
          organizationId: conversation.organizationId,
          projectId: conversation.projectId,
          visibility: conversation.visibility,
          createdBy: conversation.createdBy,
          deletedAt: conversation.deletedAt,
        }
      : null,
  ),
  findMessageInConversation: vi.fn(),
  insertConversation: vi.fn(async () => null),
  insertMessages: vi.fn(),
  listMessagesForConversation: vi.fn(),
  listVisibleConversations: vi.fn(),
  markConversationDeleting: vi.fn(async () => {
    if (!conversation) return null
    conversation = { ...conversation, deletedAt: new Date() }
    return conversation
  }),
  mergeMessageMetadata: vi.fn(),
  recordConversationErased: vi.fn(async () => 1),
  updateConversationMetaInOrg: vi.fn(),
  updateConversationTitleInOrg: vi.fn(),
  upsertConversationRead: vi.fn(),
}))

vi.mock('@/lib/sharing/repository', () => ({
  findGrantForSubject: vi.fn().mockResolvedValue(null),
  countGrantsForResource: vi.fn().mockResolvedValue(0),
}))
vi.mock('@/lib/sharing/service', () => ({ resolveParticipants: vi.fn().mockResolvedValue([]) }))
vi.mock('@/lib/events/bus', () => ({ publishToUsers: vi.fn() }))
vi.mock('@/lib/inbox/service', () => ({
  emitInboxItems: vi.fn().mockResolvedValue(0),
  markResourceItemsReadFor: vi.fn(),
}))
vi.mock('@/lib/inbox/registry', () => ({ inboxGroupKey: vi.fn(() => 'k') }))
vi.mock('@/lib/mentions/service', () => ({
  applyMessageMentions: vi.fn(),
  resolveRequestsOnReply: vi.fn(),
  threadIsAwaitingHuman: vi.fn().mockResolvedValue(false),
}))
vi.mock('@/lib/collaboration/cleanup', () => ({ purgeConversationCollaboration: vi.fn() }))
vi.mock('@/lib/conversations/engagement', () => ({
  resolveEngagement: vi.fn(),
  resolveEngagementFor: vi.fn(),
  setEngagement: vi.fn(),
}))
vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend:8000' }))

vi.mock('@/lib/bim/service', () => ({ deleteBimDerivedObjects: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/organizations/service', () => ({
  getOrgSettings: vi.fn(async () => ({ displayName: null, defaultLocale: 'de', settings: {} })),
  writeDedicatedOrgSetting: vi.fn(),
}))
vi.mock('@/lib/documents/upload-type', () => ({ assertUploadTypeAllowed: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/storage/upload-limit', () => ({ assertFileSizeAllowed: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/lib/documents/reconcile-status', () => ({ reconcileDocumentStatuses: vi.fn() }))

const quotaGate = { release: () => {} }
const assertWithinStorageQuota = vi.fn(
  (..._args: unknown[]) =>
    new Promise<void>((resolve) => {
      quotaGate.release = resolve
    }),
)
vi.mock('@/lib/storage/service', () => ({
  assertWithinStorageQuota: (...args: unknown[]) => assertWithinStorageQuota(...args),
  getStorageQuotaBytes: vi.fn().mockResolvedValue(null),
  STORAGE_QUOTA_EXCEEDED_MESSAGE: 'no storage space left',
}))

const insertDocument = vi.fn()
vi.mock('@/lib/documents/repository', () => ({
  findDocumentInOrg: vi.fn().mockResolvedValue(null),
  findLiveDocumentByFilename: vi.fn().mockResolvedValue(null),
  insertDocument: (...args: unknown[]) => insertDocument(...args),
  replaceDocumentFile: vi.fn(),
}))

vi.mock('./repository', () => ({
  deleteSessionDocument: vi.fn(),
  findSessionDocument: vi.fn(),
  listSessionDocuments: vi.fn(),
  SESSION_DOCUMENT_LIST_LIMIT: 100,
}))

import { ConflictError, NotFoundError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { deleteConversation } from '@/lib/conversations/service'
import { deleteConversationInOrg, markConversationDeleting } from '@/lib/conversations/repository'
import { uploadSessionDocument } from './service'

const session = {
  userId: USER_ID,
  organizationId: ORG_ID,
  email: 'me@example.test',
  role: 'member',
  roles: ['member'],
  permissions: [],
} as unknown as AuthorizedSession

function file(): File {
  return new File([new Uint8Array([1, 2, 3])], 'brandschutz.pdf', { type: 'application/pdf' })
}

async function until(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !predicate(); i += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
  if (!predicate()) throw new Error('condition never became true')
}

beforeEach(() => {
  vi.clearAllMocks()
  conversation = {
    id: CONVERSATION_ID,
    organizationId: ORG_ID,
    createdBy: USER_ID,
    projectId: PROJECT_ID,
    visibility: 'private',
    deletedAt: null,
    title: null,
    tags: [],
    engagement: null,
  }
  quotaGate.release = () => {}
  files.upload.mockImplementation(async (_org: string, id: string) => ({
    id,
    home: `chat.${CONVERSATION_ID}`,
    media: 'application/pdf',
    size: 3,
    sha256: 'ab'.repeat(32),
    created: '2026-12-08T00:00:00Z',
  }))
  files.forgetFile.mockResolvedValue(undefined)
  insertDocument.mockResolvedValue(undefined)
  purgeSessionDocuments.mockResolvedValue({ ok: true, purged: 0, retained: 0, failures: [] })
})

describe('an upload that races a conversation delete', () => {
  it('is refused after the discard finished, before any byte is written', async () => {
    const upload = uploadSessionDocument(session, { conversationId: CONVERSATION_ID, file: file() }, new Request('http://x'))
    const settled = upload.catch((error: unknown) => error)
    await until(() => assertWithinStorageQuota.mock.calls.length > 0)
    expect(files.upload).not.toHaveBeenCalled()

    await deleteConversation(session, CONVERSATION_ID)
    expect(markConversationDeleting).toHaveBeenCalled()
    expect(deleteConversationInOrg).toHaveBeenCalled()

    quotaGate.release()
    const outcome = await settled

    expect(outcome).toBeInstanceOf(NotFoundError)
    expect(files.upload).not.toHaveBeenCalled()
    expect(insertDocument).not.toHaveBeenCalled()
  })

  it('is refused while the purge is still walking the attachments', async () => {
    let releasePurge = (): void => {}
    purgeSessionDocuments.mockImplementation(
      () =>
        new Promise((resolve) => {
          releasePurge = () => resolve({ ok: true, purged: 0, retained: 0, failures: [] })
        }),
    )

    const upload = uploadSessionDocument(session, { conversationId: CONVERSATION_ID, file: file() }, new Request('http://x'))
    const uploadSettled = upload.catch((error: unknown) => error)
    await until(() => assertWithinStorageQuota.mock.calls.length > 0)

    const discard = deleteConversation(session, CONVERSATION_ID)
    await until(() => purgeSessionDocuments.mock.calls.length > 0)
    expect(conversation?.deletedAt).toBeInstanceOf(Date)
    expect(deleteConversationInOrg).not.toHaveBeenCalled()

    quotaGate.release()
    expect(await uploadSettled).toBeInstanceOf(ConflictError)
    expect(files.upload).not.toHaveBeenCalled()
    expect(insertDocument).not.toHaveBeenCalled()

    releasePurge()
    await discard
  })

  it('still accepts an upload into a conversation nobody is deleting', async () => {
    const upload = uploadSessionDocument(session, { conversationId: CONVERSATION_ID, file: file() }, new Request('http://x'))
    await until(() => assertWithinStorageQuota.mock.calls.length > 0)
    quotaGate.release()

    const result = await upload

    expect(result.filename).toBe('brandschutz.pdf')
    expect(files.upload).toHaveBeenCalledTimes(1)
    expect(insertDocument).toHaveBeenCalledWith(expect.objectContaining({ fileId: files.upload.mock.calls[0][1], conversationId: CONVERSATION_ID }))
  })
})
