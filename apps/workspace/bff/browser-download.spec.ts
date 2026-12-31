import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { captureDownloads } from '@/test-utils/downloads'
import { downloadFetched, fileNameFromDisposition, saveBlob, startBrowserDownload } from './browser-download'

describe('fileNameFromDisposition', () => {
  test('reads the UTF-8 name first, then the ASCII one, then the fallback', () => {
    const utf8 = `attachment; filename="x.pdf"; filename*=UTF-8''${encodeURIComponent('Anmerkungen – Fassung 3.pdf')}`
    expect(fileNameFromDisposition(utf8, 'f.pdf')).toBe('Anmerkungen – Fassung 3.pdf')
    expect(fileNameFromDisposition('attachment; filename="Frage.docx"', 'f.docx')).toBe('Frage.docx')
    expect(fileNameFromDisposition("attachment; filename*=UTF-8''%E0%A4%A", 'f.md')).toBe('f.md')
    expect(fileNameFromDisposition(null, 'f.md')).toBe('f.md')
  })
})

describe('startBrowserDownload', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  test('asks for a second tab, except inside the CAD program, which has none', () => {
    const targets: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      targets.push(this.target)
    })
    startBrowserDownload('https://files.example/plan.pdf', 'plan.pdf')
    vi.stubGlobal('CadHost', {})
    startBrowserDownload('https://files.example/plan.pdf', 'plan.pdf')
    expect(targets).toEqual(['_blank', ''])
  })
})

describe('saveBlob', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  test('keeps the blob’s address until the browser has had time to read it, then frees it', () => {
    vi.useFakeTimers()
    const downloads = captureDownloads()
    const revokeObjectURL = vi.fn()
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:file'), revokeObjectURL })

    saveBlob(new Blob(['x']), 'rooms.csv')
    expect(downloads).toEqual([{ href: 'blob:file', download: 'rooms.csv' }])
    vi.advanceTimersByTime(10_000)
    expect(revokeObjectURL).not.toHaveBeenCalled()
    vi.runAllTimers()
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:file')
  })
})

describe('downloadFetched', () => {
  beforeEach(() => vi.restoreAllMocks())
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  test('saves what the route answered under the name it gave', async () => {
    const downloads = captureDownloads()
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:file'), revokeObjectURL: vi.fn() })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(new Blob(['x']), { headers: { 'Content-Disposition': 'attachment; filename="a.pdf"' } }))
    )

    await expect(downloadFetched('/api/x', 'fallback.pdf')).resolves.toEqual({ saved: true })
    expect(downloads).toEqual([{ href: 'blob:file', download: 'a.pdf' }])
  })

  test('hands a refusal back with its status and reason, and saves nothing', async () => {
    const downloads = captureDownloads()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ details: { reason: 'too-many-marks' } }, { status: 422 }))
    )
    await expect(downloadFetched('/api/x', 'f.pdf')).resolves.toEqual({ saved: false, status: 422, reason: 'too-many-marks' })

    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))))
    await expect(downloadFetched('/api/x', 'f.pdf')).resolves.toEqual({ saved: false, status: null, reason: null })
    expect(downloads).toEqual([])
  })
})
