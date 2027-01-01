import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { RequestError } from '@/lib/api/json-client'
import type { MeasureRequest, MeasureResponse, TapeMeasurement } from '@/lib/drawing-tape/wire'
import type { SnapTargets } from '@/lib/drawing-tape/snap-wire'
import { TARGETS_RETRY_MS, useSheetTape, type TapeMeasure, type TapeTargets } from './use-sheet-tape'

const SIZE = { width: 1000, height: 1000 }

const TARGETS: SnapTargets = {
  documentId: 'doc_1',
  versionId: 'ver_1',
  page: 1,
  widthPt: 1000,
  heightPt: 1000,
  widthMm: 420,
  heightMm: 297,
  rotation: 0,
  scan: false,
  vertices: [0.5, 0.5, 0.2, 0.2],
  segments: [0.1, 0.8, 0.9, 0.8],
  totalSegments: 1,
  truncated: false,
  scales: [
    {
      region: null,
      state: 'verified',
      source: 'calibration',
      metresPerShare: [10, 10],
      ratio: 100,
    },
  ],
}

const reading = (overrides: Partial<TapeMeasurement> = {}): TapeMeasurement => ({
  quantity: 'length',
  value: 3,
  unit: 'm',
  low: 2.98,
  high: 3.02,
  provenance: 'vector_verified',
  scaleState: 'verified',
  scaleRatio: 100,
  printed: null,
  verdict: null,
  reasons: [],
  points: [],
  ...overrides,
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

function setup({
  measure = vi.fn<TapeMeasure>(async () => ({ measurement: reading() })),
  targets = vi.fn<TapeTargets>(async () => TARGETS),
  active = true,
  available = true,
}: { measure?: TapeMeasure; targets?: TapeTargets; active?: boolean; available?: boolean } = {}) {
  const hook = renderHook(
    ({ active: on }) => useSheetTape({ documentId: 'doc_1', available, active: on, measure, targets }),
    { initialProps: { active } }
  )
  const tape = () => hook.result.current
  const loadPage = async (page = 1) => {
    act(() => tape().pointer(page, [0.01, 0.01], SIZE))
    await waitFor(() => expect(tape().scaleOf(page)).not.toBeNull())
  }
  const click = (at: [number, number], page = 1) => act(() => tape().add(page, at, SIZE))
  const finish = () => act(() => tape().finish())
  return { hook, tape, measure, targets, loadPage, click, finish }
}

describe('the tape snapping points on a sheet', () => {
  it('drops the targets of the sheet left behind when they answer after those of the one shown', async () => {
    const first = deferred<SnapTargets>()
    const targets = vi.fn<TapeTargets>((documentId) =>
      documentId === 'doc_1' ? first.promise : Promise.resolve({ ...TARGETS, documentId })
    )
    const hook = renderHook(({ id }) => useSheetTape({ documentId: id, available: true, active: true, targets }), {
      initialProps: { id: 'doc_1' },
    })
    act(() => hook.result.current.load(1))
    hook.rerender({ id: 'doc_2' })
    act(() => hook.result.current.load(1))
    await waitFor(() => expect(hook.result.current.targetsOf(1)?.documentId).toBe('doc_2'))

    await act(async () => first.resolve(TARGETS))

    expect(hook.result.current.targetsOf(1)?.documentId).toBe('doc_2')
  })

  it('asks the page for its snap targets once, and places the first point free until they are there', async () => {
    const t = setup()
    t.click([0.505, 0.505])
    expect(t.tape().points).toEqual([[0.505, 0.505]])
    expect(t.tape().kinds).toEqual(['free'])
    await waitFor(() => expect(t.tape().scaleOf(1)).not.toBeNull())
    act(() => t.tape().pointer(1, [0.3, 0.3], SIZE))
    expect(t.targets).toHaveBeenCalledTimes(1)
    expect(t.targets).toHaveBeenCalledWith('doc_1', 1)
  })

  it('asks again for a page that failed only after a pause, however often the pointer moves', async () => {
    vi.useFakeTimers()
    try {
      const t = setup({ targets: vi.fn<TapeTargets>(async () => Promise.reject(new Error('502'))) })
      const move = () => act(async () => t.tape().pointer(1, [0.3, 0.3], SIZE))
      for (let i = 0; i < 30; i += 1) await move()
      expect(t.targets).toHaveBeenCalledTimes(1)

      await act(async () => vi.advanceTimersByTime(TARGETS_RETRY_MS))
      await move()

      expect(t.targets).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('snaps to a corner within reach, then to an edge, and leaves a point far from both free', async () => {
    const t = setup({ measure: vi.fn<TapeMeasure>(() => new Promise(() => {})) })
    await t.loadPage()
    t.click([0.505, 0.506])
    t.click([0.4, 0.805])
    t.click([0.7, 0.4])
    expect(t.tape().points[0]).toEqual([0.5, 0.5])
    expect(t.tape().points[1][0]).toBeCloseTo(0.4)
    expect(t.tape().points[1][1]).toBeCloseTo(0.8)
    expect(t.tape().points[2]).toEqual([0.7, 0.4])
    expect(t.tape().kinds).toEqual(['vertex', 'edge', 'free'])
  })

  it('places a point exactly where it is put when the snap is overridden, hover included', async () => {
    const t = setup({ measure: vi.fn<TapeMeasure>(() => new Promise(() => {})) })
    await t.loadPage()
    act(() => t.tape().pointer(1, [0.198, 0.203], SIZE, true))
    expect(t.tape().hover).toEqual({ page: 1, at: [0.198, 0.203], kind: 'free' })
    act(() => t.tape().add(1, [0.198, 0.203], SIZE, true))
    expect(t.tape().points).toEqual([[0.198, 0.203]])
    expect(t.tape().kinds).toEqual(['free'])
  })

  it('shows the hover snapped, and drops it when the pointer leaves', async () => {
    const t = setup()
    await t.loadPage()
    act(() => t.tape().pointer(1, [0.198, 0.203], SIZE))
    expect(t.tape().hover).toEqual({ page: 1, at: [0.2, 0.2], kind: 'vertex' })
    act(() => t.tape().pointer(1, null, SIZE))
    expect(t.tape().hover).toBeNull()
  })

  it('ignores clicks while the tool is not in hand', async () => {
    const t = setup({ active: false })
    t.click([0.3, 0.3])
    expect(t.tape().points).toEqual([])
    expect(t.tape().active).toBe(false)
  })

  it('is never active where measuring is not offered', () => {
    const t = setup({ available: false })
    expect(t.tape().available).toBe(false)
    expect(t.tape().active).toBe(false)
  })
})

describe('two clicks make a length', () => {
  it('waits after the second point, and asks the engine for the length once it is finished', async () => {
    const t = setup()
    await t.loadPage()
    t.click([0.2, 0.2])
    expect(t.tape().canFinish).toBe(false)
    t.click([0.5, 0.5])
    expect(t.tape().phase).toBe('placing')
    expect(t.measure).not.toHaveBeenCalled()
    expect(t.tape().canFinish).toBe(true)
    t.finish()
    expect(t.tape().phase).toBe('measuring')
    await waitFor(() => expect(t.tape().phase).toBe('measured'))
    expect(t.measure).toHaveBeenCalledWith('doc_1', {
      page: 1,
      operation: 'distance',
      points: [
        [0.2, 0.2],
        [0.5, 0.5],
      ],
    })
    expect(t.tape().reading).toEqual(reading())
    expect(t.tape().points).toHaveLength(2)
  })

  it('ends with a double click: the second click on the same point adds nothing', async () => {
    const t = setup()
    await t.loadPage()
    t.click([0.1, 0.1])
    t.click([0.4, 0.1])
    t.click([0.4001, 0.1])
    t.finish()
    await waitFor(() => expect(t.tape().phase).toBe('measured'))
    expect(vi.mocked(t.measure).mock.calls[0]?.[1]).toMatchObject({ operation: 'distance', points: [[0.1, 0.1], [0.4, 0.1]] })
  })

  it('shows a provisional length while placing and while the engine measures, never once measured', async () => {
    const pending = deferred<MeasureResponse>()
    const t = setup({ measure: vi.fn<TapeMeasure>(() => pending.promise) })
    await t.loadPage()
    t.click([0.1, 0.1])
    act(() => t.tape().pointer(1, [0.7, 0.1], SIZE))
    expect(t.tape().provisional).toEqual({ value: expect.closeTo(6), unit: 'm' })
    act(() => t.tape().pointer(1, [0.4, 0.1], SIZE))
    expect(t.tape().provisional).toEqual({ value: expect.closeTo(3), unit: 'm' })
    t.click([0.4, 0.1])
    expect(t.tape().provisional?.unit).toBe('m')
    expect(t.tape().provisional?.value).toBeCloseTo(3)
    t.finish()
    expect(t.tape().provisional?.value).toBeCloseTo(3)
    await act(async () => pending.resolve({ measurement: reading() }))
    expect(t.tape().provisional).toBeNull()
  })

  it('carries the line on to the resting pointer as its next leg, and back to the placed length once it leaves', async () => {
    const t = setup()
    await t.loadPage()
    t.click([0.1, 0.1])
    t.click([0.4, 0.1])
    act(() => t.tape().pointer(1, [0.4, 0.5], SIZE))
    expect(t.tape().provisional).toEqual({ value: expect.closeTo(7), unit: 'm' })
    act(() => t.tape().pointer(1, null, SIZE))
    expect(t.tape().provisional).toEqual({ value: expect.closeTo(3), unit: 'm' })
  })

  it('measures on the sheet in its millimetres when the page has no scale, never asking the engine', async () => {
    const t = setup({ targets: vi.fn<TapeTargets>(async () => ({ ...TARGETS, scales: [] })) })
    await t.loadPage()
    t.click([0.1, 0.1])
    t.click([0.4, 0.1])
    expect(t.tape().onSheet).toBe(true)
    expect(t.tape().doubtful).toBe(false)
    expect(t.tape().provisional).toEqual({ value: expect.closeTo(0.126), unit: 'm' })
    t.finish()
    expect(t.tape().phase).toBe('measured')
    expect(t.tape().provisional?.value).toBeCloseTo(0.126)
    expect(t.measure).not.toHaveBeenCalled()
  })

  it('keeps the engine refusal and no reading', async () => {
    const noNumber = {
      code: 'uncalibrated' as const,
      reason: 'Kein Maßstab',
      remedy: 'Maßstab setzen',
      scaleState: null,
      candidates: [],
    }
    const t = setup({ measure: vi.fn<TapeMeasure>(async () => ({ noNumber })) })
    await t.loadPage()
    t.click([0.2, 0.2])
    t.click([0.5, 0.5])
    t.finish()
    await waitFor(() => expect(t.tape().phase).toBe('refused'))
    expect(t.tape().refusal).toEqual(noNumber)
    expect(t.tape().reading).toBeNull()
  })

  it('reads a 422 as a refusal and any other failure as failed', async () => {
    const refusing = setup({
      measure: vi.fn<TapeMeasure>(async () => Promise.reject(new RequestError(422, 'X', 'no'))),
    })
    refusing.click([0.2, 0.2])
    refusing.click([0.5, 0.5])
    refusing.finish()
    await waitFor(() => expect(refusing.tape().phase).toBe('refused'))
    expect(refusing.tape().refusal).toBeNull()

    const broken = setup({
      measure: vi.fn<TapeMeasure>(async () => Promise.reject(new TypeError('network'))),
    })
    broken.click([0.2, 0.2])
    broken.click([0.5, 0.5])
    broken.finish()
    await waitFor(() => expect(broken.tape().phase).toBe('failed'))
  })

  it('drops an answer that comes back after the mode changed', async () => {
    const pending = deferred<MeasureResponse>()
    const t = setup({ measure: vi.fn<TapeMeasure>(() => pending.promise) })
    t.click([0.2, 0.2])
    t.click([0.5, 0.5])
    t.finish()
    act(() => t.tape().setMode('room'))
    await act(async () => pending.resolve({ measurement: reading() }))
    expect(t.tape().phase).toBe('placing')
    expect(t.tape().reading).toBeNull()
    expect(t.tape().mode).toBe('room')
  })

  it('lets the value go when the next measurement starts', async () => {
    const t = setup()
    await t.loadPage()
    t.click([0.2, 0.2])
    t.click([0.5, 0.5])
    t.finish()
    await waitFor(() => expect(t.tape().phase).toBe('measured'))
    t.click([0.7, 0.4])
    expect(t.tape().phase).toBe('placing')
    expect(t.tape().reading).toBeNull()
    expect(t.tape().points).toEqual([[0.7, 0.4]])
  })

  it('clears when the tool is put down', () => {
    const t = setup()
    t.click([0.2, 0.2])
    t.hook.rerender({ active: false })
    expect(t.tape().points).toEqual([])
  })
})

describe('more points make a longer line, and closing it makes an area', () => {
  it('goes on as a line past the second point, with each leg, and measures its whole length when finished', async () => {
    const measure = vi.fn<TapeMeasure>(async () => ({ measurement: reading({ value: 6 }) }))
    const t = setup({ measure })
    await t.loadPage()
    t.click([0.6, 0.1])
    t.click([0.9, 0.1])
    t.click([0.9, 0.4])
    expect(t.tape().provisional).toEqual({ value: expect.closeTo(6), unit: 'm' })
    expect(t.tape().legs).toEqual([expect.closeTo(3), expect.closeTo(3)])
    expect(t.tape().closed).toBe(false)
    t.finish()
    await waitFor(() => expect(t.tape().phase).toBe('measured'))
    expect(measure.mock.calls[0][1]).toEqual<MeasureRequest>({
      page: 1,
      operation: 'path',
      points: [
        [0.6, 0.1],
        [0.9, 0.1],
        [0.9, 0.4],
      ],
    })
  })

  it('shows the area while the pointer rests on the first point, and measures it when closed by hand', async () => {
    const measure = vi.fn<TapeMeasure>(async () => ({ measurement: reading({ unit: 'm2', value: 4.5 }) }))
    const t = setup({ measure })
    await t.loadPage()
    t.click([0.6, 0.1])
    t.click([0.9, 0.1])
    expect(t.tape().canClose).toBe(false)
    t.click([0.9, 0.4])
    act(() => t.tape().pointer(1, [0.603, 0.102], SIZE))
    expect(t.tape().hover).toMatchObject({ at: [0.6, 0.1], closing: true })
    expect(t.tape().provisional).toEqual({ value: expect.closeTo(4.5), unit: 'm2' })
    expect(t.tape().canClose).toBe(true)
    act(() => t.tape().close())
    expect(t.tape().closed).toBe(true)
    await waitFor(() => expect(t.tape().phase).toBe('measured'))
    expect(measure.mock.calls[0][1]).toMatchObject({ operation: 'area' })
  })

  it('measures a dragged rectangle as an area, showing it while dragged, and drops a flat one', async () => {
    const measure = vi.fn<TapeMeasure>(async () => ({ measurement: reading({ unit: 'm2', value: 12 }) }))
    const t = setup({ measure })
    await t.loadPage()
    act(() => t.tape().stretch(1, [0.6, 0.1], [0.9, 0.4], SIZE, true, false))
    expect(t.tape().closed).toBe(true)
    expect(t.tape().provisional).toEqual({ value: expect.closeTo(9), unit: 'm2' })
    expect(t.tape().legs).toEqual([3, 3, 3, 3].map((leg) => expect.closeTo(leg)))
    expect(measure).not.toHaveBeenCalled()
    act(() => t.tape().stretch(1, [0.6, 0.1], [0.9, 0.5], SIZE, true, true))
    await waitFor(() => expect(t.tape().phase).toBe('measured'))
    expect(measure.mock.calls[0][1]).toEqual<MeasureRequest>({
      page: 1,
      operation: 'area',
      points: [
        [0.6, 0.1],
        [0.9, 0.1],
        [0.9, 0.5],
        [0.6, 0.5],
      ],
    })
    act(() => t.tape().stretch(1, [0.2, 0.2], [0.201, 0.6], SIZE, true, true))
    expect([t.tape().points, t.tape().phase]).toEqual([[], 'placing'])
  })

  it('ends an area by clicking near its first point', async () => {
    const measure = vi.fn<TapeMeasure>(async () => ({ measurement: reading({ unit: 'm2', value: 9 }) }))
    const t = setup({ measure })
    await t.loadPage()
    t.click([0.6, 0.1])
    t.click([0.9, 0.1])
    t.click([0.9, 0.4])
    t.click([0.604, 0.103])
    await waitFor(() => expect(t.tape().phase).toBe('measured'))
    expect(measure.mock.calls[0][1]).toMatchObject({ operation: 'area' })
    expect(t.tape().points).toHaveLength(3)
  })

  it('starts over on another page instead of joining the two', async () => {
    const t = setup()
    t.click([0.1, 0.1])
    t.click([0.3, 0.3], 2)
    expect(t.tape().page).toBe(2)
    expect(t.tape().points).toEqual([[0.3, 0.3]])
  })
})

describe('the scale in doubt', () => {
  const estimated = { ...TARGETS, scales: [{ ...TARGETS.scales[0], state: 'estimated' as const, source: 'scale_note' as const }] }

  it('is not in doubt on a confirmed scale', async () => {
    const t = setup()
    await t.loadPage()
    t.click([0.1, 0.1])
    t.click([0.4, 0.1])
    expect(t.tape().doubtful).toBe(false)
  })

  it('doubts a live value on a scale read from the drawing', async () => {
    const t = setup({ targets: vi.fn<TapeTargets>(async () => estimated) })
    await t.loadPage()
    t.click([0.1, 0.1])
    t.click([0.4, 0.1])
    expect(t.tape().doubtful).toBe(true)
  })

  it('doubts a reading on an estimated scale, never one read off a printed figure', async () => {
    const doubted = setup({
      measure: vi.fn<TapeMeasure>(async () => ({ measurement: reading({ provenance: 'vector_estimated', scaleState: 'estimated' }) })),
    })
    doubted.click([0.2, 0.2])
    doubted.click([0.5, 0.5])
    doubted.finish()
    await waitFor(() => expect(doubted.tape().phase).toBe('measured'))
    expect(doubted.tape().doubtful).toBe(true)

    const printed = setup({
      measure: vi.fn<TapeMeasure>(async () => ({ measurement: reading({ provenance: 'printed_figure', scaleState: 'estimated' }) })),
    })
    printed.click([0.2, 0.2])
    printed.click([0.5, 0.5])
    printed.finish()
    await waitFor(() => expect(printed.tape().phase).toBe('measured'))
    expect(printed.tape().doubtful).toBe(false)
  })
})

describe('taking points back', () => {
  it('takes back the last point, and the shape once none are left', () => {
    const t = setup()
    t.click([0.1, 0.1])
    t.click([0.3, 0.3])
    act(() => t.tape().undo())
    expect(t.tape().points).toEqual([[0.1, 0.1]])
    act(() => t.tape().undo())
    expect(t.tape().points).toEqual([])
    expect(t.tape().page).toBeNull()
  })

  it('undoes a whole measurement', async () => {
    const t = setup()
    t.click([0.2, 0.2])
    t.click([0.5, 0.5])
    t.finish()
    await waitFor(() => expect(t.tape().phase).toBe('measured'))
    act(() => t.tape().undo())
    expect(t.tape().points).toEqual([])
    expect(t.tape().reading).toBeNull()
    expect(t.tape().phase).toBe('placing')
  })

  it('clears the points when the mode changes', () => {
    const t = setup()
    t.click([0.1, 0.1])
    act(() => t.tape().setMode('room'))
    expect(t.tape().points).toEqual([])
    expect(t.tape().mode).toBe('room')
  })
})

describe('the tape on a page without a scale, and measuring a kept shape again', () => {
  it('finds no room on a page that has no scale, and says so, while a line still measures there', async () => {
    const t = setup({ targets: vi.fn<TapeTargets>(async () => ({ ...TARGETS, scales: [] })) })
    await t.loadPage()
    expect(t.tape().unscaled(1)).toBe(true)
    act(() => t.tape().setMode('room'))
    t.click([0.5, 0.5])
    expect(t.tape().points).toEqual([])
    act(() => t.tape().setMode('drawn'))
    t.click([0.5, 0.5])
    expect(t.tape().points).toEqual([[0.5, 0.5]])
  })

  it('reads the page again once a scale is set, so measuring opens up without a reload', async () => {
    const targets = vi.fn<TapeTargets>(async () => ({ ...TARGETS, scales: [] }))
    const t = setup({ targets })
    await t.loadPage()
    expect(t.tape().unscaled(1)).toBe(true)
    targets.mockImplementation(async () => TARGETS)
    act(() => t.tape().refresh())
    await waitFor(() => expect(t.tape().unscaled(1)).toBe(false))
  })

  it('measures a kept shape as what it was kept as', async () => {
    const t = setup()
    const corners: [number, number][] = [
      [0.1, 0.1],
      [0.5, 0.1],
      [0.5, 0.5],
    ]
    act(() => t.tape().again({ page: 2, shape: 'polygon', points: corners }))
    await waitFor(() => expect(t.tape().phase).toBe('measured'))
    expect(t.tape().mode).toBe('drawn')
    expect(t.measure).toHaveBeenLastCalledWith('doc_1', { page: 2, operation: 'area', points: corners })
    act(() => t.tape().again({ page: 2, shape: 'path', points: corners }))
    await waitFor(() => expect(t.measure).toHaveBeenLastCalledWith('doc_1', { page: 2, operation: 'path', points: corners }))
  })
})

describe('the room at a point and counting by example', () => {
  const outline: [number, number][] = [
    [0.1, 0.1],
    [0.4, 0.1],
    [0.4, 0.3],
    [0.1, 0.3],
  ]

  it('asks for the room at one click, unsnapped, and holds the outline the engine found', async () => {
    const t = setup({
      measure: vi.fn<TapeMeasure>(async () => ({ measurement: reading({ unit: 'm2', points: outline, room: ['Bathroom'] }) })),
    })
    await t.loadPage()
    act(() => t.tape().setMode('room'))
    t.click([0.505, 0.505])
    await waitFor(() => expect(t.tape().phase).toBe('measured'))
    expect(t.measure).toHaveBeenCalledWith('doc_1', { page: 1, operation: 'room', points: [[0.505, 0.505]] })
    expect(t.tape().points).toEqual(outline)
    expect(t.tape().provisional).toBeNull()
    expect(t.tape().canFinish).toBe(false)
  })

  it('counts at the second corner of the box', async () => {
    const count = {
      total: 3,
      withExample: 4,
      example: [0.1, 0.1, 0.1, 0.1] as [number, number, number, number],
      boxes: [],
      unsure: [],
      suggestions: [],
      kinds: [],
      pointed: true,
    }
    const t = setup({ measure: vi.fn<TapeMeasure>(async () => ({ count })) })
    await t.loadPage()
    act(() => t.tape().setMode('count'))
    t.click([0.1, 0.1])
    expect(t.tape().phase).toBe('placing')
    t.click([0.2, 0.2])
    await waitFor(() => expect(t.tape().phase).toBe('measured'))
    expect(t.measure).toHaveBeenCalledWith('doc_1', {
      page: 1,
      operation: 'count',
      points: [
        [0.1, 0.1],
        [0.2, 0.2],
      ],
    })
    expect(t.tape().count).toEqual(count)
    expect(t.tape().reading).toBeNull()
  })
})

describe('what the page names, read once', () => {
  const KINDS = [
    { kind: 'Tür', found: 23 },
    { kind: 'Fenster', found: 17 },
  ]
  const pageCount = (kinds: { kind: string; found: number }[]): MeasureResponse => ({
    count: { total: 0, withExample: 0, example: [0, 0, 1, 1], boxes: [], unsure: [], suggestions: [], kinds, pointed: false },
  })
  const READ_PAGE: MeasureRequest = { page: 1, operation: 'count', points: [] }

  it('reads the whole page with a count of nothing, once per version and page, and leaves the tape alone', async () => {
    const answer = deferred<MeasureResponse>()
    const t = setup({ measure: vi.fn<TapeMeasure>(() => answer.promise) })
    act(() => t.tape().readKinds(1))
    expect(t.measure).not.toHaveBeenCalled()
    await t.loadPage()
    act(() => t.tape().readKinds(1))
    expect(t.measure).toHaveBeenCalledWith('doc_1', READ_PAGE)
    expect(t.tape().kindsOf(1)).toEqual({ state: 'reading' })
    act(() => t.tape().readKinds(1))
    await act(async () => answer.resolve(pageCount(KINDS)))
    expect(t.tape().kindsOf(1)).toEqual({ state: 'read', kinds: KINDS })
    act(() => t.tape().readKinds(1))
    expect(t.measure).toHaveBeenCalledTimes(1)
    expect([t.tape().phase, t.tape().count, t.tape().mode]).toEqual(['placing', null, 'drawn'])
  })

  it('holds nothing when the read fails, and reads again when asked again', async () => {
    const measure = vi.fn<TapeMeasure>().mockRejectedValueOnce(new RequestError(502, 'upstream', 'down')).mockResolvedValueOnce(pageCount(KINDS))
    const t = setup({ measure })
    await t.loadPage()
    act(() => t.tape().readKinds(1))
    await waitFor(() => expect(t.tape().kindsOf(1)).toEqual({ state: 'failed' }))
    act(() => t.tape().readKinds(1))
    await waitFor(() => expect(t.tape().kindsOf(1)).toEqual({ state: 'read', kinds: KINDS }))
    expect(measure).toHaveBeenCalledTimes(2)
  })

  it('takes the kinds of a count as the page’s, so the next opening needs no read', async () => {
    const t = setup({ measure: vi.fn<TapeMeasure>(async () => pageCount(KINDS)) })
    await t.loadPage()
    act(() => t.tape().countAt(1, [], 'Tür'))
    await waitFor(() => expect(t.tape().phase).toBe('measured'))
    expect(t.tape().kindsOf(1)).toEqual({ state: 'read', kinds: KINDS })
    act(() => t.tape().readKinds(1))
    expect(t.measure).toHaveBeenCalledTimes(1)
  })
})
