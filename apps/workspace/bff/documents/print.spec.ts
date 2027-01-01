import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { http, HttpResponse } from 'msw'
import { server } from '@/mocks/server'
import { printFile } from './print'

/** The test DOM really loads a frame it is given; this one only stands where the frame would. */
interface StandInFrame extends HTMLElement {
  src?: string
  srcdoc?: string
}
const frames = (): StandInFrame[] => [...document.querySelectorAll<StandInFrame>('[data-stand-in]')]
const dialog = vi.fn()

const answerWith = (type: string) =>
  server.use(http.get('/api/documents/doc-1/file', () => new HttpResponse('bytes', { headers: { 'Content-Type': type } })))

async function loaded(print: Promise<boolean>): Promise<boolean> {
  await vi.waitFor(() => expect(frames()).toHaveLength(1))
  frames()[0]?.dispatchEvent(new Event('load'))
  return print
}

beforeEach(() => {
  const create = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation(() => {
    const frame = create('div')
    frame.dataset.standIn = ''
    return Object.assign(frame, { contentWindow: { focus: vi.fn(), print: dialog } })
  })
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:print')
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
  dialog.mockClear()
  document.body.replaceChildren()
})

describe('printFile', () => {
  it('opens the print dialog on the file and keeps one frame however often it is asked', async () => {
    answerWith('application/pdf')
    expect(await loaded(printFile('/api/documents/doc-1/file'))).toBe(true)
    expect(dialog).toHaveBeenCalledTimes(1)
    expect(frames()[0]?.src).toBe('blob:print')

    const before = frames()[0]
    const again = printFile('/api/documents/doc-1/file')
    await vi.waitFor(() => expect(frames()[0]).not.toBe(before))
    await loaded(again)
    expect(frames()).toHaveLength(1)
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:print')
  })

  it('fits a picture onto the sheet', async () => {
    answerWith('image/png')
    await loaded(printFile('/api/documents/doc-1/file'))
    expect(dialog).toHaveBeenCalled()
    expect(frames()[0]?.srcdoc).toContain('<img src="blob:print"')
  })

  it('says so when the file cannot be read', async () => {
    server.use(http.get('/api/documents/doc-1/file', () => HttpResponse.json({}, { status: 404 })))
    expect(await printFile('/api/documents/doc-1/file')).toBe(false)
  })

  it('opens the file in a tab where only the device can print it', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
    expect(await printFile('/api/documents/doc-1/file')).toBe(true)
    expect(open).toHaveBeenCalledWith('/api/documents/doc-1/file', '_blank', 'noopener')
  })
})
