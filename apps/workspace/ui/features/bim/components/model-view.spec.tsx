import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect, type JSX } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

import type { BimViewerElement } from '../lib/model-index'
import { handModelView } from '../lib/model-view-handoff'
import type { ViewerHover } from './ifc-viewer-canvas-contract'
import { ModelDetailsRows } from './model-details-rows'
import { ModelView } from './model-view'
import { model, modelsReload, setWebGpu, sourceReload, state } from './model-view.fixtures'
import { useModelViewController, type ModelTool } from './use-model-view-controller'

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
    onStatus?: (status: unknown) => void
    onBounds?: (bounds: { minMetres: number; maxMetres: number } | null) => void
    onSelect?: (element: BimViewerElement | null) => void
    onHover?: (hover: ViewerHover | null) => void
  }) => {
    const { onStatus, onBounds } = props
    useEffect(() => {
      onBounds?.({ minMetres: -3, maxMetres: 9 })
    }, [onBounds])
    useEffect(() => {
      onStatus?.({ phase: 'ready', percent: 100, meshCount: 12 })
    }, [onStatus])
    return (
      <>
        <canvas data-testid="ifc-canvas" tabIndex={0} />
        <button type="button" data-testid="rest-on-wall" onClick={() => props.onHover?.({ element: WALL, x: 40, y: 30 })} />
        <button type="button" data-testid="leave-canvas" onClick={() => props.onHover?.(null)} />
        <button type="button" data-testid="click-wall" onClick={() => props.onSelect?.(WALL)} />
      </>
    )
  },
}))

vi.mock('./model-advanced-sheet', () => ({
  ModelAdvancedSheet: ({ tab, onClose }: { tab: string; onClose: () => void }) => (
    <div data-testid="model-tool-panel" data-tab={tab}>
      <button type="button" onClick={onClose}>
        close tool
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
  useBimElements: (modelId: string | null) => ({
    data: modelId ? state.elements : null,
    isLoading: false,
    error: null,
    reload: () => {},
  }),
  useBimElementDetail: () => ({ data: state.detail, isLoading: false, error: null }),
  useBimModelSource: (modelId: string | null) => ({
    data: modelId ? state.sourceUrl : null,
    isLoading: false,
    error: state.sourceError,
    reload: sourceReload,
  }),
}))

interface HarnessProps {
  projectId?: string | null
  narrow?: boolean
  measures?: boolean
  onOpen?: (tool: ModelTool) => void
}

function Harness({ projectId = 'p1', narrow = false, measures = true, onOpen }: HarnessProps): JSX.Element {
  const controller = useModelViewController({
    enabled: true,
    documentId: 'doc-1',
    filename: 'Haus-A.ifc',
    projectId,
    canCollaborate: true,
    touch: false,
    measures,
  })
  return (
    <div
      data-testid="well"
      onKeyDown={(event) => {
        const taken = event.key === 'Escape' ? controller.stepBack() : controller.measureKey(event.key)
        if (taken) event.preventDefault()
      }}
    >
      <ModelView model={controller} narrow={narrow} />
      <ModelDetailsRows model={controller} onOpen={onOpen ?? controller.openTool} />
    </div>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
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

afterEach(() => setWebGpu(false))

describe('ModelView — the bar', () => {
  it('carries Measure and Section as words, and no rail of storeys', async () => {
    render(<Harness />)
    await screen.findByTestId('ifc-canvas')
    const bar = screen.getByTestId('model-tools')
    expect(within(bar).getByTestId('model-tool-measure')).toHaveTextContent('Measure')
    expect(within(bar).getByTestId('model-tool-section')).toHaveTextContent('Section')
    expect(screen.queryByRole('region', { name: 'Storeys' })).not.toBeInTheDocument()
  })

  it('leaves Measure off where measuring is not offered, as on a phone', async () => {
    render(<Harness measures={false} />)
    await screen.findByTestId('ifc-canvas')
    expect(screen.queryByTestId('model-tool-measure')).not.toBeInTheDocument()
    expect(screen.getByTestId('model-tool-section')).toBeInTheDocument()
  })

  it('turns measuring on and off with the word and with M, and Escape lays it down', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await screen.findByTestId('ifc-canvas')
    const measure = screen.getByTestId('model-tool-measure')
    expect(measure).toHaveAttribute('aria-pressed', 'false')

    await user.click(measure)
    expect(measure).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Click the first point')).toBeInTheDocument()

    fireEvent.keyDown(screen.getByTestId('model-view'), { key: 'Escape' })
    expect(measure).toHaveAttribute('aria-pressed', 'false')

    fireEvent.keyDown(screen.getByTestId('model-view'), { key: 'm' })
    expect(measure).toHaveAttribute('aria-pressed', 'true')
  })

  it('cuts the building with Section and lifts the cut again', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await screen.findByTestId('ifc-canvas')
    const section = screen.getByTestId('model-tool-section')

    await user.click(section)
    expect(section).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('slider')).toBeInTheDocument()

    await user.click(section)
    expect(section).toHaveAttribute('aria-pressed', 'false')
    expect(screen.queryByRole('slider')).not.toBeInTheDocument()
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

  it('steps back one layer at a time on Escape: Properties, then the selection', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(await screen.findByTestId('click-wall'))
    await user.click(within(screen.getByTestId('model-element-offer')).getByRole('button', { name: 'Properties' }))

    fireEvent.keyDown(screen.getByTestId('model-view'), { key: 'Escape' })
    expect(screen.queryByRole('complementary', { name: 'AW 38' })).not.toBeInTheDocument()
    expect(screen.getByTestId('model-element-offer')).toBeInTheDocument()

    fireEvent.keyDown(screen.getByTestId('model-view'), { key: 'Escape' })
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
    expect(within(rows).getByTestId('model-details-bcf')).toBeInTheDocument()
  })

  it('leaves Check model out on the office shelf, which has no project rules', async () => {
    render(<Harness projectId={null} />)
    const rows = await screen.findByTestId('model-details-rows')
    expect(within(rows).queryByTestId('model-details-check')).not.toBeInTheDocument()
  })

  it('opens a tool over the model and closes it on Escape, in the same view', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(await screen.findByTestId('model-details-tables'))
    expect(screen.getByTestId('model-tool-panel')).toHaveAttribute('data-tab', 'quantities')
    expect(screen.getByTestId('model-view')).toBeInTheDocument()

    fireEvent.keyDown(screen.getByTestId('model-view'), { key: 'Escape' })
    expect(screen.queryByTestId('model-tool-panel')).not.toBeInTheDocument()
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
