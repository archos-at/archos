import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { DetectedRoom, KeepRoomsResponse, MeasureResponse, TapeRooms } from '@/lib/drawing-tape/wire'
import { useDetectedRooms, type RoomsKeep, type RoomsMeasure } from './use-detected-rooms'

const room = (x: number): DetectedRoom => ({
  points: [[x, 0.1], [x + 0.1, 0.1], [x + 0.1, 0.2]],
  labelAt: [x + 0.05, 0.15],
  stamp: [],
  printedArea: null,
  stampsInside: 0,
})

const found = (count: number, versionId = 'ver_1'): TapeRooms => ({
  rooms: Array.from({ length: count }, (_, index) => room(index / 1000)),
  scales: [{ ratio: 100, basis: 'x' }],
  capped: false,
  versionId,
})

const KEPT: KeepRoomsResponse = { kept: 1, annotationIds: ['a'], skipped: [] }

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

function setup(measure: RoomsMeasure, keepRooms: RoomsKeep = vi.fn(async () => KEPT), afterKeep?: () => unknown) {
  return renderHook(
    ({ documentId }) => useDetectedRooms({ documentId, available: true, canKeep: true, measure, keepRooms, afterKeep }),
    { initialProps: { documentId: 'doc_a' } }
  )
}

describe('useDetectedRooms', () => {
  it('lists the rooms only when asked, and hiding the list keeps the rooms the sheet reads', async () => {
    const hook = setup(vi.fn(async () => ({ rooms: found(2) })))
    act(() => hook.result.current.detect(1))
    await waitFor(() => expect(hook.result.current.phase).toBe('found'))
    expect(hook.result.current.listed).toBe(false)

    act(() => hook.result.current.request())
    expect(hook.result.current.listed).toBe(true)

    act(() => hook.result.current.hide())
    expect(hook.result.current.listed).toBe(false)
    expect(hook.result.current.found?.rooms).toHaveLength(2)
  })

  it('forgets the rooms of a document once another one is shown, and drops its detection still on its way', async () => {
    const late = deferred<MeasureResponse>()
    const measure = vi.fn<RoomsMeasure>(async () => ({ rooms: found(2) }))
    measure.mockImplementationOnce(() => late.promise)
    const hook = setup(measure)

    act(() => hook.result.current.detect(3))
    hook.rerender({ documentId: 'doc_b' })
    await act(async () => late.resolve({ rooms: found(2) }))

    expect(hook.result.current.phase).toBe('idle')
    expect(hook.result.current.found).toBeNull()
    expect(hook.result.current.page).toBeNull()
    await expect(hook.result.current.keep([{ index: 0, body: 'x' }])).resolves.toBeNull()
  })

  it('keeps every room of a page in one call, each bound to where it was seen and to the version detected', async () => {
    const keepRooms = vi.fn<RoomsKeep>(async () => KEPT)
    const hook = setup(vi.fn(async () => ({ rooms: found(300) })), keepRooms)
    act(() => hook.result.current.detect(1))
    await waitFor(() => expect(hook.result.current.phase).toBe('found'))

    const bodies = Array.from({ length: 300 }, (_, index) => ({ index, body: `Room ${index + 1}` }))
    await act(async () => {
      await hook.result.current.keep(bodies)
    })

    expect(keepRooms).toHaveBeenCalledTimes(1)
    const [, body] = keepRooms.mock.calls[0]
    expect(body.versionId).toBe('ver_1')
    expect(body.rooms).toHaveLength(300)
    expect(body.rooms[2]).toEqual({ index: 2, at: found(300).rooms[2].labelAt, body: 'Room 3' })
  })

  it('reports a saved keep as kept when the refresh after it fails', async () => {
    const afterKeep = vi.fn(async () => {
      throw new Error('list down')
    })
    const hook = setup(vi.fn(async () => ({ rooms: found(1) })), vi.fn(async () => KEPT), afterKeep)
    act(() => hook.result.current.detect(1))
    await waitFor(() => expect(hook.result.current.phase).toBe('found'))

    let kept: KeepRoomsResponse | null = null
    await act(async () => {
      kept = await hook.result.current.keep([{ index: 0, body: 'x' }])
    })

    expect(afterKeep).toHaveBeenCalledTimes(1)
    expect(kept).toEqual(KEPT)
    expect(hook.result.current.keeping).toBe(false)
  })

  it('sends one keep while one is on its way', async () => {
    const pending = deferred<KeepRoomsResponse>()
    const keepRooms = vi.fn<RoomsKeep>(() => pending.promise)
    const hook = setup(vi.fn(async () => ({ rooms: found(1) })), keepRooms)
    act(() => hook.result.current.detect(1))
    await waitFor(() => expect(hook.result.current.phase).toBe('found'))

    let first: Promise<KeepRoomsResponse | null> = Promise.resolve(null)
    act(() => {
      first = hook.result.current.keep([{ index: 0, body: 'x' }])
    })
    await expect(hook.result.current.keep([{ index: 0, body: 'x' }])).resolves.toBeNull()
    await act(async () => pending.resolve(KEPT))

    await expect(first).resolves.toEqual(KEPT)
    expect(keepRooms).toHaveBeenCalledTimes(1)
  })
})
