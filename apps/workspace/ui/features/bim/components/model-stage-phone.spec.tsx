import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ModelStage } from './model-stage'
import { lastQuery, model, modelsReload, routerReplace, setWebGpu, sourceReload, state } from './model-stage.fixtures'

let searchParams = new URLSearchParams()

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: (...args: unknown[]) => routerReplace(...args),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => '/app/projects/p1/files',
  useSearchParams: () => searchParams,
}))

vi.mock('./ifc-viewer-canvas', () => ({
  IfcViewerCanvas: (props: {
    onStatus?: (status: unknown) => void
    onBounds?: (bounds: { minMetres: number; maxMetres: number } | null) => void
    isolatedExpressIds?: Set<number> | null
    hiddenExpressIds?: ReadonlySet<number>
  }) => {
    const { onStatus, onBounds } = props
    useEffect(() => {
      onBounds?.({ minMetres: -3, maxMetres: 9 })
    }, [onBounds])
    useEffect(() => {
      onStatus?.(canvasStatus)
    }, [onStatus])
    return <canvas data-testid="ifc-canvas" tabIndex={0} />
  },
}))

vi.mock('./model-advanced-sheet', () => ({
  ModelAdvancedSheet: ({ open }: { open: boolean }) =>
    open ? <div data-testid="advanced-sheet" /> : null,
}))

vi.mock('./model-file-ownership', () => ({
  ModelFileOwnership: () => <div data-testid="stage-file-ownership" />,
}))

let modelsError: string | null = null
let canvasStatus: { phase: string; percent: number | null; meshCount: number; message?: string } = {
  phase: 'ready',
  percent: 100,
  meshCount: 12,
}

vi.mock('../hooks/use-bim-model', () => ({
  useProjectBimModels: () => ({
    data: state.models,
    isLoading: false,
    error: modelsError,
    reload: modelsReload,
  }),
  useDocumentBimModel: () => ({
    data: null,
    isLoading: false,
    error: null,
    reload: () => {},
  }),
  useBimElements: () => ({
    data: state.elementsLoading ? null : state.elements,
    isLoading: state.elementsLoading,
    error: null,
  }),
  useBimElementDetail: () => ({ data: state.detail, isLoading: false, error: null }),
  useBimModelSource: () => ({
    data: state.sourceUrl,
    isLoading: false,
    error: state.sourceError,
    reload: sourceReload,
  }),
}))

beforeEach(() => {
  vi.clearAllMocks()
  searchParams = new URLSearchParams('model=Haus-A.ifc')
  state.models = [model()]
  state.elements = []
  state.elementsLoading = false
  state.detail = null
  state.sourceUrl = 'https://example.test/haus-a.ifc'
  state.sourceError = null
  modelsError = null
  canvasStatus = { phase: 'ready', percent: 100, meshCount: 12 }
  setWebGpu(true)
})

afterEach(() => setWebGpu(false))

describe('ModelStage — on a phone', () => {
  const stubScreen = (kind: 'portrait' | 'landscape'): void => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches:
          kind === 'portrait'
            ? query === '(max-width: 639px)' || query === '(pointer: coarse)'
            : query.includes('orientation: landscape') && query.includes('max-height'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }))
    )
  }
  afterEach(() => vi.unstubAllGlobals())

  const withSelection = (): void => {
    searchParams = new URLSearchParams('model=Haus-A.ifc&element=g-w1')
    state.elements = [
      { globalId: 'g-w1', expressId: 21, ifcType: 'IfcWall', name: 'AW 38', storeyName: 'Erdgeschoss' },
    ]
    state.detail = {
      globalId: '1kTvXnbbzCWw8lcMd1dR4o',
      expressId: 21,
      ifcType: 'IfcWallStandardCase',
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
      quantities: { Qto_WallBaseQuantities: { Length: 8.4 } },
    }
  }

  it('has no rail: its two lists are a sheet behind Levels', async () => {
    stubScreen('portrait')
    render(<ModelStage projectId="p1" onClose={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Hide panel' })).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Storeys' })).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Storeys' }))
    const sheet = screen.getByRole('complementary', { name: 'Storeys' })
    expect(within(sheet).getByRole('button', { name: 'Erdgeschoss' })).toBeVisible()
  })

  it('opens the drawer from More and puts the sheet away', async () => {
    stubScreen('portrait')
    render(<ModelStage projectId="p1" onClose={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'More' }))
    await userEvent.click(screen.getByRole('button', { name: 'Details & checks' }))
    expect(lastQuery().get('tab')).toBe('overview')
    expect(screen.queryByRole('complementary', { name: 'More tools' })).not.toBeInTheDocument()
  })

  it('opens the selection to its properties on a tap of the header', async () => {
    stubScreen('portrait')
    withSelection()
    render(<ModelStage projectId="p1" onClose={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'Show details' }))
    expect(screen.getByRole('complementary', { name: 'AW 38' })).toHaveAttribute('data-snap', 'full')
    expect(screen.getByText('Qto_WallBaseQuantities')).toBeVisible()
  })

  it('lets a tool sheet replace the selection without forgetting it', async () => {
    stubScreen('portrait')
    withSelection()
    render(<ModelStage projectId="p1" onClose={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'More' }))
    expect(screen.queryByRole('complementary', { name: 'AW 38' })).not.toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('complementary', { name: 'More tools' })).getByRole('button', { name: 'Close' }))
    expect(screen.getByRole('complementary', { name: 'AW 38' })).toBeInTheDocument()
    expect(routerReplace).not.toHaveBeenCalled()
  })

  it('peels one layer per Escape: the tool sheet, then the selection', async () => {
    stubScreen('portrait')
    withSelection()
    render(<ModelStage projectId="p1" onClose={vi.fn()} />)
    await userEvent.click(screen.getByRole('button', { name: 'More' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('complementary', { name: 'More tools' })).not.toBeInTheDocument()
    expect(screen.getByRole('complementary', { name: 'AW 38' })).toBeInTheDocument()
    expect(routerReplace).not.toHaveBeenCalled()
  })
})
