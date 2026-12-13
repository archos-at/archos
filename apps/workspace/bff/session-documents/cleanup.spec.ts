/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/backend-proxy', () => ({ getBackendUrl: () => 'http://backend:8000' }))
vi.mock('@/lib/files/client', () => ({ files: { forgetHome: vi.fn() } }))

const listSessionDocumentsForCleanup = vi.fn()
const deleteSessionDocumentsByIds = vi.fn()
vi.mock('./repository', () => ({
  listSessionDocumentsForCleanup: (...args: unknown[]) => listSessionDocumentsForCleanup(...args),
  deleteSessionDocumentsByIds: (...args: unknown[]) => deleteSessionDocumentsByIds(...args),
  SESSION_DOCUMENT_LIST_LIMIT: 100,
}))

import { files } from '@/lib/files/client'
import { deleteSessionCollection, purgeSessionDocuments } from './cleanup'

const CONVERSATION_ID = '11111111-2222-3333-4444-555555555555'
const ORG_ID = 'org_1'
const HOME = `chat.${CONVERSATION_ID}`

const rows = (count: number, from = 0) => Array.from({ length: count }, (_, at) => ({ id: `doc-${from + at}` }))

function stubFetch(response: { ok: boolean; status?: number } | Error): void {
  vi.stubGlobal(
    'fetch',
    response instanceof Error
      ? vi.fn().mockRejectedValue(response)
      : vi.fn().mockResolvedValue({ ok: response.ok, status: response.status ?? (response.ok ? 200 : 500) }),
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  vi.mocked(files.forgetHome).mockResolvedValue(undefined)
  deleteSessionDocumentsByIds.mockResolvedValue(undefined)
  listSessionDocumentsForCleanup.mockResolvedValue([])
  stubFetch({ ok: true })
})

describe('purgeSessionDocuments', () => {
  it('forgets the home of the chat in the file service before a row goes', async () => {
    const order: string[] = []
    vi.mocked(files.forgetHome).mockImplementation(async () => {
      order.push('home')
    })
    listSessionDocumentsForCleanup.mockResolvedValueOnce(rows(2))
    deleteSessionDocumentsByIds.mockImplementation(async () => {
      order.push('rows')
    })

    const result = await purgeSessionDocuments(CONVERSATION_ID, ORG_ID)

    expect(files.forgetHome).toHaveBeenCalledWith(ORG_ID, HOME)
    expect(order).toEqual(['home', 'rows'])
    expect(deleteSessionDocumentsByIds).toHaveBeenCalledWith(['doc-0', 'doc-1'], ORG_ID, CONVERSATION_ID)
    expect(result).toEqual({ ok: true, purged: 2, retained: 0, failures: [] })
  })

  it('keeps every row, and says how many, when the service does not confirm', async () => {
    vi.mocked(files.forgetHome).mockRejectedValue(new Error('files: 503'))
    listSessionDocumentsForCleanup.mockResolvedValue(rows(3))

    const result = await purgeSessionDocuments(CONVERSATION_ID, ORG_ID)

    expect(deleteSessionDocumentsByIds).not.toHaveBeenCalled()
    expect(result).toEqual({ ok: false, purged: 0, retained: 3, failures: [`${HOME}: files: 503`] })
  })

  it('forgets the home of a chat that holds no row: bytes may have landed without one', async () => {
    const result = await purgeSessionDocuments(CONVERSATION_ID, ORG_ID)

    expect(files.forgetHome).toHaveBeenCalledWith(ORG_ID, HOME)
    expect(deleteSessionDocumentsByIds).not.toHaveBeenCalled()
    expect(result).toEqual({ ok: true, purged: 0, retained: 0, failures: [] })
  })

  it('deletes the rows page by page until the chat holds none', async () => {
    listSessionDocumentsForCleanup.mockResolvedValueOnce(rows(100)).mockResolvedValueOnce(rows(4, 100))

    const result = await purgeSessionDocuments(CONVERSATION_ID, ORG_ID)

    expect(files.forgetHome).toHaveBeenCalledTimes(1)
    expect(deleteSessionDocumentsByIds).toHaveBeenCalledTimes(2)
    expect(result.purged).toBe(104)
  })

  it('stops when a page returns only rows it already deleted', async () => {
    listSessionDocumentsForCleanup.mockResolvedValue(rows(100))

    const result = await purgeSessionDocuments(CONVERSATION_ID, ORG_ID)

    expect(deleteSessionDocumentsByIds).toHaveBeenCalledTimes(1)
    expect(result.purged).toBe(100)
  })
})

describe('deleteSessionCollection', () => {
  function stubFetchSequence(...statuses: number[]): ReturnType<typeof vi.fn> {
    const fetchMock = vi.fn()
    for (const status of statuses) {
      fetchMock.mockResolvedValueOnce({ ok: status >= 200 && status < 300, status })
    }
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it('deletes an existing collection', async () => {
    const fetchMock = stubFetchSequence(200, 200)

    expect(await deleteSessionCollection(CONVERSATION_ID)).toEqual({ ok: true })
    const [probeUrl, probe] = fetchMock.mock.calls[0]
    const [deleteUrl, del] = fetchMock.mock.calls[1]
    expect(probeUrl).toBe(`http://backend:8000/v1/collections/${CONVERSATION_ID}`)
    expect(probe.method).toBe('GET')
    expect(deleteUrl).toBe(`http://backend:8000/v1/collections/${CONVERSATION_ID}`)
    expect(del.method).toBe('DELETE')
  })

  it('treats a missing collection as already erased, without deleting', async () => {
    const fetchMock = stubFetchSequence(404)

    expect(await deleteSessionCollection(CONVERSATION_ID)).toEqual({ ok: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('treats a deployment without a knowledge layer as having nothing to erase', async () => {
    stubFetchSequence(503)

    expect(await deleteSessionCollection(CONVERSATION_ID)).toEqual({ ok: true })
  })

  it('reports FAILURE when the delete is refused', async () => {
    stubFetchSequence(200, 500)

    const result = await deleteSessionCollection(CONVERSATION_ID)
    expect(result.ok).toBe(false)
    expect(result.reason).toContain('500')
  })

  it('reports FAILURE when the backend cannot be reached', async () => {
    stubFetch(new Error('ECONNREFUSED'))

    const result = await deleteSessionCollection(CONVERSATION_ID)
    expect(result.ok).toBe(false)
    expect(result.reason).toContain('ECONNREFUSED')
  })
})
