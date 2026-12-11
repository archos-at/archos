import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import type { RevisionChangesResponse } from '@/lib/drawing-reviews/changes-wire'
import { changeRow, changesResponse, comparisonRow } from '../lib/revision-change-list.fixtures'
import { PENDING_READ_MS, PENDING_WAIT_MS, useRevisionChanges } from './use-revision-changes'

const served = vi.hoisted(() => ({
  reads: 0,
  next: null as RevisionChangesResponse | null,
  of: {} as Record<string, () => Promise<RevisionChangesResponse>>,
}))
vi.mock('@/lib/drawing-reviews/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/drawing-reviews/client')>()),
  readRevisionChanges: async (documentId: string) => {
    served.reads += 1
    const own = served.of[documentId]
    return own ? own() : served.next
  },
}))

const room = { onAnnotationsChanged: () => () => {}, peerId: 'peer-1' }
const NOTHING_YET = changesResponse([], [])
const COMPARISON_P95_MS = 180_000

const settle = () => act(async () => {})
const wait = (ms: number) =>
  act(async () => {
    vi.advanceTimersByTime(ms)
  })

async function linked() {
  const hook = renderHook(() => useRevisionChanges({ documentId: 'doc-1', enabled: true, room }))
  await settle()
  act(() => hook.result.current.awaitComparison())
  await settle()
  return hook
}

beforeEach(() => {
  vi.useFakeTimers()
  served.reads = 0
  served.next = NOTHING_YET
  served.of = {}
})
afterEach(() => vi.useRealTimers())

describe('waiting for the comparison a „Ja" started', () => {
  it('keeps reading past the comparison’s 3-minute p95, then stops and says it is overdue', async () => {
    const { result } = await linked()
    const before = served.reads

    await wait(COMPARISON_P95_MS)
    expect(result.current.awaiting).toBe(true)
    expect(served.reads - before).toBe(COMPARISON_P95_MS / PENDING_READ_MS)

    await wait(PENDING_WAIT_MS - COMPARISON_P95_MS)
    expect(result.current.awaiting).toBe(false)
    expect(result.current.overdue).toBe(true)

    const stopped = served.reads
    await wait(60_000)
    expect(served.reads).toBe(stopped)
  })

  it('shows a comparison that arrives after it stopped waiting, and is no longer overdue', async () => {
    const { result } = await linked()
    await wait(PENDING_WAIT_MS)
    expect(result.current.overdue).toBe(true)

    served.next = changesResponse([comparisonRow(1)], [])
    await act(async () => {
      await result.current.refresh()
    })

    expect(result.current.overdue).toBe(false)
    expect(result.current.state).not.toBe('none')
  })
})

describe('a read for a plan the view no longer shows', () => {
  it('never takes the place of the plan shown now, nor holds back that plan\'s own read', async () => {
    const forB = changesResponse([comparisonRow(1)], [changeRow('chg-b')])
    let giveB: (changes: RevisionChangesResponse) => void = () => {}
    served.of = {
      'doc-a': async () => changesResponse([comparisonRow(1)], [changeRow('chg-a')]),
      'doc-b': () => new Promise((resolve) => (giveB = resolve)),
    }
    const { result, rerender } = renderHook(({ documentId }) => useRevisionChanges({ documentId, enabled: true, room }), {
      initialProps: { documentId: 'doc-a' },
    })
    await settle()
    const refreshA = result.current.refresh
    rerender({ documentId: 'doc-b' })
    await settle()

    await act(async () => {
      await refreshA()
    })
    await act(async () => giveB(forB))
    expect(result.current.changes).toBe(forB)

    await act(async () => {
      await refreshA()
    })
    expect(result.current.changes).toBe(forB)
  })
})
