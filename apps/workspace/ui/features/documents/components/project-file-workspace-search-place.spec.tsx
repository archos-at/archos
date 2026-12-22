import { beforeEach, describe, expect, it, vi } from 'vitest'
import { type ReactNode } from 'react'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { ProjectFileWorkspace } from './project-file-workspace'
import type { DocumentWireRow } from '../lib/file-item'
import { findFileButton, renderWorkspace, resetPreviewStore } from './project-file-workspace.fixtures'

const mockUploadFiles = vi.fn()

const routerReplace = vi.fn()
const routerPush = vi.fn()
let searchParams = new URLSearchParams()
vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: (...args: unknown[]) => routerPush(...args),
    replace: (...args: unknown[]) => routerReplace(...args),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => '/app/projects/p1/files',
  useSearchParams: () => searchParams,
}))

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), loading: vi.fn(() => 'reading'), dismiss: vi.fn() },
}))

vi.mock('@/hooks/use-is-mobile', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/use-is-mobile')>()),
  useIsMobile: () => true,
}))

const media = vi.hoisted(() => ({ phone: false }))
vi.mock('@/hooks/use-media-query', () => ({ useMediaQuery: () => media.phone }))

vi.mock('@/features/bim/components/model-view', () => ({
  ModelView: () => <div data-testid="model-view" />,
}))

vi.mock('@/features/knowledge/components/pdf-viewer-dialog', () => ({
  PdfViewerDialog: () => null,
}))

vi.mock('../hooks/use-project-documents', () => ({
  useProjectDocuments: vi.fn().mockImplementation(() => ({
    uploadFiles: mockUploadFiles,
    retryFile: vi.fn(),
    isUploading: false,
    trackedFiles: [],
    error: null,
    clearError: vi.fn(),
  })),
}))

vi.mock('@/components/shell/project-section-frame', () => ({
  ProjectSectionActions: ({ children }: { children: ReactNode }) => children,
  ProjectSectionTabActions: () => null,
  useSectionTabActionsSlot: () => false,
  ProjectSectionPlace: () => null,
  useSectionPlaceSlot: () => false,
  useSectionToolTier: () => null,
  SectionLevelTools: () => null,
  useSectionNewFolder: () => null,
  useSectionPrimaryYields: () => false,
  useInSectionToolRow: () => false,
}))

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    authRequired: true,
    fileUpload: {
      acceptedTypes: '.pdf,.docx,.txt,.md',
      acceptedMimeTypes: ['application/pdf', 'text/plain', 'text/markdown'],
      maxTotalSizeMB: 100,
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))

const row = (id: string, filename: string, folderId: string | null): DocumentWireRow => ({
  id,
  filename,
  displayName: null,
  fileSize: 2048,
  contentType: 'application/pdf',
  status: 'completed',
  folderId,
  createdAt: '2026-06-14T09:00:00.000Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
  assignees: [],
  authoredBy: 'user',
})

const FOLDERS = [
  { id: 'f-plans', parentId: null, name: 'Pläne', path: 'Pläne' },
  { id: 'f-eg', parentId: 'f-plans', name: 'EG', path: 'Pläne/EG' },
  { id: 'f-notices', parentId: null, name: 'Bescheide', path: 'Bescheide' },
]

const here = row('d-here', 'Plan-Pläne.pdf', 'f-plans')
const below = row('d-below', 'Plan-EG.pdf', 'f-eg')
const beside = row('d-beside', 'Plan-Bescheid.pdf', 'f-notices')

const FINISHED_QUERY = 'Plan'

let reads: URLSearchParams[]

beforeEach(() => {
  vi.clearAllMocks()
  resetPreviewStore()
  reads = []
  server.use(
    http.get('/api/documents', ({ request }) => {
      const params = new URL(request.url).searchParams
      reads.push(params)
      const query = params.get('q')
      if (!query) return HttpResponse.json({ documents: [here], nextCursor: null })
      const wholeShelf = query === FINISHED_QUERY && params.get('subtree') !== 'true'
      const documents = wholeShelf ? [here, below, beside] : [here, below]
      return HttpResponse.json({ documents, nextCursor: null })
    }),
    http.get('/api/projects/:projectId/folders', () => HttpResponse.json({ folders: FOLDERS })),
  )
})

const workspace = () =>
  renderWorkspace(<ProjectFileWorkspace projectId="proj-1" projectName="Test" collectionName="test-coll" initialFolders={FOLDERS} />)

describe('ProjectFileWorkspace — where a name search looks', () => {
  it('searches the whole shelf from inside a folder, and offers to keep to the folder', async () => {
    const user = userEvent.setup()
    searchParams = new URLSearchParams('folder=f-plans')
    workspace()
    expect(await findFileButton(/Plan-Pläne\.pdf/)).toBeInTheDocument()
    expect(screen.queryByTestId('search-within')).not.toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: /search/i }), 'Plan')
    await waitFor(() => expect(reads.some((params) => params.get('q') === 'Plan')).toBe(true))
    const asked = reads.find((params) => params.get('q') === 'Plan')!
    expect(asked.has('folderId')).toBe(false)
    expect(asked.has('subtree')).toBe(false)
    expect(await findFileButton(/Plan-Bescheid\.pdf/)).toBeInTheDocument()
    await user.click(screen.getByTestId('search-within-folder'))
    expect(routerReplace).toHaveBeenCalledWith('/app/projects/p1/files?folder=f-plans&within=folder', { scroll: false })
  })

  it('asks the server for the folder and its subfolders once the reader keeps the search to it', async () => {
    const user = userEvent.setup()
    searchParams = new URLSearchParams('folder=f-plans&within=folder')
    workspace()
    expect(await findFileButton(/Plan-Pläne\.pdf/)).toBeInTheDocument()
    expect(screen.getByTestId('search-within-folder')).toHaveAttribute('data-state', 'on')
    await user.type(screen.getByRole('textbox', { name: /search/i }), 'Plan')
    await waitFor(() => expect(reads.some((params) => params.get('q') === 'Plan')).toBe(true))
    const asked = reads.find((params) => params.get('q') === 'Plan')!
    expect(asked.get('folderId')).toBe('f-plans')
    expect(asked.get('subtree')).toBe('true')
    expect(await findFileButton(/Plan-EG\.pdf/)).toBeInTheDocument()
    expect(screen.queryByText('Plan-Bescheid.pdf')).not.toBeInTheDocument()
  })

  it('shows a found file in its folder from its menu, with the file open and the search cleared', async () => {
    const user = userEvent.setup()
    searchParams = new URLSearchParams('folder=f-plans')
    workspace()
    expect(await findFileButton(/Plan-Pläne\.pdf/)).toBeInTheDocument()
    const field = screen.getByRole('textbox', { name: /search/i })
    await user.type(field, 'Plan')
    const found = await findFileButton(/Plan-Bescheid\.pdf/)
    const card = found.closest('[data-file-id]') as HTMLElement
    expect(within(card).getByTestId('file-card-where')).toHaveTextContent('Bescheide')
    await user.click(within(card).getByTestId('document-actions-trigger'))
    await user.click(await screen.findByTestId('document-action-show-in-folder'))
    expect(routerPush).toHaveBeenCalledWith('/app/projects/p1/files?folder=f-notices&doc=d-beside', { scroll: false })
    expect(field).toHaveValue('')
  })

  it('offers the spelling the shelf suggests for a name that is not on screen, and searches for it', async () => {
    const user = userEvent.setup()
    searchParams = new URLSearchParams('folder=f-plans')
    server.use(
      http.get('/api/documents', ({ request }) => {
        const q = new URL(request.url).searchParams.get('q')
        if (q === 'Bescheit') return HttpResponse.json({ documents: [], nextCursor: null, suggestion: 'Plan-Bescheid' })
        return HttpResponse.json({ documents: q ? [beside] : [here], nextCursor: null })
      }),
    )
    workspace()
    const field = screen.getByRole('textbox', { name: /search/i })
    await user.type(field, 'Bescheit')
    await user.click(await screen.findByRole('button', { name: 'Search for “Plan-Bescheid”' }))
    expect(field).toHaveValue('Plan-Bescheid')
    expect(await findFileButton(/Plan-Bescheid\.pdf/)).toBeInTheDocument()
  })

  it('offers „Show in folder“ on no file of the folder on screen while nothing is searched', async () => {
    const user = userEvent.setup()
    searchParams = new URLSearchParams('folder=f-plans')
    workspace()
    const card = (await findFileButton(/Plan-Pläne\.pdf/)).closest('[data-file-id]') as HTMLElement
    await user.click(within(card).getByTestId('document-actions-trigger'))
    expect(await screen.findByTestId('document-action-open')).toBeInTheDocument()
    expect(screen.queryByTestId('document-action-show-in-folder')).not.toBeInTheDocument()
  })
})

describe('ProjectFileWorkspace — picking the hits of a name search', () => {
  const card = async (name: RegExp) => (await findFileButton(name)).closest('[data-file-id]') as HTMLElement

  it('picks hits from several folders with Ctrl-click and offers the selection bar over them', async () => {
    const user = userEvent.setup()
    searchParams = new URLSearchParams('folder=f-plans')
    workspace()
    expect(await findFileButton(/Plan-Pläne\.pdf/)).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: /search/i }), 'Plan')
    const beside = await card(/Plan-Bescheid\.pdf/)
    const below = await card(/Plan-EG\.pdf/)
    await user.keyboard('{Control>}')
    await user.click(beside)
    await user.click(below)
    await user.keyboard('{/Control}')
    expect(screen.getByTestId('selection-count')).toHaveTextContent('2 selected')
    expect(screen.getByTestId('selection-move')).toBeInTheDocument()
  })

  it('drops a picked hit the narrower query no longer finds', async () => {
    const user = userEvent.setup()
    searchParams = new URLSearchParams('folder=f-plans')
    workspace()
    expect(await findFileButton(/Plan-Pläne\.pdf/)).toBeInTheDocument()
    const field = screen.getByRole('textbox', { name: /search/i })
    await user.type(field, 'Plan')
    const beside = await card(/Plan-Bescheid\.pdf/)
    const below = await card(/Plan-EG\.pdf/)
    await user.keyboard('{Control>}')
    await user.click(beside)
    await user.click(below)
    await user.keyboard('{/Control}')
    expect(screen.getByTestId('selection-count')).toHaveTextContent('2 selected')
    await user.type(field, '-E')
    await waitFor(() => expect(screen.queryByText('Plan-Bescheid.pdf')).not.toBeInTheDocument())
    expect(screen.getByTestId('selection-count')).toHaveTextContent('1 selected')
  })

  it('offers no move for a hit in a folder the reader may only read, until a hit that may move joins it', async () => {
    const user = userEvent.setup()
    const folders = FOLDERS.map((folder) => (folder.id === 'f-notices' ? { ...folder, access: 'read' as const } : folder))
    server.use(http.get('/api/projects/:projectId/folders', () => HttpResponse.json({ folders })))
    searchParams = new URLSearchParams('folder=f-plans')
    renderWorkspace(<ProjectFileWorkspace projectId="proj-1" projectName="Test" collectionName="test-coll" initialFolders={folders} />)
    expect(await findFileButton(/Plan-Pläne\.pdf/)).toBeInTheDocument()
    await user.type(screen.getByRole('textbox', { name: /search/i }), 'Plan')
    const beside = await card(/Plan-Bescheid\.pdf/)
    const below = await card(/Plan-EG\.pdf/)
    await user.keyboard('{Control>}')
    await user.click(beside)
    await user.keyboard('{/Control}')
    expect(screen.getByTestId('selection-count')).toHaveTextContent('1 selected')
    expect(screen.queryByTestId('selection-move')).not.toBeInTheDocument()
    expect(screen.queryByTestId('selection-delete')).not.toBeInTheDocument()
    await user.keyboard('{Control>}')
    await user.click(below)
    await user.keyboard('{/Control}')
    expect(screen.getByTestId('selection-move')).toBeInTheDocument()
  })
})
