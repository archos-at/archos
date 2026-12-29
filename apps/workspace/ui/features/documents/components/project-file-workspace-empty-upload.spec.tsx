import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { ProjectFileWorkspace } from './project-file-workspace'
import { useDocumentsStore } from '../store'
import { renderWorkspace, resetPreviewStore } from './project-file-workspace.fixtures'

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn(), back: vi.fn(), forward: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/app/projects/proj-1/files',
  useSearchParams: () => new URLSearchParams(),
}))

const toastError = vi.fn()
vi.mock('sonner', () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: (...args: unknown[]) => toastError(...args),
    warning: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(() => 'reading'),
    dismiss: vi.fn(),
  }),
}))

vi.mock('@/hooks/use-media-query', () => ({ useMediaQuery: () => false }))

vi.mock('@/features/bim/components/model-view', () => ({
  ModelView: () => <div data-testid="model-view" />,
}))

vi.mock('@/features/knowledge/components/pdf-viewer-dialog', () => ({
  PdfViewerDialog: () => null,
}))

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    authRequired: true,
    fileUpload: {
      acceptedTypes: '.pdf,.docx,.txt,.md',
      acceptedMimeTypes: ['application/pdf', 'text/plain', 'text/markdown'],
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))

describe('ProjectFileWorkspace — uploading an empty file', () => {
  const uploads: string[] = []

  beforeEach(() => {
    vi.clearAllMocks()
    uploads.length = 0
    resetPreviewStore()
    useDocumentsStore.getState().clearError()
    server.use(
      http.get('/api/documents', () => HttpResponse.json({ documents: [] })),
      http.get('/api/projects/:projectId/folders', () => HttpResponse.json({ folders: [] })),
      http.post('/api/documents/name-matches', () => HttpResponse.json({ documents: [] })),
      http.post('/api/documents/upload', ({ request }) => {
        uploads.push(request.url)
        return HttpResponse.json({ error: 'empty', code: 'FILE_EMPTY' }, { status: 422 })
      }),
    )
  })

  it('says so once, in the banner above the list, and sends nothing', async () => {
    renderWorkspace(<ProjectFileWorkspace projectId="proj-1" projectName="Test" collectionName="test-coll" initialFiles={[]} initialFolders={[]} />)

    const [input] = screen.getAllByTestId('project-upload-input') as HTMLInputElement[]
    const empty = new File([], 'Leer.pdf', { type: 'application/pdf' })
    Object.defineProperty(input, 'files', { value: [empty], configurable: true })
    fireEvent.change(input)

    const banner = (await screen.findByText('Upload problem')).closest('[role="alert"]')
    expect(banner).toHaveTextContent('“Leer.pdf” is empty (0 bytes). Upload it again.')
    expect(screen.getAllByText(/is empty \(0 bytes\)/)).toHaveLength(1)
    expect(toastError).not.toHaveBeenCalled()
    expect(uploads).toEqual([])
  })
})

describe('ProjectFileWorkspace — the notice strip over a level', () => {
  it('takes no room over the listing while its notices have nothing to say', () => {
    server.use(http.get('*', () => HttpResponse.json({ documents: [], folders: [] })))
    const { container } = renderWorkspace(
      <ProjectFileWorkspace projectId="proj-1" projectName="Test" collectionName="test-coll" initialFiles={[]} initialFolders={[]} officeStandards />
    )
    const strips = [...container.querySelectorAll('.listing-container.pt-3')]
    expect(strips.length).toBeGreaterThan(0)
    for (const strip of strips) expect(strip).toHaveClass('empty:hidden')
  })
})
