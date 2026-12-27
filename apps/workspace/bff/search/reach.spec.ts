/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/authz/folder-access', () => ({
  getProjectFolderAccess: vi.fn().mockResolvedValue({ hiddenFolderIds: new Set(['f-hidden']), clearedRestrictedCollections: ['proj_a_r1'] }),
}))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({ shelfReaderFor: vi.fn().mockResolvedValue({ kind: 'reviewer' }) }))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/projects/service', () => ({ listProjects: vi.fn() }))
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg: vi.fn() }))
vi.mock('@/lib/office-shelf/collection', () => ({ officeShelfCollectionName: () => 'office_org_1' }))
vi.mock('@/lib/db', () => ({ getDb: vi.fn() }))
vi.mock('@/lib/organizations/time-zone', () => ({ officeTimeZone: vi.fn().mockResolvedValue('Europe/Vienna') }))
vi.mock('@/lib/office-shelf/folder-service', () => ({ officeShelfHiddenFolderIds: vi.fn().mockResolvedValue(['f-standards', 'f-fire']) }))

import type { AuthorizedSession } from '@/lib/auth/types'
import type { Project } from '@/lib/db/schema/projects'
import { BadRequestError, NotFoundError } from '@/lib/api/errors'
import { listProjects } from '@/lib/projects/service'
import { narrowReach, reachCollections, reachFor, reachHiddenFolderIds, reachReader, resolveScope } from './reach'

const session = { organizationId: 'org_1', userId: 'user_1' } as AuthorizedSession
const project = { id: 'p1', name: 'Hubergasse', collectionName: 'proj_a' } as Project

beforeEach(() => vi.clearAllMocks())

describe('resolveScope', () => {
  it('reads the office, a project with its folder, and the office shelf', () => {
    expect(resolveScope({})).toEqual({ kind: 'office' })
    expect(resolveScope({ projectId: 'p1', folderId: 'f1' })).toEqual({ kind: 'project', projectId: 'p1', folderId: 'f1' })
    expect(resolveScope({ scope: 'office_shelf' })).toEqual({ kind: 'office_shelf' })
  })

  it('refuses a folder without its shelf, and a project scope without a project', () => {
    expect(() => resolveScope({ folderId: 'f1' })).toThrow(BadRequestError)
    expect(() => resolveScope({ scope: 'project' })).toThrow(BadRequestError)
  })
})

describe('reachFor the office', () => {
  it('reads each project as the caller does: cleared restricted collections, hidden folders left out, held uploads where they review', async () => {
    vi.mocked(listProjects).mockResolvedValue([project])

    const reach = await reachFor(session, { kind: 'office' })

    expect(reachCollections(reach)).toEqual(['proj_a', 'proj_a_r1', 'office_org_1'])
    expect(reachHiddenFolderIds(reach)).toEqual(['f-hidden'])
    expect(reachReader(reach)).toEqual({ kind: 'projects', userId: 'user_1', reviewedProjectIds: ['p1'], reviewsOfficeShelf: true })
  })
})

describe('the personal shelf in search (ADR-0193)', () => {
  it('is a scope of its own, without a project', () => {
    expect(resolveScope({ scope: 'personal', folderId: 'f1' })).toEqual({ kind: 'personal', folderId: 'f1' })
    expect(() => resolveScope({ scope: 'personal', projectId: 'p1' })).toThrow(BadRequestError)
  })

  it('reaches the caller’s own shelf and nothing else', async () => {
    const reach = await reachFor(session, { kind: 'personal' })

    expect(reach.personal).toEqual({ collection: expect.stringContaining(session.userId.replace(/[^A-Za-z0-9_-]/g, '_')), userId: session.userId })
    expect(reach.projects).toEqual([])
    expect(reach.officeShelf).toBeNull()
  })

  it('joins the office where both are asked for, and leaves again once a project is named', async () => {
    vi.mocked(listProjects).mockResolvedValue([project])
    expect(resolveScope({ scope: 'office_and_own' })).toEqual({ kind: 'office', withOwn: true })

    const reach = await reachFor(session, { kind: 'office', withOwn: true })

    expect(reach.personal).toMatchObject({ userId: session.userId })
    expect(reach.projects).toHaveLength(1)
    expect(narrowReach(reach, ['p1']).personal).toBeNull()
    expect((await reachFor(session, { kind: 'office' })).personal).toBeUndefined()
  })
})

describe('reachFor the office shelf, as the Ordner searches all its folders', () => {
  it('leaves out the folders the Ordner hides, the standards tree once the office keeps its own standards', async () => {
    const reach = await reachFor(session, { kind: 'office_shelf' })

    expect(reach.officeShelf).toMatchObject({ collection: 'office_org_1', hiddenFolderIds: ['f-standards', 'f-fire'] })
    expect(reachHiddenFolderIds(reach)).toEqual(['f-standards', 'f-fire'])
  })

  it('finds no folder of the standards tree to search inside', async () => {
    await expect(reachFor(session, { kind: 'office_shelf', folderId: 'f-fire' })).rejects.toBeInstanceOf(NotFoundError)
  })

  it('keeps the standards in a search of the whole office', async () => {
    vi.mocked(listProjects).mockResolvedValue([])

    const reach = await reachFor(session, { kind: 'office' })

    expect(reachHiddenFolderIds(reach)).toEqual([])
  })
})
