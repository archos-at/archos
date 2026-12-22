import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { requestRevisionLink } from '@/features/documents/lib/revision-request'
import { deleteShelfDocument } from '@/features/documents/lib/delete-shelf-document'
import { setDocumentsByIdFetch } from '@/features/documents/documents-by-id'
import { resetSourcePreviewIndexCache } from './source-preview-index'
import { useSourcePreviewIndex } from './use-source-preview-index'

const CITED = '0b6d3c1e-7a52-4c1b-9b36-5f1d2a3c4e5f'
const NEWER = { id: '5a0c9b1e-3a52-4c1b-8b36-5f1d2a3c4e60', filename: 'Grundriss_B.pdf' }

let shelf: Array<Record<string, unknown>>

const server = vi.fn(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = String(input)
  if (init?.method === 'PUT' && url.endsWith('/revision')) {
    shelf = shelf.map((row) => ({ ...row, revision: { supersededBy: NEWER } }))
    return Response.json({ revision: null, older: null })
  }
  if (init?.method === 'DELETE') {
    shelf = []
    return Response.json({})
  }
  if (url.includes('by-id')) return Response.json({ documents: String(init?.body).includes('p1') ? shelf : [] })
  return Response.json({ documents: [], files: [] })
})

beforeEach(() => {
  shelf = [{ id: CITED, filename: 'Grundriss_A.pdf', createdAt: '2026-12-01T00:00:00Z', contentType: 'application/pdf', revision: null }]
  vi.stubGlobal('fetch', server)
  setDocumentsByIdFetch()
  resetSourcePreviewIndexCache()
})
afterEach(() => vi.unstubAllGlobals())

const chip = () => renderHook(() => useSourcePreviewIndex('p1', 'c1', true, 'Grundriss_A.pdf', CITED))

it('a chip already on screen says its document is superseded once a newer one is linked', async () => {
  const { result } = chip()
  await waitFor(() => expect(result.current?.storedDocuments[0]?.filename).toBe('Grundriss_A.pdf'))
  expect(result.current!.storedDocuments[0]!.supersededBy).toBeNull()

  await act(async () => void (await requestRevisionLink(NEWER.id, CITED, true)))

  await waitFor(() => expect(result.current?.storedDocuments[0]?.supersededBy).toEqual(NEWER))
})

it('and stops opening a document that was deleted', async () => {
  const { result } = chip()
  await waitFor(() => expect(result.current?.storedDocuments).toHaveLength(1))

  await act(async () => deleteShelfDocument('project', CITED))

  await waitFor(() => expect(result.current?.storedDocuments).toHaveLength(0))
})
