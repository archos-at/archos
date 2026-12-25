/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))
vi.mock('@/lib/authz/folder-access-repository', () => ({ listProjectFolderTree: vi.fn() }))
vi.mock('@/lib/project-profile/prompt-view', () => ({ invalidateProjectPromptViewCache: vi.fn() }))
vi.mock('@/lib/projects/repository', () => ({ findProjectInOrg: vi.fn() }))
vi.mock('@/lib/documents/placement-repository', () => ({
  PLACEMENT_PAGE: 500,
  listPlacementRows: vi.fn(),
  repointPlacementRow: vi.fn(),
}))

import { listProjectFolderTree } from '@/lib/authz/folder-access-repository'
import { declareDocuments } from '@/lib/files/declaration'
import { findProjectInOrg } from '@/lib/projects/repository'
import { makeProject } from '@/test-utils/db-fixtures'
import { listPlacementRows, repointPlacementRow, type PlacementRow } from '@/lib/documents/placement-repository'
import { placeProjectDocuments } from './collection-placement'

const ORG = 'org-1'
const PROJECT = 'proj-1'
const COLLECTION = 'proj_abc'
const FOLDER = '0f0f0f0f-1111-4222-8333-444455556666'

const row = (id: string, overrides: Partial<PlacementRow> = {}): PlacementRow => ({
  id,
  folderId: FOLDER,
  collectionName: COLLECTION,
  ...overrides,
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.mocked(findProjectInOrg).mockResolvedValue(makeProject({ id: PROJECT, collectionName: COLLECTION }))
  vi.mocked(listProjectFolderTree).mockResolvedValue([
    { id: FOLDER, parentId: null, accessMode: 'custom', everyoneReads: false },
  ])
  vi.mocked(repointPlacementRow).mockResolvedValue(true)
  vi.mocked(declareDocuments).mockResolvedValue([])
})

describe('a document on the wrong side of a restricted folder', () => {
  it('declares only the rows it moved: one somebody else moved first is reported, not declared', async () => {
    vi.mocked(listPlacementRows).mockResolvedValueOnce([row('doc-a'), row('doc-b')])
    vi.mocked(repointPlacementRow).mockResolvedValueOnce(false)

    expect(await placeProjectDocuments(ORG, PROJECT)).toEqual({ moved: 1, failed: ['doc-a'] })

    expect(declareDocuments).toHaveBeenCalledWith(ORG, ['doc-b'], {})
  })
})
