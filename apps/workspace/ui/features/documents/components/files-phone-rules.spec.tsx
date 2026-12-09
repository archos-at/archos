import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { shelfGet } from '@/test-utils/shelf-handlers'
import { PHONE_QUERY } from '@/hooks/use-is-mobile'
import { buildFolderBrief, emptyTally } from '../lib/folder-knowledge'
import type { FileItem, FolderItem } from '../file-types'
import { everythingRead } from './folder-brief'
import { FolderBrief } from './folder-brief'

const onPhone = (phone: boolean): void => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: phone && query === PHONE_QUERY,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
  )
}

let seq = 0
const file = (overrides: Partial<FileItem>): FileItem => ({
  id: `f${(seq += 1)}`,
  filename: 'doc.pdf',
  displayName: null,
  fileSize: 1,
  contentType: 'application/pdf',
  status: 'completed',
  folderId: 'P',
  createdAt: '2026-01-01T00:00:00.000Z',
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

const FOLDERS: FolderItem[] = [{ id: 'P', parentId: null, name: 'Pläne', path: 'Pläne' }]

const DOCUMENT = {
  id: 'doc-1',
  folderId: null,
  filename: 'brandschutz-gutachten.pdf',
  fileSize: 2048,
  contentType: 'application/pdf',
  status: 'completed',
  createdAt: '2026-01-01T00:00:00Z',
  errorMessage: null,
  summary: null,
  tags: ['Brandschutz'],
  pageCount: null,
}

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
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(() => 'reading'),
    dismiss: vi.fn(),
  },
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

vi.mock('../hooks/use-office-shelf-documents', () => ({
  useOfficeShelfDocuments: vi.fn().mockImplementation(() => ({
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

vi.mock('@/features/bim/components/ifc-file-preview', () => ({
  IfcFilePreview: () => <div data-testid="ifc-file-preview" />,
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

const briefProps = (files: FileItem[]): ComponentProps<typeof FolderBrief> => ({
  brief: buildFolderBrief(files, FOLDERS, null),
  folderName: null,
  shelfKind: 'project',
  onSelect: vi.fn(),
  onOpenFolder: vi.fn(),
  onReadAgain: vi.fn(),
  collapsed: false,
  onCollapsedChange: vi.fn(),
  missing: [],
})

beforeEach(() => {
  searchParams = new URLSearchParams()
  server.use(
    http.get('/api/projects/:projectId/folders', () => HttpResponse.json({ folders: [] })),
    http.get('/api/office-shelf/folders', () => HttpResponse.json({ folders: [] })),
    shelfGet('project', '/api/documents', () => HttpResponse.json({ documents: [DOCUMENT] })),
    shelfGet('office_shelf', '/api/documents', () =>
      HttpResponse.json({ documents: [DOCUMENT], collectionName: 'archiv_org-1', canManage: true })
    )
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  window.localStorage.clear()
})

describe('Dateien on a phone', () => {
  it('the folder disclosure has nothing to say when everything is read', () => {
    const read = { ...emptyTally(), total: 2, readable: 2 }
    expect(everythingRead(read)).toBe(true)
    expect(everythingRead({ ...read, readable: 1, reading: 1 })).toBe(false)
    expect(everythingRead({ ...read, readable: 1, failed: 1 })).toBe(false)
    expect(everythingRead({ ...read, readable: 1, held: 1 })).toBe(false)
    expect(everythingRead({ ...read, total: 3, unindexed: 1 })).toBe(true)
  })

  it('the brief’s read line stands on a phone at every level, as at desk width', () => {
    const readAll = [file({ tags: ['Grundriss'] }), file({ tags: ['Schnitt'] })]
    for (const phone of [true, false]) {
      onPhone(phone)
      const { unmount } = render(<FolderBrief {...briefProps(readAll)} />)
      expect(screen.getByTestId('folder-brief-toggle')).toHaveTextContent(/All 2 documents read/)
      unmount()
    }
  })
})
