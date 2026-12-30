import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { capturePosthogException } from '@/lib/analytics/posthog'
import { IfcViewerCanvas } from './ifc-viewer-canvas'
import type { BimViewerElement } from '../lib/model-index'
import type { ViewerBridge } from '../lib/viewpoint-bridge'
import { isArea, type AreaMeasurement, type Measured, type Measurement } from '../lib/viewer-measure'
import { pageInk, SELECTION_INK } from '../lib/viewer-scene'

type Point3 = { x: number; y: number; z: number }

interface RecordedRender {
  clipBox?: { min: number[]; max: number[]; enabled: boolean }
  sectionPlane?: {
    axis: string
    position: number
    enabled: boolean
    flipped?: boolean
    normal?: [number, number, number]
    distance?: number
    min?: number
    max?: number
  }
  ghostExceptIds?: Set<number> | null
  isolatedIds?: Set<number> | null
  hiddenIds?: Set<number>
  selectedId?: number | null
  contributionCull?: { pixelRadius: number } | undefined
  lod?: { screenPx: number } | undefined
  restoreEvictedForCapture?: boolean
  isStreaming?: boolean
  isInteracting?: boolean
  hoverOutline?: { id: number } | null
}

const BOUNDS = { min: { x: -10, y: -3, z: -10 }, max: { x: 10, y: 9, z: 10 } }

const renders: RecordedRender[] = []
const disposed = { renderer: 0, geometry: 0 }
const kernel: {
  booting: Promise<void> | null
  hold: Promise<void> | null
  failWith: Error | null
  wedged: boolean
  shift: { x: number; y: number; z: number } | null
} = {
  shift: null,
  booting: null,
  hold: null,
  failWith: null,
  wedged: false,
}

const gpu: { failWith: Error | null; finalizing: Promise<void> | null; compiling: boolean } = {
  failWith: null,
  finalizing: null,
  compiling: false,
}

const loadOrder: string[] = []
const overlayThemes: unknown[] = []
let capturedFrame = -1
const renderRequests = { pending: 0 }

const sceneMeshes: unknown[] = []
const caps: { uploads: unknown[][]; clears: number } = { uploads: [], clears: 0 }

const entityBoxes = new Map<number, { min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }>()
const raycastHidden: number[][] = []
const raycasts: ({ point: { x: number; y: number; z: number }; snap?: string; normal?: { x: number; y: number; z: number } } | null)[] = []

const camera = {
  orbit: vi.fn(),
  pan: vi.fn(),
  zoom: vi.fn(),
  update: vi.fn(() => false),
  setOrbitCenter: vi.fn(),
  setAspect: vi.fn(),
  getAspect: vi.fn(() => 1.5),
  zoomExtent: vi.fn(async () => {}),
  frameBounds: vi.fn(async () => {}),
  setPresetView: vi.fn(),
  resetPresetTracking: vi.fn(),
  setLensShift: vi.fn(),
  setProjectionMode: vi.fn(),
  fitBoundsAdaptive: vi.fn(),
  animateToWithUp: vi.fn(async () => {}),
  setSceneBounds: vi.fn(),
  stopInertia: vi.fn(),
  animateTo: vi.fn(async () => {}),
  getPosition: vi.fn(() => ({ x: 0, y: 20, z: 20 })),
  getTarget: vi.fn(() => ({ x: 0, y: 0, z: 0 })),
  getUp: vi.fn(() => ({ x: 0, y: 1, z: 0 })),
  getFOV: vi.fn(() => Math.PI / 4),
  setFOV: vi.fn(),
  setUp: vi.fn(),
  setPosition: vi.fn(),
  setTarget: vi.fn(),
  getLensShift: vi.fn(() => ({ x: -0.2, y: 0 })),
  getProjectionMode: vi.fn(() => 'perspective' as const),
  getOrthoSize: vi.fn(() => 10),
  projectToScreen: vi.fn((point: { x: number; y: number }) => ({
    x: point.x * 10,
    y: point.y * 10,
  })),
}

vi.mock('@ifc-lite/renderer', () => ({
  DEFAULT_OVERLAY_THEME: { selection: [0.3, 0.6, 1, 1], overlayLine: [0, 0, 0, 1] },
  Renderer: class {
    setOverlayTheme(theme: unknown): void {
      overlayThemes.push(theme)
    }
    async init(): Promise<void> {
      if (gpu.failWith) throw gpu.failWith
    }
    addMeshes(): void {
      loadOrder.push('addMeshes')
    }
    setModelBounds(): void {}
    async enableQuantizedBatches(): Promise<boolean> {
      loadOrder.push('enableQuantizedBatches')
      return true
    }
    async captureScreenshot(): Promise<string> {
      loadOrder.push('captureScreenshot')
      capturedFrame = renders.length - 1
      return 'data:image/png;base64,AAA'
    }
    fitToView(): void {}
    resize(): void {}
    render(options: RecordedRender): void {
      renders.push(options)
    }
    renderWithResult(options: RecordedRender): boolean {
      this.render(options)
      return !gpu.compiling
    }
    consumeRenderRequest(): boolean {
      if (renderRequests.pending === 0) return false
      renderRequests.pending -= 1
      return true
    }
    destroy(): void {
      disposed.renderer += 1
    }
    async pick(): Promise<null> {
      return null
    }
    raycastScene(_x: number, _y: number, options?: { hiddenIds?: Set<number> }) {
      raycastHidden.push(options?.hiddenIds ? [...options.hiddenIds] : [])
      const next = raycasts.shift()
      if (!next) return null
      return {
        intersection: { point: next.point, normal: next.normal ?? { x: 0, y: 0, z: 1 }, expressId: 21 },
        ...(next.snap ? { snap: { type: next.snap, position: next.point, expressId: 21 } } : {}),
      }
    }
    getCamera() {
      return camera
    }
    getModelBounds() {
      return BOUNDS
    }
    uploadSection2DOverlay(...args: unknown[]): void {
      caps.uploads.push(args)
    }
    clearSection2DOverlay(): void {
      caps.clears += 1
    }
    setLineOverlay(): void {}
    getScene() {
      return {
        clear: () => loadOrder.push('clear'),
        setColorOverrides: vi.fn(),
        clearColorOverrides: vi.fn(),
        getEntityBoundingBox: (expressId: number) => entityBoxes.get(expressId) ?? null,
        forEachMeshData: (visit: (mesh: unknown) => void) => sceneMeshes.forEach(visit),
        setLodBuildsEnabled: () => loadOrder.push('setLodBuildsEnabled'),
        finalizeStreamingAsync: async () => {
          loadOrder.push('finalizeStreaming')
          if (gpu.finalizing) await gpu.finalizing
        },
      }
    }
    getGPUDevice() {
      return {}
    }
    getPipeline() {
      return {}
    }
    onDeviceLost() {
      return () => {}
    }
    onPersistentRenderDegradation() {
      return () => {}
    }
  },
}))

vi.mock('@/lib/analytics/posthog', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/analytics/posthog')>()),
  capturePosthog: vi.fn(),
  capturePosthogException: vi.fn(),
}))

vi.mock('@ifc-lite/geometry', () => ({
  GeometryProcessor: class {
    async init(): Promise<void> {
      loadOrder.push('geometry.init')
      if (kernel.booting) await kernel.booting
      loadOrder.push('geometry.ready')
    }
    async *processAdaptive(): AsyncGenerator<{ type: string; meshes?: unknown[]; coordinateInfo?: unknown }> {
      if (kernel.hold) await kernel.hold
      if (kernel.failWith) {
        kernel.wedged = true
        throw kernel.failWith
      }
      if (kernel.shift) yield { type: 'complete', coordinateInfo: { originShift: kernel.shift } }
      yield { type: 'batch', meshes: [{ positions: [] }, { positions: [] }] }
    }
    parseGridAxes() {
      return [{ tag: 'A', start: [5, 5, 0], end: [10, 5, 0] }]
    }
    dispose(): void {
      if (kernel.wedged) {
        throw new Error('attempted to take ownership of Rust value while it was borrowed')
      }
      loadOrder.push('geometry.dispose')
      disposed.geometry += 1
    }
  },
}))

const ELEMENTS: BimViewerElement[] = [
  { globalId: 'g-w1', expressId: 21, ifcType: 'IfcWall', name: 'Aussenwand', storeyName: 'EG' },
]

const lastRender = (): RecordedRender => {
  const latest = renders.at(-1)
  if (!latest) throw new Error('nothing was rendered')
  return latest
}

beforeEach(() => {
  renders.length = 0
  raycasts.length = 0
  raycastHidden.length = 0
  entityBoxes.clear()
  sceneMeshes.length = 0
  caps.uploads.length = 0
  caps.clears = 0
  loadOrder.length = 0
  overlayThemes.length = 0
  capturedFrame = -1
  renderRequests.pending = 0
  disposed.renderer = 0
  disposed.geometry = 0
  kernel.booting = null
  kernel.shift = null
  gpu.failWith = null
  gpu.finalizing = null
  gpu.compiling = false
  kernel.hold = null
  kernel.failWith = null
  kernel.wedged = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      body: null,
      arrayBuffer: async () => new ArrayBuffer(8),
    }))
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function stubCanvasHost(): void {
  const canvas = HTMLCanvasElement.prototype as unknown as Record<string, unknown>
  Object.defineProperty(canvas, 'clientWidth', { value: 800, configurable: true })
  Object.defineProperty(canvas, 'clientHeight', { value: 600, configurable: true })
  canvas.setPointerCapture = () => {}
  canvas.releasePointerCapture = () => {}
  canvas.hasPointerCapture = () => false
}

async function mountLoaded(props: Partial<Parameters<typeof IfcViewerCanvas>[0]> = {}) {
  const result = render(
    <IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} {...props} />
  )
  await waitFor(() => expect(renders.length).toBeGreaterThan(0))
  return result
}

function clickCanvas(canvas: Element, at: { clientX: number; clientY: number }): void {
  fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, ...at })
  fireEvent.pointerUp(canvas, { pointerId: 1, button: 0, ...at })
}

describe('the cut the renderer is actually given', () => {
  it('cuts at the height the reader asked for, in world metres', async () => {
    await mountLoaded({ section: { atMetres: 3, flipped: false } })

    await waitFor(() => expect(lastRender().sectionPlane).toBeDefined())
    const plane = lastRender().sectionPlane
    expect(plane?.normal).toEqual([0, 1, 0])
    expect(plane?.distance).toBe(3)
    expect(plane?.enabled).toBe(true)
  })

  it('states the cardinal position as a percentage of THIS building', async () => {
    await mountLoaded({ section: { atMetres: 3, flipped: false } })

    await waitFor(() => expect(lastRender().sectionPlane).toBeDefined())
    const plane = lastRender().sectionPlane
    expect(plane?.position).toBe(50)
    expect(plane?.min).toBe(-3)
    expect(plane?.max).toBe(9)
  })
})

describe('the cut face', () => {
  const wall = {
    expressId: 21,
    ifcType: 'IfcWall',
    positions: new Float32Array([0, 0, 0, 5, 0, 0, 5, 6, 0, 0, 6, 0, 0, 0, 0.3, 5, 0, 0.3, 5, 6, 0.3, 0, 6, 0.3]),
    normals: new Float32Array(24),
    indices: new Uint32Array(
      [[0, 1, 2, 0, 2, 3], [4, 6, 5, 4, 7, 6], [0, 4, 5, 0, 5, 1], [3, 2, 6, 3, 6, 7], [0, 3, 7, 0, 7, 4], [1, 5, 6, 1, 6, 2]].flat()
    ),
    color: [0.8, 0.8, 0.8, 1],
  }

  it('fills what the cut passes through, on the plane the renderer clips at', async () => {
    sceneMeshes.push(wall)
    await mountLoaded({ section: { atMetres: 3, flipped: false } })

    await waitFor(() => expect(caps.uploads.length).toBeGreaterThan(0))
    const [polygons, , axis, position, range, flipped] = caps.uploads.at(-1) ?? []
    expect((polygons as { expressId: number }[]).map((polygon) => polygon.expressId)).toEqual([21])
    expect([axis, position, range, flipped]).toEqual(['down', 50, { min: -3, max: 9 }, false])
    expect(lastRender().sectionPlane).toMatchObject({ capStyle: { pattern: 'solid' } })
  })

  it('ends on the newest height when the slider asks for many', async () => {
    sceneMeshes.push(wall)
    const view = await mountLoaded({ section: { atMetres: 1, flipped: false } })
    for (const atMetres of [2, 4, 5])
      view.rerender(
        <IfcViewerCanvas
          sourceUrl="https://example.test/model.ifc"
          elements={ELEMENTS}
          section={{ atMetres, flipped: false }}
        />
      )

    await waitFor(() => expect(caps.uploads.at(-1)?.[3]).toBeCloseTo(((5 + 3) / 12) * 100))
    expect(caps.uploads.length).toBeLessThan(4)
  })

  it('saves the plan of what the person isolated, with what lies below the storey', async () => {
    const at = (expressId: number, x: number, y: number) => ({
      ...wall,
      expressId,
      positions: wall.positions.map((value, index) => value + (index % 3 === 0 ? x : index % 3 === 1 ? y : 0)),
    })
    sceneMeshes.push(wall, at(22, 100, 0), at(23, 50, -5))
    const saved = Promise.withResolvers<Blob | null>()
    const plan = {
      planar: true,
      section: { atMetres: 3, flipped: false },
      isolatedExpressIds: new Set([21]),
      isolatedByPersonExpressIds: new Set([21, 23]),
    }
    const { rerender } = await mountLoaded(plan)
    rerender(
      <IfcViewerCanvas
        sourceUrl="https://example.test/model.ifc"
        elements={ELEMENTS}
        {...plan}
        planExport={{ nonce: 1, format: 'dxf', title: 'Haus', onPlan: saved.resolve }}
      />
    )

    const text = await (await saved.promise)!.text()
    expect(text).toContain('5.000000')
    expect(text).toContain('55.000000')
    expect(text).not.toContain('105.000000')
  })

  it('goes when the cut does', async () => {
    sceneMeshes.push(wall)
    const view = await mountLoaded({ section: { atMetres: 3, flipped: false } })
    await waitFor(() => expect(caps.uploads.length).toBeGreaterThan(0))

    view.rerender(
      <IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} section={null} />
    )
    await waitFor(() => expect(caps.clears).toBeGreaterThan(0))
  })
})

describe('the viewport reports the building it loaded', () => {
  it('hands the cut slider this model own extent, upright and across', async () => {
    const onBounds = vi.fn()
    await mountLoaded({ onBounds })

    await waitFor(() =>
      expect(onBounds).toHaveBeenCalledWith(
        expect.objectContaining({ minMetres: -3, maxMetres: 9, storeyBaseMetres: 0, box: expect.objectContaining({ min: expect.objectContaining({ y: -3 }) }) })
      )
    )
  })

  it('walks the load through downloading, parsing and ready', async () => {
    const onStatus = vi.fn()
    await mountLoaded({ onStatus })

    await waitFor(() =>
      expect(onStatus).toHaveBeenCalledWith(expect.objectContaining({ phase: 'ready' }))
    )
    const phases = onStatus.mock.calls.map(([status]) => status.phase)
    expect(phases[0]).toBe('downloading')
    expect(phases).toContain('parsing')
    expect(onStatus).toHaveBeenCalledWith(expect.objectContaining({ phase: 'ready', meshCount: 2 }))
  })
})

describe('the x-ray set', () => {
  it('is only sent when something is actually kept solid', async () => {
    await mountLoaded({ xrayKeepIds: new Set<number>() })
    expect(lastRender().ghostExceptIds).toBeNull()
  })
})

describe('measuring', () => {
  beforeEach(() => {
    stubCanvasHost()
  })

  it('closes a measurement on the second click, not the first', async () => {
    const onMeasure = vi.fn()
    raycasts.push(
      { point: { x: 0, y: 0, z: 0 }, snap: 'vertex' },
      { point: { x: 3, y: 0, z: 4 }, snap: 'vertex' }
    )
    const { container } = await mountLoaded({ measuring: true, onMeasure })
    const canvas = container.querySelector('canvas')!

    clickCanvas(canvas, { clientX: 10, clientY: 10 })
    expect(onMeasure).not.toHaveBeenCalled()

    clickCanvas(canvas, { clientX: 90, clientY: 10 })
    await waitFor(() => expect(onMeasure).toHaveBeenCalledTimes(1))
    const measured = onMeasure.mock.calls[0][0] as Measurement
    expect(measured.from.point).toEqual({ x: 0, y: 0, z: 0 })
    expect(measured.to.point).toEqual({ x: 3, y: 0, z: 4 })
  })

  it('chains clicks and closes an area on the first point', async () => {
    const onMeasure = vi.fn()
    raycasts.push(
      { point: { x: 0, y: 0, z: 0 }, snap: 'vertex' },
      { point: { x: 4, y: 0, z: 0 }, snap: 'vertex' },
      { point: { x: 4, y: 0, z: 3 }, snap: 'vertex' },
      { point: { x: 0, y: 0, z: 0 }, snap: 'vertex' }
    )
    const { container } = await mountLoaded({ measuring: true, onMeasure })
    const canvas = container.querySelector('canvas')!
    for (const clientX of [10, 50, 90, 10]) clickCanvas(canvas, { clientX, clientY: 10 })

    await waitFor(() => expect(onMeasure).toHaveBeenCalledTimes(4))
    const area = onMeasure.mock.calls[3][0] as AreaMeasurement
    expect(area.squareMetres).toBeCloseTo(6)
  })

  it('closes an area on a finger tap near the first point, where a mouse click would go on', async () => {
    const onMeasure = vi.fn()
    raycasts.push(
      { point: { x: 0, y: 0, z: 0 }, snap: 'vertex' },
      { point: { x: 4, y: 0, z: 0 }, snap: 'vertex' },
      { point: { x: 4, y: 0, z: 3 }, snap: 'vertex' },
      { point: { x: 1.8, y: 0, z: 0 }, snap: 'vertex' }
    )
    const { container } = await mountLoaded({ measuring: true, onMeasure })
    const canvas = container.querySelector('canvas')!
    for (const clientX of [0, 40, 40, 18]) {
      fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, pointerType: 'touch', clientX, clientY: 0 })
      fireEvent.pointerUp(canvas, { pointerId: 1, button: 0, pointerType: 'touch', clientX, clientY: 0 })
    }

    await waitFor(() => expect(onMeasure).toHaveBeenCalledTimes(4))
    expect(isArea(onMeasure.mock.calls[3][0] as Measured)).toBe(true)
  })

  it('takes the last click back on Backspace, with its length, and goes on from the point before', async () => {
    const onMeasure = vi.fn()
    const onMeasureTakenBack = vi.fn()
    raycasts.push(
      { point: { x: 0, y: 0, z: 0 }, snap: 'vertex' },
      { point: { x: 2, y: 0, z: 0 }, snap: 'vertex' },
      { point: { x: 5, y: 0, z: 0 }, snap: 'vertex' }
    )
    const { container } = await mountLoaded({ measuring: true, onMeasure, onMeasureTakenBack })
    const canvas = container.querySelector('canvas')!
    clickCanvas(canvas, { clientX: 10, clientY: 10 })
    clickCanvas(canvas, { clientX: 50, clientY: 10 })
    await waitFor(() => expect(onMeasure).toHaveBeenCalledTimes(1))
    fireEvent.keyDown(canvas, { key: 'Backspace' })
    expect(onMeasureTakenBack).toHaveBeenLastCalledWith((onMeasure.mock.calls[0][0] as Measurement).id)

    clickCanvas(canvas, { clientX: 90, clientY: 10 })
    await waitFor(() => expect(onMeasure).toHaveBeenCalledTimes(2))
    expect((onMeasure.mock.calls[1][0] as Measurement).from.point).toEqual({ x: 0, y: 0, z: 0 })
    expect((onMeasure.mock.calls[1][0] as Measurement).to.point).toEqual({ x: 5, y: 0, z: 0 })
  })

  it('takes back the last measurement once no chain is open, and leaves Backspace alone when not measuring', async () => {
    const onMeasureTakenBack = vi.fn()
    const { container } = await mountLoaded({ measuring: true, onMeasureTakenBack })
    fireEvent.keyDown(container.querySelector('canvas')!, { key: 'Backspace' })
    expect(onMeasureTakenBack).toHaveBeenCalledExactlyOnceWith(null)
    const idle = await mountLoaded({ onMeasureTakenBack })
    fireEvent.keyDown(idle.container.querySelector('canvas')!, { key: 'Backspace' })
    expect(onMeasureTakenBack).toHaveBeenCalledTimes(1)
  })

  it('ends the chain on Esc, so the next click starts afresh', async () => {
    const onMeasure = vi.fn()
    raycasts.push(
      { point: { x: 0, y: 0, z: 0 }, snap: 'vertex' },
      { point: { x: 2, y: 0, z: 0 }, snap: 'vertex' },
      { point: { x: 5, y: 0, z: 0 }, snap: 'vertex' }
    )
    const { container } = await mountLoaded({ measuring: true, onMeasure })
    const canvas = container.querySelector('canvas')!
    clickCanvas(canvas, { clientX: 10, clientY: 10 })
    clickCanvas(canvas, { clientX: 50, clientY: 10 })
    await waitFor(() => expect(onMeasure).toHaveBeenCalledTimes(1))
    fireEvent.keyDown(canvas, { key: 'Escape' })
    clickCanvas(canvas, { clientX: 90, clientY: 10 })
    expect(onMeasure).toHaveBeenCalledTimes(1)
  })

  it('does not select the element it measured', async () => {
    const onSelect = vi.fn()
    raycasts.push({ point: { x: 0, y: 0, z: 0 }, snap: 'vertex' })
    const { container } = await mountLoaded({ measuring: true, onSelect })

    clickCanvas(container.querySelector('canvas')!, { clientX: 10, clientY: 10 })
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('still selects when the tool is off', async () => {
    const onSelect = vi.fn()
    const { container } = await mountLoaded({ onSelect })

    clickCanvas(container.querySelector('canvas')!, { clientX: 10, clientY: 10 })
    await waitFor(() => expect(onSelect).toHaveBeenCalled())
  })

  it('drops a half-placed measurement when the tool is switched off', async () => {
    const onMeasure = vi.fn()
    raycasts.push(
      { point: { x: 0, y: 0, z: 0 }, snap: 'vertex' },
      { point: { x: 1, y: 0, z: 0 }, snap: 'vertex' }
    )
    const { container, rerender } = await mountLoaded({ measuring: true, onMeasure })
    const canvas = container.querySelector('canvas')!
    clickCanvas(canvas, { clientX: 10, clientY: 10 })

    rerender(
      <IfcViewerCanvas
        sourceUrl="https://example.test/model.ifc"
        elements={ELEMENTS}
        measuring={false}
        onMeasure={onMeasure}
      />
    )
    rerender(
      <IfcViewerCanvas
        sourceUrl="https://example.test/model.ifc"
        elements={ELEMENTS}
        measuring
        onMeasure={onMeasure}
      />
    )
    clickCanvas(canvas, { clientX: 40, clientY: 10 })

    expect(onMeasure).not.toHaveBeenCalled()
  })

  it('draws the finished measurement over the model', async () => {
    const { container } = await mountLoaded({
      measuring: true,
      measurements: [
        {
          id: 'a',
          from: { point: { x: 0, y: 0, z: 0 }, snap: 'vertex' },
          to: { point: { x: 2, y: 1, z: 0 }, snap: 'vertex' },
        },
      ],
    })

    await waitFor(() => {
      const line = container.querySelector('svg line')
      expect(line?.getAttribute('x2')).toBe('20')
      expect(line?.getAttribute('y2')).toBe('10')
    })
    expect(container.textContent).toContain('2.24 m')
  })
})

describe('two fingers on a tablet', () => {
  beforeEach(() => {
    stubCanvasHost()
  })

  it('pinches to zoom', async () => {
    const { container } = await mountLoaded()
    const canvas = container.querySelector('canvas')!
    camera.zoom.mockClear()

    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 100, clientY: 100 })
    fireEvent.pointerDown(canvas, { pointerId: 2, button: 0, clientX: 200, clientY: 100 })
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: 300, clientY: 100 })

    expect(camera.zoom).toHaveBeenCalled()
  })

  it('keeps orbiting with the finger that is still on the glass', async () => {
    const { container } = await mountLoaded()
    const canvas = container.querySelector('canvas')!

    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 100, clientY: 100 })
    fireEvent.pointerDown(canvas, { pointerId: 2, button: 0, clientX: 200, clientY: 100 })
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: 260, clientY: 100 })
    fireEvent.pointerUp(canvas, { pointerId: 2, clientX: 260, clientY: 100 })

    camera.orbit.mockClear()
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 140, clientY: 130 })
    expect(camera.orbit).toHaveBeenCalledWith(40, 30)
  })

  it('does not select whatever the surviving finger is lifted over', async () => {
    const onSelect = vi.fn()
    const { container } = await mountLoaded({ onSelect })
    const canvas = container.querySelector('canvas')!

    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 100, clientY: 100 })
    fireEvent.pointerDown(canvas, { pointerId: 2, button: 0, clientX: 200, clientY: 100 })
    fireEvent.pointerUp(canvas, { pointerId: 2, clientX: 200, clientY: 100 })
    fireEvent.pointerUp(canvas, { pointerId: 1, button: 0, clientX: 100, clientY: 100 })

    await waitFor(() => expect(renders.length).toBeGreaterThan(0))
    expect(onSelect).not.toHaveBeenCalled()
  })
})

function turnWheel(canvas: Element, init: { deltaY: number; clientX: number; clientY: number; ctrlKey?: boolean }): void {
  canvas.dispatchEvent(new WheelEvent('wheel', { ...init, cancelable: true }))
}

describe('the mouse on the model', () => {
  beforeEach(() => {
    stubCanvasHost()
  })

  it('zooms into the surface under the cursor, and stops when the wheel stops', async () => {
    const { container } = await mountLoaded()
    const canvas = container.querySelector('canvas')!
    camera.zoom.mockClear()
    raycasts.push({ point: { x: 1, y: 2, z: 3 } })

    turnWheel(canvas, { deltaY: -100, clientX: 50, clientY: 40 })

    expect(camera.zoom).toHaveBeenLastCalledWith(
      -80, false, expect.any(Number), expect.any(Number), expect.any(Number), expect.any(Number), false,
      { x: 1, y: 2, z: 3 }
    )
  })

  it('looks for the surface once per turn of the wheel', async () => {
    const { container } = await mountLoaded()
    const canvas = container.querySelector('canvas')!
    camera.zoom.mockClear()
    raycasts.push({ point: { x: 1, y: 2, z: 3 } })

    turnWheel(canvas, { deltaY: -100, clientX: 50, clientY: 40 })
    turnWheel(canvas, { deltaY: -100, clientX: 51, clientY: 40 })

    expect(camera.zoom.mock.calls.map((call) => call[7])).toEqual([{ x: 1, y: 2, z: 3 }, { x: 1, y: 2, z: 3 }])
  })

  it('looks again once the cursor has crept away from where it looked', async () => {
    const { container } = await mountLoaded()
    const canvas = container.querySelector('canvas')!
    camera.zoom.mockClear()
    raycasts.push({ point: { x: 1, y: 2, z: 3 } }, { point: { x: 9, y: 9, z: 9 } })

    for (const clientX of [50, 53, 56, 59]) turnWheel(canvas, { deltaY: -100, clientX, clientY: 40 })

    expect(camera.zoom.mock.calls.map((call) => call[7])).toEqual([
      { x: 1, y: 2, z: 3 }, { x: 1, y: 2, z: 3 }, { x: 9, y: 9, z: 9 }, { x: 9, y: 9, z: 9 },
    ])
  })

  it('looks again after the hand has moved the camera between turns of the wheel', async () => {
    const { container } = await mountLoaded()
    const canvas = container.querySelector('canvas')!
    camera.zoom.mockClear()
    raycasts.push({ point: { x: 1, y: 2, z: 3 } })

    turnWheel(canvas, { deltaY: -100, clientX: 50, clientY: 40 })
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 50, clientY: 40, shiftKey: true })
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 80, clientY: 40, shiftKey: true })
    fireEvent.pointerUp(canvas, { pointerId: 1, button: 0, clientX: 80, clientY: 40 })
    raycasts.length = 0
    raycasts.push({ point: { x: 9, y: 9, z: 9 } })
    turnWheel(canvas, { deltaY: -100, clientX: 50, clientY: 40 })

    expect(camera.zoom.mock.calls.at(-1)?.[7]).toEqual({ x: 9, y: 9, z: 9 })
  })

  it('zooms a trackpad pinch as far as the fingers spread, not as a dolly', async () => {
    const { container } = await mountLoaded()
    const canvas = container.querySelector('canvas')!
    camera.zoom.mockClear()

    turnWheel(canvas, { deltaY: -3, ctrlKey: true, clientX: 50, clientY: 40 })

    expect(camera.zoom.mock.calls[0]?.[0]).toBeCloseTo(-30)
    expect(camera.zoom.mock.calls[0]?.[6]).toBe(false)
  })

  it('turns around the point it grabs, and only as far as the hand moves', async () => {
    const { container } = await mountLoaded()
    const canvas = container.querySelector('canvas')!
    camera.setOrbitCenter.mockClear()
    camera.orbit.mockClear()
    raycasts.push({ point: { x: 4, y: 0, z: 1 } })

    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 120, clientY: 100 })
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 130, clientY: 100 })

    expect(camera.setOrbitCenter.mock.calls).toEqual([[{ x: 4, y: 0, z: 1 }]])
    expect(camera.orbit.mock.calls).toEqual([[20, 0], [10, 0]])
  })

  it('keeps turning around the selected element when one is chosen', async () => {
    const { container } = await mountLoaded({ selectedExpressId: 21 })
    const canvas = container.querySelector('canvas')!
    camera.setOrbitCenter.mockClear()
    raycasts.push({ point: { x: 4, y: 0, z: 1 } })

    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 120, clientY: 100 })

    expect(camera.setOrbitCenter).not.toHaveBeenCalled()
  })
})

describe('home', () => {
  it('frames the model again from the side it is looked at, so a plan stays a plan', async () => {
    const { rerender } = await mountLoaded({ view: 'top', fitNonce: 0 })
    camera.setPresetView.mockClear()
    camera.fitBoundsAdaptive.mockClear()

    rerender(<IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} view="top" fitNonce={1} />)
    await waitFor(() => expect(camera.setPresetView).toHaveBeenCalledWith('top', expect.anything()))
    expect(camera.fitBoundsAdaptive).not.toHaveBeenCalled()
  })

  it('never turns the plan a quarter when the same side is asked for again', async () => {
    const { rerender } = await mountLoaded({ view: 'top', fitNonce: 0 })
    camera.setPresetView.mockClear()
    camera.resetPresetTracking.mockClear()

    rerender(<IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} view="top" fitNonce={1} />)
    await waitFor(() => expect(camera.setPresetView).toHaveBeenCalledTimes(1))
    const [forgot] = camera.resetPresetTracking.mock.invocationCallOrder
    const [framed] = camera.setPresetView.mock.invocationCallOrder
    expect(forgot).toBeLessThan(framed ?? 0)
  })

  it('turns parallel before it frames a plan, so the fit sets the zoom the switch would otherwise derive', async () => {
    const { rerender } = await mountLoaded({ view: 'iso', orthographic: false })
    camera.setPresetView.mockClear()
    camera.setProjectionMode.mockClear()

    rerender(<IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} view="top" orthographic />)
    await waitFor(() => expect(camera.setPresetView).toHaveBeenCalledWith('top', expect.anything()))
    const [parallel] = camera.setProjectionMode.mock.invocationCallOrder
    const [framed] = camera.setPresetView.mock.invocationCallOrder
    expect(parallel).toBeLessThan(framed ?? 0)
  })

  it('steps the camera out of the lens before it frames the plan, so the drawing does not jump on the way', async () => {
    const { rerender } = await mountLoaded({ view: 'iso', orthographic: false, fitNonce: 0 })
    camera.setPresetView.mockClear()
    camera.setTarget.mockClear()
    camera.setLensShift.mockClear()

    rerender(<IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} view="top" orthographic fitNonce={1} />)
    await waitFor(() => expect(camera.setPresetView).toHaveBeenCalled())
    expect(camera.setTarget).toHaveBeenCalledWith(3, 0, 0)
    expect(camera.setTarget.mock.invocationCallOrder[0]).toBeLessThan(camera.setPresetView.mock.invocationCallOrder[0] ?? 0)
  })

  it('frames the whole model from the south-east corner, upright, when it is looked at from the corner', async () => {
    const { rerender } = await mountLoaded({ view: 'iso', fitNonce: 0 })
    camera.animateToWithUp.mockClear()

    rerender(<IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} view="iso" fitNonce={1} />)
    await waitFor(() => expect(camera.animateToWithUp).toHaveBeenCalled())
    const [position, target, up] = camera.animateToWithUp.mock.calls[0] as unknown as [Point3, Point3, Point3]
    expect(position.x).toBeGreaterThan(target.x)
    expect(position.z).toBeGreaterThan(target.z)
    expect(up).toEqual({ x: 0, y: 1, z: 0 })
  })

})

describe('the first picture', () => {
  const at = (props: Partial<Parameters<typeof IfcViewerCanvas>[0]>) => (
    <IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} {...props} />
  )

  it('is stood on while the stage hides it, and the camera travels only once a person has seen it', async () => {
    camera.frameBounds.mockClear()
    camera.setPresetView.mockClear()
    const { rerender } = render(at({ view: 'top', orthographic: true, veiled: true }))
    await waitFor(() => expect(camera.frameBounds).toHaveBeenCalledWith(expect.anything(), expect.anything(), 0, 1.5))

    camera.frameBounds.mockClear()
    rerender(at({ view: 'north', orthographic: true, veiled: true }))
    await waitFor(() => expect(camera.frameBounds).toHaveBeenCalled())
    expect(camera.setPresetView).not.toHaveBeenCalled()

    rerender(at({ view: 'north', orthographic: true }))
    rerender(at({ view: 'top', orthographic: true }))
    await waitFor(() => expect(camera.setPresetView).toHaveBeenCalledWith('top', expect.anything()))
  })

  it('stays unseen until a frame of it is drawn, however long the renderer compiles for it', async () => {
    gpu.compiling = true
    const { container, rerender } = render(at({ view: 'top', orthographic: true, veiled: true }))
    await waitFor(() => expect(camera.frameBounds).toHaveBeenCalled())
    const picture = () => container.querySelector('canvas')?.parentElement

    rerender(at({ view: 'top', orthographic: true }))
    const drawnBefore = renders.length
    await waitFor(() => expect(renders.length).toBeGreaterThan(drawnBefore + 2))
    expect(picture()).toHaveClass('opacity-0')

    gpu.compiling = false
    await waitFor(() => expect(picture()).not.toHaveClass('opacity-0'))
  })
})

describe('a box around one element', () => {
  it('keeps only what lies in a box around the element, and lets the whole model back when it goes', async () => {
    entityBoxes.set(21, { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 2, z: 0.1 } })
    const { rerender } = await mountLoaded({ boxedExpressId: 21 })
    await waitFor(() => expect(lastRender().clipBox).toEqual({ min: [-0.5, -0.5, -0.5], max: [1.5, 2.5, 0.6], enabled: true }))

    rerender(<IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} boxedExpressId={null} />)
    await waitFor(() => expect(lastRender().clipBox).toBeUndefined())
  })
})

describe('a mark set on a boxed view', () => {
  const bridge = (captureNonce: number, onViewpoint: ViewerBridge['onViewpoint']): ViewerBridge => ({
    captureNonce,
    onViewpoint,
    restore: null,
    onRestored: () => {},
    pins: [],
    pinNodes: null,
  })

  it.each([
    [21, true],
    [null, false],
  ])('with the box around %s says that the box is not kept: %s', async (boxedExpressId, boxDropped) => {
    entityBoxes.set(21, { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 2, z: 0.1 } })
    const { Renderer } = await import('@ifc-lite/renderer')
    const screenshot = vi.spyOn(Renderer.prototype, 'captureScreenshot').mockResolvedValue(null)
    const onViewpoint = vi.fn()
    const { rerender } = await mountLoaded({ boxedExpressId, bridge: bridge(0, onViewpoint) })
    rerender(
      <IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} boxedExpressId={boxedExpressId} bridge={bridge(1, onViewpoint)} />
    )
    await waitFor(() => expect(onViewpoint).toHaveBeenCalledWith(expect.objectContaining({ notices: expect.objectContaining({ boxDropped }) })))
    screenshot.mockRestore()
  })
})

describe('taking elements out of the way', () => {
  it('keeps hiding separate from isolating', async () => {
    await mountLoaded({
      hiddenExpressIds: new Set([21]),
      isolatedExpressIds: new Set([22, 24]),
    })
    await waitFor(() => {
      expect(lastRender().hiddenIds).toEqual(new Set([21]))
      expect(lastRender().isolatedIds).toEqual(new Set([22, 24]))
    })
  })
})

describe('surviving a real building', () => {
  it('switches on quantized vertices and LOD builds BEFORE any geometry lands', async () => {
    await mountLoaded()
    const quantized = loadOrder.indexOf('enableQuantizedBatches')
    const lod = loadOrder.indexOf('setLodBuildsEnabled')
    const firstMesh = loadOrder.indexOf('addMeshes')

    expect(quantized).toBeGreaterThanOrEqual(0)
    expect(lod).toBeGreaterThanOrEqual(0)
    expect(firstMesh).toBeGreaterThan(quantized)
    expect(firstMesh).toBeGreaterThan(lod)
  })
})

describe('capturing the view', () => {
  it('draws an exhaustive frame and captures THAT', async () => {
    const onCapture = vi.fn()
    const { rerender } = await mountLoaded({ captureNonce: 0, onCapture })

    rerender(
      <IfcViewerCanvas
        sourceUrl="https://example.test/model.ifc"
        elements={ELEMENTS}
        captureNonce={1}
        onCapture={onCapture}
      />
    )

    await waitFor(() => expect(onCapture).toHaveBeenCalledWith('data:image/png;base64,AAA'))
    expect(capturedFrame).toBeGreaterThanOrEqual(0)
    const captured = renders[capturedFrame]
    expect(captured.contributionCull).toBeUndefined()
    expect(captured.lod).toBeUndefined()
    expect(captured.restoreEvictedForCapture).toBe(true)
    expect(captured.isStreaming).toBe(false)
  })

  it('reports a failed capture rather than doing nothing', async () => {
    const onCapture = vi.fn()
    const { rerender } = await mountLoaded({ onCapture })
    const renderer = (await import('@ifc-lite/renderer')) as unknown as {
      Renderer: { prototype: { captureScreenshot: () => Promise<string | null> } }
    }
    const original = renderer.Renderer.prototype.captureScreenshot
    renderer.Renderer.prototype.captureScreenshot = async () => null

    rerender(
      <IfcViewerCanvas
        sourceUrl="https://example.test/model.ifc"
        elements={ELEMENTS}
        captureNonce={7}
        onCapture={onCapture}
      />
    )
    await waitFor(() => expect(onCapture).toHaveBeenCalledWith(null))
    renderer.Renderer.prototype.captureScreenshot = original
  })
})

describe('lifecycle', () => {
  it('frees the geometry kernel once the model has streamed, and the renderer on unmount', async () => {
    let finish = () => {}
    gpu.finalizing = new Promise((resolve) => {
      finish = resolve
    })
    const { unmount } = render(
      <IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} />
    )
    await waitFor(() => expect(loadOrder).toContain('finalizeStreaming'))
    expect(disposed.geometry).toBe(1)
    finish()
    await waitFor(() => expect(renders.length).toBeGreaterThan(0))
    expect(disposed.geometry).toBe(1)
    expect(disposed.renderer).toBe(0)
    unmount()
    expect(disposed.renderer).toBe(1)
    expect(disposed.geometry).toBe(1)
  })

  it('frees the geometry kernel on unmount while the model is still streaming, and only once', async () => {
    let release = () => {}
    kernel.hold = new Promise((resolve) => {
      release = resolve
    })
    const { unmount } = render(
      <IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} />
    )
    await waitFor(() => expect(loadOrder).toContain('enableQuantizedBatches'))

    unmount()
    expect(disposed.renderer).toBe(1)
    expect(disposed.geometry).toBe(1)
    release()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(disposed.geometry).toBe(1)
  })

  it('frees a kernel that finishes booting after the reader left, and only once', async () => {
    let boot = () => {}
    kernel.booting = new Promise((resolve) => {
      boot = resolve
    })
    const { unmount } = render(
      <IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} />
    )
    await waitFor(() => expect(loadOrder).toContain('geometry.init'))

    unmount()
    boot()
    await waitFor(() => expect(disposed.geometry).toBe(1))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(loadOrder.filter((step) => step.startsWith('geometry.'))).toEqual([
      'geometry.init',
      'geometry.ready',
      'geometry.dispose',
    ])
    expect(capturePosthogException).not.toHaveBeenCalled()
  })

  it('frees a kernel that finishes booting after the renderer already failed', async () => {
    let boot = () => {}
    kernel.booting = new Promise((resolve) => {
      boot = resolve
    })
    const noAdapter = new Error('no GPU adapter')
    gpu.failWith = noAdapter
    const onStatus = vi.fn()
    render(
      <IfcViewerCanvas
        sourceUrl="https://example.test/model.ifc"
        elements={ELEMENTS}
        onStatus={onStatus}
      />
    )
    await waitFor(() => expect(onStatus).toHaveBeenCalledWith(expect.objectContaining({ phase: 'error' })))
    expect(disposed.geometry).toBe(0)

    boot()
    await waitFor(() => expect(disposed.geometry).toBe(1))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(disposed.geometry).toBe(1)
    expect(capturePosthogException).toHaveBeenCalledTimes(1)
    expect(capturePosthogException).toHaveBeenCalledWith(noAdapter, { source: 'ifc-viewer-load', phase: 'building' })
  })

  it('does not take the page down when the reader leaves while a wedged kernel is still streaming', async () => {
    let release = () => {}
    kernel.hold = new Promise((resolve) => {
      release = resolve
    })
    const { unmount } = render(
      <IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} />
    )
    await waitFor(() => expect(loadOrder).toContain('enableQuantizedBatches'))
    kernel.wedged = true
    kernel.failWith = new Error('null pointer passed to rust')

    expect(() => unmount()).not.toThrow()
    release()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(disposed.geometry).toBe(0)
    expect(capturePosthogException).toHaveBeenCalledTimes(1)
    expect(capturePosthogException).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('while it was borrowed') }),
      { source: 'ifc-viewer-dispose' }
    )
  })

  it('does not take the page down when the reader leaves a model whose kernel call failed', async () => {
    const trap = new Error('unreachable')
    kernel.failWith = trap
    const onStatus = vi.fn()
    const { unmount } = render(
      <IfcViewerCanvas
        sourceUrl="https://example.test/model.ifc"
        elements={ELEMENTS}
        onStatus={onStatus}
      />
    )
    await waitFor(() =>
      expect(capturePosthogException).toHaveBeenCalledWith(
        expect.objectContaining({ message: expect.stringContaining('while it was borrowed') }),
        { source: 'ifc-viewer-dispose' }
      )
    )
    expect(onStatus).toHaveBeenCalledWith(expect.objectContaining({ phase: 'error' }))

    expect(() => unmount()).not.toThrow()
    expect(disposed.renderer).toBe(1)
    expect(capturePosthogException).toHaveBeenCalledTimes(2)
    expect(capturePosthogException).toHaveBeenCalledWith(trap, { source: 'ifc-viewer-load', phase: 'building' })
  })

  it('reports a failed download as an error rather than an empty canvas', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 403,
        headers: { get: () => null },
        body: null,
        arrayBuffer: async () => new ArrayBuffer(0),
      }))
    )
    const onStatus = vi.fn()
    render(
      <IfcViewerCanvas
        sourceUrl="https://example.test/expired.ifc"
        elements={ELEMENTS}
        onStatus={onStatus}
      />
    )

    await waitFor(() =>
      expect(onStatus).toHaveBeenCalledWith(
        expect.objectContaining({ phase: 'error', cause: 'expired' })
      )
    )
  })
})

describe('what the pointer rests on', () => {
  beforeEach(() => {
    stubCanvasHost()
  })

  it('names the element under the pointer, and nothing once it leaves', async () => {
    const onHover = vi.fn()
    raycasts.push({ point: { x: 1, y: 2, z: 3 } })
    const { container } = await mountLoaded({ onHover })
    const canvas = container.querySelector('canvas')!

    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 40, clientY: 30 })
    await waitFor(() => expect(onHover).toHaveBeenCalledWith({ element: ELEMENTS[0], x: 40, y: 30 }))

    fireEvent.pointerLeave(canvas)
    expect(onHover).toHaveBeenLastCalledWith(null)
  })

  it('looks through a room to the floor it stands on, as a click does', async () => {
    const onHover = vi.fn()
    const room: BimViewerElement = { globalId: 'g-r1', expressId: 22, ifcType: 'IfcSpace', name: 'Wohnen', storeyName: 'EG' }
    raycasts.push({ point: { x: 1, y: 2, z: 3 } })
    const { container } = await mountLoaded({ onHover, elements: [...ELEMENTS, room] })
    raycastHidden.length = 0

    fireEvent.pointerMove(container.querySelector('canvas')!, { pointerId: 1, clientX: 40, clientY: 30 })
    await waitFor(() => expect(onHover).toHaveBeenCalled())
    expect(raycastHidden.at(-1)).toEqual([22])
  })
})

describe('the tags of the grid', () => {
  it('fade only behind what is shown', async () => {
    stubCanvasHost()
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: () => null },
      body: null,
      arrayBuffer: async () => new TextEncoder().encode('IFCGRID(').buffer,
    })))
    await mountLoaded({ hiddenExpressIds: new Set([21]) })

    await waitFor(() => expect(raycastHidden).toEqual([[21], [21]]))
  })
})

describe('the selected element', () => {

  it('gets its fill and outline again in the new theme when the page switches to dark', async () => {
    const pageWatchers: (() => void)[] = []
    vi.stubGlobal(
      'MutationObserver',
      class {
        constructor(private readonly callback: () => void) {}
        observe(target: Node): void {
          if (target === document.documentElement) pageWatchers.push(() => this.callback())
        }
        disconnect(): void {}
        takeRecords(): [] {
          return []
        }
      }
    )
    await mountLoaded()
    expect(overlayThemes.at(-1)).toMatchObject({ selectionOutline: pageInk('light') })
    expect(pageWatchers.length).toBeGreaterThan(0)

    document.documentElement.classList.add('dark')
    try {
      for (const deliver of pageWatchers) deliver()
      expect(overlayThemes.at(-1)).toMatchObject({
        selection: SELECTION_INK.dark,
        selectionOutline: pageInk('dark'),
      })
    } finally {
      document.documentElement.classList.remove('dark')
    }
  })
})

describe('a picture that settles', () => {
  beforeEach(() => {
    stubCanvasHost()
  })

  it('draws again when the renderer asks, so a shader or a detail level that lands later is not left out', async () => {
    await mountLoaded()
    await waitFor(() => expect(lastRender().isStreaming).toBe(false))
    const before = renders.length
    renderRequests.pending = 1
    await waitFor(() => expect(renders.length).toBeGreaterThan(before))
    expect(renderRequests.pending).toBe(0)
  })

  it('draws a resting frame once the reader lets go, never leaving the coarse orbit frame on screen', async () => {
    const { container } = await mountLoaded()
    const canvas = container.querySelector('canvas')!

    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 100, clientY: 100 })
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 160, clientY: 120 })
    await waitFor(() => expect(lastRender().isInteracting).toBe(true))

    fireEvent.pointerUp(canvas, { pointerId: 1, button: 0, clientX: 160, clientY: 120 })
    await waitFor(() => expect(lastRender().isInteracting).toBe(false))
  })

  it('outlines the element under the pointer, and nothing once the pointer leaves', async () => {
    raycasts.push({ point: { x: 1, y: 2, z: 3 } })
    const { container } = await mountLoaded()
    const canvas = container.querySelector('canvas')!

    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 40, clientY: 30 })
    await waitFor(() => expect(lastRender().hoverOutline).toEqual({ id: 21 }))

    fireEvent.pointerLeave(canvas)
    await waitFor(() => expect(lastRender().hoverOutline).toBeNull())
  })
})

describe('a resize', () => {
  it('draws in the same moment and leaves the buffer size to the renderer, so the browser never shows a cleared canvas', async () => {
    const observed: (() => void)[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: () => void) {}
        observe(): void {
          observed.push(() => this.callback())
        }
        disconnect(): void {}
        unobserve(): void {}
      }
    )
    const { container } = await mountLoaded()
    await waitFor(() => expect(lastRender().isStreaming).toBe(false))
    const canvas = container.querySelector('canvas')!
    const width = canvas.width
    const before = renders.length

    for (const resize of observed) resize()

    expect(renders.length).toBeGreaterThan(before)
    expect(lastRender().isInteracting).toBe(false)
    expect(canvas.width).toBe(width)
  })
})

describe('a plan on a stage that changes its size', () => {
  it('is fitted again, whether it was stood on or flown to, unless the person has moved it', async () => {
    const resizes: (() => void)[] = []
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly callback: () => void) {}
        observe(): void {
          resizes.push(() => this.callback())
        }
        disconnect(): void {}
        unobserve(): void {}
      }
    )
    let width = 1000
    const narrowTo = (next: number) => {
      width = next
      camera.frameBounds.mockClear()
      for (const resize of resizes) resize()
    }
    const plan = (fitNonce: number) => (
      <IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} view="top" orthographic fitNonce={fitNonce} />
    )
    camera.frameBounds.mockClear()
    const { container, rerender } = render(plan(0))
    const canvas = container.querySelector('canvas')!
    Object.defineProperty(canvas, 'clientWidth', { get: () => width, configurable: true })
    Object.defineProperty(canvas, 'clientHeight', { get: () => 600, configurable: true })
    await waitFor(() => expect(camera.frameBounds).toHaveBeenCalled())

    narrowTo(700)
    expect(camera.setAspect).toHaveBeenCalledWith(700 / 600)
    expect(camera.frameBounds).toHaveBeenCalledTimes(1)

    camera.setPresetView.mockClear()
    rerender(plan(1))
    await waitFor(() => expect(camera.setPresetView).toHaveBeenCalled())
    await act(() => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))))
    narrowTo(1000)
    expect(camera.frameBounds).toHaveBeenCalledTimes(1)

    camera.getTarget.mockReturnValue({ x: 3, y: 0, z: 0 })
    narrowTo(700)
    expect(camera.frameBounds).not.toHaveBeenCalled()
    camera.getTarget.mockReturnValue({ x: 0, y: 0, z: 0 })
  })
})

describe('the context menu', () => {
  beforeEach(() => {
    stubCanvasHost()
  })

  it('opens on the element where the right button was released, with the height it touched', async () => {
    const onContextTarget = vi.fn()
    const { container } = await mountLoaded({ onContextTarget })
    await waitFor(() => expect(lastRender().isStreaming).toBe(false))
    const canvas = container.querySelector('canvas')!

    raycasts.push({ point: { x: 1, y: 2.4, z: 3 } })
    fireEvent.pointerDown(canvas, { pointerId: 1, button: 2, clientX: 40, clientY: 30 })
    fireEvent.pointerUp(canvas, { pointerId: 1, button: 2, clientX: 40, clientY: 30 })

    expect(onContextTarget).toHaveBeenCalledWith({ x: 40, y: 30, element: ELEMENTS[0], atMetres: 2.4 })
  })

  it('pans and stays shut when the right button drags', async () => {
    const onContextTarget = vi.fn()
    const { container } = await mountLoaded({ onContextTarget })
    await waitFor(() => expect(lastRender().isStreaming).toBe(false))
    const canvas = container.querySelector('canvas')!
    camera.pan.mockClear()

    fireEvent.pointerDown(canvas, { pointerId: 1, button: 2, clientX: 40, clientY: 30 })
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 90, clientY: 60 })
    fireEvent.pointerUp(canvas, { pointerId: 1, button: 2, clientX: 90, clientY: 60 })

    expect(camera.pan).toHaveBeenCalled()
    expect(onContextTarget).not.toHaveBeenCalled()
  })

  it('stays shut where nothing asked for a menu', async () => {
    const { container } = await mountLoaded()
    const canvas = container.querySelector('canvas')!
    const opened = fireEvent.contextMenu(canvas, { clientX: 40, clientY: 30 })
    expect(opened).toBe(false)
  })
})

describe('walking the building', () => {
  beforeEach(() => {
    stubCanvasHost()
    camera.animateTo.mockClear()
    camera.setFOV.mockClear()
    camera.setLensShift.mockClear()
  })

  it('stands at eye height on the floor that was clicked and goes back when walking ends', async () => {
    const onWalkStand = vi.fn()
    const { container, rerender } = await mountLoaded({ walking: true, onWalkStand })
    const canvas = container.querySelector('canvas')!
    raycasts.push({ point: { x: 2, y: 0, z: 4 }, normal: { x: 0, y: 1, z: 0 } })
    clickCanvas(canvas, { clientX: 400, clientY: 300 })

    await waitFor(() => expect(onWalkStand).toHaveBeenCalledWith(true))
    const [position] = camera.animateTo.mock.calls.at(-1) as unknown as [{ x: number; y: number; z: number }]
    expect(position).toEqual({ x: 2, y: 1.6, z: 4 })
    expect(camera.setLensShift).toHaveBeenCalledWith(0, 0)

    rerender(<IfcViewerCanvas sourceUrl="https://example.test/model.ifc" elements={ELEMENTS} walking={false} onWalkStand={onWalkStand} />)
    await waitFor(() => expect(onWalkStand).toHaveBeenLastCalledWith(false))
    expect(camera.setFOV).toHaveBeenLastCalledWith(Math.PI / 4)
    expect(camera.setLensShift).toHaveBeenLastCalledWith(-0.2, 0)
    expect(camera.animateTo.mock.calls.at(-1)?.slice(0, 2)).toEqual([{ x: 0, y: 20, z: 20 }, { x: 0, y: 0, z: 0 }])
  })

  it('steps along the floor for a pinch and for plus and minus, never zooming the eye off it', async () => {
    const onWalkStand = vi.fn()
    const { container } = await mountLoaded({ walking: true, onWalkStand })
    const canvas = container.querySelector('canvas')!
    raycasts.push({ point: { x: 2, y: 0, z: 4 }, normal: { x: 0, y: 1, z: 0 } })
    clickCanvas(canvas, { clientX: 400, clientY: 300 })
    await waitFor(() => expect(onWalkStand).toHaveBeenCalledWith(true))
    camera.zoom.mockClear()
    camera.pan.mockClear()
    camera.setPosition.mockClear()

    fireEvent.pointerDown(canvas, { pointerId: 1, button: 0, clientX: 100, clientY: 100 })
    fireEvent.pointerDown(canvas, { pointerId: 2, button: 0, clientX: 200, clientY: 100 })
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: 300, clientY: 100 })
    fireEvent.pointerUp(canvas, { pointerId: 2, clientX: 300, clientY: 100 })
    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 100, clientY: 100 })
    const steppedByPinch = camera.setPosition.mock.calls.length
    fireEvent.keyDown(canvas, { key: '+' })

    expect(steppedByPinch).toBeGreaterThan(0)
    expect(camera.setPosition.mock.calls.length).toBeGreaterThan(steppedByPinch)
    expect(camera.zoom).not.toHaveBeenCalled()
    expect(camera.pan).not.toHaveBeenCalled()
  })

  it('does not stand on a wall', async () => {
    const onWalkStand = vi.fn()
    const { container } = await mountLoaded({ walking: true, onWalkStand })
    raycasts.push({ point: { x: 2, y: 1, z: 4 }, normal: { x: 1, y: 0, z: 0 } })
    clickCanvas(container.querySelector('canvas')!, { clientX: 400, clientY: 300 })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(onWalkStand).not.toHaveBeenCalledWith(true)
    expect(camera.animateTo).not.toHaveBeenCalled()
  })
})

describe('a newer version of the model on screen', () => {
  const NEWER = 'https://example.test/model-2.ifc'
  const settled = () => waitFor(() => expect(loadOrder.filter((step) => step === 'finalizeStreaming')).toHaveLength(2))

  it('takes the place of the older in one step, without a new canvas, a fitted camera or a download screen', async () => {
    const [onNewerShown, onStatus] = [vi.fn(), vi.fn()]
    const { rerender, container } = await mountLoaded({ onStatus })
    await waitFor(() => expect(onStatus).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'ready' })))
    const canvas = container.querySelector('canvas')
    camera.animateToWithUp.mockClear()
    camera.setPresetView.mockClear()
    camera.setPosition.mockClear()
    loadOrder.length = 0
    onStatus.mockClear()

    rerender(<IfcViewerCanvas sourceUrl="https://example.test/model.ifc" newerSourceUrl={NEWER} onNewerShown={onNewerShown} elements={ELEMENTS} onStatus={onStatus} />)
    await waitFor(() => expect(onNewerShown).toHaveBeenCalledTimes(1))

    expect(loadOrder.slice(loadOrder.indexOf('clear'), loadOrder.indexOf('clear') + 2)).toEqual(['clear', 'addMeshes'])
    expect(container.querySelector('canvas')).toBe(canvas)
    expect(disposed.renderer).toBe(0)
    expect(camera.animateToWithUp).not.toHaveBeenCalled()
    expect(camera.setPresetView).not.toHaveBeenCalled()
    expect(camera.setPosition).not.toHaveBeenCalled()
    expect(onStatus).not.toHaveBeenCalled()
  })

  it('moves the camera along when the newer file is placed about another origin, so the building stays where it was', async () => {
    const { rerender } = await mountLoaded()
    await waitFor(() => expect(loadOrder).toContain('finalizeStreaming'))
    camera.setPosition.mockClear()
    kernel.shift = { x: 5, y: 0, z: 0 }
    rerender(<IfcViewerCanvas sourceUrl="https://example.test/model.ifc" newerSourceUrl={NEWER} elements={ELEMENTS} />)
    await settled()
    expect(camera.setPosition).toHaveBeenCalledWith(-5, 20, 20)
  })

  it('leaves the older one standing when the newer cannot be read', async () => {
    const [onNewerShown, onNewerFailed, onStatus] = [vi.fn(), vi.fn(), vi.fn()]
    const { rerender } = await mountLoaded({ onStatus })
    await waitFor(() => expect(onStatus).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'ready' })))
    loadOrder.length = 0
    kernel.failWith = new Error('not readable')
    rerender(<IfcViewerCanvas sourceUrl="https://example.test/model.ifc" newerSourceUrl={NEWER} onNewerShown={onNewerShown} onNewerFailed={onNewerFailed} elements={ELEMENTS} onStatus={onStatus} />)
    await waitFor(() => expect(capturePosthogException).toHaveBeenCalledWith(expect.any(Error), { source: 'ifc-viewer-newer-version' }))
    expect(loadOrder).not.toContain('clear')
    expect(onNewerShown).not.toHaveBeenCalled()
    expect(onNewerFailed).toHaveBeenCalledOnce()
    expect(onStatus).toHaveBeenLastCalledWith(expect.objectContaining({ phase: 'ready' }))
  })
})
