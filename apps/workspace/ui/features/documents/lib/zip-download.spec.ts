import { afterEach, describe, expect, it, vi } from 'vitest'
import { downloadAsZip, zipRequestBody, type ZipToast } from './zip-download'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const toast = () => ({
  downloading: vi.fn<ZipToast['downloading']>(),
  refused: vi.fn<ZipToast['refused']>(),
})

interface Submitted {
  action: string
  method: string
  target: string
  request: string | null
}

function captureForms(): Submitted[] {
  const submitted: Submitted[] = []
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    submitted.push({
      action: this.getAttribute('action') ?? '',
      method: this.method,
      target: this.target,
      request: this.querySelector<HTMLInputElement>('input[name="request"]')?.value ?? null,
    })
  })
  return submitted
}

const frames = (): HTMLIFrameElement[] => [...document.querySelectorAll<HTMLIFrameElement>('iframe[name^="zip-download-"]')]

function answerIn(frame: HTMLIFrameElement, page: { body: { textContent: string } } | null): void {
  Object.defineProperty(frame, 'contentDocument', { configurable: true, get: () => page })
  frame.dispatchEvent(new Event('load'))
}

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
  afterEach(() => {
    vi.restoreAllMocks()
    for (const frame of frames()) frame.remove()
  })

  it('asks once what the ZIP would hold, then has the browser itself fetch and save the archive', async () => {
    const submitted = captureForms()
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ files: 3, pages: 1, bytes: 30, filename: 'Pläne.zip' }))
    const notify = toast()

    await downloadAsZip({ scope: 'personal', folderId: 'f1' }, notify)

    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual(['/api/documents/zip'])
    expect(submitted).toEqual([
      {
        action: '/api/documents/zip/download',
        method: 'post',
        target: frames()[0].name,
        request: JSON.stringify({ scope: 'personal', folderId: 'f1' }),
      },
    ])
    expect(document.querySelector('form[action="/api/documents/zip/download"]')).toBeNull()
    expect(notify.downloading).toHaveBeenCalledWith({ files: 3, pages: 1, bytes: 30, filename: 'Pläne.zip' })
    expect(notify.refused).not.toHaveBeenCalled()
  })

  it('tells the reason a request is over the cap, and starts nothing', async () => {
    const submitted = captureForms()
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ code: 'ZIP_REFUSED', details: { reason: 'too-many-files' } }, 413))
    const notify = toast()

    await downloadAsZip({ scope: 'personal', folderId: 'f1' }, notify)

    expect(notify.refused).toHaveBeenCalledWith('too-many-files')
    expect(notify.downloading).not.toHaveBeenCalled()
    expect(submitted).toEqual([])
    expect(frames()).toEqual([])
  })

  it('says so when the archive is refused after all, with the reason the answer names', async () => {
    captureForms()
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ files: 1, bytes: 1, filename: 'a.zip' }))
    const notify = toast()
    await downloadAsZip({ scope: 'personal', folderId: 'f1' }, notify)

    answerIn(frames()[0], { body: { textContent: JSON.stringify({ code: 'ZIP_REFUSED', details: { reason: 'nothing-to-download' } }) } })

    expect(notify.refused).toHaveBeenCalledWith('nothing-to-download')
    expect(frames()).toEqual([])
  })

  it('says the download failed when the answer is no archive and cannot be read', async () => {
    captureForms()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ files: 1, bytes: 1, filename: 'a.zip' }))
    const notify = toast()
    await downloadAsZip({ scope: 'personal', folderId: 'f1' }, notify)
    await downloadAsZip({ scope: 'personal', folderId: 'f1' }, notify)
    const [blocked, unparsed] = frames()

    answerIn(blocked, null)
    answerIn(unparsed, { body: { textContent: 'Service Unavailable' } })

    expect(notify.refused.mock.calls).toEqual([[null], [null]])
  })

  it('takes the empty page a frame starts with for no answer', async () => {
    captureForms()
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(json({ files: 1, bytes: 1, filename: 'a.zip' }))
    const notify = toast()
    await downloadAsZip({ scope: 'personal', folderId: 'f1' }, notify)

    answerIn(frames()[0], { body: { textContent: '' } })

    expect(notify.refused).not.toHaveBeenCalled()
    expect(frames()).toHaveLength(1)
  })

  it('reports a request that never reached the server', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('offline'))
    const notify = toast()
    await downloadAsZip({ scope: 'personal', folderId: 'f1' }, notify)
    expect(notify.refused).toHaveBeenCalledWith(null)
  })
})
