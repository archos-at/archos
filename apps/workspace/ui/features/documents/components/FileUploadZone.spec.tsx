import { render, screen } from '@/test-utils'
import { vi, describe, test, expect, beforeEach } from 'vitest'
import { FileUploadZone } from './FileUploadZone'

let mockTrackedFiles: Array<{
  id: string
  file?: File
  collectionName: string
  status: string
  fileSize: number
  progress?: number
  errorMessage?: string
  replacesHeld?: { documentId: string | null; ownUpload: boolean }
}> = []

vi.mock('../store', () => ({
  useDocumentsStore: (selector: (state: { trackedFiles: typeof mockTrackedFiles }) => unknown) =>
    selector({ trackedFiles: mockTrackedFiles }),
}))

vi.mock('@/shared/context', () => ({
  useAppConfig: () => ({
    authRequired: true,
    fileUpload: {
      acceptedTypes: '.pdf,.docx,.txt,.md',
      acceptedMimeTypes: ['application/pdf', 'text/plain', 'text/markdown'],
      maxTotalSizeMB: 100,
      maxFileSize: 100 * 1e6,
      maxTotalSize: 100 * 1e6,
      maxFileCount: 10,
    },
  }),
}))

vi.mock('../constants', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../constants')>()),
  ACCEPTED_FILE_TYPES: '.pdf,.docx,.txt',
  MAX_FILE_SIZE: 10 * 1e6, // 10 MB, decimal like the server
}))

describe('FileUploadZone', () => {
  const mockOnUpload = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    mockTrackedFiles = []
  })

  describe('session file filtering', () => {
    test('filters files by session ID', () => {
      mockTrackedFiles = [
        {
          id: 'file-1',
          file: new File(['content'], 'file1.pdf', { type: 'application/pdf' }),
          collectionName: 'session-1',
          status: 'success',
          fileSize: 1000,
        },
        {
          id: 'file-2',
          file: new File(['content'], 'file2.pdf', { type: 'application/pdf' }),
          collectionName: 'session-2',
          status: 'success',
          fileSize: 2000,
        },
      ]

      render(
        <FileUploadZone
          onUpload={mockOnUpload}
          sessionId="session-1"
        />
      )

      expect(screen.getByText('file1.pdf')).toBeInTheDocument()
      expect(screen.queryByText('file2.pdf')).not.toBeInTheDocument()
    })
  })

  describe('file status mapping', () => {
    test.each([
      ['success', 'citable'],
      ['held', 'held'],
      ['stored', 'stored'],
      ['canceled', 'canceled'],
      ['failed', 'unreadable'],
    ] as const)('draws a %s file with the tray’s %s glyph', (status, mark) => {
      mockTrackedFiles = [
        {
          id: 'file-1',
          file: new File(['content'], 'plan.pdf', { type: 'application/pdf' }),
          collectionName: 'session-1',
          status,
          fileSize: 1000,
        },
      ]

      const { container } = render(<FileUploadZone onUpload={mockOnUpload} sessionId="session-1" />)

      expect(container.querySelector(`svg[data-mark="${mark}"]`)).not.toBeNull()
      expect(container.querySelectorAll('svg[data-mark]')).toHaveLength(1)
    })

    test('says why a file refused over a held document waits, not that a reason was lost', () => {
      mockTrackedFiles = [
        {
          id: 'file-1',
          file: new File(['content'], 'plan.pdf', { type: 'application/pdf' }),
          collectionName: 'session-1',
          status: 'held',
          fileSize: 1000,
          errorMessage: 'It waits for the file it replaces.',
          replacesHeld: { documentId: 'doc-held', ownUpload: true },
        },
      ]

      render(<FileUploadZone onUpload={mockOnUpload} sessionId="session-1" />)

      expect(screen.getByTestId('upload-zone-held-replaces')).toHaveTextContent('It waits for the file it replaces.')
      expect(screen.queryByTestId('upload-zone-held')).not.toBeInTheDocument()
    })
  })

  describe('onUpload callback', () => {
    test('does not call onUpload for already tracked files', async () => {
      const existingFile = new File(['content'], 'existing.pdf', { type: 'application/pdf' })
      mockTrackedFiles = [
        {
          id: 'existing-file-id',
          file: existingFile,
          collectionName: 'session-1',
          status: 'success',
          fileSize: 1000,
        },
      ]

      render(<FileUploadZone onUpload={mockOnUpload} sessionId="session-1" />)

      expect(mockOnUpload).not.toHaveBeenCalled()
    })
  })

  describe('file object handling', () => {
    test('excludes files without File object', () => {
      mockTrackedFiles = [
        {
          id: 'file-1',
          file: undefined, // No File object
          collectionName: 'session-1',
          status: 'success',
          fileSize: 1000,
        },
      ]

      render(<FileUploadZone onUpload={mockOnUpload} sessionId="session-1" />)

      expect(screen.queryByRole('listitem')).not.toBeInTheDocument()
    })
  })
})
