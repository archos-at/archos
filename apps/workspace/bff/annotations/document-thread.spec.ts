/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/conversations/repository', () => ({ insertConversation: vi.fn(), findConversationInOrg: vi.fn() }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))

import { ForbiddenError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { requireProjectAccess } from '@/lib/authz/projects'
import { findConversationInOrg, insertConversation } from '@/lib/conversations/repository'
import type { Conversation } from '@/lib/db/schema/conversations'
import { ensureDocumentThread } from './document-thread'
import { documentThreadConversationId } from './wake-ids'
import { personalShelfCollectionName } from '@/lib/personal-shelf/collection'

const SESSION = { userId: 'user_anna', organizationId: 'org_1' } as AuthorizedSession
const DOC = { id: 'doc_1', projectId: 'proj_1', filename: 'grundriss.pdf', displayName: 'Grundriss EG', collectionName: 'proj_coll' }
const ID = documentThreadConversationId('doc_1', 'user_anna')

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(requireProjectAccess).mockResolvedValue(undefined as never)
  vi.mocked(insertConversation).mockResolvedValue({ id: ID } as Conversation)
})

describe('documentThreadConversationId', () => {
  it('is one id per person per document, in the app’s conversation id shape', () => {
    expect(ID).toMatch(/^s_[0-9a-f]{8}_[0-9a-f]{4}_5[0-9a-f]{3}_[0-9a-f]{4}_[0-9a-f]{12}$/)
    expect(documentThreadConversationId('doc_1', 'user_anna')).toBe(ID)
    expect(documentThreadConversationId('doc_1', 'user_jakob')).not.toBe(ID)
    expect(documentThreadConversationId('doc_2', 'user_anna')).not.toBe(ID)
  })
})

describe('ensureDocumentThread', () => {
  it('creates the person’s private thread with the document as its subject, in its project', async () => {
    await expect(ensureDocumentThread(SESSION, DOC)).resolves.toBe(ID)

    expect(requireProjectAccess).toHaveBeenCalledWith(SESSION, 'proj_1', expect.anything())
    expect(insertConversation).toHaveBeenCalledWith({
      id: ID,
      organizationId: 'org_1',
      createdBy: 'user_anna',
      title: 'Grundriss EG',
      projectId: 'proj_1',
      subjectResourceType: 'document',
      subjectResourceId: 'doc_1',
      startedInPersonal: false,
      startedByAgent: false,
    })
  })

  it('records that a wake started the thread, not the person (KAN-91)', async () => {
    await ensureDocumentThread(SESSION, DOC, { startedByAgent: true })

    expect(insertConversation).toHaveBeenCalledWith(expect.objectContaining({ createdBy: 'user_anna', startedByAgent: true }))
  })

  it('starts a thread on a document of the person’s own shelf in Persönlich, so it is listed there', async () => {
    const own = { ...DOC, projectId: null, collectionName: personalShelfCollectionName('org_1', 'user_anna') }

    await ensureDocumentThread(SESSION, own)

    expect(insertConversation).toHaveBeenCalledWith(expect.objectContaining({ projectId: null, startedInPersonal: true }))
  })

  it('does not start a thread on a shared shelf’s document without a project in Persönlich', async () => {
    await ensureDocumentThread(SESSION, { ...DOC, projectId: null, collectionName: 'office_shelf_org_1' })

    expect(insertConversation).toHaveBeenCalledWith(expect.objectContaining({ startedInPersonal: false }))
  })

  it('answers the existing thread when it is already there', async () => {
    vi.mocked(insertConversation).mockResolvedValue(null)
    vi.mocked(findConversationInOrg).mockResolvedValue({ id: ID, createdBy: 'user_anna', deletedAt: null } as Conversation)

    await expect(ensureDocumentThread(SESSION, DOC, { title: 'Grundriss · Prüfansicht' })).resolves.toBe(ID)
  })

  it('never hands out a row that is not the person’s, and waits out one being deleted', async () => {
    vi.mocked(insertConversation).mockResolvedValue(null)
    vi.mocked(findConversationInOrg).mockResolvedValue({ id: ID, createdBy: 'user_jakob', deletedAt: null } as Conversation)
    await expect(ensureDocumentThread(SESSION, DOC)).rejects.toMatchObject({ status: 404 })

    vi.mocked(findConversationInOrg).mockResolvedValue({ id: ID, createdBy: 'user_anna', deletedAt: new Date() } as Conversation)
    await expect(ensureDocumentThread(SESSION, DOC)).rejects.toMatchObject({ status: 409 })
  })

  it('creates nothing for a person who may not chat in the project', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValue(new ForbiddenError())

    await expect(ensureDocumentThread(SESSION, DOC)).rejects.toMatchObject({ status: 403 })
    expect(insertConversation).not.toHaveBeenCalled()
  })
})
