import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { KnowledgeBaseStatus, KnowledgeFile } from '@/lib/knowledge/service'
import { MAX_POLLS, POLL_INTERVAL_MS, useIngestWatch } from './knowledge-ingest-watch'

function file(fileName: string, state: KnowledgeFile['state']): KnowledgeFile {
  return {
    fileName,
    state,
    sizeBytes: 1,
    chunkCount: state === 'ingested' ? 3 : 0,
    ingestedSha256: null,
    currentSha256: null,
    countryId: null,
    ingestedAt: null,
    summary: null,
    docClass: 'other',
    docClassSuggestion: null,
    displayTitle: null,
  }
}

function status(...files: KnowledgeFile[]): KnowledgeBaseStatus {
  return {
    collectionName: 'oib',
    collectionExists: true,
    collectionUpdatedAt: null,
    summary: {
      totalFiles: files.length,
      ingested: 0,
      stale: 0,
      pending: 0,
      failed: 0,
      removed: 0,
      inconsistent: 0,
      totalChunks: 0,
    },
    files,
  }
}

function deferredFetch() {
  const pending: ((value: KnowledgeBaseStatus) => void)[] = []
  const fetchStatus = vi.fn(
    () =>
      new Promise<KnowledgeBaseStatus>((resolve) => {
        pending.push(resolve)
      })
  )
  return { fetchStatus, resolveNext: (value: KnowledgeBaseStatus) => pending.shift()?.(value) }
}

describe('useIngestWatch', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  test('a tick awaiting the status when the component unmounts schedules nothing', async () => {
    const { fetchStatus, resolveNext } = deferredFetch()
    const onStatus = vi.fn()
    const { result, unmount } = renderHook(() => useIngestWatch(fetchStatus, onStatus))

    act(() => result.current.watch(['a.pdf']))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchStatus).toHaveBeenCalledTimes(1)

    unmount()
    await act(async () => {
      resolveNext(status(file('a.pdf', 'pending')))
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 5)
    })

    expect(onStatus).not.toHaveBeenCalled()
    expect(fetchStatus).toHaveBeenCalledTimes(1)
  })

  test('a second upload while a tick is in flight joins the one loop', async () => {
    const { fetchStatus, resolveNext } = deferredFetch()
    const { result } = renderHook(() => useIngestWatch(fetchStatus, vi.fn()))

    act(() => result.current.watch(['a.pdf']))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchStatus).toHaveBeenCalledTimes(1)

    act(() => result.current.watch(['b.pdf']))
    await act(async () => {
      resolveNext(status(file('a.pdf', 'ingested')))
      await vi.advanceTimersByTimeAsync(0)
    })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchStatus).toHaveBeenCalledTimes(2)
    await act(async () => {
      resolveNext(status(file('a.pdf', 'ingested'), file('b.pdf', 'pending')))
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchStatus).toHaveBeenCalledTimes(3)

    await act(async () => {
      resolveNext(status(file('a.pdf', 'ingested'), file('b.pdf', 'ingested')))
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * 3)
    })
    expect(result.current.timedOut).toBe(false)
    expect(fetchStatus).toHaveBeenCalledTimes(3)
  })

  test('a file still pending at the ceiling times out and can be followed further', async () => {
    const fetchStatus = vi.fn(async () => status(file('slow.pdf', 'pending')))
    const { result } = renderHook(() => useIngestWatch(fetchStatus, vi.fn()))

    act(() => result.current.watch(['slow.pdf']))
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS * (MAX_POLLS + 2))
    })
    expect(result.current.timedOut).toBe(true)
    expect(fetchStatus).toHaveBeenCalledTimes(MAX_POLLS)

    act(() => result.current.watch([]))
    expect(result.current.timedOut).toBe(false)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
    })
    expect(fetchStatus).toHaveBeenCalledTimes(MAX_POLLS + 1)
  })
})
