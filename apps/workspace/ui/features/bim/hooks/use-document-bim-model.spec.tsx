import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { EXTRACTION_POLL_MS, useDocumentBimModel } from './use-document-bim-model'

let fetchMock: ReturnType<typeof vi.fn>

const answer = (status: string) => ({
  ok: true,
  json: async () => ({ model: { id: 'model-1', documentId: 'doc-1', status } }),
})

function pending(): { resolve: () => void; promise: Promise<unknown> } {
  let release: () => void = () => {}
  const promise = new Promise<unknown>((done) => {
    release = () => done(answer('ready'))
  })
  return { resolve: release, promise }
}

beforeEach(() => {
  fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useDocumentBimModel', () => {
  it('asks the document, not a project', async () => {
    fetchMock.mockResolvedValue(answer('ready'))

    const { result } = renderHook(() => useDocumentBimModel('doc-1'))

    await waitFor(() => expect(result.current.data).toBeTruthy())
    expect(fetchMock).toHaveBeenCalledWith('/api/documents/doc-1/model', undefined)
  })

  it('asks once when the viewport and the metadata rail ask together', async () => {
    const gate = pending()
    fetchMock.mockReturnValue(gate.promise)

    const viewport = renderHook(() => useDocumentBimModel('doc-1'))
    const rail = renderHook(() => useDocumentBimModel('doc-1'))

    expect(fetchMock).toHaveBeenCalledTimes(1)

    gate.resolve()
    for (const hook of [viewport, rail]) {
      await waitFor(() => expect(hook.result.current.data?.id).toBe('model-1'))
    }
  })

  it('reports a failed lookup as an error rather than as "there is no model"', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) })

    const { result } = renderHook(() => useDocumentBimModel('doc-1'))

    await waitFor(() => expect(result.current.error).toBe('load-failed'))
    expect(result.current.data).toBeNull()
  })
})

describe('waiting for the extraction of a document’s model', () => {
  const nextPoll = () => act(() => vi.advanceTimersByTimeAsync(EXTRACTION_POLL_MS))

  beforeEach(() => void vi.useFakeTimers())

  it('keeps the model it shows when a poll fails, and asks again', async () => {
    fetchMock
      .mockResolvedValueOnce(answer('extracting'))
      .mockResolvedValueOnce({ ok: false, status: 502, json: async () => ({}) })
      .mockResolvedValue(answer('ready'))
    const { result } = renderHook(() => useDocumentBimModel('doc-1'))
    await act(() => vi.advanceTimersByTimeAsync(0))

    await nextPoll()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result.current.error).toBeNull()
    expect(result.current.data?.status).toBe('extracting')

    await nextPoll()
    expect(result.current.data?.status).toBe('ready')
  })

  it('stops asking once the model is refused', async () => {
    fetchMock
      .mockResolvedValueOnce(answer('extracting'))
      .mockResolvedValue({ ok: false, status: 404, json: async () => ({}) })
    const { result } = renderHook(() => useDocumentBimModel('doc-1'))
    await act(() => vi.advanceTimersByTimeAsync(0))

    await nextPoll()
    expect(result.current.error).toBe('load-failed')
    await nextPoll()
    await nextPoll()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
