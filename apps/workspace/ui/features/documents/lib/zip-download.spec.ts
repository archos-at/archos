import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { captureDownloads } from '@/test-utils/downloads'
import { downloadAsZip, zipRequestBody, type ZipToast } from './zip-download'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const toast = () => ({
  preparing: vi.fn<ZipToast['preparing']>(),
  ready: vi.fn<ZipToast['ready']>(),
  refused: vi.fn<ZipToast['refused']>(),
})

describe('zipRequestBody', () => {
  it('names the shelf the way the route takes it', () => {
    expect(zipRequestBody({ source: 'project', projectId: 'p1' }, { folderId: 'f1' })).toEqual({ scope: 'project', projectId: 'p1', folderId: 'f1' })
    expect(zipRequestBody({ source: 'office', projectId: null }, { documentIds: ['a'], name: 'Auswahl' })).toEqual({
      scope: 'office_shelf',
      documentIds: ['a'],
      name: 'Auswahl',
    })
    expect(zipRequestBody({ source: 'personal', projectId: null }, { folderId: 'f1' })).toEqual({ scope: 'personal', folderId: 'f1' })
  })
})

describe('downloadAsZip', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('says it is being prepared, asks again until it is ready, and saves the file', async () => {
    const started = captureDownloads()
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ jobId: 'j1', files: 3, bytes: 30 }, 202))
      .mockResolvedValueOnce(json({ state: 'preparing' }))
      .mockResolvedValueOnce(json({ state: 'ready', downloadUrl: 'https://storage.test/z', filename: 'Pläne.zip', files: 3 }))
    const notify = toast()
    const done = downloadAsZip({ scope: 'personal', folderId: 'f1' }, notify)
    await vi.runAllTimersAsync()
    await done
    expect(notify.preparing).toHaveBeenCalledWith(3)
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual(['/api/documents/zip', '/api/documents/zip/j1', '/api/documents/zip/j1'])
    expect(started).toEqual([{ href: 'https://storage.test/z', download: 'Pläne.zip' }])
    expect(notify.ready).toHaveBeenCalledWith('Pläne.zip')
  })

  it('tells the reason a request is over the cap, and starts nothing', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ code: 'ZIP_REFUSED', details: { reason: 'too-many-files' } }, 413))
    const notify = toast()
    await downloadAsZip({ scope: 'personal', folderId: 'f1' }, notify)
    expect(notify.refused).toHaveBeenCalledWith('too-many-files')
    expect(notify.preparing).not.toHaveBeenCalled()
  })

  it('reports a job that failed', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(json({ jobId: 'j1', files: 1, bytes: 1 }, 202))
      .mockResolvedValueOnce(json({ state: 'failed', reason: null }))
    const notify = toast()
    const done = downloadAsZip({ scope: 'personal', folderId: 'f1' }, notify)
    await vi.runAllTimersAsync()
    await done
    expect(notify.refused).toHaveBeenCalledWith(null)
    expect(notify.ready).not.toHaveBeenCalled()
  })
})
