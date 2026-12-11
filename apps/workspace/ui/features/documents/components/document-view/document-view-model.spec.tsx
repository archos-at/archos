import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'

import { model, setWebGpu } from '@/features/bim/components/model-view.fixtures'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'

const MODEL = model({ documentId: 'doc-ifc', projectId: 'proj-1' })

vi.mock('@/features/bim/components/ifc-viewer-canvas', () => ({
  IfcViewerCanvas: ({ onStatus }: { onStatus?: (status: unknown) => void }) => {
    useEffect(() => {
      onStatus?.({ phase: 'ready', percent: 100, meshCount: 12 })
    }, [onStatus])
    return <canvas data-testid="ifc-canvas" tabIndex={0} />
  },
}))

vi.mock('@/features/bim/hooks/use-bim-model', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useProjectBimModels: (projectId: string | null) => ({
    data: projectId ? [MODEL] : null,
    isLoading: false,
    error: null,
    reload: () => {},
  }),
  useDocumentBimModel: () => ({ data: null, isLoading: false, error: null, reload: () => {} }),
  useBimElements: (modelId: string | null) => ({ data: modelId ? [] : null, isLoading: false, error: null, reload: () => {} }),
  useBimElementDetail: () => ({ data: null, isLoading: false, error: null }),
  useBimModelSource: (modelId: string | null) => ({
    data: modelId ? 'https://example.test/haus-a.ifc' : null,
    isLoading: false,
    error: null,
    reload: () => {},
  }),
}))

const modelDocument = {
  ...mockFile,
  id: 'doc-ifc',
  filename: 'Haus-A.ifc',
  displayName: null,
  contentType: 'application/octet-stream',
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 404 })))
  setWebGpu(true)
})

afterEach(() => {
  vi.unstubAllGlobals()
  setWebGpu(false)
})

describe('DocumentView — a model in the well', () => {
  it('closes Details on Escape before it touches the model, then measures on M and lays Messen down on Escape', async () => {
    render(<DocumentView placement="page" file={modelDocument} projectId="proj-1" />)
    await screen.findByTestId('ifc-canvas')
    const measure = await screen.findByTestId('model-tool-measure')

    fireEvent.click(screen.getByTestId('document-view-details-toggle'))
    const details = screen.getByTestId('document-details')
    expect(await screen.findByTestId('model-details-rows')).toBeInTheDocument()
    fireEvent.keyDown(details, { key: 'Escape' })
    expect(screen.queryByTestId('document-details')).toBeNull()
    expect(measure).toHaveAttribute('aria-pressed', 'false')

    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'm' })
    expect(measure).toHaveAttribute('aria-pressed', 'true')

    fireEvent.keyDown(screen.getByTestId('document-view'), { key: 'Escape' })
    expect(measure).toHaveAttribute('aria-pressed', 'false')
  })
})

describe('DocumentView — the model bar beside a chat at 280 px', () => {
  const json = (body: unknown): Response => ({ ok: true, status: 200, json: async () => body }) as Response
  let restoreWidth = () => {}
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) =>
        String(input instanceof Request ? input.url : input).endsWith('/api/documents/doc-ifc/annotations')
          ? json({ annotations: [], canAnnotate: true })
          : new Response(null, { status: 404 })
      )
    )
    const width = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 280 })
    restoreWidth = () => {
      if (width) Object.defineProperty(HTMLElement.prototype, 'clientWidth', width)
    }
  })
  afterEach(() => restoreWidth())

  it('carries only the words a model has, wraps the camera beside them, drops glyphs under 19rem and never scrolls sideways', async () => {
    render(<DocumentView placement="beside" file={modelDocument} projectId="proj-1" />)
    await screen.findByTestId('ifc-canvas')
    expect(screen.getByTestId('document-view')).toHaveAttribute('data-width', 'narrow')

    const words = screen.getByTestId('model-tools')
    await within(words).findByTestId('model-tool-annotate')
    expect(within(words).getAllByRole('button').map((word) => word.textContent)).toEqual(['Measure', 'Section', 'Annotation'])
    for (const word of within(words).getAllByRole('button')) expect(word.className).toContain('@max-[19rem]:[&_svg]:hidden')

    const place = screen.getByTestId('model-place')
    expect(within(place).getByRole('button', { name: 'View' })).toBeInTheDocument()
    expect(within(place).getByRole('button', { name: 'Fit the whole model' })).toBeInTheDocument()
    expect(within(words).queryByRole('button', { name: 'View' })).toBeNull()

    const bar = screen.getByTestId('model-bar')
    for (const box of [bar, words, place]) {
      expect(box.className).toMatch(/(^|\s)flex-wrap(-reverse)?(\s|$)/)
      expect(box.className).toContain('max-w-full')
      expect(box.className).not.toContain('overflow-x-auto')
    }
    expect(bar.firstElementChild).toBe(words)
  })
})
