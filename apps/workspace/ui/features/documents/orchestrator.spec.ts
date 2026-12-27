/**
 * @vitest-environment node
 */
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { FALLBACK_POLL_MS, UploadOrchestrator } from './orchestrator'
import { ApiRequestError } from '@/adapters/api/api-error'
import { onDocumentsChanged } from '@/lib/documents/document-changes'
import { getStoreTranslator } from '@/i18n/store-translator'
import { filesCopy } from '@/i18n/namespaces/files'
import { markConversationMinted } from '@/features/chat/conversation-on-server'
import type { TrackedFile } from './types'

const mockToast = vi.hoisted(() => ({ info: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast: mockToast }))

const STILL_READING = getStoreTranslator(filesCopy)('uploads.stillReading')
const NOT_LOADED = getStoreTranslator(filesCopy)('errors.attachmentsNotLoaded')

const mockListSessionDocuments = vi.fn()
vi.mock('@/adapters/api/session-documents-client', () => ({
  listSessionDocuments: (...args: unknown[]) => mockListSessionDocuments(...args),
}))

const mockDocumentsStore = {
  clearFilesForCollection: vi.fn(),
  setFilesFromServer: vi.fn(),
  setCurrentCollection: vi.fn(),
  setPolling: vi.fn(),
  setError: vi.fn(),
  clearError: vi.fn(),
  updateTrackedFile: vi.fn(),
  dismissTrackedFiles: vi.fn(),
  setLoadingFiles: vi.fn(),
  trackedFiles: [] as TrackedFile[],
  isUploading: false,
  isPolling: false,
  error: null as string | null,
}

vi.mock('./store', () => ({
  useDocumentsStore: {
    getState: () => mockDocumentsStore,
  },
}))

const mockLayoutStore = {
  knowledgeLayerAvailable: true,
}

vi.mock('@/features/layout/store', () => ({
  useLayoutStore: {
    getState: () => mockLayoutStore,
  },
}))

const mockSessionHasKnownCollection = vi.fn((_sessionId: string): boolean => false)
const mockMarkSessionHasCollection = vi.fn((_sessionId: string): void => undefined)
const mockUnmarkSessionCollection = vi.fn((_sessionId: string): void => undefined)

vi.mock('./persistence', () => ({
  sessionHasKnownCollection: (id: string) => mockSessionHasKnownCollection(id),
  markSessionHasCollection: (id: string) => mockMarkSessionHasCollection(id),
  unmarkSessionCollection: (id: string) => mockUnmarkSessionCollection(id),
}))

const reading = (overrides: Partial<TrackedFile> = {}): TrackedFile => ({
  id: 'row-1',
  fileName: 'Einreichplan.pdf',
  fileSize: 1,
  status: 'ingesting',
  progress: 0,
  serverFileId: 'doc-1',
  collectionName: 'proj-1',
  ...overrides,
})

const answering = (status: () => string) =>
  vi.fn(async () => new Response(JSON.stringify({ id: 'doc-1', status: status() }), { status: 200 }))

describe('UploadOrchestrator', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    mockSessionHasKnownCollection.mockReturnValue(false)
    mockDocumentsStore.trackedFiles = []
    mockDocumentsStore.error = null
    mockDocumentsStore.setError.mockImplementation((error: string) => {
      mockDocumentsStore.error = error
    })
    mockDocumentsStore.clearError.mockImplementation(() => {
      mockDocumentsStore.error = null
    })
    mockDocumentsStore.updateTrackedFile.mockImplementation((id: string, patch: Partial<TrackedFile>) => {
      mockDocumentsStore.trackedFiles = mockDocumentsStore.trackedFiles.map((file) => (file.id === id ? { ...file, ...patch } : file))
    })
    mockDocumentsStore.dismissTrackedFiles.mockImplementation((ids: string[]) => {
      mockDocumentsStore.trackedFiles = mockDocumentsStore.trackedFiles.filter((file) => !ids.includes(file.id))
    })
    UploadOrchestrator.cleanup()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    UploadOrchestrator.cleanup()
  })

  describe('subscribe', () => {
    test('every subscriber hears a settled read, and an unsubscribed one does not', async () => {
      mockDocumentsStore.trackedFiles = [reading()]
      vi.stubGlobal('fetch', answering(() => 'completed'))
      const composer = vi.fn()
      const filesTab = vi.fn()
      const gone = vi.fn()
      const offComposer = UploadOrchestrator.subscribe({ onComplete: composer })
      const offFilesTab = UploadOrchestrator.subscribe({ onComplete: filesTab })
      UploadOrchestrator.subscribe({ onComplete: gone })()

      UploadOrchestrator.watchDocuments(['row-1'])
      await vi.advanceTimersByTimeAsync(FALLBACK_POLL_MS)

      expect(composer).toHaveBeenCalledTimes(1)
      expect(filesTab).toHaveBeenCalledTimes(1)
      expect(gone).not.toHaveBeenCalled()
      offComposer()
      offFilesTab()
    })

    test('a subscriber that throws does not keep the next one from hearing', async () => {
      mockDocumentsStore.trackedFiles = [reading()]
      vi.stubGlobal('fetch', answering(() => 'completed'))
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      const after = vi.fn()
      const offThrows = UploadOrchestrator.subscribe({
        onComplete: () => {
          throw new Error('boom')
        },
      })
      const offAfter = UploadOrchestrator.subscribe({ onComplete: after })

      UploadOrchestrator.watchDocuments(['row-1'])
      await vi.advanceTimersByTimeAsync(FALLBACK_POLL_MS)

      expect(after).toHaveBeenCalledTimes(1)
      offThrows()
      offAfter()
      warn.mockRestore()
    })
  })

  describe('handleSessionChange', () => {
    test('does nothing when session is the same', async () => {
      await UploadOrchestrator.handleSessionChange('session-1')
      mockDocumentsStore.clearFilesForCollection.mockClear()

      await UploadOrchestrator.handleSessionChange('session-1')

      expect(mockDocumentsStore.clearFilesForCollection).not.toHaveBeenCalled()
    })

    test('clears files when switching sessions', async () => {
      await UploadOrchestrator.handleSessionChange('session-1')
      mockDocumentsStore.clearFilesForCollection.mockClear()

      await UploadOrchestrator.handleSessionChange('session-2')

      expect(mockDocumentsStore.clearFilesForCollection).toHaveBeenCalledWith('session-1')
      expect(mockDocumentsStore.clearFilesForCollection).not.toHaveBeenCalledWith('session-2')
    })

    test('handles undefined session', async () => {
      await UploadOrchestrator.handleSessionChange('session-1')
      await UploadOrchestrator.handleSessionChange(undefined)

      expect(mockDocumentsStore.clearFilesForCollection).toHaveBeenCalledWith('session-1')
    })

    test('a project, the office shelf or a personal shelf fills no tray from a listing: its listing shows the files', async () => {
      mockSessionHasKnownCollection.mockReturnValue(true)
      const fetchMock = vi.fn()
      vi.stubGlobal('fetch', fetchMock)

      await UploadOrchestrator.handleSessionChange('proj-1', 'corpus')
      await vi.runOnlyPendingTimersAsync()

      expect(fetchMock).not.toHaveBeenCalled()
      expect(mockListSessionDocuments).not.toHaveBeenCalled()
      expect(mockDocumentsStore.setFilesFromServer).not.toHaveBeenCalled()
      expect(mockDocumentsStore.setLoadingFiles).not.toHaveBeenCalledWith(true)
    })
  })

  describe('a row being read', () => {
    test('is followed by its document status, slowly, until it lands', async () => {
      mockDocumentsStore.trackedFiles = [reading()]
      let status = 'processing'
      const fetchMock = answering(() => status)
      vi.stubGlobal('fetch', fetchMock)
      const onComplete = vi.fn()
      const off = UploadOrchestrator.subscribe({ onComplete })
      const changed = vi.fn()
      const offChanged = onDocumentsChanged(changed)

      UploadOrchestrator.watchDocuments(['row-1'])
      await vi.advanceTimersByTimeAsync(FALLBACK_POLL_MS - 1)
      expect(fetchMock).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(1)
      expect(fetchMock).toHaveBeenCalledWith('/api/documents/doc-1/status', expect.anything())
      expect(mockDocumentsStore.trackedFiles[0].status).toBe('ingesting')
      expect(onComplete).not.toHaveBeenCalled()

      status = 'completed'
      await vi.advanceTimersByTimeAsync(FALLBACK_POLL_MS)
      expect(mockDocumentsStore.trackedFiles[0]).toMatchObject({ status: 'success', progress: 100 })
      expect(onComplete).toHaveBeenCalledTimes(1)
      expect(changed).toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(3 * FALLBACK_POLL_MS)
      expect(fetchMock).toHaveBeenCalledTimes(2)
      off()
      offChanged()
    })

    test('is asked about at once on a hint', async () => {
      mockDocumentsStore.trackedFiles = [reading()]
      const fetchMock = answering(() => 'completed')
      vi.stubGlobal('fetch', fetchMock)

      UploadOrchestrator.watchDocuments(['row-1'])
      await vi.advanceTimersByTimeAsync(1000)
      expect(fetchMock).not.toHaveBeenCalled()

      UploadOrchestrator.askNow()
      await vi.advanceTimersByTimeAsync(0)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      expect(mockDocumentsStore.updateTrackedFile).toHaveBeenCalledWith('row-1', expect.objectContaining({ status: 'success' }))
    })

    test('stored before its declaration is still followed, since the sweep declares it', async () => {
      mockDocumentsStore.trackedFiles = [reading()]
      const fetchMock = answering(() => 'uploaded')
      vi.stubGlobal('fetch', fetchMock)

      UploadOrchestrator.watchDocuments(['row-1'])
      await vi.advanceTimersByTimeAsync(2 * FALLBACK_POLL_MS)

      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(mockDocumentsStore.trackedFiles[0].status).toBe('ingesting')
    })

    test('carries what the file service says the read waits for onto the row, and keeps following it', async () => {
      mockDocumentsStore.trackedFiles = [reading()]
      const waiting = { stage: 'waiting', waitingFor: 'provider_busy', retryAt: '2026-12-08T10:15:00Z' }
      const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 'doc-1', status: 'processing', inFlight: waiting }), { status: 200 }))
      vi.stubGlobal('fetch', fetchMock)

      UploadOrchestrator.watchDocuments(['row-1'])
      await vi.advanceTimersByTimeAsync(2 * FALLBACK_POLL_MS)

      expect(mockDocumentsStore.trackedFiles[0]).toMatchObject({ status: 'ingesting', inFlight: waiting })
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    test('leaves the tray when its document is gone, and is not asked about again', async () => {
      mockDocumentsStore.trackedFiles = [reading(), reading({ id: 'row-2', serverFileId: 'doc-2' })]
      const fetchMock = vi.fn(async (url: string) =>
        url.includes('doc-1')
          ? new Response(null, { status: 404 })
          : new Response(JSON.stringify({ id: 'doc-2', status: 'processing' }), { status: 200 }),
      )
      vi.stubGlobal('fetch', fetchMock)

      UploadOrchestrator.watchDocuments(['row-1', 'row-2'])
      await vi.advanceTimersByTimeAsync(2 * FALLBACK_POLL_MS)

      expect(mockDocumentsStore.trackedFiles.map((file) => file.id)).toEqual(['row-2'])
      expect(fetchMock.mock.calls.filter(([url]) => url.includes('doc-1'))).toHaveLength(1)
    })

    test('held by the screening keeps the verdict that says why', async () => {
      mockDocumentsStore.trackedFiles = [reading()]
      const quarantine = { reasons: [{ kind: 'term', term: 'Honorar', count: 1 }] }
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(JSON.stringify({ id: 'doc-1', status: 'quarantined', quarantine }), { status: 200 })),
      )

      UploadOrchestrator.watchDocuments(['row-1'])
      await vi.advanceTimersByTimeAsync(FALLBACK_POLL_MS)

      expect(mockDocumentsStore.trackedFiles[0]).toMatchObject({ status: 'held', quarantine })
    })

    test('with nothing followed a hint asks nothing', async () => {
      const fetchMock = vi.fn()
      vi.stubGlobal('fetch', fetchMock)

      UploadOrchestrator.askNow()
      await vi.advanceTimersByTimeAsync(FALLBACK_POLL_MS)

      expect(fetchMock).not.toHaveBeenCalled()
    })
  })

  describe('the session shelf', () => {
    const CHAT = 's_11111111_2222_4333_8444_555555555555'
    const row = (status: 'ingesting' | 'success') => ({
      file_id: 'doc-1',
      file_name: 'plan.pdf',
      collection_name: CHAT,
      status,
      chunk_count: 0,
    })

    test('lists a chat through the session documents route, not the proxy', async () => {
      mockSessionHasKnownCollection.mockReturnValue(true)
      mockListSessionDocuments.mockResolvedValue([row('success')])

      await UploadOrchestrator.handleSessionChange(CHAT, 'session')

      expect(mockListSessionDocuments).toHaveBeenCalledWith(CHAT)
      expect(mockDocumentsStore.setFilesFromServer).toHaveBeenCalledWith(CHAT, [row('success')])
    })

    test('lists a chat this browser has never seen files in: they were attached elsewhere (KAN-105)', async () => {
      mockListSessionDocuments.mockResolvedValue([row('success')])

      await UploadOrchestrator.handleSessionChange(CHAT, 'session')

      expect(mockDocumentsStore.setFilesFromServer).toHaveBeenCalledWith(CHAT, [row('success')])
    })

    test('asks nothing about a chat just started here that has no upload yet', async () => {
      markConversationMinted('s_new')

      await UploadOrchestrator.handleSessionChange('s_new', 'session')

      expect(mockListSessionDocuments).not.toHaveBeenCalled()
    })

    test('forgets the marker when the conversation is not on the server', async () => {
      mockSessionHasKnownCollection.mockReturnValue(true)
      mockListSessionDocuments.mockResolvedValue(null)

      await UploadOrchestrator.handleSessionChange(CHAT, 'session')

      expect(mockUnmarkSessionCollection).toHaveBeenCalledWith(CHAT)
    })

    test('loads a chat opened while files still go up to another shelf, and waits for its own', async () => {
      mockListSessionDocuments.mockResolvedValue([row('success')])
      mockDocumentsStore.isUploading = true
      try {
        mockDocumentsStore.trackedFiles = [reading({ status: 'uploading', collectionName: 'proj-1' })]
        await UploadOrchestrator.handleSessionChange(CHAT, 'session')
        expect(mockDocumentsStore.setFilesFromServer).toHaveBeenCalledWith(CHAT, [row('success')])

        UploadOrchestrator.cleanup()
        mockListSessionDocuments.mockClear()
        mockDocumentsStore.trackedFiles = [reading({ status: 'uploading', collectionName: CHAT })]
        await UploadOrchestrator.handleSessionChange(CHAT, 'session')
        expect(mockListSessionDocuments).not.toHaveBeenCalled()
      } finally {
        mockDocumentsStore.isUploading = false
      }
    })

    test('polls by re-listing until nothing is in flight', async () => {
      mockListSessionDocuments
        .mockResolvedValueOnce([row('ingesting')])
        .mockResolvedValueOnce([row('success')])
      await UploadOrchestrator.handleSessionChange(CHAT, 'session')

      UploadOrchestrator.pollSessionDocuments(CHAT)
      expect(mockDocumentsStore.setPolling).toHaveBeenLastCalledWith(true)

      await vi.advanceTimersByTimeAsync(5000)
      await vi.advanceTimersByTimeAsync(5000)

      expect(mockListSessionDocuments).toHaveBeenCalledTimes(2)
      expect(mockListSessionDocuments).toHaveBeenCalledWith(CHAT, expect.any(AbortSignal))
      expect(mockDocumentsStore.setFilesFromServer).toHaveBeenLastCalledWith(CHAT, [row('success')])
      expect(mockDocumentsStore.setPolling).toHaveBeenLastCalledWith(false)

      await vi.advanceTimersByTimeAsync(5000)
      expect(mockListSessionDocuments).toHaveBeenCalledTimes(2)
    })

    test('a chat whose attachments finish reading tells the document listings once', async () => {
      const changed = vi.fn()
      const off = onDocumentsChanged(changed)
      mockListSessionDocuments
        .mockResolvedValueOnce([row('ingesting')])
        .mockResolvedValueOnce([row('success')])
      await UploadOrchestrator.handleSessionChange(CHAT, 'session')
      expect(changed).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(5000)
      await vi.advanceTimersByTimeAsync(5000)

      expect(changed).toHaveBeenCalledTimes(1)
      off()
    })

    test('a reload with an attachment still being read resumes polling on its own', async () => {
      mockSessionHasKnownCollection.mockReturnValue(true)
      mockListSessionDocuments
        .mockResolvedValueOnce([row('ingesting')])
        .mockResolvedValueOnce([row('success')])

      await UploadOrchestrator.handleSessionChange(CHAT, 'session')
      await vi.advanceTimersByTimeAsync(5000)

      expect(mockListSessionDocuments).toHaveBeenCalledTimes(2)
      expect(mockDocumentsStore.setFilesFromServer).toHaveBeenLastCalledWith(CHAT, [row('success')])
    })

    test('past the poll budget it keeps re-listing, slower, and says so once', async () => {
      mockListSessionDocuments.mockResolvedValue([row('ingesting')])
      await UploadOrchestrator.handleSessionChange(CHAT, 'session')
      mockListSessionDocuments.mockClear()
      UploadOrchestrator.pollSessionDocuments(CHAT)

      await vi.advanceTimersByTimeAsync(420 * 5000)
      expect(mockListSessionDocuments).toHaveBeenCalledTimes(420)
      expect(mockToast.info).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(5000)
      expect(mockToast.info).toHaveBeenCalledTimes(1)
      expect(mockToast.info).toHaveBeenCalledWith(STILL_READING, expect.anything())
      expect(mockDocumentsStore.setError).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(60_000)
      expect(mockListSessionDocuments).toHaveBeenCalledTimes(422)
      expect(mockToast.info).toHaveBeenCalledTimes(1)

      mockListSessionDocuments.mockResolvedValue([row('success')])
      await vi.advanceTimersByTimeAsync(60_000)
      expect(mockDocumentsStore.setPolling).toHaveBeenLastCalledWith(false)
    })

    test('switching chats stops the poll', async () => {
      mockListSessionDocuments.mockResolvedValue([row('ingesting')])
      await UploadOrchestrator.handleSessionChange(CHAT, 'session')
      UploadOrchestrator.pollSessionDocuments(CHAT)

      await UploadOrchestrator.handleSessionChange('s_other', 'session')
      await vi.advanceTimersByTimeAsync(10000)

      expect(mockListSessionDocuments).not.toHaveBeenCalledWith(CHAT, expect.any(AbortSignal))
    })

    test('a project shelf opened beside the chat leaves the chat’s attachments and their reading alone', async () => {
      mockListSessionDocuments.mockResolvedValueOnce([row('ingesting')]).mockResolvedValue([row('success')])
      await UploadOrchestrator.handleSessionChange(CHAT, 'session')

      await UploadOrchestrator.handleSessionChange('proj-1', 'corpus')
      await vi.advanceTimersByTimeAsync(5000)

      expect(mockDocumentsStore.clearFilesForCollection).not.toHaveBeenCalled()
      expect(mockDocumentsStore.setFilesFromServer).toHaveBeenLastCalledWith(CHAT, [row('success')])
    })

    test('back from a project shelf the chat is listed again, and the project’s rows go', async () => {
      mockListSessionDocuments.mockResolvedValue([row('success')])
      await UploadOrchestrator.handleSessionChange(CHAT, 'session')
      await UploadOrchestrator.handleSessionChange('proj-1', 'corpus')

      await UploadOrchestrator.handleSessionChange(CHAT, 'session')

      expect(mockListSessionDocuments).toHaveBeenCalledTimes(2)
      expect(mockDocumentsStore.clearFilesForCollection.mock.calls).toEqual([['proj-1']])
    })

    test('attachments that could not be loaded are said to be missing, asked for again, and shown', async () => {
      mockListSessionDocuments
        .mockRejectedValueOnce(new ApiRequestError('Failed to list attachments', 500))
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValue([row('success')])
      const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)

      await UploadOrchestrator.handleSessionChange(CHAT, 'session')
      expect(mockDocumentsStore.error).toBe(NOT_LOADED)

      await vi.advanceTimersByTimeAsync(5000)
      expect(mockDocumentsStore.error).toBe(NOT_LOADED)

      await vi.advanceTimersByTimeAsync(5000)
      expect(mockDocumentsStore.setFilesFromServer).toHaveBeenLastCalledWith(CHAT, [row('success')])
      expect(mockDocumentsStore.error).toBeNull()

      await vi.advanceTimersByTimeAsync(5000)
      expect(mockListSessionDocuments).toHaveBeenCalledTimes(3)
      logged.mockRestore()
    })

    test('a chat whose content the reader may no longer see is not asked for again', async () => {
      mockListSessionDocuments.mockRejectedValue(new ApiRequestError('Rights lost', 403))

      await UploadOrchestrator.handleSessionChange(CHAT, 'session')
      await vi.advanceTimersByTimeAsync(10_000)

      expect(mockListSessionDocuments).toHaveBeenCalledTimes(1)
      expect(mockDocumentsStore.setError).not.toHaveBeenCalled()
    })
  })
})
