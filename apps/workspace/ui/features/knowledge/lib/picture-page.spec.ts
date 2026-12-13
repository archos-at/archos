/**
 * @vitest-environment node
 */

import { beforeAll, describe, expect, it } from 'vitest'
import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { loadPdfjs } from './pdfjs-runtime'
import { pageDocument, placed, readJpeg, withoutExif, type Orientation, type Placement } from './picture-page'

const bytesOf = (base64: string) => Uint8Array.from(Buffer.from(base64, 'base64'))

// 4 × 2 px, top-left pixel blue, the rest red, EXIF orientation 6 (stands 2 × 4, turned a quarter clockwise).
const TURNED_JPEG = bytesOf(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/4QAiRXhpZgAATU0AKgAAAAgAAQESAAMAAAABAAYAAAAAAAD/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/2wBDAQICAgICAgUDAwUKBwYHCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgr/wAARCAACAAQDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD5Atra2sraOzs7dIoYkCRRRIFVFAwFAHAAHGKKKK/Hs7/5HWJ/6+T/APSmf6j5Z/yLaP8Agj+SP//Z'
)
// 3 × 5 px grey, progressive.
const GREY_PROGRESSIVE_JPEG = bytesOf(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wgALCAAFAAMBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oACAEBAAAAEH//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/EH//2Q=='
)
// The same 4 × 2 px as a PNG.
const PNG = bytesOf(
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAACCAIAAADwyuo0AAAAHElEQVR4nGNkYPh/Qk6egYGBgYGB8YScHAMMAAA5EgMLmVIGgQAAAABJRU5ErkJggg=='
)

beforeAll(async () => {
  const pdfjs = await loadPdfjs()
  pdfjs.GlobalWorkerOptions.workerSrc = import.meta.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
})

const opened = async (pdf: Uint8Array) => {
  const pdfjs = await loadPdfjs()
  const doc = await pdfjs.getDocument({ data: pdf.slice() }).promise
  const page = await doc.getPage(1)
  const operators = await page.getOperatorList()
  const painted = operators.fnArray.indexOf(OPS.paintImageXObject)
  const placedBy = operators.fnArray.lastIndexOf(OPS.transform, painted)
  return { pages: doc.numPages, view: page.view, painted: painted >= 0, matrix: operators.argsArray[placedBy] as number[] }
}

type Corner = 'top-left' | 'top-right' | 'bottom-right' | 'bottom-left'

const cornerOf = ({ height, matrix: [a, b, c, d, e, f] }: Placement, s: number, t: number): Corner => {
  const x = a * s + c * t + e
  const y = b * s + d * t + f
  return `${y === height ? 'top' : 'bottom'}-${x === 0 ? 'left' : 'right'}` as Corner
}

const segmentAt = (jpeg: Uint8Array, at: number) => at + 2 + (((jpeg[at + 2] ?? 0) << 8) | (jpeg[at + 3] ?? 0))

const withSecondExif = (jpeg: Uint8Array, orientation: number): Uint8Array => {
  const at = jpeg.findIndex((byte, i) => byte === 0xff && jpeg[i + 1] === 0xe1)
  const end = segmentAt(jpeg, at)
  const segment = jpeg.slice(at, end)
  const tag = segment.findIndex((byte, i) => i > 10 && ((byte === 0x01 && segment[i + 1] === 0x12) || (byte === 0x12 && segment[i + 1] === 0x01)))
  segment.set(segment[tag] === 0x01 ? [0, orientation] : [orientation, 0], tag + 8)
  return Uint8Array.from([...jpeg.slice(0, end), ...segment, ...jpeg.slice(end)])
}

const withoutHuffmanTables = (jpeg: Uint8Array): Uint8Array => {
  const kept = [0xff, 0xd8]
  for (let at = 2; ; ) {
    const end = segmentAt(jpeg, at)
    if (jpeg[at + 1] === 0xda) return Uint8Array.from([...kept, ...jpeg.slice(at)])
    if (jpeg[at + 1] !== 0xc4) kept.push(...jpeg.slice(at, end))
    at = end
  }
}

describe('a picture as a page', () => {
  it('reads a JPEG’s size, its colours and how it stands', () => {
    expect(readJpeg(TURNED_JPEG)).toEqual({ width: 4, height: 2, orientation: 6, colorSpace: 'DeviceRGB' })
    expect(readJpeg(GREY_PROGRESSIVE_JPEG)).toEqual({ width: 3, height: 5, orientation: 1, colorSpace: 'DeviceGray' })
    expect(readJpeg(PNG)).toBeNull()
  })

  it('stands a JPEG as its first EXIF block says, as a browser does', () => {
    expect(readJpeg(withSecondExif(TURNED_JPEG, 1))?.orientation).toBe(6)
  })

  it('decodes a JPEG that leans on the standard tables (as a camera stream writes it) rather than handing its bytes on', () => {
    expect(readJpeg(withoutHuffmanTables(TURNED_JPEG))).toEqual({ width: 4, height: 2, orientation: 6, colorSpace: null })
  })

  it('drops the EXIF block, so no decoder turns the picture a second time', () => {
    const bare = withoutExif(TURNED_JPEG)
    expect(readJpeg(bare)).toEqual({ width: 4, height: 2, orientation: 1, colorSpace: 'DeviceRGB' })
    expect(TURNED_JPEG.length - bare.length).toBe(36)
    expect(withoutExif(GREY_PROGRESSIVE_JPEG)).toBe(GREY_PROGRESSIVE_JPEG)
  })

  it.each<[Orientation, Corner, Corner]>([
    [1, 'top-left', 'top-right'],
    [2, 'top-right', 'top-left'],
    [3, 'bottom-right', 'bottom-left'],
    [4, 'bottom-left', 'bottom-right'],
    [5, 'top-left', 'bottom-left'],
    [6, 'top-right', 'bottom-right'],
    [7, 'bottom-right', 'top-right'],
    [8, 'bottom-left', 'top-left'],
  ])('stands a picture of orientation %i as EXIF says: its first pixel at the %s, its first row ending at the %s', (orientation, first, rowEnd) => {
    const page = placed(orientation, 40, 30)
    expect([page.width, page.height]).toEqual(orientation >= 5 ? [30, 40] : [40, 30])
    expect(cornerOf(page, 0, 1)).toBe(first)
    expect(cornerOf(page, 1, 1)).toBe(rowEnd)
  })

  it('keeps a JPEG’s own bytes and turns its page as it stands', async () => {
    const pdf = await pageDocument(TURNED_JPEG, () => Promise.reject(new Error('a JPEG is not decoded')))
    const shown = await opened(pdf)
    expect(shown).toEqual({ pages: 1, view: [0, 0, 2, 4], painted: true, matrix: [0, -4, 2, 0, 0, 4] })
  })

  it('keeps a progressive grey JPEG as it is', async () => {
    const shown = await opened(await pageDocument(GREY_PROGRESSIVE_JPEG))
    expect(shown).toEqual({ pages: 1, view: [0, 0, 3, 5], painted: true, matrix: [3, 0, 0, 5, 0, 0] })
  })

  it('stores any other picture losslessly at its own size, a large one drawn smaller on the same page', async () => {
    const rgb = Uint8Array.from({ length: 2 * 1 * 3 }, (_, index) => index * 40)
    const pdf = await pageDocument(PNG, async () => ({ width: 4, height: 2, raster: { width: 2, height: 1, rgb } }))
    const pdfjs = await loadPdfjs()
    const doc = await pdfjs.getDocument({ data: pdf.slice() }).promise
    const page = await doc.getPage(1)
    expect(page.view).toEqual([0, 0, 4, 2])
    const operators = await page.getOperatorList()
    const name = operators.argsArray[operators.fnArray.indexOf(OPS.paintImageXObject)]?.[0] as string
    const image = (await new Promise((resolve) => page.objs.get(name, resolve))) as { width: number; height: number; data?: Uint8ClampedArray }
    expect([image.width, image.height]).toEqual([2, 1])
    expect([...(image.data ?? [])]).toEqual([...rgb])
  })

  it('hands a PDF on untouched', async () => {
    const pdf = new TextEncoder().encode('%PDF-1.4\n')
    expect(await pageDocument(pdf)).toBe(pdf)
  })
})
