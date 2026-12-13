/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/files/declaration', () => ({ declareDocuments: vi.fn(async () => []) }))
vi.mock('@/lib/documents/repository', () => ({ markDocumentNotIndexed: vi.fn() }))
vi.mock('@/lib/office-shelf/repository', () => ({ findOfficeShelfDocument: vi.fn() }))
vi.mock('@/lib/search/facets-repository', () => ({ deleteSearchFacets: vi.fn() }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({ shelfReaderFor: vi.fn(async () => ({ userId: 'user-1' })) }))

import type { AuthorizedSession } from '@/lib/auth/types'
import { markDocumentNotIndexed } from '@/lib/documents/repository'
import { declareDocuments } from '@/lib/files/declaration'
import { findOfficeShelfDocument } from '@/lib/office-shelf/repository'
import { deleteSearchFacets } from '@/lib/search/facets-repository'
import { declareTextUse, withholdText } from './text-effects'

const MANAGER = { userId: 'user-1', organizationId: 'org-1' } as AuthorizedSession
const COPY = { id: 'doc-1' } as Awaited<ReturnType<typeof findOfficeShelfDocument>>

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(declareDocuments).mockReset().mockResolvedValue([])
  vi.mocked(findOfficeShelfDocument).mockResolvedValue(COPY)
})

describe('withholdText', () => {
  it('marks the copy not indexed, drops its search facets, then declares it so the file service takes it out of search', async () => {
    const rowsAtDeclare: number[] = []
    vi.mocked(declareDocuments).mockImplementationOnce(async () => {
      rowsAtDeclare.push(vi.mocked(markDocumentNotIndexed).mock.calls.length + vi.mocked(deleteSearchFacets).mock.calls.length)
      return []
    })

    expect(await withholdText(MANAGER, 'doc-1')).toBe(true)

    expect(markDocumentNotIndexed).toHaveBeenCalledWith('doc-1', 'org-1')
    expect(deleteSearchFacets).toHaveBeenCalledWith('org-1', 'doc-1')
    expect(declareDocuments).toHaveBeenCalledWith('org-1', ['doc-1'], {})
    expect(rowsAtDeclare).toEqual([2])
  })

  it('touches nothing for a copy the person cannot see', async () => {
    vi.mocked(findOfficeShelfDocument).mockResolvedValue(undefined as never)

    expect(await withholdText(MANAGER, 'doc-1')).toBe(false)

    expect(markDocumentNotIndexed).not.toHaveBeenCalled()
    expect(declareDocuments).not.toHaveBeenCalled()
  })

  it('says the file service was not told, and keeps the rows as they are', async () => {
    vi.mocked(declareDocuments).mockRejectedValueOnce(new Error('files: 503'))
    vi.spyOn(console, 'error').mockImplementationOnce(() => undefined)

    expect(await withholdText(MANAGER, 'doc-1')).toBe(false)
    expect(markDocumentNotIndexed).toHaveBeenCalledWith('doc-1', 'org-1')
  })
})

describe('declareTextUse', () => {
  it('declares the copy again: a released text, a changed licence mark and a new edition travel in the declaration', async () => {
    expect(await declareTextUse(MANAGER, 'doc-1')).toBe(true)

    expect(declareDocuments).toHaveBeenCalledWith('org-1', ['doc-1'], {})
    expect(markDocumentNotIndexed).not.toHaveBeenCalled()
  })

  it('declares nothing for a copy the person cannot see', async () => {
    vi.mocked(findOfficeShelfDocument).mockResolvedValue(undefined as never)

    expect(await declareTextUse(MANAGER, 'doc-1')).toBe(false)
    expect(declareDocuments).not.toHaveBeenCalled()
  })
})
