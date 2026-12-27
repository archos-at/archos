/**
 * @vitest-environment node
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/backend-url', () => ({ getBackendUrl: () => 'http://backend:8000' }))

import { collectionFileRef, type CollectionFileRef } from './collection-file-ref'
import { catchUpWithReading, readCollectionDocuments, readRevisionLinkNames, refreshRevisionLinkNames } from './revision-link-names'

const fetchMock = vi.fn()

function refOf(collectionName: string, filename: string, id: string | null): CollectionFileRef {
  const ref = collectionFileRef({ id, collectionName, filename, authoredBy: 'user', authoredByProducer: null, publishedVersionId: null })
  if (!ref) throw new Error('a person’s document has a reference')
  return ref
}

const listing = (rows: unknown): Response => new Response(JSON.stringify(rows), { status: 200 })

beforeEach(() => {
  vi.stubEnv('INTERNAL_API_TOKEN', 'secret')
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockReset()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('readRevisionLinkNames', () => {
  it('reads a document’s links from the collection listing, by its id before its name', async () => {
    fetchMock.mockResolvedValue(
      listing([
        { file_name: 'Plan.pdf', document_id: 'doc-b', supersedes: ['doc-a'], change_summary: 'Wand verschoben.' },
        { file_name: 'Plan.pdf', superseded_by: 'Other.pdf' },
        { file_name: 'Alt.pdf', document_id: 'doc-a', superseded_by: 'Plan.pdf', superseded_by_id: 'doc-b' },
      ]),
    )

    await expect(readRevisionLinkNames(refOf('proj_by_id', 'Plan.pdf', 'doc-b'))).resolves.toMatchObject({
      supersedes: ['doc-a'],
      change: { text: 'Wand verschoben.', basis: null },
    })
    await expect(readRevisionLinkNames(refOf('proj_by_id', 'Alt.pdf', 'doc-a'))).resolves.toMatchObject({ supersededBy: 'doc-b' })
    await expect(readRevisionLinkNames(refOf('proj_by_id', 'Plan.pdf', 'doc-unlisted'))).resolves.toMatchObject({ supersededBy: 'Other.pdf' })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('http://backend:8000/v1/collections/proj_by_id/documents')
    expect(init.headers).toEqual({ 'x-internal-token': 'secret' })
  })

  it('finds a document by its name alone where a chain names it so, unless two share the name', async () => {
    fetchMock.mockResolvedValue(
      listing([
        { file_name: 'B.pdf', document_id: 'doc-b', supersedes: ['A.pdf'] },
        { file_name: 'Plan.pdf', document_id: 'doc-1', supersedes: ['x.pdf'] },
        { file_name: 'Plan.pdf', document_id: 'doc-2', supersedes: ['y.pdf'] },
      ]),
    )
    await expect(readRevisionLinkNames(refOf('proj_chain', 'B.pdf', null))).resolves.toMatchObject({ supersedes: ['A.pdf'] })
    await expect(readRevisionLinkNames(refOf('proj_chain', 'Plan.pdf', null))).resolves.toBeNull()
  })

  it('reads nothing for a name two listed files without an id share', async () => {
    fetchMock.mockResolvedValue(
      listing([
        { file_name: 'Plan.pdf', superseded_by: 'A.pdf' },
        { file_name: 'Plan.pdf', superseded_by: 'B.pdf' },
      ]),
    )

    await expect(readRevisionLinkNames(refOf('proj_ambiguous', 'Plan.pdf', 'doc-1'))).resolves.toBeNull()
  })

  it('answers no links when the listing cannot be read, and asks again the next time', async () => {
    fetchMock.mockResolvedValueOnce(new Response('down', { status: 502 }))
    await expect(readRevisionLinkNames(refOf('proj_down', 'Plan.pdf', 'doc-1'))).resolves.toBeNull()

    fetchMock.mockRejectedValueOnce(new Error('network'))
    await expect(readRevisionLinkNames(refOf('proj_down', 'Plan.pdf', 'doc-1'))).resolves.toBeNull()

    fetchMock.mockResolvedValueOnce(listing([{ file_name: 'Plan.pdf', document_id: 'doc-1', superseded_by: 'Neu.pdf' }]))
    await expect(readRevisionLinkNames(refOf('proj_down', 'Plan.pdf', 'doc-1'))).resolves.toMatchObject({ supersededBy: 'Neu.pdf' })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('lets a listing go once it is out of date and another collection is read', async () => {
    vi.useFakeTimers()
    try {
      const start = Date.now()
      fetchMock.mockImplementation(async () => listing([{ file_name: 'A.pdf', document_id: 'doc-a' }]))
      await readCollectionDocuments('proj_first')
      vi.setSystemTime(start + 16_000)
      await readCollectionDocuments('proj_second')
      expect(fetchMock).toHaveBeenCalledTimes(2)

      vi.setSystemTime(start + 1_000)
      await readCollectionDocuments('proj_first')
      expect(fetchMock).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('refreshRevisionLinkNames', () => {
  it('lists the collection again, so a link written a moment ago is read', async () => {
    fetchMock.mockResolvedValueOnce(listing([{ file_name: 'Plan.pdf', document_id: 'doc-1' }]))
    await expect(readRevisionLinkNames(refOf('proj_fresh', 'Plan.pdf', 'doc-1'))).resolves.toBeNull()

    fetchMock.mockResolvedValueOnce(listing([{ file_name: 'Plan.pdf', document_id: 'doc-1', superseded_by_id: 'doc-2' }]))
    await expect(refreshRevisionLinkNames('proj_fresh')).resolves.toBe(true)

    await expect(readRevisionLinkNames(refOf('proj_fresh', 'Plan.pdf', 'doc-1'))).resolves.toMatchObject({ supersededBy: 'doc-2' })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('says so when the document service could not be read, so a caller does not take an unread list for no link', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 503 }))
    await expect(refreshRevisionLinkNames('proj_unread')).resolves.toBe(false)

    const withoutLinks = new Response(JSON.stringify([{ file_name: 'Plan.pdf', document_id: 'doc-1' }]), { headers: { 'x-reading-unavailable': '1' } })
    fetchMock.mockResolvedValueOnce(withoutLinks)
    await expect(refreshRevisionLinkNames('proj_unread')).resolves.toBe(false)

    fetchMock.mockRejectedValueOnce(new DOMException('The operation timed out.', 'TimeoutError'))
    await expect(refreshRevisionLinkNames('proj_unread')).resolves.toBe(false)
  })
})

describe('catchUpWithReading', () => {
  it('lists again once a sheet was read that the kept listing holds unread, and not before a second has passed', async () => {
    vi.useFakeTimers()
    try {
      fetchMock.mockImplementation(async () => listing([{ file_name: 'A.pdf', document_id: 'doc-a' }]))
      await readCollectionDocuments('proj_late')
      await catchUpWithReading('proj_late', ['doc-a'])
      expect(fetchMock).toHaveBeenCalledTimes(1)

      vi.advanceTimersByTime(1_500)
      fetchMock.mockImplementation(async () => listing([{ file_name: 'A.pdf', document_id: 'doc-a', revision_facts: { revision: 'A' } }]))
      await catchUpWithReading('proj_late', ['doc-a'])
      expect(fetchMock).toHaveBeenCalledTimes(2)

      vi.advanceTimersByTime(1_500)
      await catchUpWithReading('proj_late', ['doc-a'])
      expect(fetchMock).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })
})
