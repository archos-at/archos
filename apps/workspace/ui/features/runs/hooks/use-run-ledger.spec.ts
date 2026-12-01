import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const readRun = vi.hoisted(() => vi.fn())
vi.mock('@/lib/runs/run-view-client', async (importOriginal) => ({
  RunViewError: (await importOriginal<typeof import('@/lib/runs/run-view-client')>()).RunViewError,
  fetchRunView: readRun,
  fetchLiveRunView: readRun,
  cancelRun: vi.fn(),
  addRunDocument: vi.fn(),
}))

import type { RunLedger, RunView } from '@/lib/runs/run-ledger-types'
import { addRunDocument, cancelRun, fetchRunView, RunViewError } from '@/lib/runs/run-view-client'
import { useRunLedger } from './use-run-ledger'
import { useChatStore } from '@/features/chat/store'

const RUN = 'run-1'

const ledger = (overrides: Partial<RunLedger> = {}): RunLedger => ({
  runId: RUN,
  status: 'running',
  phases: [{ phase: 'researching', startedAt: '2026-09-16T08:00:00.000Z' }],
  steps: [],
  startedAt: '2026-09-16T08:00:00.000Z',
  updatedAt: '2026-09-16T08:00:05.000Z',
  ...overrides,
})

const view = (overrides: Partial<RunView> = {}): RunView => ({
  runId: RUN,
  taskId: null,
  backendJobId: 'job-1',
  conversationId: 's_conv',
  messageId: 'msg-1',
  status: 'running',
  ledger: null,
  ...overrides,
})

beforeEach(() => {
  vi.mocked(fetchRunView).mockResolvedValue(view())
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('useRunLedger', () => {
  it('keeps the ledger it holds when a re-render hands it the same one again', () => {
    const stored = ledger({ status: 'done' })
    const { result, rerender } = renderHook(
      ({ runLedger }) => useRunLedger({ message: { id: 'msg-1', runLedger }, projectId: 'p1' }),
      { initialProps: { runLedger: stored } },
    )
    const first = result.current.ledger

    rerender({ runLedger: { ...stored } })

    expect(result.current.ledger).toBe(first)
  })

  it('shows the stored ledger and touches no network once the run is over', () => {
    const stored = ledger({ status: 'done', finishedAt: '2026-09-16T08:10:00.000Z' })

    const { result } = renderHook(() => useRunLedger({ message: { id: 'msg-1', runLedger: stored }, projectId: 'p1' }))

    expect(result.current.ledger).toBe(stored)
    expect(fetchRunView).not.toHaveBeenCalled()
  })

  it('takes the fetched ledger when it is newer', async () => {
    const finished = ledger({
      status: 'failed',
      updatedAt: '2026-09-16T08:12:00.000Z',
      finishedAt: '2026-09-16T08:12:00.000Z',
      error: { reason: 'Budget aufgebraucht', completedBefore: ['planning'] },
    })
    vi.mocked(fetchRunView).mockResolvedValue(view({ ledger: finished }))

    const { result } = renderHook(() => useRunLedger({ message: { id: 'msg-1', runLedger: ledger() }, projectId: 'p1' }))

    await waitFor(() => expect(result.current.ledger?.status).toBe('failed'))
  })

  it('fails open: a refused read leaves the stored ledger on screen', async () => {
    vi.mocked(fetchRunView).mockRejectedValue(new Error('404'))
    const stored = ledger()

    const { result } = renderHook(() => useRunLedger({ message: { id: 'msg-1', runLedger: stored }, projectId: 'p1' }))

    await waitFor(() => expect(fetchRunView).toHaveBeenCalled())
    expect(result.current.ledger).toBe(stored)
  })

  it('offers no way to stop a run that is over, or one it cannot reach', () => {
    const done = renderHook(() =>
      useRunLedger({ message: { id: 'msg-1', runLedger: ledger({ status: 'done' }) }, projectId: 'p1' }),
    )
    expect(done.result.current.cancel).toBeNull()

    const unreachable = renderHook(() => useRunLedger({ message: { id: 'msg-1', runLedger: ledger() } }))
    expect(unreachable.result.current.cancel).toBeNull()
  })

  it('stops the run through the read door and takes the ledger the cancel returns', async () => {
    const stopped = ledger({ status: 'cancelled', updatedAt: '2026-09-16T08:02:00.000Z' })
    vi.mocked(cancelRun).mockResolvedValue(view({ status: 'interrupted', ledger: stopped }))

    const { result } = renderHook(() => useRunLedger({ message: { id: 'msg-1', runLedger: ledger() }, projectId: 'p1' }))
    await waitFor(() => expect(result.current.cancel).not.toBeNull())

    await act(async () => {
      await result.current.cancel?.()
    })

    expect(cancelRun).toHaveBeenCalledWith('p1', RUN)
    expect(result.current.ledger).toEqual(stopped)
    expect(result.current.cancel).toBeNull()
  })

  it('fails open when the stop is refused: the run goes on saying what the ledger says', async () => {
    const stored = ledger()
    vi.mocked(cancelRun).mockRejectedValue(new Error('conflict'))

    const { result } = renderHook(() => useRunLedger({ message: { id: 'msg-1', runLedger: stored }, projectId: 'p1' }))
    await waitFor(() => expect(result.current.cancel).not.toBeNull())

    await act(async () => {
      await result.current.cancel?.()
    })

    expect(result.current.ledger).toEqual(stored)
    expect(result.current.cancel).not.toBeNull()
  })

  it('reads the run again when the stop is refused because it already ended, and stops offering it', async () => {
    const ended = ledger({
      status: 'failed',
      error: { reason: 'Job timed out', completedBefore: [] },
      updatedAt: '2026-09-16T08:30:00.000Z',
    })
    vi.mocked(fetchRunView)
      .mockResolvedValueOnce(view())
      .mockResolvedValueOnce(view({ status: 'failed', ledger: ended }))
    vi.mocked(cancelRun).mockRejectedValue(new Error('This run has already ended'))

    const { result } = renderHook(() => useRunLedger({ message: { id: 'msg-1', runLedger: ledger() }, projectId: 'p1' }))
    await waitFor(() => expect(result.current.cancel).not.toBeNull())

    await act(async () => {
      await result.current.cancel?.()
    })

    expect(fetchRunView).toHaveBeenLastCalledWith('p1', RUN)
    expect(result.current.ledger).toEqual(ended)
    expect(result.current.cancel).toBeNull()
  })



  it('writes a status change back onto the stored message, and nothing else', async () => {
    const patch = vi.fn()
    useChatStore.setState({ patchConversationMessage: patch } as never)
    const stored = ledger()
    vi.mocked(fetchRunView).mockResolvedValue(view())
    vi.mocked(cancelRun).mockResolvedValue(
      view({ status: 'interrupted', ledger: ledger({ status: 'cancelled', updatedAt: '2026-09-16T08:00:09.000Z' }) })
    )
    const { result } = renderHook(() =>
      useRunLedger({
        message: { id: 'msg-1', runLedger: stored },
        projectId: 'p1',
        conversationId: 'conv-1',
      })
    )
    await waitFor(() => expect(result.current.cancel).not.toBeNull())
    expect(patch).not.toHaveBeenCalled()
    await act(async () => {
      await result.current.cancel?.()
    })
    expect(patch).toHaveBeenCalledWith('conv-1', 'msg-1', {
      runLedger: expect.objectContaining({ status: 'cancelled' }),
    })
  })
})

describe('useRunLedger — adding a document while the run goes', () => {
  it('hands the document to the run through the read door and takes the ledger it answers', async () => {
    const withDoc = ledger({
      updatedAt: '2026-09-16T08:02:00.000Z',
      basis: [{ name: 'Nachtrag.pdf', loci: [] }],
    })
    vi.mocked(addRunDocument).mockResolvedValue(view({ ledger: withDoc }))

    const { result } = renderHook(() =>
      useRunLedger({ message: { id: 'msg-1', runLedger: ledger() }, projectId: 'p1' })
    )
    await waitFor(() => expect(result.current.addDocument).not.toBeNull())

    await act(async () => {
      await result.current.addDocument?.({ name: 'Nachtrag.pdf', shelf: 'project' })
    })

    expect(addRunDocument).toHaveBeenCalledWith('p1', RUN, { name: 'Nachtrag.pdf', shelf: 'project' })
    expect(result.current.ledger?.basis?.map((doc) => doc.name)).toEqual(['Nachtrag.pdf'])
  })

  it('keeps the API’s sentence for a restricted-folder refusal until the next try', async () => {
    const refusal = 'Eine genannte Unterlage liegt in einem Ordner mit eingeschränktem Zugriff …'
    vi.mocked(addRunDocument).mockRejectedValueOnce(new RunViewError(403, refusal, 'CONVERSATION_CONFINED'))

    const { result } = renderHook(() =>
      useRunLedger({ message: { id: 'msg-1', runLedger: ledger() }, projectId: 'p1' })
    )
    await waitFor(() => expect(result.current.addDocument).not.toBeNull())
    expect(result.current.addDocumentFailure).toBeNull()

    await act(async () => {
      await result.current.addDocument?.({ name: 'Abmahnung.pdf', shelf: 'project' })
    })
    expect(result.current.addDocumentFailure).toEqual({ message: refusal })

    vi.mocked(addRunDocument).mockResolvedValueOnce(view({ ledger: ledger() }))
    await act(async () => {
      await result.current.addDocument?.({ name: 'Einreichplan.pdf', shelf: 'project' })
    })
    expect(result.current.addDocumentFailure).toBeNull()
  })

  it('reports any other failure without the API’s wording, which is not written for the reader', async () => {
    vi.mocked(addRunDocument).mockRejectedValueOnce(new RunViewError(409, 'This run has already ended', 'CONFLICT'))

    const { result } = renderHook(() =>
      useRunLedger({ message: { id: 'msg-1', runLedger: ledger() }, projectId: 'p1' })
    )
    await waitFor(() => expect(result.current.addDocument).not.toBeNull())
    await act(async () => {
      await result.current.addDocument?.({ name: 'Einreichplan.pdf', shelf: 'project' })
    })
    expect(result.current.addDocumentFailure).toEqual({ message: null })
  })

  it('offers no addition once the run is over', () => {
    const { result } = renderHook(() =>
      useRunLedger({ message: { id: 'msg-1', runLedger: ledger({ status: 'done' }) }, projectId: 'p1' })
    )
    expect(result.current.addDocument).toBeNull()
  })
})
