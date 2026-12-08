/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/folder-access', () => ({ requireFolderWrite: vi.fn() }))
vi.mock('@/lib/audit/service', () => ({ recordAuditEvent: vi.fn() }))
vi.mock('@/lib/audit/document-names', () => ({ filedInOf: vi.fn() }))
vi.mock('@/lib/assignments/repository', () => ({ deleteAssignmentsForResource: vi.fn() }))
vi.mock('@/lib/collaboration/cleanup', () => ({ purgeResourceCollaboration: vi.fn() }))
vi.mock('@/lib/compliance/holds', () => ({ assertNoActiveHold: vi.fn() }))
vi.mock('./shelf', () => ({ documentShelf: vi.fn() }))
vi.mock('./shelf-live', () => ({ publishShelfChanged: vi.fn() }))
vi.mock('./repository', () => ({
  deleteShelfDocumentRow: vi.fn(),
  findFreeDocumentName: vi.fn(),
  setDocumentDisplayNameInFolder: vi.fn(),
}))
vi.mock('./name-conflict', () => ({ RenameConflictError: class extends Error {}, nameConflictWith: vi.fn() }))
vi.mock('./name-holder', () => ({ refuseUnseenHolder: vi.fn() }))
vi.mock('./display-name', () => ({ documentDisplayName: vi.fn(), validateDocumentName: vi.fn() }))
vi.mock('./access', () => ({ findDocumentForSession: vi.fn(), getAccessibleDocument: vi.fn() }))
vi.mock('./forget', () => ({ forgetDocumentOrKeepRow: vi.fn() }))
vi.mock('./declare-changed', () => ({ declareOrLeaveToReconcile: vi.fn() }))
vi.mock('@/lib/search/refresh-rows', () => ({ refreshSearchRows: vi.fn() }))
vi.mock('./repository/person-facts', () => ({ setPersonTags: vi.fn() }))

import { BadRequestError } from '@/lib/api/errors'
import type { AuthorizedSession } from '@/lib/auth/types'
import { refreshSearchRows } from '@/lib/search/refresh-rows'
import { makeDocument } from '@/test-utils/db-fixtures'
import { getAccessibleDocument } from './access'
import { declareOrLeaveToReconcile } from './declare-changed'
import { updateDocumentTags } from './document-edits'
import { setPersonTags } from './repository/person-facts'

const session: AuthorizedSession = {
  userId: 'user-1',
  email: 'user@example.com',
  name: 'Test User',
  accessToken: 'test-access-token',
  organizationId: 'org-1',
  organizationMembershipId: 'om-1',
  role: 'member',
  permissions: [],
  featureFlags: null,
}

const document = makeDocument({ id: 'doc-1', filename: 'Plan.pdf' })

describe('updateDocumentTags', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getAccessibleDocument).mockResolvedValue(document)
  })

  it('keeps the tags a person set on the row of the document, declares it again and rewrites its search row', async () => {
    await expect(updateDocumentTags(session, 'doc-1', ['Gutachten'])).resolves.toEqual({ id: 'doc-1', tags: ['Gutachten'] })

    expect(setPersonTags).toHaveBeenCalledWith('org-1', 'doc-1', ['Gutachten'], undefined)
    expect(declareOrLeaveToReconcile).toHaveBeenCalledWith('org-1', ['doc-1'], 'tags')
    expect(refreshSearchRows).toHaveBeenCalledWith('org-1', [document])
  })

  it('keeps topics only when the edit carries them, each once whatever its case', async () => {
    await expect(updateDocumentTags(session, 'doc-1', ['Gutachten', 'Gutachten'], ['Fluchtweg', ' fluchtweg'])).resolves.toEqual({
      id: 'doc-1',
      tags: ['Gutachten'],
      topics: ['Fluchtweg'],
    })
    expect(setPersonTags).toHaveBeenCalledWith('org-1', 'doc-1', ['Gutachten'], ['Fluchtweg'])
    await expect(updateDocumentTags(session, 'doc-1', ['Gutachten'])).resolves.not.toHaveProperty('topics')
  })

  it('rejects a tag outside the vocabulary, too many topics, or an empty or overlong one, and keeps nothing', async () => {
    await expect(updateDocumentTags(session, 'doc-1', ['Unfug'])).rejects.toBeInstanceOf(BadRequestError)
    await expect(updateDocumentTags(session, 'doc-1', [], ['a', 'b', 'c', 'd', 'e', 'f', 'g'])).rejects.toBeInstanceOf(
      BadRequestError
    )
    await expect(updateDocumentTags(session, 'doc-1', [], [''])).rejects.toBeInstanceOf(BadRequestError)
    await expect(updateDocumentTags(session, 'doc-1', [], ['x'.repeat(41)])).rejects.toBeInstanceOf(BadRequestError)
    expect(setPersonTags).not.toHaveBeenCalled()
    expect(declareOrLeaveToReconcile).not.toHaveBeenCalled()
  })
})
