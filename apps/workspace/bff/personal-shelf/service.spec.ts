/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/documents/shelf-upload', () => ({ uploadToShelf: vi.fn() }))
vi.mock('@/lib/documents/forget', () => ({ forgetDocumentOrKeepRow: vi.fn(), forgetLearnedFacts: vi.fn() }))
vi.mock('@/lib/documents/shelf-live', () => ({ publishShelfChanged: vi.fn() }))
vi.mock('@/lib/documents/personal-shelf-door', () => ({ requirePersonalShelfDoor: vi.fn() }))
vi.mock('@/lib/compliance/holds', () => ({ assertNoActiveHold: vi.fn() }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('./repository', () => ({ findPersonalShelfDocument: vi.fn(), deletePersonalShelfDocumentRow: vi.fn() }))

import { ConflictError, NotFoundError, UpstreamError } from '@/lib/api/errors'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { assertNoActiveHold } from '@/lib/compliance/holds'
import { forgetDocumentOrKeepRow, forgetLearnedFacts } from '@/lib/documents/forget'
import { publishShelfChanged } from '@/lib/documents/shelf-live'
import { uploadToShelf } from '@/lib/documents/shelf-upload'
import { makeDocument } from '@/test-utils/db-fixtures'
import { deletePersonalShelfDocumentRow, findPersonalShelfDocument } from './repository'
import { deletePersonalShelfDocument, uploadToPersonalShelf } from './service'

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

const REQUEST = new Request('http://localhost/api/documents/doc_1')
const own = makeDocument({ id: 'doc_1', scope: 'personal', projectId: null, ownerUserId: 'user_1' })

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(findPersonalShelfDocument).mockResolvedValue(own)
  vi.mocked(forgetDocumentOrKeepRow).mockResolvedValue(undefined)
  vi.mocked(forgetLearnedFacts).mockResolvedValue(true)
})

describe('uploadToPersonalShelf', () => {
  it('stores through the one upload, onto the shelf of the person who uploads', async () => {
    const file = new File([new Uint8Array(3)], 'notiz.pdf', { type: 'application/pdf' })

    await uploadToPersonalShelf(session, file, REQUEST, { onConflict: 'refuse' })

    expect(uploadToShelf).toHaveBeenCalledWith(
      session,
      { kind: 'personal', userId: 'user_1' },
      { onConflict: 'refuse', file, folderId: null },
      REQUEST,
    )
  })
})

describe('deletePersonalShelfDocument', () => {
  it('forgets the document in the file service, then deletes the row, then drops what was learned from it, and audits', async () => {
    const order: string[] = []
    vi.mocked(forgetDocumentOrKeepRow).mockImplementation(async () => {
      order.push('files')
    })
    vi.mocked(deletePersonalShelfDocumentRow).mockImplementation(async () => {
      order.push('row')
    })
    vi.mocked(forgetLearnedFacts).mockImplementation(async () => {
      order.push('learned')
      return true
    })

    await deletePersonalShelfDocument(session, 'doc_1', REQUEST)

    expect(forgetDocumentOrKeepRow).toHaveBeenCalledWith('doc_1', 'org_1')
    expect(deletePersonalShelfDocumentRow).toHaveBeenCalledWith('doc_1', 'org_1', 'user_1')
    expect(forgetLearnedFacts).toHaveBeenCalledWith(own)
    expect(order).toEqual(['files', 'row', 'learned'])
    expect(publishShelfChanged).toHaveBeenCalledWith('org_1', { kind: 'personal', userId: 'user_1' })
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.objectContaining({ action: 'personal_shelf.document.deleted', targetId: 'doc_1' }))
  })

  it('keeps the row, and audits nothing, when the file service does not confirm it forgot the document', async () => {
    vi.mocked(forgetDocumentOrKeepRow).mockRejectedValue(new UpstreamError('nothing was removed'))

    await expect(deletePersonalShelfDocument(session, 'doc_1', REQUEST)).rejects.toBeInstanceOf(UpstreamError)

    expect(deletePersonalShelfDocumentRow).not.toHaveBeenCalled()
    expect(forgetLearnedFacts).not.toHaveBeenCalled()
    expect(recordAuditEvent).not.toHaveBeenCalled()
  })

  it('refuses a document under a legal hold before anything is forgotten', async () => {
    vi.mocked(assertNoActiveHold).mockRejectedValueOnce(new ConflictError('held', { reason: 'legal_hold' }))

    await expect(deletePersonalShelfDocument(session, 'doc_1', REQUEST)).rejects.toBeInstanceOf(ConflictError)

    expect(forgetDocumentOrKeepRow).not.toHaveBeenCalled()
    expect(deletePersonalShelfDocumentRow).not.toHaveBeenCalled()
  })

  it('is a 404 for a document that is not on the person’s own shelf', async () => {
    vi.mocked(findPersonalShelfDocument).mockResolvedValue(null)

    await expect(deletePersonalShelfDocument(session, 'doc_x', REQUEST)).rejects.toBeInstanceOf(NotFoundError)

    expect(forgetDocumentOrKeepRow).not.toHaveBeenCalled()
  })
})
