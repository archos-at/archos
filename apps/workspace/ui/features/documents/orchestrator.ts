import { toast } from 'sonner'
import { getStoreTranslator } from '@/i18n/store-translator'
import { filesCopy } from '@/i18n/namespaces/files'
import { ApiRequestError } from '@/adapters/api/api-error'
import { listSessionDocuments } from '@/adapters/api/session-documents-client'
import { wasMintedHere } from '@/features/chat/conversation-on-server'
import { useDocumentsStore } from './store'
import { useLayoutStore } from '@/features/layout/store'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import { createDocumentWatch } from './lib/document-watch'
import { sessionHasKnownCollection, markSessionHasCollection, unmarkSessionCollection } from './persistence'

const SESSION_POLL_INTERVAL_MS = 5000
const MAX_SESSION_POLL_ATTEMPTS = 420
export const FALLBACK_POLL_MS = 60_000
const STILL_READING_TOAST_ID = 'upload-still-reading'

const attachmentsNotLoaded = (): string => getStoreTranslator(filesCopy)('errors.attachmentsNotLoaded')

const WORTH_ANOTHER_TRY = new Set([408, 429])

const isRefusal = (error: unknown): boolean =>
  error instanceof ApiRequestError && error.status >= 400 && error.status < 500 && !WORTH_ANOTHER_TRY.has(error.status)

export type OrchestratorShelf = 'session' | 'corpus'

interface SessionPollState {
  conversationId: string
  timeoutId: NodeJS.Timeout | null
  pollCount: number
  answered: boolean
  abortController: AbortController
}

export interface OrchestratorCallbacks {
  onComplete?: () => void
}

class UploadOrchestratorImpl {
  private sessionPoll: SessionPollState | null = null
  private currentSessionId: string | null = null
  private currentCorpusId: string | null = null
  private lastLoadedSessionId: string | null = null
  private subscribers = new Set<OrchestratorCallbacks>()
  private documentWatch = createDocumentWatch({
    intervalMs: FALLBACK_POLL_MS,
    onSettled: () => {
      notifyDocumentsChanged()
      this.emitComplete()
    },
  })

  subscribe(callbacks: OrchestratorCallbacks): () => void {
    this.subscribers.add(callbacks)
    return () => {
      this.subscribers.delete(callbacks)
    }
  }

  private emitComplete(): void {
    for (const subscriber of [...this.subscribers]) {
      try {
        subscriber.onComplete?.()
      } catch (err) {
        console.warn('[UploadOrchestrator] a subscriber threw', err)
      }
    }
  }

  private getStore() {
    return useDocumentsStore.getState()
  }

  async handleSessionChange(
    newSessionId: string | undefined,
    shelf: OrchestratorShelf = 'corpus'
  ): Promise<void> {
    if (shelf === 'corpus') {
      this.changeCorpus(newSessionId ?? null)
      return
    }
    const sessionId = newSessionId ?? null
    if (sessionId === this.currentSessionId && this.currentCorpusId === null) return

    this.changeCorpus(null)
    if (sessionId !== this.currentSessionId) this.changeSession(sessionId)
    this.lastLoadedSessionId = null

    if (sessionId === null) return
    if (sessionHasKnownCollection(sessionId)) this.getStore().setLoadingFiles(true)
    await this.loadFilesForSession(sessionId)
  }

  private changeCorpus(corpusId: string | null): void {
    if (corpusId === this.currentCorpusId) return
    this.getStore().clearError()
    if (this.currentCorpusId) this.getStore().clearFilesForCollection(this.currentCorpusId)
    this.currentCorpusId = corpusId
  }

  private changeSession(sessionId: string | null): void {
    this.stopSessionPolling()
    this.getStore().clearError()
    if (this.currentSessionId) this.getStore().clearFilesForCollection(this.currentSessionId)
    this.currentSessionId = sessionId
  }

  async loadFilesForSession(sessionId: string): Promise<void> {
    const store = this.getStore()

    const { knowledgeLayerAvailable } = useLayoutStore.getState()
    if (!knowledgeLayerAvailable) {
      store.setLoadingFiles(false)
      return
    }

    if (sessionId === this.lastLoadedSessionId) {
      store.setLoadingFiles(false)
      return
    }

    const uploadingHere =
      store.isUploading && store.trackedFiles.some((file) => file.status === 'uploading' && file.collectionName === sessionId)
    if (uploadingHere || store.isPolling) {
      store.setLoadingFiles(false)
      return
    }

    if (sessionId !== this.currentSessionId) {
      store.setLoadingFiles(false)
      return
    }

    if (wasMintedHere(sessionId) && !sessionHasKnownCollection(sessionId)) {
      this.lastLoadedSessionId = sessionId
      store.setLoadingFiles(false)
      return
    }

    await this.loadSessionDocuments(sessionId)
  }

  private async loadSessionDocuments(conversationId: string): Promise<void> {
    const store = this.getStore()
    store.setLoadingFiles(true)
    try {
      const files = await listSessionDocuments(conversationId)
      if (conversationId !== this.currentSessionId) return
      this.clearLoadError()

      if (files === null) {
        unmarkSessionCollection(conversationId)
      } else {
        store.setFilesFromServer(conversationId, files)
        store.setCurrentCollection(conversationId)
        markSessionHasCollection(conversationId)
        if (files.some((file) => file.status === 'ingesting'))
          this.pollSessionDocuments(conversationId)
      }
      this.lastLoadedSessionId = conversationId
    } catch (error) {
      if (conversationId !== this.currentSessionId) return
      if (isRefusal(error)) {
        this.lastLoadedSessionId = conversationId
        return
      }
      if (this.currentCorpusId === null) store.setError(attachmentsNotLoaded())
      this.pollSessionDocuments(conversationId)
    } finally {
      store.setLoadingFiles(false)
    }
  }

  pollSessionDocuments(conversationId: string): void {
    if (this.sessionPoll?.conversationId === conversationId) return
    this.stopSessionPolling()
    this.sessionPoll = {
      conversationId,
      timeoutId: null,
      pollCount: 0,
      answered: false,
      abortController: new AbortController(),
    }
    this.getStore().setPolling(true)
    this.scheduleSessionPoll()
  }

  private stopSessionPolling(): void {
    if (!this.sessionPoll) return
    if (this.sessionPoll.timeoutId) clearTimeout(this.sessionPoll.timeoutId)
    this.sessionPoll.abortController.abort()
    this.sessionPoll = null
    this.getStore().setPolling(false)
  }

  private scheduleSessionPoll(): void {
    const poll = this.sessionPoll
    if (!poll) return
    const interval = poll.pollCount > MAX_SESSION_POLL_ATTEMPTS ? FALLBACK_POLL_MS : SESSION_POLL_INTERVAL_MS
    poll.timeoutId = setTimeout(() => {
      void this.runSessionPoll(poll)
    }, interval)
  }

  private async runSessionPoll(poll: SessionPollState): Promise<void> {
    if (this.sessionPoll !== poll) return
    const store = this.getStore()

    if (poll.answered && poll.pollCount === MAX_SESSION_POLL_ATTEMPTS) this.announceStillReading()
    poll.pollCount++

    try {
      const files = await listSessionDocuments(poll.conversationId, poll.abortController.signal)
      if (this.sessionPoll !== poll) return
      poll.answered = true
      this.clearLoadError()
      if (files === null) {
        unmarkSessionCollection(poll.conversationId)
        this.stopSessionPolling()
        return
      }
      store.setFilesFromServer(poll.conversationId, files)
      if (!files.some((file) => file.status === 'ingesting')) {
        this.stopSessionPolling()
        notifyDocumentsChanged()
        this.emitComplete()
        return
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return
      console.error('[UploadOrchestrator] Session poll error:', err)
    }
    this.scheduleSessionPoll()
  }

  askNow(): void {
    this.documentWatch.askNow()
  }

  stopPollingIfCollection(collectionName: string): void {
    if (this.sessionPoll?.conversationId === collectionName) {
      this.stopSessionPolling()
    }
  }

  watchDocuments(trackedIds: readonly string[]): void {
    this.documentWatch.watch(trackedIds)
  }

  private clearLoadError(): void {
    const store = this.getStore()
    if (store.error === attachmentsNotLoaded()) store.clearError()
  }

  private announceStillReading(): void {
    toast.info(getStoreTranslator(filesCopy)('uploads.stillReading'), { id: STILL_READING_TOAST_ID })
  }

  cleanup(): void {
    this.stopSessionPolling()
    this.documentWatch.stop()
    this.currentSessionId = null
    this.currentCorpusId = null
    this.lastLoadedSessionId = null
  }
}

export const UploadOrchestrator = new UploadOrchestratorImpl()
