/**
 * @vitest-environment node
 *
 * The sheet index: what the service decides before and after the repository.
 * The SQL is the integration suite's.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./repository', () => ({
  findMappableDocument: vi.fn(),
  replacePageMap: vi.fn(),
  listProjectSheets: vi.fn(),
}))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/authz/folder-access', () => ({ getHiddenFolderIds: vi.fn() }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({ shelfReaderFor: vi.fn() }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { getHiddenFolderIds } from '@/lib/authz/folder-access'
import { requireProjectAccess } from '@/lib/authz/projects'
import { getTenantContext } from '@/lib/db/tenant-context'
import { shelfReaderFor } from '@/lib/upload-screening/quarantine-reviewers'
import { findMappableDocument, listProjectSheets, replacePageMap } from './repository'
import { listSheets, storePageMap } from './service'
import { sheetListQuerySchema, type SheetEntry } from './sheet-wire'

const ORG = 'org_1'
const PROJECT = '11111111-1111-4111-8111-111111111111'
const DOC = '4f9c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f'
const session = { organizationId: ORG, userId: 'user_1' } as AuthorizedSession
const reader = { kind: 'member', userId: 'user_1' }

const row = (documentId: string, page: number, revisionIndex: string): Omit<SheetEntry, 'laterIndex'> => ({
  documentId,
  documentName: `${documentId}.pdf`,
  page,
  kind: 'drawing',
  view: 'floor_plan',
  storey: 'ground',
  titleBlock: { x: 0.7, y: 0.7, w: 0.28, h: 0.28 },
  drawingNumber: 'EP-03',
  revisionIndex,
  scale: '1:100',
  sources: { drawingNumber: { source: 'title_block_text' } },
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getHiddenFolderIds).mockResolvedValue(['hidden-folder'])
  vi.mocked(shelfReaderFor).mockResolvedValue(reader as never)
})

describe('storing a page map', () => {
  const body = { organizationId: ORG, documentId: DOC, collection: 'proj_1', model: 'typesafe/jev-1.14', pages: [] }

  it('replaces the rows of a project document of that collection, in its organization', async () => {
    vi.mocked(findMappableDocument).mockImplementation(async () => {
      expect(getTenantContext()).toMatchObject({ organizationId: ORG })
      return true
    })

    expect(await storePageMap(body)).toEqual({ stored: true, pages: 0 })
    expect(findMappableDocument).toHaveBeenCalledWith(ORG, DOC, 'proj_1')
    expect(replacePageMap).toHaveBeenCalledWith(ORG, DOC, 'typesafe/jev-1.14', [])
  })

  it('stores nothing for a document it cannot find there', async () => {
    vi.mocked(findMappableDocument).mockResolvedValue(false)

    expect(await storePageMap(body)).toEqual({ stored: false, pages: 0 })
    expect(replacePageMap).not.toHaveBeenCalled()
  })
})

describe('listing the sheet index', () => {
  it('checks the project, reads as the person, and names the later index across pages', async () => {
    vi.mocked(listProjectSheets).mockResolvedValue([row('a', 1, 'B'), row('b', 1, 'C')])

    const answer = await listSheets(session, PROJECT, sheetListQuerySchema.parse({ kind: 'drawing', limit: '1' }))

    expect(requireProjectAccess).toHaveBeenCalledWith(session, PROJECT, 'project:view')
    expect(listProjectSheets).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: ORG, projectId: PROJECT, kind: 'drawing', hiddenFolderIds: ['hidden-folder'] }),
      reader
    )
    expect(answer.sheets).toHaveLength(1)
    expect(answer.sheets[0].laterIndex).toEqual({ documentId: 'b', documentName: 'b.pdf', revisionIndex: 'C' })
    expect(answer.nextCursor).toBe('1')
  })

  it('matches a drawing number by its key and answers nothing for one that cannot be a number', async () => {
    vi.mocked(listProjectSheets).mockResolvedValue([])

    await listSheets(session, PROJECT, sheetListQuerySchema.parse({ drawingNumber: 'EP 03' }))
    expect(listProjectSheets).toHaveBeenCalledWith(expect.objectContaining({ drawingKey: 'ep03' }), reader)

    for (const [asked, drawingKey] of [['01', '01'], ['A-1', 'a1']]) {
      await listSheets(session, PROJECT, sheetListQuerySchema.parse({ drawingNumber: asked }))
      expect(listProjectSheets).toHaveBeenLastCalledWith(expect.objectContaining({ drawingKey }), reader)
    }

    vi.mocked(listProjectSheets).mockClear()
    expect(await listSheets(session, PROJECT, sheetListQuerySchema.parse({ drawingNumber: 'Plan' }))).toEqual({
      sheets: [],
      nextCursor: null,
      truncated: false,
    })
    expect(listProjectSheets).not.toHaveBeenCalled()
  })

  it('refuses before reading when the person may not view the project', async () => {
    vi.mocked(requireProjectAccess).mockRejectedValueOnce(new Error('forbidden'))

    await expect(listSheets(session, PROJECT, sheetListQuerySchema.parse({}))).rejects.toThrow('forbidden')
    expect(listProjectSheets).not.toHaveBeenCalled()
  })
})
