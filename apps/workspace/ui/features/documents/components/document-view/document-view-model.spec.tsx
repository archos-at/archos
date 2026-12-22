import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useEffect } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'

import { model, setWebGpu } from '@/features/bim/components/model-view.fixtures'
import { DocumentView } from './document-view'
import { mockFile } from './document-view.fixtures'

const MODEL = model({ documentId: 'doc-ifc', projectId: 'proj-1' })

const { NO_ELEMENTS } = vi.hoisted(() => ({ NO_ELEMENTS: [] as never[] }))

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
  useBimElements: (modelId: string | null) => ({ data: modelId ? NO_ELEMENTS : null, readAt: null, isLoading: false, error: null, reload: () => {} }),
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
