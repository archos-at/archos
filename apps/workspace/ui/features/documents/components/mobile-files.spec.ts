import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactElement, type ReactNode } from 'react'
import { render, screen, waitFor, within } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { toast } from 'sonner'
import { server } from '@/mocks/server'
import { shelfGet } from '@/test-utils/shelf-handlers'
import { ROW_REVEAL } from '@/components/ui/row-hairline'
import type { FolderBinEntry, FolderBinListing } from '@/adapters/api/folder-bin-client'
import { FileListView } from './file-list-view'
import { FolderRow } from './folder-table-row'
import { FolderBinPanel } from './folder-bin-panel'
import type { FileItem, FolderItem } from '../file-types'
import { emptyTally } from '../lib/folder-knowledge'

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(() => 'reading'),
    dismiss: vi.fn(),
  },
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    refresh: vi.fn(),
    back: vi.fn(),
    forward: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => '/app/projects/p1/files',
  useSearchParams: () => searchParams,
}))

vi.mock('../hooks/use-project-documents', () => ({
  useProjectDocuments: vi.fn().mockImplementation(() => ({
    uploadFiles: vi.fn(),
    retryFile: vi.fn(),
    isUploading: false,
    trackedFiles: [],
    error: null,
    clearError: vi.fn(),
  })),
}))

vi.mock('@/features/bim/components/ifc-file-preview', () => ({
  IfcFilePreview: () => createElement('div', { 'data-testid': 'ifc-file-preview' }),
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
      maxTotalSizeMB: 100,
      maxFileSize: 100 * 1024 * 1024,
      maxTotalSize: 100 * 1024 * 1024,
      maxFileCount: 10,
    },
  }),
}))

let searchParams = new URLSearchParams()

const LONG_NAME = 'Brandschutzkonzept Gebäude A Erdgeschoss Revision 07 final.pdf'

const doc = (filename: string, overrides: Partial<FileItem> = {}): FileItem => ({
  id: filename,
  filename,
  displayName: null,
  fileSize: 1_000,
  contentType: 'application/pdf',
  status: 'completed',
  folderId: null,
  createdAt: '2026-06-01T09:00:00Z',
  errorMessage: null,
  summary: null,
  pageCount: null,
  chunkCount: null,
  contentTypes: null,
  tags: null,
  topics: null,
  capture: null,
  ...overrides,
})

const folder = (id: string, name: string): FolderItem => ({ id, parentId: null, name, path: name })

const entry = (overrides: Partial<FolderBinEntry> = {}): FolderBinEntry => ({
  folderId: 'f-vertraege',
  name: 'Verträge',
  path: 'Verwaltung/Verträge',
  deletedAt: '2026-10-04T09:12:00Z',
  deletedBy: { userId: 'user_gf', name: 'Gerda Fischer' },
  purgeAfter: '2026-10-18T09:12:00Z',
  status: 'pending',
  documents: 14,
  folders: 2,
  canRestore: true,
  document: null,
  ...overrides,
})

const listing = (entries: FolderBinEntry[], rights: Partial<FolderBinListing> = {}): FolderBinListing => ({
  entries,
  canPurge: false,
  purgeable: 0,
  nextCursor: null,
  ...rights,
})

const answer = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

const inTable = (row: ReactNode): ReactElement => createElement('table', null, createElement('tbody', null, row))

beforeEach(() => {
  searchParams = new URLSearchParams()
  window.localStorage.clear()
  server.use(
    http.get('/api/projects/:projectId/folders', () => HttpResponse.json({ folders: [] })),
    http.get('/api/office-shelf/folders', () => HttpResponse.json({ folders: [] })),
    shelfGet('project', '/api/documents', () =>
      HttpResponse.json({
        documents: [{ ...doc(LONG_NAME), id: 'doc-1', status: 'completed', tags: ['Brandschutz'] }],
      })
    ),
    http.get('/api/documents/:id/preview', () => HttpResponse.json({ url: null }))
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the Papierkorb', () => {
  it('keeps the permanent action two deliberate steps from restore: a menu, then a confirm', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'DELETE'
        ? answer(200, { status: 'purged', counts: { documents: 14, folders: 2, memoryNotes: 0, answers: 0, conversations: 0, reports: 0, tracesErased: 0 } })
        : answer(200, listing([]))
    )
    vi.stubGlobal('fetch', fetchMock)
    render(createElement(FolderBinPanel, { shelf: { kind: 'project', projectId: 'p1' }, initial: listing([entry()], { canPurge: true }) }))

    expect(screen.getByTestId('bin-restore-f-vertraege')).toBeDefined()
    expect(screen.queryByTestId('bin-purge-f-vertraege')).toBeNull()

    const actions = screen.getByTestId('bin-actions-f-vertraege')
    for (const token of ROW_REVEAL.split(/\s+/).filter(Boolean)) expect(actions.classList).toContain(token)

    await userEvent.click(actions)
    const purge = await screen.findByTestId('bin-purge-f-vertraege')
    expect(purge.className).toMatch(/destructive/)
    await userEvent.click(purge)
    expect(fetchMock).not.toHaveBeenCalled()

    await userEvent.click(await screen.findByTestId('bin-purge-confirm'))
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([url, init]) => init?.method === 'DELETE' && String(url).endsWith('/bin/f-vertraege'))).toBe(true)
    )
    expect(toast.error).not.toHaveBeenCalled()
  })
})

describe('the list keeps its columns at a laptop’s width and says them on a phone', () => {
  it('says size and age on a narrow row’s second line, for files and folders alike', () => {
    const { unmount } = render(
      createElement(FileListView, { files: [doc('Plan_1.pdf')], selectedFileId: null, onSelectFile: vi.fn() })
    )
    const fileMeta = screen.getByTestId('file-list-meta')
    expect(fileMeta.classList).toContain('@xl/filelist:hidden')
    unmount()

    const { container } = render(
      inTable(
        createElement(FolderRow, {
          folder: folder('F1', 'Pläne'),
          itemCount: 2,
          lastModified: '2026-06-01T09:00:00Z',
          knowledge: emptyTally(),
          onOpen: vi.fn(),
          onRenameFolder: vi.fn(async () => true),
          onDeleteFolder: vi.fn(async () => true),
        })
      )
    )
    const folderMeta = Array.from(container.querySelectorAll('span')).find((span) =>
      span.classList.contains('@xl/filelist:hidden')
    )
    expect(folderMeta).toBeDefined()
    expect(within(container).getByText('Pläne')).toBeInTheDocument()
    const dateCell = Array.from(container.querySelectorAll('td')).find((cell) =>
      cell.classList.contains('@2xl/filelist:table-cell')
    )
    expect(dateCell?.textContent).not.toBe('—')
  })
})
