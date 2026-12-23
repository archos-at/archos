/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/project-membership', () => ({
  PERMISSION_CHECKS_AT_ONCE: 2,
  userHoldsProjectPermission: vi.fn(),
  resolveSubjectMembership: vi.fn(),
}))
vi.mock('@/lib/authz/folder-access', () => ({ filterUsersWhoMayReadFolder: vi.fn(), filterUsersWhoMayWriteFolder: vi.fn() }))
vi.mock('@/lib/authz/org-role-permissions', () => ({ rolesHoldPermission: vi.fn() }))
vi.mock('@/lib/sharing/directory', () => ({ loadOrganizationDirectory: vi.fn() }))
vi.mock('@/lib/office-shelf/office-pages', () => ({ areOfficePages: vi.fn(async () => false) }))
vi.mock('./quarantine-reviewers', () => ({ isQuarantineReviewer: vi.fn() }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { filterUsersWhoMayReadFolder, filterUsersWhoMayWriteFolder } from '@/lib/authz/folder-access'
import { rolesHoldPermission } from '@/lib/authz/org-role-permissions'
import { resolveSubjectMembership, userHoldsProjectPermission } from '@/lib/authz/project-membership'
import type { Document } from '@/lib/db/schema/documents'
import { areOfficePages } from '@/lib/office-shelf/office-pages'
import { loadOrganizationDirectory } from '@/lib/sharing/directory'
import type { DirectoryPerson } from '@/lib/sharing/types'
import { mayOpenDocument, mayWriteDocument, type OpenableDocument } from './may-open'
import type { ShelvedDocument } from './shelved-document'
import { isQuarantineReviewer } from './quarantine-reviewers'

const session = { userId: 'user_me', organizationId: 'org_1' } as Partial<AuthorizedSession> as AuthorizedSession

const doc = (overrides: Partial<Document>): OpenableDocument & ShelvedDocument => ({
  id: 'doc_1',
  organizationId: 'org_1',
  filename: 'Plan.pdf',
  contentType: 'application/pdf',
  scope: 'project',
  projectId: 'proj_1',
  folderId: null,
  createdBy: 'user_uploader',
  status: 'completed',
  authoredBy: 'user',
  screeningOutcome: 'clean',
  contentHash: 'h1',
  screenedHash: 'h1',
  ...overrides,
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(userHoldsProjectPermission).mockImplementation(async (_tenant, _project, userId) => userId !== 'user_outside')
  vi.mocked(filterUsersWhoMayReadFolder).mockImplementation(
    async (_org, _project, folderId, userIds) =>
      new Set(folderId === 'fld_hr' ? userIds.filter((userId) => userId === 'user_hr') : userIds)
  )
  const member: DirectoryPerson = { userId: 'user_a', email: null, name: 'user_a', profilePictureUrl: null }
  vi.mocked(loadOrganizationDirectory).mockResolvedValue(new Map([['user_a', member]]))
})

describe('mayOpenDocument', () => {
  it('keeps the project’s members, minus whoever may not read the folder the document is filed in', async () => {
    const allowed = await mayOpenDocument(session, doc({ folderId: 'fld_hr' }), ['user_hr', 'user_a', 'user_outside'])

    expect(allowed).toEqual(new Set(['user_hr']))
    expect(filterUsersWhoMayReadFolder).toHaveBeenCalledWith('org_1', 'proj_1', 'fld_hr', ['user_hr', 'user_a'])
  })

  it('keeps every project member for a document at the project root', async () => {
    expect(await mayOpenDocument(session, doc({}), ['user_a', 'user_outside'])).toEqual(new Set(['user_a']))
  })

  it('opens a document on the Bürobibliothek for the organization’s members', async () => {
    const allowed = await mayOpenDocument(session, doc({ scope: 'office_shelf', projectId: null }), ['user_a', 'user_gone'])

    expect(allowed).toEqual(new Set(['user_a']))
    expect(loadOrganizationDirectory).toHaveBeenCalledTimes(1)
    expect(loadOrganizationDirectory).toHaveBeenCalledWith('org_1')
    expect(userHoldsProjectPermission).not.toHaveBeenCalled()
  })

  it('opens a chat attachment for nobody, and asks nothing for nobody', async () => {
    expect(await mayOpenDocument(session, doc({ scope: 'session', projectId: null }), ['user_a'])).toEqual(new Set())
    expect(await mayOpenDocument(session, doc({}), [])).toEqual(new Set())
    expect(userHoldsProjectPermission).not.toHaveBeenCalled()
  })

  it('asks the permission project:view in the organization, never a role, so a sweep with no session can ask too', async () => {
    await mayOpenDocument({ organizationId: 'org_1' }, doc({}), ['user_a', 'user_a'])

    expect(userHoldsProjectPermission).toHaveBeenCalledTimes(1)
    expect(userHoldsProjectPermission).toHaveBeenCalledWith({ organizationId: 'org_1' }, 'proj_1', 'user_a', 'project:view')
  })

  it('asks WorkOS about a handful of people at a time, so a whole directory is never one burst', async () => {
    let running = 0
    let most = 0
    vi.mocked(userHoldsProjectPermission).mockImplementation(async () => {
      running += 1
      most = Math.max(most, running)
      await Promise.resolve()
      running -= 1
      return true
    })

    const everyone = Array.from({ length: 9 }, (_, index) => `user_${index}`)
    expect(await mayOpenDocument(session, doc({}), everyone)).toEqual(new Set(everyone))
    expect(most).toBe(2)
  })
})

describe('mayWriteDocument', () => {
  beforeEach(() => {
    vi.mocked(userHoldsProjectPermission).mockImplementation(async (_tenant, _project, userId, permission) => {
      if (permission === 'project:view') return userId !== 'user_outside'
      if (permission === 'project:documents:write') return userId === 'user_editor'
      if (permission === 'project:edit') return userId === 'user_legacy'
      return false
    })
    vi.mocked(filterUsersWhoMayWriteFolder).mockImplementation(
      async (_org, _project, folderId, userIds) =>
        new Set(folderId === 'fld_ro' ? userIds.filter((userId) => userId === 'user_legacy') : userIds)
    )
  })

  it('keeps whoever may write the project’s documents, by the narrow permission or the older umbrella, and leaves out a reader', async () => {
    const allowed = await mayWriteDocument(session, doc({}), ['user_editor', 'user_legacy', 'user_reader', 'user_outside'])

    expect(allowed).toEqual(new Set(['user_editor', 'user_legacy']))
    expect(filterUsersWhoMayWriteFolder).toHaveBeenCalledWith('org_1', 'proj_1', null, ['user_editor', 'user_legacy'])
  })

  it('leaves out a writer of the project who may only read the folder the document is filed in', async () => {
    const allowed = await mayWriteDocument(session, doc({ folderId: 'fld_ro' }), ['user_editor', 'user_legacy'])

    expect(allowed).toEqual(new Set(['user_legacy']))
  })

  it('on the Bürobibliothek keeps whoever holds org:office_shelf:manage, asked of their membership’s role, never its name', async () => {
    vi.mocked(resolveSubjectMembership).mockImplementation(async (_org, userId) =>
      userId === 'user_gone'
        ? null
        : { organizationMembershipId: `om_${userId}`, role: null, roles: [userId === 'user_curator' ? 'org-kuratorin' : 'member'] }
    )
    vi.mocked(rolesHoldPermission).mockImplementation(
      async (_org, roles, permission) => roles.includes('org-kuratorin') && permission === 'org:office_shelf:manage'
    )

    const allowed = await mayWriteDocument(session, doc({ scope: 'office_shelf', projectId: null }), [
      'user_curator',
      'user_a',
      'user_gone',
    ])

    expect(allowed).toEqual(new Set(['user_curator']))
    expect(rolesHoldPermission).toHaveBeenCalledWith('org_1', ['org-kuratorin'], 'org:office_shelf:manage')
    expect(userHoldsProjectPermission).not.toHaveBeenCalled()
  })

  it('on the Bürobibliothek keeps everyone in the office for a page, and nobody outside it', async () => {
    vi.mocked(areOfficePages).mockResolvedValueOnce(true)
    const page = doc({ scope: 'office_shelf', projectId: null, filename: 'Handbuch.md', contentType: 'text/markdown' })

    expect(await mayWriteDocument(session, page, ['user_a', 'user_outside'])).toEqual(new Set(['user_a']))
    expect(areOfficePages).toHaveBeenCalledWith([page])
    expect(rolesHoldPermission).not.toHaveBeenCalled()
  })

  it('lets nobody write a chat attachment here, and asks nothing for nobody', async () => {
    expect(await mayWriteDocument(session, doc({ scope: 'session', projectId: null }), ['user_editor'])).toEqual(new Set())
    expect(await mayWriteDocument(session, doc({}), [])).toEqual(new Set())
    expect(userHoldsProjectPermission).not.toHaveBeenCalled()
  })

  it('lets only the uploader and the reviewers write a held upload, and still asks them the shelf’s write', async () => {
    vi.mocked(isQuarantineReviewer).mockImplementation(async (_org, _doc, userId) => userId === 'user_reviewer')
    vi.mocked(userHoldsProjectPermission).mockImplementation(
      async (_tenant, _project, userId, permission) => permission === 'project:documents:write' && userId !== 'user_reviewer'
    )

    const allowed = await mayWriteDocument(session, doc({ status: 'quarantined', screeningOutcome: 'quarantined' }), [
      'user_uploader',
      'user_reviewer',
      'user_editor',
    ])

    expect(allowed).toEqual(new Set(['user_uploader']))
    expect(isQuarantineReviewer).toHaveBeenCalledWith('org_1', expect.objectContaining({ projectId: 'proj_1' }), 'user_editor')
  })

  it('asks nobody about the hold for a passed upload', async () => {
    await mayWriteDocument(session, doc({}), ['user_editor'])

    expect(isQuarantineReviewer).not.toHaveBeenCalled()
  })
})

describe('mayOpenDocument on a held upload', () => {
  beforeEach(() => {
    vi.mocked(isQuarantineReviewer).mockImplementation(async (_org, _doc, userId) => userId === 'user_reviewer')
  })

  it.each([
    ['quarantined', { status: 'quarantined', screeningOutcome: 'flagged' }],
    ['still being read', { status: 'processing', screeningOutcome: null, screenedHash: null }],
    ['bytes swapped after the verdict', { screenedHash: 'h0' }],
  ] as const)('opens a %s upload for its uploader and its reviewers alone', async (_label, held) => {
    const allowed = await mayOpenDocument(session, doc(held as Partial<Document>), [
      'user_uploader',
      'user_reviewer',
      'user_a',
    ])

    expect(allowed).toEqual(new Set(['user_uploader', 'user_reviewer']))
    expect(isQuarantineReviewer).toHaveBeenCalledWith('org_1', expect.objectContaining({ projectId: 'proj_1' }), 'user_a')
  })

  it('still asks the shelf and the folder of the uploader and the reviewers', async () => {
    const allowed = await mayOpenDocument(session, doc({ status: 'quarantined', folderId: 'fld_hr' }), [
      'user_uploader',
      'user_reviewer',
    ])

    expect(allowed).toEqual(new Set())
  })

  it('holds a Bürobibliothek upload the same way', async () => {
    vi.mocked(loadOrganizationDirectory).mockResolvedValue(
      new Map(
        ['user_uploader', 'user_reviewer', 'user_a'].map((userId) => [
          userId,
          { userId, email: null, name: userId, profilePictureUrl: null },
        ])
      )
    )
    const allowed = await mayOpenDocument(session, doc({ scope: 'office_shelf', projectId: null, status: 'quarantined' }), [
      'user_uploader',
      'user_a',
    ])

    expect(allowed).toEqual(new Set(['user_uploader']))
  })

  it('asks nobody about the hold once the upload has passed, nor for the agent’s bytes stamped as written', async () => {
    await mayOpenDocument(session, doc({}), ['user_a'])
    await mayOpenDocument(session, doc({ authoredBy: 'agent', screeningOutcome: null, screenedHash: 'h1' }), ['user_a'])

    expect(isQuarantineReviewer).not.toHaveBeenCalled()
  })

  it('holds the agent’s document whose bytes are not screened as written, as it holds an upload', async () => {
    const allowed = await mayOpenDocument(session, doc({ authoredBy: 'agent', screeningOutcome: null, screenedHash: 'h0' }), [
      'user_uploader',
      'user_reviewer',
      'user_a',
    ])

    expect(allowed).toEqual(new Set(['user_uploader', 'user_reviewer']))
    expect(isQuarantineReviewer).toHaveBeenCalledWith('org_1', expect.objectContaining({ authoredBy: 'agent' }), 'user_a')
  })
})
