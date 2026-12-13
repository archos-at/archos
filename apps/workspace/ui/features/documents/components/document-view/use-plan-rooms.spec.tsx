import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@/test-utils'
import { NO_ROOM_TOTALS, roomTotals } from '@/lib/document-rooms/room-facts'
import type { RoomPageView, RoomsListResponse } from '@/lib/document-rooms/wire'
import { KITCHEN, LIVING, measurement, read, room, square } from './plan-rooms.fixtures'
import { usePlanRooms } from './use-plan-rooms'

vi.mock('@/lib/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/posthog')>()),
  capturePosthog: vi.fn(),
}))
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn() }) }))

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const REVIEW = { tool: 'select' as const, draft: null, selectedId: null, select: () => {}, setDraft: () => {} }
const SEE_PASSED_MS = 500

const json = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, json: async () => body }) as Response

const listing = (pages: RoomPageView[], versionId = 'ver-1'): Response =>
  json({ versionId, nextCursor: null, canCorrect: true, pages, totals: roomTotals(pages) } satisfies RoomsListResponse)

function later<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

/** Answers each request with `answer`, and records it as `METHOD url`. */
function api(answer: (method: string, url: string) => Response | Promise<Response>): string[] {
  const sent: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const method = init?.method ?? 'GET'
    sent.push(`${method} ${url}`)
    return answer(method, url)
  })
  return sent
}

interface Props {
  documentId: string
  enabled?: boolean
  calibrations?: { id: string }[]
}

function planRooms(initialProps: Props) {
  return renderHook(
    ({ documentId, enabled = true, calibrations = [] }: Props) =>
      usePlanRooms({
        documentId,
        enabled,
        review: REVIEW,
        calibrations,
        me: 'user_me',
        narrow: false,
        details: () => {},
        planFocus: null,
      }),
    { initialProps }
  )
}

const pass = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)))
const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const MINUTE = 60_000

const failed = (page: number, retryIn: number | null): RoomPageView => ({
  ...read([], page),
  state: 'failed',
  reason: 'The engine is away',
  retryAt: retryIn === null ? null : new Date(Date.now() + retryIn).toISOString(),
})

/** Keeps each page as the last read left it; `reading(page, n)` answers the n-th read of a page, counted from 1, and a list waits for `listed`. */
function server(
  reading: (page: number, n: number) => RoomPageView | Promise<RoomPageView>,
  listed: () => Promise<unknown> = async () => {}
): string[] {
  const stored = new Map<number, RoomPageView>()
  const reads: string[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, 'http://test')
    if (init?.method !== 'POST') {
      await listed()
      const page = Number(url.searchParams.get('page'))
      const shown = stored.get(page)
      return listing(shown ? [shown] : [])
    }
    const { page, trigger } = JSON.parse(String(init.body)) as { page: number; trigger: string }
    reads.push(`${page} ${trigger}`)
    const view = await reading(page, reads.filter((sent) => sent.startsWith(`${page} `)).length)
    stored.set(page, view)
    return listing([view])
  })
  return reads
}

describe('the rooms of one document', () => {
  it('drops a correction that answers after another document opened', async () => {
    const patched = later<Response>()
    const sent = api((method, url) => {
      if (method === 'PATCH') return patched.promise
      return url.startsWith('/api/documents/doc-2/') ? listing([read([LIVING])], 'ver-2') : listing([read([KITCHEN])])
    })
    const { result, rerender } = planRooms({ documentId: 'doc-1' })
    act(() => result.current.see(1))
    await waitFor(() => expect(result.current.pageOf(1)?.rooms).toHaveLength(1))

    act(() => result.current.correct(KITCHEN, square(0.05, 0.1, 0.3)))
    rerender({ documentId: 'doc-2' })
    act(() => result.current.see(1))
    await waitFor(() => expect(result.current.pageOf(1)?.rooms.map((shown) => shown.id)).toEqual(['room-2']))

    const before = sent.length
    patched.resolve(json({ room: { ...KITCHEN, revision: 2 } }))
    await pass(50)
    expect(sent.slice(before)).toEqual([])
    expect(result.current.pageOf(1)?.rooms.map((shown) => shown.id)).toEqual(['room-2'])
    expect(result.current.saving).toBeNull()
  })

  it('shows no rooms, totals or corrections while an older revision is on the stage, and reads them again back on the current one', async () => {
    const sent = api(() => listing([read([KITCHEN])]))
    const { result, rerender } = planRooms({ documentId: 'doc-1' })
    act(() => result.current.see(1))
    await waitFor(() => expect(result.current.pageOf(1)?.rooms).toHaveLength(1))
    act(() => result.current.select(KITCHEN))

    rerender({ documentId: 'doc-1', enabled: false })
    expect(result.current.pages).toEqual([])
    expect(result.current.pageOf(1)).toBeNull()
    expect(result.current.selected).toBeNull()
    expect(result.current.canCorrect).toBe(false)
    expect(result.current.totals).toEqual(NO_ROOM_TOTALS)

    rerender({ documentId: 'doc-1', enabled: true })
    await waitFor(() => expect(result.current.pageOf(1)?.rooms).toHaveLength(1))
    expect(sent.filter((call) => call.startsWith('GET'))).toHaveLength(2)
  })

  it('reads a page once more when its scale was set while the page was read', async () => {
    const first = later<Response>()
    let reads = 0
    api((method) => {
      if (method !== 'POST') return listing([])
      reads += 1
      return reads === 1 ? first.promise : listing([read([KITCHEN])])
    })
    const { result, rerender } = planRooms({ documentId: 'doc-1' })
    act(() => result.current.see(1))
    await waitFor(() => expect(reads).toBe(1))

    rerender({ documentId: 'doc-1', calibrations: [{ id: 'cal-1' }] })
    await pass(SEE_PASSED_MS)
    first.resolve(listing([{ ...read([KITCHEN]), stale: true }]))
    await waitFor(() => expect(reads).toBe(2))
    await waitFor(() => expect(result.current.pageOf(1)?.stale).toBe(false))
  })

  it('reads a failed page again at its retry time while it stays in view, and forgets that once unmounted', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const reads = server((page, n) => (n === 2 ? read([KITCHEN]) : failed(page, (n === 1 ? 1 : 5) * MINUTE)))
    const { result, unmount } = planRooms({ documentId: 'doc-1' })
    act(() => result.current.see(1))
    await waitFor(() => expect(result.current.pageOf(1)?.state).toBe('failed'))

    await advance(MINUTE - 1000)
    expect(reads).toEqual(['1 opened'])
    await advance(5000)
    await waitFor(() => expect(result.current.pageOf(1)?.rooms).toHaveLength(1))
    expect(reads).toEqual(['1 opened', '1 opened'])

    act(() => result.current.retry(1))
    await waitFor(() => expect(result.current.pageOf(1)?.state).toBe('failed'))
    const before = vi.mocked(fetch).mock.calls.length
    unmount()
    await advance(10 * MINUTE)
    expect(vi.mocked(fetch).mock.calls.length).toBe(before)
  })

  it('reads a failed page neither before its retry time nor after it left the view, but on the next look once the time passed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const reads = server((page, n) => (page === 1 && n === 1 ? failed(1, MINUTE) : read([KITCHEN], page)))
    const { result } = planRooms({ documentId: 'doc-1' })
    act(() => result.current.see(1))
    await waitFor(() => expect(result.current.pageOf(1)?.state).toBe('failed'))

    act(() => result.current.see(1))
    await advance(SEE_PASSED_MS)
    expect(reads).toEqual(['1 opened'])

    act(() => result.current.see(2))
    await waitFor(() => expect(result.current.pageOf(2)?.state).toBe('read'))
    await advance(2 * MINUTE)
    expect(reads).toEqual(['1 opened', '2 opened'])

    act(() => result.current.see(1))
    await waitFor(() => expect(result.current.pageOf(1)?.state).toBe('read'))
    expect(reads).toEqual(['1 opened', '2 opened', '1 opened'])
  })

  it('reads a failed page at once when a person presses „Erneut lesen“, long before its retry time', async () => {
    const pressed = later<RoomPageView>()
    const reads = server((page, n) => (n === 1 ? failed(page, 30 * MINUTE) : pressed.promise))
    const { result } = planRooms({ documentId: 'doc-1' })
    act(() => result.current.see(1))
    await waitFor(() => expect(result.current.pageOf(1)?.state).toBe('failed'))

    act(() => result.current.retry(1))
    await waitFor(() => expect(reads).toEqual(['1 opened', '1 retry']))
    expect(result.current.reading.has(1)).toBe(true)
    pressed.resolve(read([KITCHEN]))
    await waitFor(() => expect(result.current.pageOf(1)?.rooms).toHaveLength(1))
    expect(result.current.reading.size).toBe(0)
    expect(reads).toEqual(['1 opened', '1 retry'])
  })

  it('keeps a press that comes while the page is being looked up, and reads it once that ends', async () => {
    let gate: Promise<unknown> = Promise.resolve()
    const reads = server((page, n) => (n === 1 ? failed(page, 30 * MINUTE) : read([KITCHEN])), () => gate)
    const { result } = planRooms({ documentId: 'doc-1' })
    act(() => result.current.see(1))
    await waitFor(() => expect(result.current.pageOf(1)?.state).toBe('failed'))

    const listing = later<void>()
    gate = listing.promise
    act(() => result.current.see(1))
    await pass(SEE_PASSED_MS)
    act(() => result.current.retry(1))
    listing.resolve()
    await waitFor(() => expect(result.current.pageOf(1)?.rooms).toHaveLength(1))
    expect(reads).toEqual(['1 opened', '1 retry'])
  })

  it('waits twice as long each time the server still refuses a page at the retry time it named', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let named: RoomPageView | null = null
    const reads = server((page, n) => {
      named ??= failed(page, MINUTE)
      return n < 4 ? named : read([KITCHEN])
    })
    const { result } = planRooms({ documentId: 'doc-1' })
    act(() => result.current.see(1))
    await waitFor(() => expect(result.current.pageOf(1)?.state).toBe('failed'))

    await advance(MINUTE + 1500)
    await waitFor(() => expect(reads).toHaveLength(2))
    await advance(4000)
    expect(reads).toHaveLength(2)
    await advance(2500)
    await waitFor(() => expect(reads).toHaveLength(3))
    await advance(12_500)
    await waitFor(() => expect(result.current.pageOf(1)?.state).toBe('read'))
    expect(reads).toHaveLength(4)
  })

  it('draws no scale from the rooms of a page read before its scale changed', async () => {
    const estimated = (value: number) => measurement(value, { scaleState: 'estimated' })
    const offByScale = [
      room({ measurement: estimated(20), printedArea: '20,52 m²' }),
      room({ id: 'room-2', points: square(0.5, 0.1, 0.4), measurement: estimated(30), printedArea: '30,79 m²' }),
      room({ id: 'room-3', points: square(0.1, 0.6, 0.2), measurement: estimated(12), printedArea: '12,31 m²' }),
    ]
    api((method) => (method === 'POST' ? later<Response>().promise : listing([{ ...read(offByScale), stale: true }])))
    const { result } = planRooms({ documentId: 'doc-1' })
    act(() => result.current.see(1))
    await waitFor(() => expect(result.current.pageOf(1)?.stale).toBe(true))
    expect(result.current.doubtOn(1)).toEqual({ kind: 'sure' })
  })

  it('brings a room without an outline into view at its label', () => {
    api(() => listing([]))
    const { result } = planRooms({ documentId: 'doc-1' })
    act(() => result.current.show(room({ points: [], labelAt: [0.6, 0.7], measurement: null })))
    expect(result.current.focus).toMatchObject({ page: 1, x: 0.6, y: 0.7 })
  })
})

describe('Escape on an opened room', () => {
  it('lays down a room the plan draws with one press, and takes no press for one it does not draw', async () => {
    api(() => listing([read([KITCHEN])]))
    const { result, rerender } = planRooms({ documentId: 'doc-1' })
    act(() => result.current.see(1))
    await waitFor(() => expect(result.current.pageOf(1)?.rooms).toHaveLength(1))

    act(() => result.current.select(KITCHEN))
    let stepped = false
    act(() => {
      stepped = result.current.stepBack()
    })
    expect(stepped).toBe(true)
    expect(result.current.selected).toBeNull()

    act(() => result.current.select(KITCHEN))
    rerender({ documentId: 'doc-1', enabled: false })
    expect(result.current.selected).toBeNull()
    act(() => {
      stepped = result.current.stepBack()
    })
    expect(stepped).toBe(false)
  })
})
