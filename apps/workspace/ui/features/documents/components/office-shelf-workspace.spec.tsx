import { beforeAll, afterEach, describe, expect, it, vi, beforeEach } from 'vitest'
import type { ReactElement } from 'react'
import { fireEvent, render as renderUi, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { strToU8, zipSync } from 'fflate'
import { server } from '@/mocks/server'
import { OfficeShelfWorkspace } from './office-shelf-workspace'
import { useDocumentUpload } from '../hooks/use-document-upload'
import { shelfGet, shelfPost } from '@/test-utils/shelf-handlers'
import { FilePreviewHost } from './file-preview-host'
import { resetPreviewStore } from './project-file-workspace.fixtures'
import { DocumentView } from './document-view'

beforeAll(() => DocumentView.prefetch())

const render = (ui: ReactElement) =>
  renderUi(
    <>
      {ui}
      <FilePreviewHost />
    </>,
  )

afterEach(() => {
  vi.restoreAllMocks()
  resetPreviewStore()
})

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

let currentSearch = ''
const routerPush = vi.fn()
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: routerPush, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/app/office-shelf',
  useSearchParams: () => new URLSearchParams(currentSearch),
}))

const mockUploadFiles = vi.fn()

vi.mock('../hooks/use-document-upload', () => ({
  useDocumentUpload: vi.fn().mockImplementation(() => ({
    uploadFiles: mockUploadFiles,
    cancelUpload: vi.fn(),
    retryFile: vi.fn(),
    trackedFiles: [],
    isUploading: false,
    isPolling: false,
    error: null,
    clearError: vi.fn(),
  })),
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

const officeShelfDocuments = [
  {
    id: 'doc-1',
    filename: 'brandschutz-gutachten.pdf',
    fileSize: 2048,
    contentType: 'application/pdf',
    status: 'completed',
    createdAt: '2026-01-01T00:00:00Z',
    errorMessage: null,
    summary: 'Brandschutzkonzept für mehrgeschossigen Holzbau.',
    tags: ['Brandschutz', 'Gutachten'],
  },
  {
    id: 'doc-2',
    filename: 'fassadendetail.pdf',
    fileSize: 1024,
    contentType: 'application/pdf',
    status: 'completed',
    createdAt: '2026-01-02T00:00:00Z',
    errorMessage: null,
    tags: ['Detail'],
  },
]

beforeEach(() => {
  vi.clearAllMocks()
  currentSearch = ''
  server.use(
    http.get('/api/office-shelf/folders', () => HttpResponse.json({ folders: [] })),
    shelfGet('office_shelf', '/api/documents', () =>
      HttpResponse.json({
        documents: officeShelfDocuments,
        collectionName: 'archiv_org-1',
        canManage: true,
      })
    ),
    http.get('/api/documents/:id/preview', () => HttpResponse.json({ url: null }))
  )
})

describe('OfficeShelfWorkspace — library listing', () => {
  it('reads the root of the Archiv as a level, page by page, and never drains it', async () => {
    const requests: URLSearchParams[] = []
    server.use(
      shelfGet('office_shelf', '/api/documents', ({ request }) => {
        requests.push(new URL(request.url).searchParams)
        return HttpResponse.json({ documents: officeShelfDocuments, nextCursor: null, collectionName: 'archiv_org-1', canManage: true })
      })
    )
    render(<OfficeShelfWorkspace canManage />)

    expect(await screen.findByText('brandschutz-gutachten.pdf')).toBeInTheDocument()
    expect(requests).toHaveLength(1)
    expect(requests[0].get('folderId')).toBe('root')
    expect(requests[0].get('sort')).toBe('edited')
    expect(requests[0].get('limit')).toBe('100')
  })

  it('shows the load-error state with a retry affordance when the list request fails', async () => {
    server.use(shelfGet('office_shelf', '/api/documents', () => HttpResponse.json({}, { status: 500 })))
    render(<OfficeShelfWorkspace canManage />)

    expect(await screen.findByText(/documents couldn't be loaded/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument()
  })
})

describe('OfficeShelfWorkspace — the bin', () => {
  const binListing = {
    entries: [
      {
        folderId: 'f-guides',
        name: 'Leitfäden',
        path: 'Leitfäden',
        deletedAt: '2026-11-24T09:00:00.000Z',
        deletedBy: { userId: 'user-1', name: 'Maria Huber' },
        purgeAfter: '2026-12-08T09:00:00.000Z',
        status: 'pending',
        documents: 3,
        folders: 1,
        canRestore: true,
        restoreBlocked: null,
        document: null,
      },
    ],
    canPurge: true,
    purgeable: 1,
    nextCursor: null,
  }

  it('opens the bin window on ?bin=1 and lists the office shelf’s bin, not a project’s', async () => {
    const asked: string[] = []
    server.use(
      http.get('/api/office-shelf/bin', ({ request }) => {
        asked.push(new URL(request.url).pathname)
        return HttpResponse.json(binListing)
      })
    )
    currentSearch = 'bin=1'
    render(<OfficeShelfWorkspace canManage />)

    const dialog = await screen.findByTestId('folder-bin-dialog')
    expect(within(dialog).getByText(/Deleted files and folders of the Office library/)).toBeInTheDocument()
    expect(await within(dialog).findByText('Leitfäden')).toBeInTheDocument()
    expect(asked).toEqual(['/api/office-shelf/bin'])
  })

  it('restores an entry through the office shelf’s bin route', async () => {
    const restored: string[] = []
    server.use(
      http.get('/api/office-shelf/bin', () => HttpResponse.json(binListing)),
      http.post('/api/office-shelf/bin/:folderId/restore', ({ params }) => {
        restored.push(String(params.folderId))
        return HttpResponse.json({ restoredTo: 'original', folders: 1, documents: 3 })
      })
    )
    currentSearch = 'bin=1'
    const user = userEvent.setup()
    render(<OfficeShelfWorkspace canManage />)

    await user.click(await screen.findByTestId('bin-restore-f-guides'))
    await waitFor(() => expect(restored).toEqual(['f-guides']))
  })
})

describe('OfficeShelfWorkspace — permissions', () => {
  it('leaves a read-only member the download and nothing that mutates', async () => {
    render(<OfficeShelfWorkspace canManage={false} />)
    await screen.findByText('brandschutz-gutachten.pdf')
    expect(screen.queryByRole('button', { name: /upload/i })).not.toBeInTheDocument()

    const user = userEvent.setup()
    const triggers = screen.getAllByTestId('document-actions-trigger')
    expect(triggers.length).toBeGreaterThan(0)
    await user.click(triggers[0])
    expect(await screen.findByRole('menuitem', { name: /download/i })).toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /rename/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('menuitem', { name: /delete/i })).not.toBeInTheDocument()
  })
})

describe('OfficeShelfWorkspace — what another feature adds', () => {
  it('puts a surface’s own file action in each file’s menu, for that file', async () => {
    const onSelect = vi.fn()
    const fileActions = vi.fn((file: { id: string }) => [{ type: 'item' as const, id: 'as-norm', label: 'Als Norm führen', onSelect: () => onSelect(file.id) }])
    render(<OfficeShelfWorkspace canManage fileActions={fileActions} />)
    await screen.findByText('brandschutz-gutachten.pdf')

    const user = userEvent.setup()
    await user.click(screen.getAllByTestId('document-actions-trigger')[0])
    await user.click(await screen.findByRole('menuitem', { name: 'Als Norm führen' }))
    expect(onSelect).toHaveBeenCalledWith('doc-2')
    expect(new Set(fileActions.mock.calls.map(([file]) => file.id))).toEqual(new Set(['doc-1', 'doc-2']))
  })
})

describe('OfficeShelfWorkspace — a settling document settles on screen', () => {
  let documentCalls = 0

  const corpus = (status: string) =>
    HttpResponse.json({
      documents: [
        {
          id: 'doc-ifc',
          filename: 'Haus-A.ifc',
          fileSize: 148_900_000,
          contentType: 'application/octet-stream',
          status,
          createdAt: '2026-01-01T00:00:00Z',
          errorMessage: null,
          tags: [],
        },
      ],
      collectionName: 'archiv_org-1',
      canManage: true,
    })

  const statusOf = (status: string) => HttpResponse.json({ id: 'doc-ifc', filename: 'Haus-A.ifc', status })

  beforeEach(() => {
    documentCalls = 0
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('confirms the moment the document becomes citable', async () => {
    server.use(
      shelfGet('office_shelf', '/api/documents', () => {
        documentCalls += 1
        return corpus('processing')
      }),
      http.get('/api/documents/:id/status', () => statusOf('completed'))
    )
    vi.useFakeTimers({ shouldAdvanceTime: true })

    render(<OfficeShelfWorkspace canManage />)
    await waitFor(() => expect(documentCalls).toBe(1))
    expect(toastSuccess).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(4_100)
    await waitFor(() =>
      expect(toastSuccess).toHaveBeenCalledWith(
        expect.stringContaining('Haus-A.ifc'),
        expect.anything()
      )
    )
  })

  it('reloads quietly when an upload finishes on any surface', async () => {
    const gate: { release: (() => void) | null } = { release: null }
    server.use(
      shelfGet('office_shelf', '/api/documents', async () => {
        documentCalls += 1
        if (documentCalls > 1) await new Promise<void>((resolve) => (gate.release = resolve))
        return corpus('completed')
      })
    )

    render(<OfficeShelfWorkspace canManage />)
    expect(await screen.findByText('Haus-A.ifc')).toBeInTheDocument()

    const uploadOptions = vi.mocked(useDocumentUpload).mock.calls.at(-1)?.[0]
    expect(uploadOptions?.officeShelf).toBe(true)
    uploadOptions?.onComplete?.()
    await waitFor(() => expect(documentCalls).toBe(2))
    expect(screen.getByText('Haus-A.ifc')).toBeInTheDocument()

    const callbacks = new Set(vi.mocked(useDocumentUpload).mock.calls.map(([options]) => options?.onComplete))
    expect(callbacks.size).toBe(1)

    gate.release?.()
  })
})

describe('OfficeShelfWorkspace — a link to one document', () => {
  it('opens the document ?doc= names once the corpus has it', async () => {
    currentSearch = 'doc=doc-2'
    render(<OfficeShelfWorkspace canManage />)

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getAllByText('fassadendetail.pdf').length).toBeGreaterThan(0)
  })
})

async function openActions(user: ReturnType<typeof userEvent.setup>, filename: string) {
  await user.click(await screen.findByText(filename))
  const dialog = await screen.findByRole('dialog')
  await user.click(within(dialog).getByTestId('document-actions-trigger'))
}

describe('OfficeShelfWorkspace — file operations', () => {
  it('asks before deleting, names the document and the bin, and cancels without deleting', async () => {
    let deleted = false
    server.use(
      http.post('/api/documents/:id/bin', () => {
        deleted = true
        return HttpResponse.json({ documentId: 'doc-1', binEntryId: 'holder-1', purgeAfter: '2026-12-08T10:00:00.000Z' })
      })
    )
    const user = userEvent.setup()
    render(<OfficeShelfWorkspace canManage />)

    await openActions(user, 'brandschutz-gutachten.pdf')
    await user.click(await screen.findByRole('menuitem', { name: /delete/i }))

    expect(await screen.findByText('Delete “brandschutz-gutachten.pdf”?')).toBeInTheDocument()
    expect(screen.getByText(/goes to the Office library’s bin/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /cancel/i }))
    expect(deleted).toBe(false)
    expect(screen.getAllByText('brandschutz-gutachten.pdf').length).toBeGreaterThan(0)
  })

  it('moves the document to the bin on confirm, says until when, and removes the card from the grid', async () => {
    const binned: string[] = []
    server.use(
      http.post('/api/documents/:id/bin', ({ params }) => {
        binned.push(String(params.id))
        return HttpResponse.json({ documentId: params.id, binEntryId: 'holder-1', purgeAfter: '2026-12-08T10:00:00.000Z' })
      }),
      http.delete('/api/documents/:id', () => HttpResponse.json({ error: 'not this route' }, { status: 500 }))
    )
    const user = userEvent.setup()
    render(<OfficeShelfWorkspace canManage />)

    await openActions(user, 'fassadendetail.pdf')
    await user.click(await screen.findByRole('menuitem', { name: /delete/i }))
    await user.click(await screen.findByTestId('document-delete-confirm'))

    await waitFor(() => expect(screen.queryByText('fassadendetail.pdf')).not.toBeInTheDocument())
    expect(screen.getByText('brandschutz-gutachten.pdf')).toBeInTheDocument()
    expect(binned).toEqual(['doc-2'])
    expect(toastSuccess).toHaveBeenCalledWith(expect.stringMatching(/fassadendetail\.pdf.*bin/), expect.objectContaining({ action: expect.anything() }))
  })
})

describe('OfficeShelfWorkspace — a file the Archiv already holds', () => {
  let probed: string[][]
  let shelf: Array<{ id: string; filename: string; lifecycle?: 'active' | 'archived' }>

  beforeEach(() => {
    probed = []
    shelf = officeShelfDocuments.map((doc) => ({ id: doc.id, filename: doc.filename }))
    server.use(
      shelfPost('office_shelf', '/api/documents/name-matches', async ({ request }) => {
        const { names } = (await request.json()) as { names: string[] }
        probed.push(names)
        return HttpResponse.json({
          documents: shelf
            .filter((doc) => names.includes(doc.filename))
            .map((doc) => ({
              id: doc.id,
              filename: doc.filename,
              displayName: null,
              fileSize: 2048,
              contentHash: null,
              status: 'completed',
              folderId: null,
              authoredBy: 'user',
              lifecycle: doc.lifecycle ?? 'active',
            })),
        })
      })
    )
  })

  function pick(file: File) {
    const input = screen.getAllByTestId('project-upload-input')[0] as HTMLInputElement
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }

  it('unpacks a picked zip and files its members into the folders it names', async () => {
    const user = userEvent.setup()
    let ensured: { parentId: string | null; paths: string[] } | null = null
    server.use(
      http.post('/api/office-shelf/folders/ensure', async ({ request }) => {
        ensured = (await request.json()) as { parentId: string | null; paths: string[] }
        return HttpResponse.json({ folders: [], folderIdByPath: { Statik: 'f-new' } })
      })
    )
    render(<OfficeShelfWorkspace canManage />)
    await screen.findByText('brandschutz-gutachten.pdf')

    const zip = new File(
      [zipSync({ 'Statik/nachweis.pdf': strToU8('%PDF'), 'Statik/.DS_Store': strToU8('x') }) as BlobPart],
      'Statik.zip',
      { type: 'application/zip' }
    )
    pick(zip)

    await user.click(await screen.findByTestId('folder-upload-confirm'))

    await waitFor(() => expect(mockUploadFiles).toHaveBeenCalledTimes(1))
    const [files, options] = mockUploadFiles.mock.calls[0] as [
      File[],
      { folderIdFor: (file: File) => string | null },
    ]
    expect(files.map((file) => file.name)).toEqual(['nachweis.pdf'])
    expect(files[0].type).toBe('application/pdf')
    expect(options.folderIdFor(files[0])).toBe('f-new')
    expect(ensured).toEqual({ parentId: null, paths: ['Statik'] })
  })

  it('says so, and uploads nothing, for a zip that cannot be read', async () => {
    render(<OfficeShelfWorkspace canManage />)
    await screen.findByText('brandschutz-gutachten.pdf')

    pick(new File(['not a zip'], 'kaputt.zip', { type: 'application/zip' }))

    await waitFor(() => expect(toastError).toHaveBeenCalledWith(expect.stringContaining('kaputt.zip')))
    expect(mockUploadFiles).not.toHaveBeenCalled()
    expect(screen.queryByTestId('folder-upload-dialog')).not.toBeInTheDocument()
  })

  it('asks „new version of X?" and uploads on yes', async () => {
    const user = userEvent.setup()
    render(<OfficeShelfWorkspace canManage />)
    await screen.findByText('brandschutz-gutachten.pdf')

    const revised = new File(['revised'], 'brandschutz-gutachten.pdf', { type: 'application/pdf' })
    pick(revised)

    const dialog = await screen.findByTestId('folder-upload-dialog')
    expect(dialog).toHaveAttribute('data-kind', 'single-update')
    expect(mockUploadFiles).not.toHaveBeenCalled()

    await user.click(within(dialog).getByTestId('folder-upload-confirm'))
    await waitFor(() =>
      expect(mockUploadFiles).toHaveBeenCalledWith(
        [revised],
        expect.objectContaining({ folderIdFor: expect.any(Function), screeningReleased: expect.any(Function) })
      )
    )
    expect(probed).toEqual([['brandschutz-gutachten.pdf']])
  })

  describe('one file that continues a document', () => {
    const OLDER = 'doc-older-b'
    beforeEach(() => {
      server.use(
        shelfPost('office_shelf', '/api/documents/revision-candidates', async ({ request }) => {
          const { names } = (await request.json()) as { names: string[] }
          return HttpResponse.json({
            candidates: names.map((name) => ({
              name,
              candidates: [{ id: OLDER, filename: 'Gutachten_Index_B.pdf', displayName: null, label: 'Index B' }],
              newer: true,
              higherIndex: true,
              unambiguous: true,
            })),
          })
        })
      )
    })

    const revisionOfSent = async (): Promise<string | null> => {
      await waitFor(() => expect(mockUploadFiles).toHaveBeenCalledTimes(1))
      const [files, options] = mockUploadFiles.mock.calls[0] as [File[], { revisionOf: (file: File) => string | null }]
      return options.revisionOf(files[0])
    }

    it('files it as the new Fassung with „Als neue Fassung ablegen"', async () => {
      const user = userEvent.setup()
      render(<OfficeShelfWorkspace canManage />)
      await screen.findByText('brandschutz-gutachten.pdf')

      pick(new File(['c'], 'Gutachten_Index_C.pdf', { type: 'application/pdf' }))
      const dialog = await screen.findByTestId('folder-upload-dialog')
      await waitFor(() => expect(dialog).toHaveAttribute('data-kind', 'single-revision'))
      await user.click(within(dialog).getByTestId('folder-upload-sole-revision'))

      expect(await revisionOfSent()).toBe(OLDER)
    })

    it('uploads it as a document of its own with „Als eigenes Dokument hochladen"', async () => {
      const user = userEvent.setup()
      render(<OfficeShelfWorkspace canManage />)
      await screen.findByText('brandschutz-gutachten.pdf')

      pick(new File(['c'], 'Gutachten_Index_C.pdf', { type: 'application/pdf' }))
      const dialog = await screen.findByTestId('folder-upload-dialog')
      await waitFor(() => expect(dialog).toHaveAttribute('data-kind', 'single-revision'))
      await user.click(within(dialog).getByTestId('folder-upload-sole-separate'))

      expect(await revisionOfSent()).toBeNull()
      expect(toastError).not.toHaveBeenCalled()
    })
  })
})

describe('OfficeShelfWorkspace — folders', () => {
  const FOLDERS = [
    { id: 'f-1', projectId: null, name: 'Planung', parentId: null, path: 'Planung' },
    { id: 'f-2', projectId: null, name: 'Statik', parentId: 'f-1', path: 'Planung/Statik' },
  ]
  const filed = { ...officeShelfDocuments[0], folderId: 'f-2' }
  const root = { ...officeShelfDocuments[1], folderId: null }

  beforeEach(() => {
    server.use(
      http.get('/api/office-shelf/folders', () => HttpResponse.json({ folders: FOLDERS })),
      shelfGet('office_shelf', '/api/documents', () =>
        HttpResponse.json({ documents: [filed, root], collectionName: 'archiv_org-1', canManage: true })
      )
    )
  })

  it('shows the folders of the Archiv with the documents at the root', async () => {
    render(<OfficeShelfWorkspace canManage />)

    expect(await screen.findByTestId('folder-card-f-1')).toBeInTheDocument()
    expect(screen.getByText('fassadendetail.pdf')).toBeInTheDocument()
    expect(screen.queryByText('brandschutz-gutachten.pdf')).not.toBeInTheDocument()
  })

  it('asks about the norms in the open folder only of one who may manage the office shelf, with office-standards on', async () => {
    const asked: string[] = []
    server.use(
      http.get('/api/office-shelf/folders/:folderId/norms', ({ params }) => {
        asked.push(String(params.folderId))
        return HttpResponse.json({ folderId: params.folderId, total: 2, norms: [], nextCursor: null })
      })
    )
    currentSearch = 'folder=f-2'
    const { unmount } = render(<OfficeShelfWorkspace canManage normsInFolders />)
    expect(await screen.findByTestId('office-shelf-folder-norms')).toHaveTextContent('2 files here are standards.')
    expect(asked).toEqual(['f-2'])
    unmount()

    render(<OfficeShelfWorkspace canManage={false} normsInFolders />)
    await screen.findByText('brandschutz-gutachten.pdf')
    render(<OfficeShelfWorkspace canManage />)
    await screen.findAllByText('brandschutz-gutachten.pdf')
    expect(screen.queryByTestId('office-shelf-folder-norms')).not.toBeInTheDocument()
    expect(asked).toEqual(['f-2'])
  })

  it('keeps its head in a folder and names the way there in a line under it, the way up first (KAN-86)', async () => {
    currentSearch = 'folder=f-2'
    render(<OfficeShelfWorkspace canManage organizationName="Atelier Nord" />)

    const header = screen.getByTestId('office-shelf-header')
    expect(within(header).getByRole('heading', { level: 1, name: /^Office library/ })).toBeInTheDocument()
    expect(within(header).getByTestId('page-header-crumb')).toHaveTextContent('Atelier Nord')
    const line = await screen.findByTestId('section-place-line')
    expect(within(line).getByTestId('section-place-current')).toHaveTextContent('Statik')
    expect(within(line).getByRole('button', { name: 'Planung' })).toBeInTheDocument()
    fireEvent.click(within(line).getByTestId('page-header-up'))
    expect(new URLSearchParams(String(routerPush.mock.calls.at(-1)?.[0]).split('?')[1]).get('folder')).toBe('f-1')
  })

  it('lets a read-only member walk the folders and change nothing in them', async () => {
    render(<OfficeShelfWorkspace canManage={false} />)
    expect(await screen.findByTestId('folder-card-f-1')).toBeInTheDocument()

    expect(screen.queryByRole('button', { name: /new folder/i })).not.toBeInTheDocument()
    expect(screen.getByTestId('folder-card-f-1')).not.toHaveAttribute('draggable', 'true')
  })
})
