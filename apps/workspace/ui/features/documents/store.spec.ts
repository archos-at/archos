/**
 * @vitest-environment node
 */
import { describe, test, expect, beforeEach } from 'vitest'
import {
  useDocumentsStore,
  selectFilesInProgress,
} from './store'
import { asStoreState, type DeepPartial } from '@/test-utils/store-fixtures'
import type { DocumentsState, TrackedFile, FileInfo } from './types'

describe('useDocumentsStore', () => {
  beforeEach(() => {
    useDocumentsStore.setState({
      currentCollectionName: null,
      trackedFiles: [],
      isUploading: false,
      isPolling: false,
      isLoadingFiles: false,
      loadedSessionId: null,
      recentlyDeletedIds: new Set<string>(),
      error: null,
    })
  })

  describe('file tracking', () => {
    const createTrackedFile = (overrides: Partial<TrackedFile> = {}): TrackedFile => ({
      id: 'file-1',
      fileName: 'test.pdf',
      fileSize: 1024,
      status: 'uploading',
      progress: 0,
      ...overrides,
    })

    test('removeRecentlyDeletedIds allows setFilesFromServer to show that file_id again', () => {
      useDocumentsStore.setState({
        trackedFiles: [],
        recentlyDeletedIds: new Set(['reused-id']),
      })

      useDocumentsStore.getState().removeRecentlyDeletedIds(['reused-id'])

      const serverFiles: FileInfo[] = [
        {
          file_id: 'reused-id',
          file_name: 'doc.pdf',
          file_size: 100,
          collection_name: 'session-1',
          status: 'success',
          chunk_count: 1,
        },
      ]

      useDocumentsStore.getState().setFilesFromServer('session-1', serverFiles)

      expect(useDocumentsStore.getState().trackedFiles).toHaveLength(1)
      expect(useDocumentsStore.getState().trackedFiles[0].id).toBe('reused-id')
    })

    test('clearFilesForCollection removes only files for specific collection', () => {
      const file1 = createTrackedFile({ id: 'file-1', collectionName: 'session-1' })
      const file2 = createTrackedFile({ id: 'file-2', collectionName: 'session-1' })
      const file3 = createTrackedFile({ id: 'file-3', collectionName: 'session-2' })
      useDocumentsStore.setState({ trackedFiles: [file1, file2, file3] })

      useDocumentsStore.getState().clearFilesForCollection('session-1')

      const files = useDocumentsStore.getState().trackedFiles
      expect(files).toHaveLength(1)
      expect(files[0].id).toBe('file-3')
      expect(files[0].collectionName).toBe('session-2')
    })
  })

  describe('setFilesFromServer', () => {
    test('replaces files for collection from server', () => {
      useDocumentsStore.setState({
        trackedFiles: [
          {
            id: 'local-1',
            fileName: 'old.pdf',
            fileSize: 1024,
            status: 'success',
            progress: 100,
            collectionName: 'session-1',
          },
        ],
      })

      const serverFiles: FileInfo[] = [
        {
          file_id: 'server-1',
          file_name: 'new.pdf',
          file_size: 2048,
          collection_name: 'session-1',
          status: 'success',
          chunk_count: 5,
        },
        {
          file_id: 'server-2',
          file_name: 'new2.pdf',
          file_size: 4096,
          collection_name: 'session-1',
          status: 'ingesting',
          chunk_count: 0,
        },
      ]

      useDocumentsStore.getState().setFilesFromServer('session-1', serverFiles)

      const files = useDocumentsStore.getState().trackedFiles
      expect(files).toHaveLength(2)
      expect(files[0].id).toBe('server-1')
      expect(files[0].fileName).toBe('new.pdf')
      expect(files[0].status).toBe('success')
      expect(files[1].id).toBe('server-2')
      expect(files[1].status).toBe('ingesting')
    })

    test('keeps a stored or held attachment at rest across a re-list, never available', () => {
      const listed = (file_id: string, status: FileInfo['status']): FileInfo => ({
        file_id,
        file_name: `${file_id}.pdf`,
        collection_name: 'session-1',
        status,
        chunk_count: 0,
      })
      useDocumentsStore.getState().setFilesFromServer('session-1', [listed('stored-1', 'stored'), listed('held-1', 'held')])

      const files = useDocumentsStore.getState().trackedFiles
      expect(files.find((f) => f.id === 'stored-1')?.status).toBe('stored')
      expect(files.find((f) => f.id === 'held-1')?.status).toBe('held')
      expect(files.some((f) => f.status === 'success')).toBe(false)
    })

    test('preserves files from other collections', () => {
      useDocumentsStore.setState({
        trackedFiles: [
          {
            id: 'local-1',
            fileName: 'other.pdf',
            fileSize: 1024,
            status: 'success',
            progress: 100,
            collectionName: 'other-session',
          },
        ],
      })

      const serverFiles: FileInfo[] = [
        {
          file_id: 'server-1',
          file_name: 'new.pdf',
          file_size: 2048,
          collection_name: 'session-1',
          status: 'success',
          chunk_count: 5,
        },
      ]

      useDocumentsStore.getState().setFilesFromServer('session-1', serverFiles)

      const files = useDocumentsStore.getState().trackedFiles
      expect(files).toHaveLength(2)
      expect(files.find((f) => f.collectionName === 'other-session')).toBeDefined()
    })

    test('preserves uploadedAt from existing tracked files over server value', () => {
      const clientTimestamp = '2025-02-12T14:30:00.000Z'
      useDocumentsStore.setState({
        trackedFiles: [
          {
            id: 'local-1',
            fileName: 'test.pdf',
            fileSize: 1024,
            status: 'ingesting',
            progress: 50,
            collectionName: 'session-1',
            serverFileId: 'server-1',
            uploadedAt: clientTimestamp,
          },
        ],
      })

      const serverFiles: FileInfo[] = [
        {
          file_id: 'server-1',
          file_name: 'test.pdf',
          file_size: 1024,
          collection_name: 'session-1',
          status: 'success',
          chunk_count: 5,
          uploaded_at: '2025-02-12', // date-only from server (midnight bug)
        },
      ]

      useDocumentsStore.getState().setFilesFromServer('session-1', serverFiles)

      const files = useDocumentsStore.getState().trackedFiles
      expect(files[0].uploadedAt).toBe(clientTimestamp)
    })

    test('preserves a settled success when the server returns an empty list (a race after the read)', () => {
      useDocumentsStore.setState({
        trackedFiles: [
          {
            id: 'server-abc',
            fileName: 'fresh.pdf',
            fileSize: 512,
            status: 'success',
            progress: 100,
            collectionName: 'session-1',
            serverFileId: 'server-abc',
          },
        ],
      })

      useDocumentsStore.getState().setFilesFromServer('session-1', [])

      const files = useDocumentsStore.getState().trackedFiles
      expect(files).toHaveLength(1)
      expect(files[0].serverFileId).toBe('server-abc')
      expect(files[0].status).toBe('success')
    })

    test('does not preserve success when server lists the same file name (prefer server row)', () => {
      useDocumentsStore.setState({
        trackedFiles: [
          {
            id: 'server-abc',
            fileName: 'same.pdf',
            fileSize: 100,
            status: 'success',
            progress: 100,
            collectionName: 'session-1',
            serverFileId: 'server-abc',
          },
        ],
      })

      const serverFiles: FileInfo[] = [
        {
          file_id: 'server-xyz',
          file_name: 'same.pdf',
          file_size: 200,
          collection_name: 'session-1',
          status: 'success',
          chunk_count: 3,
        },
      ]

      useDocumentsStore.getState().setFilesFromServer('session-1', serverFiles)

      const files = useDocumentsStore.getState().trackedFiles
      expect(files).toHaveLength(1)
      expect(files[0].id).toBe('server-xyz')
      expect(files[0].serverFileId).toBe('server-xyz')
    })

    test('re-upload with same file name is visible when tombstone holds old ids (not fileName)', () => {
      useDocumentsStore.setState({
        trackedFiles: [],
        recentlyDeletedIds: new Set(['old-server-id', 'client-old']),
      })

      const serverFiles: FileInfo[] = [
        {
          file_id: 'new-server-id',
          file_name: 'report.pdf',
          file_size: 200,
          collection_name: 'session-1',
          status: 'success',
          chunk_count: 2,
        },
      ]

      useDocumentsStore.getState().setFilesFromServer('session-1', serverFiles)

      const files = useDocumentsStore.getState().trackedFiles
      expect(files).toHaveLength(1)
      expect(files[0].id).toBe('new-server-id')
      expect(files[0].fileName).toBe('report.pdf')
    })

    test('tombstone filters stale server row by deleted file_id', () => {
      useDocumentsStore.setState({
        trackedFiles: [],
        recentlyDeletedIds: new Set(['gone-id']),
      })

      const serverFiles: FileInfo[] = [
        {
          file_id: 'gone-id',
          file_name: 'stale.pdf',
          file_size: 100,
          collection_name: 'session-1',
          status: 'success',
          chunk_count: 1,
        },
      ]

      useDocumentsStore.getState().setFilesFromServer('session-1', serverFiles)

      expect(useDocumentsStore.getState().trackedFiles).toHaveLength(0)
    })
  })

  describe('selectors', () => {
    test('selectFilesInProgress returns uploading and ingesting files', () => {
      const state: DeepPartial<DocumentsState> = {
        trackedFiles: [
          { id: '1', fileName: 'a.pdf', fileSize: 100, status: 'uploading' as const, progress: 50 },
          { id: '2', fileName: 'b.pdf', fileSize: 100, status: 'ingesting' as const, progress: 75 },
          { id: '3', fileName: 'c.pdf', fileSize: 100, status: 'success' as const, progress: 100 },
          { id: '4', fileName: 'd.pdf', fileSize: 100, status: 'failed' as const, progress: 0 },
        ],
      }

      const inProgress = selectFilesInProgress(asStoreState<DocumentsState>(state))

      expect(inProgress).toHaveLength(2)
      expect(inProgress.map((f) => f.id)).toEqual(['1', '2'])
    })
  })
})
