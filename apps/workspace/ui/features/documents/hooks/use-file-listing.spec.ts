import { describe, expect, it } from 'vitest'
import { act, renderHook, waitFor } from '@/test-utils'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import type { DocumentWireRow } from '../lib/file-item'
import { useFileListing, type FileListingOptions } from './use-file-listing'

const OPTIONS = {
  endpoints: { list: '/api/documents', listParams: { projectId: 'proj-1' } },
  agentAuthoredOnly: false,
  includeArchived: false,
}

const row = (id: string): DocumentWireRow => ({
  id,
  filename: `${id}.pdf`,
  displayName: null,
  fileSize: 10,
  contentType: 'application/pdf',
  status: 'completed',
  folderId: null,
  createdAt: '2026-06-14T09:00:00.000Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
})

function gate() {
  let release: () => void = () => undefined
  const opened = new Promise<void>((resolve) => {
    release = resolve
  })
  return { opened, open: () => release() }
}

const ids = (files: readonly { id: string }[]) => files.map((file) => file.id)

async function renderLoaded(rows: DocumentWireRow[]) {
  server.use(http.get('/api/documents', () => HttpResponse.json({ documents: rows, nextCursor: null })))
  const hook = renderHook((options: Partial<FileListingOptions>) => useFileListing({ ...OPTIONS, ...options }), { initialProps: {} })
  await waitFor(() => expect(hook.result.current.complete).toBe(true))
  return hook
}

describe('useFileListing', () => {
  it('draws the first page while the next is still on its way', async () => {
    const second = gate()
    server.use(
      http.get('/api/documents', async ({ request }) => {
        if (!new URL(request.url).searchParams.get('cursor')) {
          return HttpResponse.json({ documents: [row('a')], nextCursor: 'page-2' })
        }
        await second.opened
        return HttpResponse.json({ documents: [row('b')], nextCursor: null })
      })
    )

    const { result } = renderHook(() => useFileListing(OPTIONS))
    expect(result.current.isLoading).toBe(true)

    await waitFor(() => expect(ids(result.current.files)).toEqual(['a']))
    expect(result.current.isLoading).toBe(false)
    expect(result.current.complete).toBe(false)

    second.open()
    await waitFor(() => expect(result.current.complete).toBe(true))
    expect(ids(result.current.files)).toEqual(['a', 'b'])
  })

  it('keeps the listing on screen while it is read again, and swaps the answer in whole', async () => {
    const answer = gate()
    const { result } = await renderLoaded([row('a'), row('b')])
    server.use(
      http.get('/api/documents', async () => {
        await answer.opened
        return HttpResponse.json({ documents: [row('a'), row('c')], nextCursor: null })
      })
    )

    let reload: Promise<void> = Promise.resolve()
    act(() => {
      reload = result.current.load()
    })
    expect(result.current.isLoading).toBe(false)
    expect(ids(result.current.files)).toEqual(['a', 'b'])

    answer.open()
    await act(async () => {
      await reload
    })
    expect(ids(result.current.files)).toEqual(['a', 'c'])
    expect(result.current.isLoading).toBe(false)
  })

  it('treats a filter flip as another listing: a skeleton until its first page', async () => {
    const { result, rerender } = await renderLoaded([row('a')])
    server.use(
      http.get('/api/documents', ({ request }) => {
        const agentOnly = new URL(request.url).searchParams.get('authoredBy') === 'agent'
        return HttpResponse.json({ documents: [row(agentOnly ? 'report' : 'a')], nextCursor: null })
      })
    )

    rerender({ agentAuthoredOnly: true })
    expect(result.current.isLoading).toBe(true)

    await waitFor(() => expect(ids(result.current.files)).toEqual(['report']))
    expect(result.current.isLoading).toBe(false)
    expect(result.current.complete).toBe(true)
  })

  it('folds quiet reloads asked for while one is in flight into one more read', async () => {
    let requests = 0
    const first = gate()
    const { result } = await renderLoaded([row('a')])
    server.use(
      http.get('/api/documents', async () => {
        requests += 1
        if (requests === 1) await first.opened
        return HttpResponse.json({ documents: [row('a')], nextCursor: null })
      })
    )

    act(() => {
      result.current.reloadQuietly()
      result.current.reloadQuietly()
      result.current.reloadQuietly()
    })
    first.open()

    await waitFor(() => expect(requests).toBe(2))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(requests).toBe(2)
  })

  it('keeps saying the shelf could not be read while a quiet reload fails too, and stops once one works', async () => {
    let requests = 0
    server.use(http.get('/api/documents', () => ((requests += 1), new HttpResponse(null, { status: 500 }))))
    const { result } = renderHook(() => useFileListing(OPTIONS))
    await waitFor(() => expect(result.current.error).toBe(true))

    act(() => result.current.reloadQuietly())
    expect(result.current.error).toBe(true)
    await waitFor(() => expect(requests).toBe(2))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(result.current.error).toBe(true)

    server.use(http.get('/api/documents', () => HttpResponse.json({ documents: [row('a')], nextCursor: null })))
    act(() => result.current.reloadQuietly())
    await waitFor(() => expect(ids(result.current.files)).toEqual(['a']))
    expect(result.current.error).toBe(false)
  })

  it('says the shelf could not be read when a quiet reload overtakes the first read and fails', async () => {
    const first = gate()
    let requests = 0
    server.use(
      http.get('/api/documents', async () => {
        requests += 1
        if (requests > 1) return new HttpResponse(null, { status: 500 })
        await first.opened
        return HttpResponse.json({ documents: [row('late')], nextCursor: null })
      })
    )
    const { result } = renderHook(() => useFileListing(OPTIONS))
    await waitFor(() => expect(requests).toBe(1))

    act(() => result.current.reloadQuietly())
    expect(result.current.isLoading).toBe(true)
    await waitFor(() => expect(result.current.error).toBe(true))
    expect(result.current.isLoading).toBe(false)
    first.open()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(result.current.files).toEqual([])
    expect(result.current.error).toBe(true)
  })
})
