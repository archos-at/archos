import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { hasNoPicture } from './model-stage-helpers'
import { StageCanvas } from './stage-canvas'
import type { ModelViewController } from './use-model-view-controller'

vi.mock('./ifc-viewer-canvas', () => ({
  IfcViewerCanvas: ({ veiled }: { veiled?: boolean }) => <canvas data-testid="ifc-canvas" data-veiled={String(veiled)} />,
}))

const props = {
  isLoading: true,
  error: null,
  onRetry: vi.fn(),
  hasModels: false,
  model: null,
  source: { data: null, error: null, reload: vi.fn() },
  viewport: {
    webGpu: true,
    status: { phase: 'downloading', percent: null },
    download: { cancelled: false, cancel: vi.fn(), restart: vi.fn() },
    canvasProps: null,
  } as unknown as ComponentProps<typeof StageCanvas>['viewport'],
}

type Viewport = ComponentProps<typeof StageCanvas>['viewport']

const ready = (meshCount: number): Viewport =>
  ({
    ...props.viewport,
    status: { phase: 'ready', percent: 100, meshCount },
    canvasProps: { sourceUrl: 'https://example.test/model.ifc' },
  }) as unknown as Viewport

const loaded = { ...props, isLoading: false, hasModels: true, model: { status: 'ready', errorMessage: null } }

describe('StageCanvas', () => {
  it('says that a file holds no geometry and offers its elements, in place of an empty stage', () => {
    const onSeeElements = vi.fn()
    render(<StageCanvas {...loaded} viewport={ready(0)} onSeeElements={onSeeElements} />)

    expect(screen.getByText('This model holds no geometry')).toBeInTheDocument()
    expect(screen.queryByTestId('ifc-canvas')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'See rooms and elements' }))
    expect(onSeeElements).toHaveBeenCalled()
    expect(hasNoPicture({ source: loaded.source, viewport: ready(0) } as unknown as ModelViewController)).toBe(true)
    expect(hasNoPicture({ source: loaded.source, viewport: ready(12) } as unknown as ModelViewController)).toBe(false)
  })

  it('tells the canvas while it is hidden, so that the camera lands instead of travelling unseen', async () => {
    const { rerender } = render(<StageCanvas {...loaded} viewport={ready(12)} isVeiled />)
    expect(await screen.findByTestId('ifc-canvas')).toHaveAttribute('data-veiled', 'true')

    rerender(<StageCanvas {...loaded} viewport={ready(12)} />)
    expect(screen.getByTestId('ifc-canvas')).toHaveAttribute('data-veiled', 'false')
  })

  it('keeps one progress bar from the model list to the geometry', () => {
    const { rerender } = render(<StageCanvas {...props} />)
    const bar = screen.getByRole('progressbar')

    rerender(<StageCanvas {...props} isLoading={false} hasModels model={{ status: 'ready', errorMessage: null }} />)

    expect(screen.getByRole('progressbar')).toBe(bar)
  })
})
