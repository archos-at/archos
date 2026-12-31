import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect, useState, type JSX } from 'react'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import { Toaster } from '@/components/ui/sonner'
import type { AnnotationView } from '@/lib/annotations/types'
import { EMPTY_COMPONENTS } from '@/lib/annotations/viewpoint-wire'
import type { BimViewerElement } from '../lib/model-index'
import { dropModelView, handModelView } from '../lib/model-view-handoff'
import type { Measured } from '../lib/viewer-measure'
import type { ViewerHover } from './ifc-viewer-canvas-contract'
import { ModelDetailsRows } from './model-details-rows'
import type { ModelAdvancedSheetProps } from './model-advanced-sheet'
import { ModelView } from './model-view'
import { model, modelsReload, setWebGpu, sourceReload, state } from './model-view.fixtures'
import { useModelViewController, type ModelLinkRoute, type ModelViewController, type ModelViewOptions } from './use-model-view-controller'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/app/projects/p1/files',
  useSearchParams: () => new URLSearchParams(),
}))

const WALL = {
  globalId: 'g-w1',
  expressId: 21,
  ifcType: 'IfcWall',
  name: 'AW 38',
  storeyName: 'Erdgeschoss',
} as BimViewerElement

vi.mock('./ifc-viewer-canvas', () => ({
  IfcViewerCanvas: (props: {
    className?: string
    onStatus?: (status: unknown) => void
    onBounds?: (bounds: { minMetres: number; maxMetres: number } | null) => void
    onSelect?: (element: BimViewerElement | null, how?: { add: boolean }) => void
    onSelectMany?: (elements: BimViewerElement[]) => void
    onHover?: (hover: ViewerHover | null) => void
    onContextTarget?: (target: { x: number; y: number; element: BimViewerElement | null; atMetres: number | null }) => void
    boxedExpressId?: number | null
    fitNonce?: number
    newerSourceUrl?: string | null
    onNewerShown?: () => void
    measurements?: readonly Measured[]
    onMeasure?: (measured: Measured) => void
    onMeasureTakenBack?: (id: string | null) => void
    measureUndoNonce?: number
  }) => {
    const { onStatus, onBounds, onMeasureTakenBack, measureUndoNonce = 0 } = props
    useEffect(() => {
      if (measureUndoNonce > 0) onMeasureTakenBack?.(null)
    }, [measureUndoNonce, onMeasureTakenBack])
    const [mountedVeiled] = useState(() => props.className?.includes('opacity-0') === true)
    useEffect(() => {
      const reported = setTimeout(() => onBounds?.({ minMetres: -3, maxMetres: 9 }), 0)
      return () => clearTimeout(reported)
    }, [onBounds])
    useEffect(() => {
      onStatus?.({ phase: 'ready', percent: 100, meshCount: 12 })
    }, [onStatus])
    return (
      <>
        <canvas data-testid="ifc-canvas" data-mounted-veiled={mountedVeiled} className={props.className} data-boxed={props.boxedExpressId ?? ''} data-fit={props.fitNonce ?? 0} tabIndex={0} />
        <button type="button" data-testid="draw-newer" data-url={props.newerSourceUrl ?? ''} onClick={() => props.onNewerShown?.()} />
        <button type="button" data-testid="rest-on-wall" onClick={() => props.onHover?.({ element: WALL, x: 40, y: 30 })} />
        <button type="button" data-testid="leave-canvas" onClick={() => props.onHover?.(null)} />
        <button
          type="button"
          data-testid="measure-length"
          onClick={() => {
            const length = (props.measurements?.length ?? 0) + 1
            props.onMeasure?.({
              id: `length-${length}`,
              from: { point: { x: 0, y: 0, z: 0 }, snap: 'vertex' },
              to: { point: { x: length, y: 0, z: 0 }, snap: 'vertex' },
            })
          }}
        />
        <button type="button" data-testid="click-wall" onClick={() => props.onSelect?.(WALL)} />
        <button
          type="button"
          data-testid="shift-click-second-wall"
          onClick={() => props.onSelect?.({ ...WALL, globalId: 'g-w2', expressId: 22, name: 'IW 12' }, { add: true })}
        />
        <button
          type="button"
          data-testid="marquee-both-walls"
          onClick={() => props.onSelectMany?.([WALL, { ...WALL, globalId: 'g-w2', expressId: 22, name: 'IW 12' }])}
        />
        <button
          type="button"
          data-testid="right-click-wall"
          onClick={() => props.onContextTarget?.({ x: 40, y: 30, element: WALL, atMetres: 1.2 })}
        />
      </>
    )
  },
}))

vi.mock('./model-advanced-sheet', () => ({
  ModelAdvancedSheet: ({
    tab,
    models,
    onClose,
    onOpenModel,
  }: Pick<ModelAdvancedSheetProps, 'tab' | 'models' | 'onClose' | 'onOpenModel'>) => (
    <div data-testid="model-tool-panel" data-tab={tab}>
      <button type="button" onClick={onClose}>
        close tool
      </button>
      <button type="button" onClick={() => onOpenModel(models[1]!)}>
        open the other revision
      </button>
    </div>
  ),
}))

vi.mock('../hooks/use-bim-model', () => ({
  useProjectBimModels: (projectId: string | null) => ({
    data: projectId ? state.models : null,
    isLoading: false,
    error: null,
    reload: modelsReload,
  }),
  useDocumentBimModel: (documentId: string | null) => ({
    data: documentId ? (state.models[0] ?? null) : null,
    isLoading: false,
    error: null,
    reload: () => {},
  }),
  useBimElements: (modelId: string | null, readAt: string | null) => ({
    data: modelId ? state.elements : null,
    readAt,
    isLoading: false,
    error: null,
    reload: () => {},
  }),
  useBimElementDetail: () => ({ data: state.detail, isLoading: false, error: null }),
  useBimModelSource: (modelId: string | null, _webGpu: boolean, readAt: string | null) => ({
    data: modelId ? state.sourceUrl : null,
    readAt,
    isLoading: false,
    error: state.sourceError,
    reload: sourceReload,
  }),
}))

interface HarnessProps {
  documentId?: string
  projectId?: string | null
  linkRoute?: ModelLinkRoute
  narrow?: boolean
  measures?: boolean
  ask?: ModelViewOptions['ask']
}

let controller: ModelViewController
const openModel = vi.fn()

function Harness({
  documentId = 'doc-1',
  projectId = 'p1',
  linkRoute = { projectId: 'p1' },
  narrow = false,
  measures = true,
  ask = null,
}: HarnessProps): JSX.Element {
  controller = useModelViewController({
    enabled: true,
    documentId,
    filename: 'Haus-A.ifc',
    projectId,
    linkRoute,
    canCollaborate: true,
    ask,
    touch: false,
    measures,
    openModel,
  })
  return (
    <>
      <ModelView model={controller} narrow={narrow} />
      <ModelDetailsRows model={controller} onOpen={controller.openTool} />
    </>
  )
}

const MARK = {
  id: 'ann-1',
  documentId: 'doc-1',
  number: 1,
  page: 1,
  shape: 'point',
  x: 0.5,
  y: 0.5,
  w: null,
  h: null,
  kind: 'defect',
  body: 'Brandschutztür fehlt',
  basis: null,
  authorKind: 'person',
  status: 'open',
  assigneeUserId: null,
  assigneeName: null,
  dueOn: null,
  revisionNumber: 1,
  onCurrentRevision: true,
  createdBy: 'user_anna',
  createdByName: 'Anna Berger',
  createdAt: '2026-10-01T08:00:00.000Z',
  updatedAt: '2026-10-01T08:00:00.000Z',
  acceptedBy: null,
  acceptedByName: null,
  closedBy: null,
  closedByName: null,
  closedAt: null,
  delegatedBy: null,
  delegatedByName: null,
  delegatedAt: null,
  replies: [],
  canEdit: true,
  canDelete: true,
  anchor: 'view',
  viewpoint: { id: 'vp-1', versionId: null, selectionCount: 1, hasSection: false, hasSnapshot: false },
} as AnnotationView

function serveMarks(marks: AnnotationView[]): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const found = url.endsWith('/api/documents/doc-1/annotations')
    const body = found ? { annotations: marks, canAnnotate: true } : {}
    return { ok: found, status: found ? 200 : 404, json: async () => body } as Response
  })
}

const stepBack = (): void => {
  act(() => {
    controller.stepBack()
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  dropModelView('doc-1')
  dropModelView('doc-2')
  state.models = [model()]
  state.elements = [WALL]
  state.detail = {
    globalId: 'g-w1',
    ifcType: 'IfcWall',
    name: 'AW 38',
    description: null,
    predefinedType: null,
    objectType: null,
    tag: null,
    typeName: null,
    storeyName: 'Erdgeschoss',
    materials: ['Stahlbeton'],
    classifications: [],
    properties: {},
    quantities: {},
  }
  state.sourceUrl = 'https://example.test/haus-a.ifc'
  state.sourceError = null
  setWebGpu(true)
})

afterEach(() => {
  setWebGpu(false)
  vi.restoreAllMocks()
})

describe('ModelView — without a picture', () => {
  const nothingToSteer = (): void => {
    expect(screen.queryByTestId('model-tools')).not.toBeInTheDocument()
    expect(screen.queryByRole('radio', { name: '3D' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Storeys' })).not.toBeInTheDocument()
  }

  it('leads a browser without graphics to the rooms and elements', async () => {
    setWebGpu(false)
    render(<Harness />)
    const onward = await screen.findByRole('button', { name: 'See rooms and elements' })
    nothingToSteer()
    await userEvent.click(onward)
    expect(screen.getByTestId('model-tool-panel')).toHaveAttribute('data-tab', 'structure')
  })

  it('says that the file cannot be reached, and asks for it again on a press', async () => {
    state.sourceError = 'unavailable'
    render(<Harness />)
    expect(await screen.findByText(/The model file cannot be reached right now/)).toBeInTheDocument()
    nothingToSteer()
    sourceReload.mockClear()
    const again = screen.getByRole('button', { name: /try again/i })
    await userEvent.click(again)
    expect(again).toHaveAttribute('aria-busy', 'true')
    await waitFor(() => expect(sourceReload).toHaveBeenCalledOnce())
    expect(screen.getByRole('button', { name: 'See rooms and elements' })).toBeInTheDocument()
  })
})

describe('ModelView — the bar', () => {
  it('carries Measure and Section as square glyphs named for a screen reader, and no rail of storeys', async () => {
    render(<Harness />)
    await screen.findByTestId('ifc-canvas')
    const bar = screen.getByTestId('model-tools')
    expect(within(bar).getByRole('button', { name: 'Measure' })).toHaveAttribute('data-testid', 'model-tool-measure')
    expect(within(bar).getByRole('button', { name: 'Section' })).toHaveTextContent('')
    expect(screen.queryByRole('region', { name: 'Storeys' })).not.toBeInTheDocument()
  })

  it('leaves Measure off where measuring is not offered, as on a phone', async () => {
    render(<Harness measures={false} />)
    await screen.findByTestId('ifc-canvas')
    expect(screen.queryByTestId('model-tool-measure')).not.toBeInTheDocument()
    expect(screen.getByTestId('model-tool-section')).toBeInTheDocument()
  })

  it('turns measuring on with the word and on M, and a step back lays it down', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await screen.findByTestId('ifc-canvas')
    const measure = screen.getByTestId('model-tool-measure')
    expect(measure).toHaveAttribute('aria-pressed', 'false')

    await user.click(measure)
    expect(measure).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('model-tool-chip')).toHaveTextContent('Click the first point')

    stepBack()
    expect(measure).toHaveAttribute('aria-pressed', 'false')

    act(() => void controller.measureKey('m'))
    expect(measure).toHaveAttribute('aria-pressed', 'true')
  })

  it('takes the last measurement back and keeps the others', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await screen.findByTestId('ifc-canvas')
    await user.click(screen.getByTestId('model-tool-measure'))
    await user.click(screen.getByTestId('measure-length'))
    await user.click(screen.getByTestId('measure-length'))
    expect(controller.viewport.measure.measurements.map(({ id }) => id)).toEqual(['length-1', 'length-2'])
    await user.click(screen.getByTestId('model-measure-take-back'))
    expect(controller.viewport.measure.measurements.map(({ id }) => id)).toEqual(['length-1'])
    await user.click(screen.getByTestId('model-measure-take-back'))
    expect(screen.queryByTestId('model-measure-take-back')).not.toBeInTheDocument()
  })

  it('cuts the building with Section in 3D and lifts the cut again', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await screen.findByTestId('ifc-canvas')
    await waitFor(() => expect(controller.mode).toBe('plan'))
    await user.click(screen.getByRole('radio', { name: '3D' }))
    const section = screen.getByTestId('model-tool-section')
    expect(section).toHaveAttribute('aria-pressed', 'false')

    await user.click(section)
    expect(section).toHaveAttribute('aria-pressed', 'true')
    expect(await screen.findByRole('slider')).toBeInTheDocument()

    await user.click(section)
    expect(section).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('slider')).not.toBeInTheDocument()
  })
})

describe('ModelView — Eigenschaften', () => {
  it('stays open while the reader picks one element after another, and closes with the selection', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(await screen.findByTestId('click-wall'))
    await user.click(await screen.findByRole('button', { name: 'Properties' }))
    expect(controller.propertiesOpen).toBe(true)

    act(() => controller.handleSelect({ ...WALL, globalId: 'g-w2' }))
    expect(controller.propertiesOpen).toBe(true)
    expect(controller.selectedGlobalId).toBe('g-w2')

    act(() => controller.handleSelect(null))
    expect(controller.propertiesOpen).toBe(false)
  })

  it('takes the focus into the panel it opens, so Escape still reaches the stage once the pressed word is gone', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(await screen.findByTestId('click-wall'))
    await user.click(await screen.findByRole('button', { name: 'Properties' }))

    await waitFor(() => expect(document.activeElement).toHaveAttribute('role', 'complementary'))
  })

  it('takes that focus without scrolling, while the panel is still sliding up', async () => {
    const user = userEvent.setup()
    const taken: (FocusOptions | undefined)[] = []
    const real = HTMLElement.prototype.focus
    const spy = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
      if (this.getAttribute('role') === 'complementary') taken.push(options)
      real.call(this, options)
    })
    render(<Harness />)
    await user.click(await screen.findByTestId('click-wall'))
    await user.click(await screen.findByRole('button', { name: 'Properties' }))

    await waitFor(() => expect(taken).toEqual([{ preventScroll: true }]))
    spy.mockRestore()
  })
})

describe('ModelView — the panel heading', () => {
  it('names a Revit component without its internal number, as the pill does', async () => {
    state.detail = { ...state.detail!, name: 'Basic Wall:Wall-Ext_102Bwk-75Ins-100LBlk-12P:285330' }
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(await screen.findByTestId('click-wall'))
    await user.click(await screen.findByRole('button', { name: 'Properties' }))

    expect(await screen.findByRole('complementary', { name: 'Basic Wall: Wall-Ext_102Bwk-75Ins-100LBlk-12P' })).toBeInTheDocument()
  })
})

describe('ModelView — search', () => {
  it('opens on /, finds a component by its class, and selects it on its storey', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Search' })).toBeEnabled())
    act(() => screen.getByTestId('model-view').focus())
    await user.keyboard('/')

    await user.keyboard('walls')
    await user.click(await screen.findByRole('option', { name: /AW 38/ }))
    expect(controller.selectedGlobalId).toBe('g-w1')
    expect(screen.queryByTestId('model-search')).not.toBeInTheDocument()
  })

  it('isolates every hit and frames them, as Home does while they are all that is shown', async () => {
    const user = userEvent.setup()
    state.elements = [WALL, { ...WALL, globalId: 'g-w2', expressId: 22, name: 'IW 12' }]
    render(<Harness />)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Search' })).toBeEnabled())
    const fitsBefore = Number(screen.getByTestId('ifc-canvas').dataset.fit)
    await user.click(screen.getByRole('button', { name: 'Search' }))
    await user.keyboard('walls')
    await user.click(await screen.findByRole('option', { name: /^Isolate all/ }))

    expect(controller.viewport.visibility.isolated?.size).toBe(2)
    expect(Number(screen.getByTestId('ifc-canvas').dataset.fit)).toBe(fitsBefore + 1)
  })

  it('opens on ⌘F too, and Escape closes it without touching the selection', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(await screen.findByTestId('click-wall'))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Search' })).toBeEnabled())
    act(() => screen.getByTestId('model-view').focus())
    await user.keyboard('{Meta>}f{/Meta}')
    expect(await screen.findByTestId('model-search')).toBeInTheDocument()

    await user.keyboard('{Escape}')
    expect(screen.queryByTestId('model-search')).not.toBeInTheDocument()
    expect(controller.selectedGlobalId).toBe('g-w1')
  })
})

describe('ModelView — several components at once', () => {
  it('adds a shift-clicked component to the selected one and hides both in one step', async () => {
    const user = userEvent.setup()
    state.elements = [WALL, { ...WALL, globalId: 'g-w2', expressId: 22, name: 'IW 12' }]
    render(<Harness />)
    await user.click(await screen.findByTestId('click-wall'))
    await user.click(screen.getByTestId('shift-click-second-wall'))

    const picks = screen.getByTestId('model-picks')
    expect(picks).toHaveAccessibleName('2 components')
    expect(screen.queryByTestId('model-element-offer')).not.toBeInTheDocument()
    expect(controller.selectedGlobalId).toBe('g-w2')

    await user.click(within(picks).getByRole('button', { name: 'Hide' }))
    expect([...controller.viewport.visibility.hidden].sort()).toEqual([21, 22])
    expect(screen.queryByTestId('model-picks')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Undo the last change' }))
    expect(controller.viewport.visibility.hidden.size).toBe(0)
    expect(controller.selectedGlobalId).toBe('g-w2')
  })

  it('a plain click goes back to one component', async () => {
    const user = userEvent.setup()
    state.elements = [WALL, { ...WALL, globalId: 'g-w2', expressId: 22, name: 'IW 12' }]
    render(<Harness />)
    await user.click(await screen.findByTestId('click-wall'))
    await user.click(screen.getByTestId('shift-click-second-wall'))
    await user.click(screen.getByTestId('click-wall'))

    expect(screen.queryByTestId('model-picks')).not.toBeInTheDocument()
    expect(controller.viewport.picks.ids.size).toBe(0)
  })

  it('gathers what a marquee encloses and isolates it in one step', async () => {
    const user = userEvent.setup()
    state.elements = [WALL, { ...WALL, globalId: 'g-w2', expressId: 22, name: 'IW 12' }]
    render(<Harness />)
    await user.click(await screen.findByTestId('marquee-both-walls'))

    const picks = screen.getByTestId('model-picks')
    expect(picks).toHaveAccessibleName('2 components')
    expect(controller.selectedGlobalId).toBe(WALL.globalId)

    await user.click(within(picks).getByRole('button', { name: 'Isolate' }))
    expect([...(controller.viewport.visibility.isolated ?? [])].sort()).toEqual([21, 22])

    await user.click(screen.getByRole('button', { name: 'Undo the last change' }))
    expect(controller.viewport.visibility.isolated).toBeNull()
    expect(controller.selectedGlobalId).toBe(WALL.globalId)
  })
})

describe('ModelView — the view menu', () => {
  it('names the view from above Top view, and greys See through with a short reason until something is chosen', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await waitFor(() => expect(controller.mode).toBe('plan'))
    await user.click(screen.getByRole('button', { name: /^View/ }))

    expect(await screen.findByRole('menuitemradio', { name: 'Top view' })).toBeInTheDocument()
    const seeThrough = screen.getByRole('menuitemcheckbox', { name: /See through/ })
    expect(seeThrough).toHaveAttribute('aria-disabled', 'true')
    expect(seeThrough).toHaveTextContent('See throughSelect an element first')
  })
})

describe('ModelView — the plan', () => {
  const onPlan = () => waitFor(() => expect([controller.mode, controller.isAwaitingDrawing]).toEqual(['plan', false]))

  it('opens on the ground storey, cut a metre above its floor, and keeps Section on', async () => {
    render(<Harness />)
    await onPlan()
    expect(controller.storey).toBe('Erdgeschoss')
    expect(controller.section?.atMetres).toBe(1)
    expect(screen.getByRole('radio', { name: 'Floor plan' })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByTestId('model-tool-section')).toBeDisabled()
  })

  it('never shows the building in 3D on its way to the plan', async () => {
    const modes = new Set<string>()
    const seen: string[] = []
    const watch = () => {
      const canvas = screen.queryByTestId('ifc-canvas')
      if (canvas) seen.push(`${controller.mode} ${controller.section ? 'cut' : 'whole'} ${canvas.closest('.opacity-0') ? 'veiled' : 'shown'}`)
      const pressed = screen.queryAllByRole('radio').find((radio) => radio.getAttribute('aria-checked') === 'true')
      if (pressed) modes.add(pressed.textContent ?? '')
    }
    const changes = new MutationObserver(watch)
    changes.observe(document.body, { subtree: true, childList: true, attributes: true })
    render(<Harness />)
    watch()
    await onPlan()
    watch()
    changes.disconnect()
    expect([...modes]).toEqual(['Floor plan'])
    expect(seen[0]).toBe('plan whole veiled')
    expect(seen.at(-1)).toBe('plan cut shown')
    expect(seen).not.toContain('plan whole shown')
  })

  it('keeps a linked elevation veiled until it can be drawn, so no 3D building shows first', async () => {
    handModelView('doc-1', { camera: { view: 'north', orthographic: true, section: null } })
    render(<Harness />)
    const canvas = screen.getByTestId('ifc-canvas')
    expect(canvas).toHaveAttribute('data-mounted-veiled', 'true')
    await waitFor(() => expect(canvas.closest('.opacity-0')).toBeNull())
  })

  it('says one height for the cut, and what it counts from', async () => {
    render(<Harness />)
    await onPlan()
    const slider = screen.getByRole('slider', { name: /cut/i })
    expect(slider).toHaveAttribute('aria-valuetext', expect.stringMatching(/^1[.\d]* m above floor$/))
    expect(screen.getByTestId('model-storeys')).not.toHaveTextContent(/Cut/)
  })

  it('carries the cut to the storey the reader moves to, at the same height above its floor', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await onPlan()

    await user.click(screen.getByRole('button', { name: /Obergeschoss/ }))
    expect(controller.storey).toBe('Obergeschoss')
    expect(controller.section?.atMetres).toBe(4.2)
    expect(controller.mode).toBe('plan')
  })

  it('offers no plan of a storey without a height, and draws its plan from the ground floor', async () => {
    const user = userEvent.setup()
    const shed = model()
    shed.summary?.storeys.push({ globalId: null, expressId: 3, name: 'Technik', elevation: null, elementCount: 4 })
    state.models = [shed]
    render(<Harness />)
    await onPlan()
    expect(screen.getByRole('button', { name: /Technik/ })).toBeDisabled()

    await user.click(screen.getByRole('radio', { name: '3D' }))
    await user.click(screen.getByRole('button', { name: /Technik/ }))
    await user.click(screen.getByRole('radio', { name: 'Floor plan' }))
    expect(controller.storey).toBe('Erdgeschoss')
    expect(controller.section?.atMetres).toBe(1)
  })

  it('shows the whole house on the first press of 3D, and the storey a reader chose in the plan as that storey', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await onPlan()

    await user.click(screen.getByRole('radio', { name: '3D' }))
    expect(controller.storey).toBeNull()
    expect(controller.section).toBeNull()

    await user.click(screen.getByRole('radio', { name: 'Floor plan' }))
    await user.click(screen.getByRole('button', { name: /Obergeschoss/ }))
    await user.click(screen.getByRole('radio', { name: '3D' }))
    expect(controller.storey).toBe('Obergeschoss')
    expect(controller.section?.atMetres).toBe(4.2)

    await user.click(screen.getByRole('button', { name: /All storeys/ }))
    expect(controller.storey).toBeNull()
    expect(controller.section).toBeNull()
  })

  it('keeps the cut in 3D, and goes back to the plan at that height', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await onPlan()
    act(() => controller.viewport.setSection({ atMetres: 1.4, flipped: false }))

    await user.click(screen.getByRole('radio', { name: '3D' }))
    expect(controller.mode).toBe('model')
    expect(controller.section?.atMetres).toBe(1.4)
    expect(screen.getByRole('button', { name: /All storeys/ })).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'Floor plan' }))
    expect(controller.mode).toBe('plan')
    expect(controller.section?.atMetres).toBe(1.4)
  })
})

describe('ModelView — an element', () => {
  it('says what the pointer rests on, with its storey when there is room', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(await screen.findByTestId('rest-on-wall'))
    expect(screen.getByTestId('model-element-name')).toHaveTextContent('AW 38 · Erdgeschoss')

    await user.click(screen.getByTestId('leave-canvas'))
    expect(screen.queryByTestId('model-element-name')).not.toBeInTheDocument()
  })

  it('names only the element at 320 px', async () => {
    const user = userEvent.setup()
    render(<Harness narrow />)
    await user.click(await screen.findByTestId('rest-on-wall'))
    expect(screen.getByTestId('model-element-name')).toHaveTextContent(/^AW 38$/)
  })

  it('names a clicked element and offers its Properties, which open beside it', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(await screen.findByTestId('click-wall'))

    const offer = screen.getByTestId('model-element-offer')
    expect(offer).toHaveTextContent('AW 38')
    await user.click(within(offer).getByRole('button', { name: 'Properties' }))

    expect(screen.queryByTestId('model-element-offer')).not.toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'AW 38' })).toBeInTheDocument()
  })

  it('offers Ask on a clicked element where a question may be asked, and asks about that element', async () => {
    const user = userEvent.setup()
    const ask = vi.fn()
    render(<Harness ask={ask} />)
    await user.click(await screen.findByTestId('click-wall'))

    const offer = screen.getByTestId('model-element-offer')
    expect(within(offer).getAllByRole('button').map((word) => word.textContent)).toEqual(['Properties', 'Ask', ''])
    await user.click(within(offer).getByRole('button', { name: 'Ask' }))

    expect(ask).toHaveBeenCalledWith({ globalId: 'g-w1', name: 'AW 38', ifcClass: 'IfcWall', storey: 'Erdgeschoss' })
  })

  it('selects every wall from the right-click menu, isolates them across storeys, and clears only the isolation', async () => {
    const user = userEvent.setup()
    state.elements = [
      WALL,
      { ...WALL, globalId: 'g-w2', expressId: 22, name: 'IW 12' },
      { ...WALL, globalId: 'g-w3', expressId: 23, name: 'AW OG', storeyName: 'Obergeschoss' },
      { ...WALL, globalId: 'g-d1', expressId: 31, ifcType: 'IfcDoor', name: 'T1' },
    ]
    render(<Harness />)
    await waitFor(() => expect(controller.mode).toBe('plan'))
    act(() => controller.viewport.visibility.hide(31))
    await user.click(await screen.findByTestId('right-click-wall'))
    await user.pointer({ keys: '[MouseRight]', target: screen.getByTestId('ifc-canvas') })
    await user.click(await screen.findByRole('menuitem', { name: 'Select all walls (3)' }))
    expect(screen.getByTestId('model-picks')).toHaveAccessibleName('3 components')
    await user.click(within(screen.getByTestId('model-picks')).getByRole('button', { name: 'Isolate' }))

    expect(screen.getByTestId('model-isolation')).toHaveTextContent('Only walls (2)')
    await user.click(screen.getByRole('button', { name: /Obergeschoss/ }))
    expect(screen.getByTestId('model-isolation')).toHaveTextContent('Only walls (1)')
    expect(controller.viewport.visibility.isolated?.size).toBe(3)
    expect(controller.viewport.canvasProps?.isolatedExpressIds?.size).toBe(1)
    expect(controller.viewport.canvasProps?.isolatedByPersonExpressIds?.size).toBe(3)
    await user.click(within(screen.getByTestId('model-isolation')).getByRole('button', { name: 'Show the rest again' }))
    expect(screen.queryByTestId('model-isolation')).not.toBeInTheDocument()
    expect(controller.viewport.visibility.hidden.has(31)).toBe(true)
  })

  it('cuts away everything outside a box around the right-clicked element, and Escape or × takes the box off', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(await screen.findByTestId('right-click-wall'))
    await user.pointer({ keys: '[MouseRight]', target: screen.getByTestId('ifc-canvas') })
    await user.click(await screen.findByRole('menuitem', { name: 'Box around selection' }))

    expect(screen.getByTestId('model-box')).toHaveTextContent('Box around AW 38')
    expect(screen.getByTestId('ifc-canvas')).toHaveAttribute('data-boxed', '21')
    stepBack()
    expect(screen.queryByTestId('model-box')).not.toBeInTheDocument()
    expect(screen.getByTestId('ifc-canvas')).toHaveAttribute('data-boxed', '')
    expect(screen.getByTestId('model-element-offer')).toBeInTheDocument()

    await user.pointer({ keys: '[MouseRight]', target: screen.getByTestId('ifc-canvas') })
    await user.click(await screen.findByRole('menuitem', { name: 'Box around selection' }))
    await user.click(within(screen.getByTestId('model-box')).getByRole('button', { name: 'Remove the box' }))
    expect(screen.queryByTestId('model-box')).not.toBeInTheDocument()
  })

  it('offers no Ask where no question may be asked', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(await screen.findByTestId('click-wall'))

    expect(within(screen.getByTestId('model-element-offer')).queryByRole('button', { name: 'Ask' })).not.toBeInTheDocument()
  })

  it('steps back one layer at a time: Properties, then the selection', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(await screen.findByTestId('click-wall'))
    await user.click(within(screen.getByTestId('model-element-offer')).getByRole('button', { name: 'Properties' }))

    stepBack()
    expect(screen.queryByRole('complementary', { name: 'AW 38' })).not.toBeInTheDocument()
    expect(screen.getByTestId('model-element-offer')).toBeInTheDocument()

    stepBack()
    expect(screen.queryByTestId('model-element-offer')).not.toBeInTheDocument()
  })

  it('undoes a selection with the back button', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(await screen.findByTestId('click-wall'))
    await user.click(screen.getByRole('button', { name: 'Undo the last change' }))
    expect(screen.queryByTestId('model-element-offer')).not.toBeInTheDocument()
  })

  it('opens at the view a chat card handed over, the element already named', async () => {
    handModelView('doc-1', { element: 'g-w1' })
    render(<Harness />)
    await screen.findByTestId('ifc-canvas')
    expect(screen.getByTestId('model-element-offer')).toHaveTextContent('AW 38')
  })
})

describe('ModelView — the rare tools in Details', () => {
  it('lists Structure and Tables, and Check model in a project', async () => {
    render(<Harness />)
    const rows = await screen.findByTestId('model-details-rows')
    expect(within(rows).getByTestId('model-details-structure')).toHaveTextContent('Structure')
    expect(within(rows).getByTestId('model-details-tables')).toHaveTextContent('Tables')
    expect(within(rows).getByTestId('model-details-check')).toHaveTextContent('Check model')
  })

  it('offers BCF where marks can be set on the model', async () => {
    serveMarks([])
    render(<Harness />)
    const rows = await screen.findByTestId('model-details-rows')
    expect(await within(rows).findByTestId('model-details-bcf')).toBeInTheDocument()
  })

  it('leaves Check model out on the office shelf, which has no project rules', async () => {
    render(<Harness projectId={null} />)
    const rows = await screen.findByTestId('model-details-rows')
    expect(within(rows).queryByTestId('model-details-check')).not.toBeInTheDocument()
  })

  it('opens a tool over the model and closes it on a step back, in the same view', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(await screen.findByTestId('model-details-tables'))
    expect(screen.getByTestId('model-tool-panel')).toHaveAttribute('data-tab', 'quantities')
    expect(screen.getByTestId('model-view')).toBeInTheDocument()

    stepBack()
    expect(screen.queryByTestId('model-tool-panel')).not.toBeInTheDocument()
  })
})

describe('ModelView — marks', () => {
  it('keeps Anmerkungen open when a mark in it is chosen', async () => {
    const user = userEvent.setup()
    serveMarks([MARK])
    render(<Harness />)
    await user.click(await screen.findByTestId('model-details-marks'))
    await user.click(await screen.findByTestId('mark-row'))

    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(screen.getByTestId('model-marks-panel')).toBeInTheDocument()
    expect(controller.marks.review.selectedId).toBe('ann-1')
  })

  it('shows the view of the mark opened last, whichever view arrives first', async () => {
    const [first, second] = ['1'.repeat(22), '2'.repeat(22)]
    const viewOf = (annotationId: string, selected: string) => ({
      viewpoint: {
        id: `view-${annotationId}`,
        annotationId,
        versionId: null,
        origin: 'captured',
        camera: null,
        clippingPlanes: [],
        components: { ...EMPTY_COMPONENTS, selection: [selected] },
        pin: null,
        hasSnapshot: false,
        createdAt: MARK.createdAt,
      },
    })
    const answer = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as Response
    const late = Promise.withResolvers<Response>()
    const marks = [
      { ...MARK, status: 'resolved' },
      { ...MARK, id: 'ann-2', number: 2, viewpoint: { ...MARK.viewpoint!, id: 'vp-2' } },
    ]
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input)
      if (url.includes('/annotations/ann-1/viewpoint')) return late.promise
      if (url.includes('/annotations/ann-2/viewpoint')) return answer(viewOf('ann-2', second))
      if (url.endsWith('/api/documents/doc-1/annotations')) return answer({ annotations: marks, canAnnotate: true })
      return { ok: false, status: 404, json: async () => ({}) } as Response
    })
    const shown = () => controller.marks.bridge?.restore?.viewpoint.components?.selection
    render(<Harness />)
    await waitFor(() => expect(controller.marks.canJump && controller.marks.marks).toHaveLength(2))
    act(() => controller.marks.openMark('ann-1'))
    act(() => controller.marks.openMark('ann-2'))
    await waitFor(() => expect(shown()).toEqual([second]))

    late.resolve(answer(viewOf('ann-1', first)))
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(shown()).toEqual([second])
  })

  it('keeps a mark being drafted while the review answers', async () => {
    serveMarks([MARK])
    render(<Harness />)
    await screen.findByTestId('model-details-marks')
    act(() => controller.marks.startMark())
    act(() =>
      controller.marks.bridge?.onViewpoint({
        viewpoint: { camera: null, clippingPlanes: [], components: { ...EMPTY_COMPONENTS, selection: ['g-w1'] } },
        snapshot: null,
        place: { x: 0.5, y: 0.5 },
        notices: { selectionCut: false, visibilityDropped: false, boxDropped: false, noSnapshot: false },
      })
    )

    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(controller.marks.draft).not.toBeNull()
    expect(screen.getByTestId('model-marks-panel')).toBeInTheDocument()
  })
})

describe('ModelView — one document at a time', () => {
  it('applies a view handed over while the model is already open', async () => {
    render(<Harness />)
    await screen.findByTestId('ifc-canvas')
    expect(screen.queryByTestId('model-element-offer')).not.toBeInTheDocument()

    act(() => handModelView('doc-1', { element: 'g-w1' }))
    expect(screen.getByTestId('model-element-offer')).toHaveTextContent('AW 38')
    const steps = controller.history.length
    act(() => handModelView('doc-1', { element: 'g-w1' }))
    expect(controller.history).toHaveLength(steps)
    await userEvent.click(screen.getByRole('button', { name: 'Undo the last change' }))
    expect(screen.queryByTestId('model-element-offer')).not.toBeInTheDocument()
  })

  it('takes marks for a judgement only from an answer, and undoes them with their view', async () => {
    const marks = (label: string) => ({ highlights: [{ globalIds: ['g-w1'], status: 'fail' as const, label }] })
    render(<Harness />)
    await screen.findByTestId('ifc-canvas')
    act(() => handModelView('doc-1', marks('from a link')))
    expect(controller.judged).toHaveLength(0)
    act(() => handModelView('doc-1', marks('first'), 'answer'))
    act(() => handModelView('doc-1', marks('second'), 'answer'))
    expect(controller.judged).toMatchObject([{ label: 'second' }])
    while (controller.judged[0]?.label === 'second') act(() => controller.goBack())
    expect(controller.judged).toMatchObject([{ label: 'first' }])
  })

  it('leaves a hand-over for another document waiting until that document opens', async () => {
    state.models = [model(), model({ id: 'm-2', documentId: 'doc-2', filename: 'Nebengebäude.ifc' })]
    const { rerender } = render(<Harness />)
    await screen.findByTestId('ifc-canvas')
    act(() => handModelView('doc-2', { element: 'g-w1' }))
    expect(screen.queryByTestId('model-element-offer')).not.toBeInTheDocument()

    rerender(<Harness documentId="doc-2" />)
    expect(await screen.findByTestId('model-element-offer')).toHaveTextContent('AW 38')
  })

  it('starts the next document with nothing open from the last', async () => {
    const user = userEvent.setup()
    state.models = [model(), model({ id: 'm-2', documentId: 'doc-2', filename: 'Nebengebäude.ifc' })]
    const { rerender } = render(<Harness />)
    await user.click(await screen.findByTestId('click-wall'))
    await user.click(within(screen.getByTestId('model-element-offer')).getByRole('button', { name: 'Properties' }))
    await user.click(screen.getByTestId('rest-on-wall'))
    expect(screen.getByRole('complementary', { name: 'AW 38' })).toBeInTheDocument()

    rerender(<Harness documentId="doc-2" />)
    expect(screen.queryByRole('complementary', { name: 'AW 38' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('model-element-offer')).not.toBeInTheDocument()
    expect(screen.queryByTestId('model-element-name')).not.toBeInTheDocument()
  })

  it('says that a mark set on a boxed view does not keep the box', async () => {
    serveMarks([])
    render(<Harness />)
    await screen.findByTestId('ifc-canvas')
    act(() => controller.marks.startMark())
    act(() =>
      controller.marks.bridge?.onViewpoint({
        viewpoint: { camera: null, clippingPlanes: [], components: { ...EMPTY_COMPONENTS, selection: ['g-w1'] } },
        snapshot: new Blob(['x'], { type: 'image/jpeg' }),
        place: { x: 0.5, y: 0.5 },
        notices: { selectionCut: false, visibilityDropped: false, boxDropped: true, noSnapshot: false },
      })
    )
    expect(await screen.findByTestId('marks-notice')).toHaveTextContent('The annotation does not keep the box; opened later, it shows the model around it as well.')
  })

  it('starts the next document with no mark open, drafted or filtered from the last', async () => {
    serveMarks([MARK])
    state.models = [model(), model({ id: 'm-2', documentId: 'doc-2', filename: 'Nebengebäude.ifc' })]
    const { rerender } = render(<Harness />)
    await screen.findByTestId('model-details-marks')
    act(() => controller.marks.setOpen(true))
    act(() => controller.marks.setFilter('closed'))
    act(() => controller.marks.startMark())
    act(() =>
      controller.marks.bridge?.onViewpoint({
        viewpoint: { camera: null, clippingPlanes: [], components: { ...EMPTY_COMPONENTS, selection: ['g-w1'] } },
        snapshot: null,
        place: { x: 0.5, y: 0.5 },
        notices: { selectionCut: true, visibilityDropped: false, boxDropped: false, noSnapshot: false },
      })
    )
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(controller.marks.draft).not.toBeNull()
    expect(controller.marks.notice).toEqual(expect.objectContaining({ kind: 'cut' }))

    rerender(<Harness documentId="doc-2" />)
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(controller.marks.open).toBe(false)
    expect(controller.marks.draft).toBeNull()
    expect(controller.marks.filter).toBe('open')
    expect(controller.marks.notice).toBeNull()
    expect(screen.queryByTestId('model-marks-panel')).not.toBeInTheDocument()
  })

  it('opens a linked mark again, on Erledigt when resolved, and moves the camera to it, after another model was open', async () => {
    let lists = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      if (!url.endsWith('/api/documents/doc-1/annotations')) return { ok: false, status: 404, json: async () => ({}) } as Response
      lists += 1
      if (lists > 1) return new Promise<Response>(() => {})
      return { ok: true, status: 200, json: async () => ({ annotations: [{ ...MARK, status: 'resolved' }], canAnnotate: true }) } as Response
    })
    const viewpointReads = () =>
      vi.mocked(fetch).mock.calls.filter(([input]) => String(input).includes('/annotations/ann-1/viewpoint')).length
    state.models = [model(), model({ id: 'm-2', documentId: 'doc-2', filename: 'Nebengebäude.ifc' })]
    handModelView('doc-1', { mark: 'ann-1' })
    const { rerender } = render(<Harness />)
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(controller.marks.open).toBe(true)
    expect(controller.marks.filter).toBe('closed')
    expect(viewpointReads()).toBe(1)

    rerender(<Harness documentId="doc-2" />)
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(controller.marks.open).toBe(false)

    handModelView('doc-1', { mark: 'ann-1' })
    rerender(<Harness documentId="doc-1" />)
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)))
    expect(controller.marks.open).toBe(true)
    expect(controller.marks.filter).toBe('closed')
    expect(controller.marks.review.selectedId).toBe('ann-1')
    expect(viewpointReads()).toBe(2)
  })

  it('opens another revision as its own document instead of swapping the model in this one', async () => {
    const user = userEvent.setup()
    state.models = [model(), model({ id: 'm-2', documentId: 'doc-2', filename: model().filename })]
    render(<Harness />)
    await user.click(await screen.findByTestId('model-details-tables'))
    await user.click(screen.getByRole('button', { name: 'open the other revision' }))
    expect(openModel).toHaveBeenCalledWith(expect.objectContaining({ documentId: 'doc-2' }), { tab: 'quantities' })
    expect(controller.model?.documentId).toBe('doc-1')
  })

  it('says when a link named a model that is not this one', async () => {
    handModelView('doc-1', { model: 'Gone.ifc' })
    render(<Harness />)
    await screen.findByTestId('ifc-canvas')
    expect(screen.getAllByText(/This link names “Gone.ifc”/).length).toBeGreaterThan(0)
  })
})

describe('ModelView — a link to the view', () => {
  it('copies a link into the project files', async () => {
    const writeText = vi.fn(async (_href: string) => {})
    render(<Harness />)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true, writable: true })
    await screen.findByTestId('ifc-canvas')
    await act(async () => controller.copyViewLink?.())
    expect(writeText).toHaveBeenCalledTimes(1)
    const link = new URL(writeText.mock.calls[0]![0])
    expect(link.origin).toBe(window.location.origin)
    expect(link.pathname).toBe('/app/projects/p1/files')
    expect(link.searchParams.get('model')).toBe('Haus-A.ifc')
  })

  it('says so when the link to a mark could not be copied, and when it was', async () => {
    render(<><Harness /><Toaster /></>)
    await screen.findByTestId('ifc-canvas')
    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true, writable: true })
    act(() => controller.marks.copyLink?.(MARK))
    expect(await screen.findByText('The link could not be copied.')).toBeInTheDocument()

    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async () => {} }, configurable: true, writable: true })
    await act(async () => controller.marks.copyLink?.(MARK))
    expect(await screen.findByText('Link copied')).toBeInTheDocument()
  })

  it('offers no link where no route opens the model again', async () => {
    render(<Harness projectId={null} linkRoute={null} />)
    await screen.findByTestId('ifc-canvas')
    expect(controller.copyViewLink).toBeNull()
    expect(controller.marks.copyLink).toBeUndefined()
  })
})

describe('ModelView — nothing to show', () => {
  it('says there is no model rather than rendering an empty canvas', () => {
    state.models = []
    render(<Harness />)
    expect(screen.queryByTestId('ifc-canvas')).not.toBeInTheDocument()
    expect(screen.getByText('No IFC model yet')).toBeInTheDocument()
    expect(screen.queryByTestId('model-details-rows')).not.toBeInTheDocument()
  })

  it('says when the building has arrived', async () => {
    render(<Harness />)
    await screen.findByTestId('ifc-canvas')
    expect(screen.getAllByRole('status')[0]).toHaveTextContent('The model is on screen')
  })
})

describe('a newer version of the model while somebody looks at it', () => {
  const ROOF = { ...WALL, globalId: 'g-r1', expressId: 90, name: 'Dach' }
  const summaryWith = (storey: string) => {
    const summary = model().summary!
    return { ...summary, storeys: [...summary.storeys, { globalId: null, expressId: 3, name: storey, elevation: 6.4, elementCount: 1 }] }
  }
  const filed = (by: string) => ({ version: 1, at: new Date().toISOString(), by, copied: true })
  const waiting = () => screen.getByTestId('draw-newer').dataset.url
  const tuesdayComes = () => {
    state.models = [model({ extractedAt: 'tuesday', filed: filed('Ben'), summary: summaryWith('Dachgeschoss') })]
    state.elements = [WALL, ROOF]
    state.sourceUrl = 'https://example.test/haus-a-2.ifc'
  }

  beforeEach(() => {
    state.models = [model({ extractedAt: 'monday', filed: filed('Anna') })]
  })

  it('keeps drawing, storeys and words of the one on the stage, and goes to the newer at a press', async () => {
    const { rerender } = render(<Harness />)
    const canvas = await screen.findByTestId('ifc-canvas')
    tuesdayComes()
    rerender(<Harness />)
    expect(screen.getByTestId('model-stand')).toHaveTextContent(/^Older version: .*Anna · new version ready/)
    expect(screen.queryByRole('button', { name: /Dachgeschoss/ })).toBeNull()
    expect(waiting()).toBe('')

    await userEvent.click(screen.getByRole('button', { name: 'Show' }))
    expect(waiting()).toBe(state.sourceUrl)
    await userEvent.click(screen.getByTestId('draw-newer'))
    expect(screen.getByTestId('model-stand')).toHaveTextContent(/^Current version: .*Ben$/)
    expect(screen.getByRole('button', { name: /Dachgeschoss/ })).toBeInTheDocument()
    expect(screen.getByTestId('ifc-canvas')).toBe(canvas)
  })

  it('goes there without a press when it is asked to show an element only the newer one has', async () => {
    const { rerender } = render(<Harness />)
    await screen.findByTestId('ifc-canvas')
    tuesdayComes()
    rerender(<Harness />)
    act(() => handModelView('doc-1', { highlights: [{ globalIds: ['g-r1'], status: 'info' }] }))
    await waitFor(() => expect(waiting()).toBe(state.sourceUrl))
  })
})

describe('ModelView — on a phone', () => {
  const onPlan = () => waitFor(() => expect([controller.mode, controller.isAwaitingDrawing]).toEqual(['plan', false]))

  it('keeps the cut height off the plan until Section is tapped, and leaves the cut as it is', async () => {
    const user = userEvent.setup()
    render(<Harness narrow />)
    await onPlan()
    const section = screen.getByTestId('model-tool-section')
    expect(section).toBeEnabled()
    expect(section).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('slider')).not.toBeInTheDocument()

    await user.click(section)
    expect(section).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('slider', { name: /cut/i })).toBeInTheDocument()

    await user.click(section)
    expect(screen.queryByRole('slider')).not.toBeInTheDocument()
    expect([controller.mode, controller.section?.atMetres]).toEqual(['plan', 1])
  })

  it('counts its tool rail as covering the stage, so the plan is framed clear of it', async () => {
    render(<Harness narrow />)
    await onPlan()
    expect(screen.getByTestId('model-tools').closest('[data-viewer-cover="right"]')).not.toBeNull()
  })

  it('names the storey beside the mode switch, and changes it from there', async () => {
    const user = userEvent.setup()
    render(<Harness narrow />)
    await onPlan()
    await user.click(screen.getByRole('button', { name: 'Storeys: Erdgeschoss' }))
    expect(screen.queryByRole('menuitemradio', { name: /All storeys/ })).not.toBeInTheDocument()

    await user.click(await screen.findByRole('menuitemradio', { name: /Obergeschoss/ }))
    expect(controller.storey).toBe('Obergeschoss')
    expect(screen.getByRole('button', { name: 'Storeys: Obergeschoss' })).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: '3D' }))
    await user.click(screen.getByRole('button', { name: /^Storeys:/ }))
    await user.click(await screen.findByRole('menuitemradio', { name: 'All storeys' }))
    expect(controller.storey).toBeNull()
  })
})

describe('ModelView — a panel that is closed', () => {
  const played: { onfinish: (() => void) | null }[] = []

  beforeEach(() => {
    played.length = 0
    Element.prototype.animate = () => {
      const animation = { playState: 'running', cancel: () => undefined, onfinish: null }
      played.push(animation)
      return animation as unknown as Animation
    }
  })

  afterEach(() => {
    delete (Element.prototype as { animate?: unknown }).animate
  })

  it('stays above the travelling rail, out of reach, until it has faded', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(await screen.findByTestId('click-wall'))
    await user.click(await screen.findByRole('button', { name: 'Properties' }))
    const panel = screen.getByRole('complementary')
    expect(panel.parentElement).toHaveClass('relative', 'z-10')

    act(() => controller.closeProperties())

    const frame = screen.getByTestId('side-panel-frame')
    expect(frame).toHaveAttribute('inert')
    expect(frame).toContainElement(panel)
    act(() => played.forEach((animation) => animation.onfinish?.()))
    await waitFor(() => expect(panel).not.toBeInTheDocument())
  })
})
