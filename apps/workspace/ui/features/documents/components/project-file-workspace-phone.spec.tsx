import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type ReactNode } from 'react'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { ProjectFileWorkspace } from './project-file-workspace'
import type { DocumentWireRow } from '../lib/file-item'
import { useFilePreviewStore } from '../stores/file-preview-store'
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

const toastSuccess = vi.fn()
const toastError = vi.fn()
vi.mock('sonner', () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccess(...args),
    error: (...args: unknown[]) => toastError(...args),
    loading: vi.fn(() => 'reading'),
    dismiss: vi.fn(),
  },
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

describe('ProjectFileWorkspace — mobile preview overlay', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    searchParams = new URLSearchParams()
    server.use(
      http.get('/api/projects/:projectId/folders', () => HttpResponse.json({ folders: [] })),
      http.get('/api/documents', () =>
        HttpResponse.json({
          documents: [
            {
              id: 'doc-1',
              filename: 'notes.txt',
              fileSize: 128,
              contentType: 'text/plain',
              status: 'completed',
              folderId: null,
              createdAt: '2026-01-01T00:00:00Z',
              errorMessage: null,
            },
          ],
        })
      ),
      http.get('/api/documents/:id/preview', () => HttpResponse.json({ url: null })),
    )
  })

  it('renders the preview as a labelled modal dialog and closes on ×, leaving Escape to what is inside it', async () => {
    renderWorkspace(
      <ProjectFileWorkspace projectId="proj-1" projectName="Test" collectionName="test-coll" />
    )

    const fileRow = await findFileButton(/notes\.txt/i)
    fireEvent.click(fileRow)

    const dialog = await screen.findByRole('dialog', { name: /File preview: notes\.txt/i })
    expect(dialog).toBeInTheDocument()

    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: /File preview: notes\.txt/i })).toBeInTheDocument()

    fireEvent.click(within(dialog).getByTestId('document-view-close'))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})

async function startPicking(user: ReturnType<typeof userEvent.setup>): Promise<void> {
  await user.click(await screen.findByTestId('files-more'))
  await user.click(await screen.findByTestId('selection-start'))
}

describe('ProjectFileWorkspace — on a phone', () => {
  const photo = (id: string, filename: string): DocumentWireRow => ({
    id,
    filename,
    displayName: null,
    fileSize: 4_000_000,
    contentType: 'image/jpeg',
    status: 'completed',
    folderId: null,
    createdAt: '2026-06-14T09:00:00.000Z',
    errorMessage: null,
    summary: null,
    pageCount: null,
    chunkCount: null,
    contentTypes: null,
    tags: null,
    assignees: [],
    authoredBy: 'user' as const,
  })
  const photos = [photo('p1', 'IMG_0001.jpg'), photo('p2', 'IMG_0002.jpg'), photo('p3', 'IMG_0003.jpg')]
  const folders = [{ id: 'f-site', name: 'Baustelle', parentId: null, path: '/Baustelle' }]

  beforeEach(() => {
    vi.clearAllMocks()
    searchParams = new URLSearchParams()
    resetPreviewStore()
    media.phone = true
    window.localStorage.clear()
    server.use(http.get('/api/projects/:projectId/folders', () => HttpResponse.json({ folders })))
  })
  afterEach(() => {
    media.phone = false
    window.localStorage.clear()
  })

  const phoneWorkspace = (props: Partial<Parameters<typeof ProjectFileWorkspace>[0]> = {}) => (
    <ProjectFileWorkspace
      projectId="proj-1"
      projectName="Test"
      collectionName="test-coll"
      initialFiles={photos}
      initialFolders={folders}
      {...props}
    />
  )

  it('offers the upload nowhere to a reader who may only read', () => {
    renderWorkspace(phoneWorkspace({ initialRootAccess: 'read' }))
    expect(screen.queryByTestId('files-upload-fab')).toBeNull()
  })

  it('files several photos into a folder in one gesture, as one server run, with one message', async () => {
    const user = userEvent.setup()
    const started: Array<{ items: Array<{ kind: string; id: string }>; folderId: unknown }> = []
    const patched: string[] = []
    server.use(
      http.patch('/api/documents/:id/folder', ({ params }) => {
        patched.push(String(params.id))
        return HttpResponse.json({ ok: true })
      }),
      http.post('/api/documents/move-runs', async ({ request }) => {
        const body = (await request.json()) as (typeof started)[number]
        started.push(body)
        return HttpResponse.json(
          {
            id: 'run_1',
            status: 'moved',
            folderId: body.folderId,
            total: body.items.length,
            moved: body.items,
            refused: [],
            conflicts: [],
            skipped: [],
            returned: [],
            returnFailed: [],
          },
          { status: 202 }
        )
      })
    )
    renderWorkspace(phoneWorkspace())

    await startPicking(user)
    expect(screen.getByTestId('selection-bar')).toBeInTheDocument()
    expect(screen.getByTestId('selection-count')).toHaveTextContent('0 selected')
    const cards = screen.getAllByTestId('file-card')
    await user.click(cards[0]!)
    await user.click(cards[1]!)
    expect(screen.getByTestId('selection-count')).toHaveTextContent('2 selected')
    expect(useFilePreviewStore.getState().file).toBeNull()
    expect(screen.queryByTestId('files-upload-fab')).toBeNull()

    await user.click(screen.getByTestId('selection-move'))
    await user.click(await screen.findByTestId('folder-picker-f-site'))

    await waitFor(() => expect(started).toHaveLength(1))
    expect(started[0]).toMatchObject({ folderId: 'f-site', items: [{ kind: 'document' }, { kind: 'document' }] })
    expect(patched).toEqual([])
    expect(toastSuccess).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(screen.queryByTestId('selection-bar')).toBeNull())
  })

  it('selects every document and folder of the level with „Alle"', async () => {
    const user = userEvent.setup()
    renderWorkspace(phoneWorkspace())
    await startPicking(user)
    await user.click(screen.getByTestId('selection-all'))
    expect(screen.getByTestId('selection-count')).toHaveTextContent('4 selected')
  })

  it('ends the selection with „Fertig" and opens files again', async () => {
    const user = userEvent.setup()
    renderWorkspace(phoneWorkspace())
    await startPicking(user)
    await user.click(screen.getByTestId('selection-done'))
    expect(screen.queryByTestId('selection-bar')).toBeNull()
    await user.click(screen.getAllByTestId('file-card')[0]!)
    await waitFor(() => expect(useFilePreviewStore.getState().file?.id).toBeDefined())
  })

  it('ends the selection from the menu entry that began it, and leaves the focus on the menu', async () => {
    const user = userEvent.setup()
    renderWorkspace(phoneWorkspace())
    const more = await screen.findByTestId('files-more')
    const entries = (): string[] => Array.from(screen.getByRole('menu').querySelectorAll('[role^=menuitem]')).map((entry) => entry.textContent ?? '')
    await user.click(more)
    await screen.findByTestId('selection-start')
    const before = entries()
    await user.click(screen.getByTestId('selection-start'))

    await user.click(more)
    expect(await screen.findByTestId('selection-start')).toHaveTextContent('Done')
    expect(entries().map((entry) => (entry === 'Done' ? 'Select' : entry))).toEqual(before)
    await user.click(screen.getByTestId('selection-start'))
    await waitFor(() => expect(screen.queryByTestId('selection-bar')).toBeNull())

    await startPicking(user)
    await user.click(screen.getByTestId('selection-done'))
    expect(more).toHaveFocus()
  })

  it('lets a reader who may only read select (to download a ZIP), but add nothing', async () => {
    const user = userEvent.setup()
    renderWorkspace(phoneWorkspace({ initialRootAccess: 'read' }))
    await user.click(await screen.findByTestId('files-more'))
    expect(await screen.findByTestId('selection-start')).toBeInTheDocument()
    expect(screen.queryByTestId('files-add')).toBeNull()
  })
})
