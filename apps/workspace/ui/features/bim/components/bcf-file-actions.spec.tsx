import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { BcfImportResult } from '@/lib/annotations/bcf-import-wire'
import { AnnotationRequestError } from '@/lib/annotations/client'
import type { BimModelHeaderView } from '../lib/model-header'

const state = vi.hoisted(() => ({
  models: null as BimModelHeaderView[] | null,
  isLoading: false,
  error: null as string | null,
  push: vi.fn(),
  importBcfDocument: vi.fn(),
  toast: { loading: vi.fn(() => 'pending'), success: vi.fn(), error: vi.fn() },
}))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: state.push }) }))
vi.mock('sonner', () => ({ toast: state.toast }))
vi.mock('../hooks/use-project-bim-models', () => ({
  useProjectBimModels: () => ({ data: state.models, isLoading: state.isLoading, error: state.error, reload: () => {} }),
}))
vi.mock('../lib/bcf-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../lib/bcf-client')>()),
  importBcfDocument: state.importBcfDocument,
}))

const { BcfFileActions } = await import('./bcf-file-actions')

const model = (values: Partial<BimModelHeaderView> = {}): BimModelHeaderView => ({
  id: 'model-1',
  documentId: 'model-doc-1',
  projectId: 'proj-1',
  filename: 'Haus-A.ifc',
  displayName: null,
  status: 'ready',
  schemaVersion: 'IFC4',
  elementCount: 1842,
  errorMessage: null,
  summary: null,
  extractedAt: null,
  newerVersion: null,
  arrivedAt: '2026-12-01T09:00:00Z',
  ...values,
})

const result: BcfImportResult = {
  importId: 'import-1',
  version: '2.1',
  otherModel: false,
  topics: [
    { guid: 'a', outcome: 'unchanged', annotationId: 'mark-old', number: 1, notes: [] },
    { guid: 'b', outcome: 'created', annotationId: 'mark-new', number: 2, notes: [] },
  ],
  counts: { created: 1, updated: 0, unchanged: 1, skipped: 0, failed: 0 },
}

const download = vi.fn()
const show = () => render(<BcfFileActions projectId="proj-1" documentId="bcf-doc" onDownload={download} downloading={false} />)

beforeEach(() => {
  vi.clearAllMocks()
  state.models = []
  state.isLoading = false
  state.error = null
  state.importBcfDocument.mockResolvedValue(result)
})

describe('a BCF file in the project files', () => {
  it('says a model is needed first when the project has none of its own, and offers only the download', () => {
    state.models = [model({ projectId: null, documentId: 'office-model' })]
    show()
    expect(screen.getByTestId('bcf-file-status')).toHaveTextContent('This project has no building model yet')
    expect(screen.queryByTestId('bcf-file-bring')).toBeNull()
    expect(screen.queryByTestId('bcf-file-choose')).toBeNull()
    expect(screen.getByRole('button', { name: 'Download' })).toBeEnabled()
  })

  it('brings the topics onto the one model on a click, and shows the panel’s summary with a way to the annotations', async () => {
    state.models = [model({ displayName: 'Haus A' }), model({ id: 'model-x', status: 'failed', documentId: 'broken' })]
    show()
    expect(state.importBcfDocument).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Bring onto Haus A' }))

    expect(state.importBcfDocument).toHaveBeenCalledWith('model-doc-1', 'bcf-doc')
    const [title, options] = state.toast.success.mock.calls[0] as unknown as [string, { action: { label: string; onClick: () => void } }]
    expect(title).toBe('BCF file imported: 1 new, 1 unchanged.')
    expect(options.action.label).toBe('Open annotations')
    options.action.onClick()
    expect(state.push).toHaveBeenCalledWith('/app/projects/proj-1/files?doc=model-doc-1&mark=mark-new')
  })

  it('lets the person pick the model when the project has several', async () => {
    state.models = [model({ displayName: 'Haus A' }), model({ id: 'model-2', documentId: 'model-doc-2', displayName: 'Haus B' })]
    show()
    expect(screen.queryByTestId('bcf-file-bring')).toBeNull()

    await userEvent.click(screen.getByRole('button', { name: 'Bring onto a model …' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Haus B' }))

    expect(state.importBcfDocument).toHaveBeenCalledWith('model-doc-2', 'bcf-doc')
  })

  it('names why the import was refused', async () => {
    state.models = [model({ displayName: 'Haus A' })]
    state.importBcfDocument.mockRejectedValue(new AnnotationRequestError(422, 'UNPROCESSABLE', 'x', 'model-not-ready'))
    show()

    await userEvent.click(screen.getByRole('button', { name: 'Bring onto Haus A' }))

    expect(state.toast.error).toHaveBeenCalledWith('The model is still being read. Import the file once it is ready.', { id: 'pending' })
  })
})
