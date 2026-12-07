import { describe, test, expect } from 'vitest'
import { useDocumentsStore } from './store'
import {
  mapToDisplayStatus,
  mapUploadResponseStatus,
  normalizeFileName,
  trackedStatusOfJobFile,
} from './utils'

describe('utils', () => {
  describe('mapToDisplayStatus', () => {
    test('a cancelled upload the server does not list is drawn cancelled, never uploading', () => {
      const store = useDocumentsStore.getState()
      store.clearTrackedFiles()
      store.addTrackedFile({ id: 'row-1', fileName: 'a.pdf', fileSize: 1, status: 'uploading', progress: 0, collectionName: 'chat-1' })
      store.updateTrackedFile('row-1', { status: 'canceled' })
      store.setFilesFromServer('chat-1', [])

      const [row] = useDocumentsStore.getState().trackedFiles
      expect(row.status).toBe('canceled')
      expect(mapToDisplayStatus(row.status)).toBe('canceled')
      store.clearTrackedFiles()
    })
  })

  describe('trackedStatusOfJobFile', () => {
    test('a failure carrying the content check verdict is held', () => {
      expect(trackedStatusOfJobFile({ status: 'failed', error_message: 'quarantined:{"reasons":[]}' })).toBe('held')
    })

    test('a failure carrying the typed verdict is held, with no message at all (ADR-0113)', () => {
      expect(
        trackedStatusOfJobFile({ status: 'failed', error_message: null, quarantine: { reasons: [], checked: 'full' } })
      ).toBe('held')
    })

    test('any other failure stays failed', () => {
      expect(trackedStatusOfJobFile({ status: 'failed', error_message: 'interrupted: restart' })).toBe('failed')
      expect(trackedStatusOfJobFile({ status: 'failed', error_message: null })).toBe('failed')
    })

    test('the prefix means nothing on a file that did not fail', () => {
      expect(trackedStatusOfJobFile({ status: 'success', error_message: 'quarantined:{}' })).toBe('success')
      expect(trackedStatusOfJobFile({ status: 'ingesting' })).toBe('ingesting')
    })
  })

  describe('mapUploadResponseStatus', () => {
    test('a stored, never-read document is stored, not success', () => {
      expect(mapUploadResponseStatus('uploaded')).toBe('stored')
    })

    test('an unchanged upload is the live document, still success', () => {
      expect(mapUploadResponseStatus('uploaded', true)).toBe('success')
    })

    test('a quarantined row is held', () => {
      expect(mapUploadResponseStatus('quarantined')).toBe('held')
    })

    test('a dispatched document is being read, a failed one failed', () => {
      expect(mapUploadResponseStatus('pending')).toBe('ingesting')
      expect(mapUploadResponseStatus('processing')).toBe('ingesting')
      expect(mapUploadResponseStatus('failed')).toBe('failed')
    })
  })

  describe('normalizeFileName', () => {
    test('extracts original filename from tmp prefix pattern', () => {
      expect(normalizeFileName('tmp_m04en5b_original-file.pdf')).toBe('original-file.pdf')
    })

    test('preserves underscores in original filename', () => {
      expect(normalizeFileName('tmp_abc123_my_file_name.pdf')).toBe('my_file_name.pdf')
    })

    test('returns original if not matching tmp pattern', () => {
      expect(normalizeFileName('regular-file.pdf')).toBe('regular-file.pdf')
      expect(normalizeFileName('document.txt')).toBe('document.txt')
    })
  })
})
