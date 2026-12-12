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
import { restrictedCollectionName } from '@/lib/authz/folder-access-rule'
import { declareDocuments } from '@/lib/files/declaration'
import { findProjectInOrg } from '@/lib/projects/repository'
import { makeProject } from '@/test-utils/db-fixtures'
import { listPlacementRows, repointPlacementRow, type PlacementRow } from '@/lib/documents/placement-repository'
import { placeProjectDocuments } from './collection-placement'

const ORG = 'org-1'
const PROJECT = 'proj-1'
const COLLECTION = 'proj_abc'
const FOLDER = '0f0f0f0f-1111-4222-8333-444455556666'
const RESTRICTED = restrictedCollectionName(COLLECTION, FOLDER)

const row = (id: string, overrides: Partial<PlacementRow> = {}): PlacementRow => ({
  id,
  folderId: FOLDER,
  collectionName: COLLECTION,
  ...overrides,
})

const steps: string[] = []

beforeEach(() => {
  vi.clearAllMocks()
  steps.length = 0
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.mocked(findProjectInOrg).mockResolvedValue(makeProject({ id: PROJECT, collectionName: COLLECTION }))
  vi.mocked(listProjectFolderTree).mockResolvedValue([
    { id: FOLDER, parentId: null, accessMode: 'custom', everyoneReads: false },
  ])
  vi.mocked(repointPlacementRow).mockImplementation(async (_org, id, move) => {
    steps.push(`row ${id} ${move.from} -> ${move.to}`)
    return true
  })
  vi.mocked(declareDocuments).mockImplementation(async (_org, ids) => {
    steps.push(`declare ${ids.join(',')}`)
    return []
  })
})

describe('a document on the wrong side of a restricted folder', () => {
  it('gets its row pointed at the collection of its folder, then is declared with that scope', async () => {
    vi.mocked(listPlacementRows).mockResolvedValueOnce([row('doc-a'), row('doc-b')])

    expect(await placeProjectDocuments(ORG, PROJECT)).toEqual({ moved: 2, failed: [] })

    expect(steps).toEqual([
      `row doc-a ${COLLECTION} -> ${RESTRICTED}`,
      `row doc-b ${COLLECTION} -> ${RESTRICTED}`,
      'declare doc-a,doc-b',
    ])
    expect(declareDocuments).toHaveBeenCalledWith(ORG, ['doc-a', 'doc-b'], {})
  })

  it('moves a document that left the restricted folder back into the project collection', async () => {
    vi.mocked(listPlacementRows).mockResolvedValueOnce([row('doc-a', { folderId: null, collectionName: RESTRICTED })])

    expect(await placeProjectDocuments(ORG, PROJECT)).toEqual({ moved: 1, failed: [] })

    expect(steps).toEqual([`row doc-a ${RESTRICTED} -> ${COLLECTION}`, 'declare doc-a'])
  })

  it('asks for no read again: the service moves what it already read', async () => {
    vi.mocked(listPlacementRows).mockResolvedValueOnce([row('doc-a')])

    await placeProjectDocuments(ORG, PROJECT)

    expect(vi.mocked(declareDocuments).mock.calls[0][2]).toEqual({})
  })

  it('declares nothing for a document already where its folder puts it', async () => {
    vi.mocked(listPlacementRows).mockResolvedValueOnce([row('doc-a', { collectionName: RESTRICTED })])

    expect(await placeProjectDocuments(ORG, PROJECT)).toEqual({ moved: 0, failed: [] })

    expect(repointPlacementRow).not.toHaveBeenCalled()
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('declares only the rows it moved: one somebody else moved first is reported, not declared', async () => {
    vi.mocked(listPlacementRows).mockResolvedValueOnce([row('doc-a'), row('doc-b')])
    vi.mocked(repointPlacementRow).mockResolvedValueOnce(false)

    expect(await placeProjectDocuments(ORG, PROJECT)).toEqual({ moved: 1, failed: ['doc-a'] })

    expect(declareDocuments).toHaveBeenCalledWith(ORG, ['doc-b'], {})
  })

  it('puts the rows back when the service did not take the move, so the sweep finds them again', async () => {
    vi.mocked(listPlacementRows).mockResolvedValueOnce([row('doc-a'), row('doc-b')])
    vi.mocked(declareDocuments).mockRejectedValueOnce(new Error('files: 503'))

    expect(await placeProjectDocuments(ORG, PROJECT)).toEqual({ moved: 0, failed: ['doc-a', 'doc-b'] })

    expect(steps).toEqual([
      `row doc-a ${COLLECTION} -> ${RESTRICTED}`,
      `row doc-b ${COLLECTION} -> ${RESTRICTED}`,
      `row doc-a ${RESTRICTED} -> ${COLLECTION}`,
      `row doc-b ${RESTRICTED} -> ${COLLECTION}`,
    ])
  })

  it('leaves a document in a deleted folder where it is', async () => {
    vi.mocked(listProjectFolderTree).mockResolvedValue([
      { id: FOLDER, parentId: null, accessMode: 'custom', everyoneReads: false, deleted: true },
    ])
    vi.mocked(listPlacementRows).mockResolvedValueOnce([row('doc-a')])

    expect(await placeProjectDocuments(ORG, PROJECT)).toEqual({ moved: 0, failed: [] })

    expect(repointPlacementRow).not.toHaveBeenCalled()
  })
})
