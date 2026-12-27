// @vitest-environment node
import { describe, test, expect } from 'vitest'
import { useDocumentsStore } from './store'
import {
  mapToDisplayStatus,
  mapUploadResponseStatus,
} from './utils'

describe('utils', () => {
  describe('mapToDisplayStatus', () => {
    test('a cancelled upload the server does not list is drawn cancelled, never uploading', () => {
      const store = useDocumentsStore.getState()
      useDocumentsStore.setState({ trackedFiles: [] })
      store.addTrackedFile({ id: 'row-1', fileName: 'a.pdf', fileSize: 1, status: 'uploading', progress: 0, collectionName: 'chat-1' })
      store.updateTrackedFile('row-1', { status: 'canceled' })
      store.setFilesFromServer('chat-1', [])

      const [row] = useDocumentsStore.getState().trackedFiles
      expect(row.status).toBe('canceled')
      expect(mapToDisplayStatus(row.status)).toBe('canceled')
      useDocumentsStore.setState({ trackedFiles: [] })
    })
  })

  describe('mapUploadResponseStatus', () => {
    test('a stored document not yet declared is still on its way to being read, and the tray keeps following it', () => {
      expect(mapUploadResponseStatus('uploaded')).toBe('ingesting')
    })

    test('a document the service keeps unread is stored', () => {
      expect(mapUploadResponseStatus('stored')).toBe('stored')
    })

    test('an unchanged upload is the live document, as the row says it is', () => {
      expect(mapUploadResponseStatus('completed', true)).toBe('success')
      expect(mapUploadResponseStatus('failed', true)).toBe('failed')
    })

    test('a quarantined row is held', () => {
      expect(mapUploadResponseStatus('quarantined')).toBe('held')
    })

    test('a dispatched document is being read, a failed one failed, a read one success', () => {
      expect(mapUploadResponseStatus('pending')).toBe('ingesting')
      expect(mapUploadResponseStatus('processing')).toBe('ingesting')
      expect(mapUploadResponseStatus('failed')).toBe('failed')
      expect(mapUploadResponseStatus('completed')).toBe('success')
    })
  })
})
