export type Orientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8
type Matrix = readonly [number, number, number, number, number, number]

export interface Placement {
  width: number
  height: number
  matrix: Matrix
}

interface Embedded {
  width: number
  height: number
  colorSpace: 'DeviceGray' | 'DeviceRGB'
  filter: 'DCTDecode' | 'FlateDecode'
  data: Uint8Array
}

export interface JpegFacts {
  width: number
  height: number
  orientation: Orientation
  colorSpace: Embedded['colorSpace'] | null
}

export interface DecodedPicture {
  width: number
  height: number
  raster: { width: number; height: number; rgb: Uint8Array }
}

export const MAX_RASTER_PIXELS = 4096 * 4096

const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]
const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]
const HUFFMAN_FRAMES = new Set([0xc0, 0xc1, 0xc2])
const FRAMES = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])
const START_OF_SCAN = 0xda
const APP1 = 0xe1
const HUFFMAN_TABLE = 0xc4
const ORIENTATION_TAG = 0x0112

const startsWith = (bytes: Uint8Array, magic: readonly number[], at = 0) =>
  magic.every((byte, index) => bytes[at + index] === byte)

const isExif = (bytes: Uint8Array, at: number) => startsWith(bytes, EXIF_HEADER, at)

const isOrientation = (value: number): value is Orientation => Number.isInteger(value) && value >= 1 && value <= 8

const standalone = (marker: number) => marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)

interface Segment {
  marker: number
  start: number
  body: number
  end: number
}

function* segments(bytes: Uint8Array): Generator<Segment> {
  let at = 2
  while (at + 1 < bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1] ?? 0
    if (marker === 0xff) {
      at += 1
      continue
    }
    if (standalone(marker)) {
      at += 2
      continue
    }
    if (at + 4 > bytes.length) return
    const length = ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0)
    const end = at + 2 + length
    if (length < 2 || end > bytes.length) return
    yield { marker, start: at, body: at + 4, end }
    if (marker === START_OF_SCAN) return
    at = end
  }
}

function exifOrientation(bytes: Uint8Array, tiff: number, end: number): Orientation | null {
  const little = bytes[tiff] === 0x49 && bytes[tiff + 1] === 0x49
  const big = bytes[tiff] === 0x4d && bytes[tiff + 1] === 0x4d
  if (!little && !big) return null
  const u16 = (at: number) =>
    little ? (bytes[at] ?? 0) | ((bytes[at + 1] ?? 0) << 8) : ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0)
  const u32 = (at: number) => (little ? u16(at) + u16(at + 2) * 0x10000 : u16(at) * 0x10000 + u16(at + 2))
  const directory = tiff + u32(tiff + 4)
  if (directory + 2 > end) return null
  const count = u16(directory)
  for (let index = 0; index < count; index += 1) {
    const entry = directory + 2 + index * 12
    if (entry + 12 > end) return null
    if (u16(entry) !== ORIENTATION_TAG) continue
    const value = u16(entry + 8)
    return isOrientation(value) ? value : null
  }
  return null
}

export function readJpeg(bytes: Uint8Array): JpegFacts | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let orientation: Orientation | null = null
  let ownTables = false
  let frame: { marker: number; precision: number; height: number; width: number; components: number } | null = null
  for (const { marker, body, end } of segments(bytes)) {
    if (marker === APP1 && orientation === null && isExif(bytes, body)) orientation = exifOrientation(bytes, body + EXIF_HEADER.length, end) ?? 1
    if (marker === HUFFMAN_TABLE) ownTables = true
    if (FRAMES.has(marker) && body + 6 <= end) {
      frame = {
        marker,
        precision: bytes[body] ?? 0,
        height: ((bytes[body + 1] ?? 0) << 8) | (bytes[body + 2] ?? 0),
        width: ((bytes[body + 3] ?? 0) << 8) | (bytes[body + 4] ?? 0),
        components: bytes[body + 5] ?? 0,
      }
    }
  }
  if (!frame || frame.width === 0 || frame.height === 0) return null
  const keepsBytes = ownTables && frame.precision === 8 && HUFFMAN_FRAMES.has(frame.marker)
  const colorSpace = !keepsBytes ? null : frame.components === 1 ? 'DeviceGray' : frame.components === 3 ? 'DeviceRGB' : null
  return { width: frame.width, height: frame.height, orientation: orientation ?? 1, colorSpace }
}

export function withoutExif(bytes: Uint8Array): Uint8Array {
  const dropped = [...segments(bytes)].filter(({ marker, body }) => marker === APP1 && isExif(bytes, body))
  if (dropped.length === 0) return bytes
  const kept = new Uint8Array(bytes.length - dropped.reduce((sum, { start, end }) => sum + end - start, 0))
  let from = 0
  let to = 0
  for (const { start, end } of dropped) {
    kept.set(bytes.subarray(from, start), to)
    to += start - from
    from = end
  }
  kept.set(bytes.subarray(from), to)
  return kept
}

export function placed(orientation: Orientation, width: number, height: number): Placement {
  const turned = orientation >= 5
  const w = turned ? height : width
  const h = turned ? width : height
  const matrices: Record<Orientation, Matrix> = {
    1: [w, 0, 0, h, 0, 0],
    2: [-w, 0, 0, h, w, 0],
    3: [-w, 0, 0, -h, w, h],
    4: [w, 0, 0, -h, 0, h],
    5: [0, -h, -w, 0, w, h],
    6: [0, -h, w, 0, 0, h],
    7: [0, h, w, 0, 0, 0],
    8: [0, h, -w, 0, w, 0],
  }
  return { width: w, height: h, matrix: matrices[orientation] }
}

const encoder = new TextEncoder()

export function onePagePdf(page: Placement, image: Embedded): Uint8Array {
  const content = encoder.encode(`q ${page.matrix.join(' ')} cm /Im0 Do Q`)
  const objects: (string | [string, Uint8Array])[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.width} ${page.height}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
    [
      `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /${image.colorSpace} /BitsPerComponent 8 /Filter /${image.filter} /Length ${image.data.length} >>`,
      image.data,
    ],
    [`<< /Length ${content.length} >>`, content],
  ]
  const parts: Uint8Array[] = [Uint8Array.of(...encoder.encode('%PDF-1.4\n%'), 0xe2, 0xe3, 0xcf, 0xd3, 0x0a)]
  let length = parts[0]?.length ?? 0
  const add = (part: Uint8Array | string) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part
    parts.push(bytes)
    length += bytes.length
  }
  const offsets = objects.map((object, index) => {
    const offset = length
    if (typeof object === 'string') {
      add(`${index + 1} 0 obj\n${object}\nendobj\n`)
    } else {
      add(`${index + 1} 0 obj\n${object[0]}\nstream\n`)
      add(object[1])
      add('\nendstream\nendobj\n')
    }
    return offset
  })
  const xref = length
  add(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`)
  add(offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join(''))
  add(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  const pdf = new Uint8Array(length)
  parts.reduce((at, part) => {
    pdf.set(part, at)
    return at + part.length
  }, 0)
  return pdf
}

async function deflated(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export async function decodePicture(bytes: Uint8Array): Promise<DecodedPicture> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart]), { imageOrientation: 'from-image' })
  try {
    const scale = Math.min(1, Math.sqrt(MAX_RASTER_PIXELS / (bitmap.width * bitmap.height)))
    const width = Math.max(1, Math.floor(bitmap.width * scale))
    const height = Math.max(1, Math.floor(bitmap.height * scale))
    const context = new OffscreenCanvas(width, height).getContext('2d')
    if (!context) throw new Error('No 2D canvas to decode the picture on')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, width, height)
    context.drawImage(bitmap, 0, 0, width, height)
    const rgba = context.getImageData(0, 0, width, height).data
    const rgb = new Uint8Array(width * height * 3)
    for (let pixel = 0, from = 0, to = 0; pixel < width * height; pixel += 1, from += 4, to += 3) {
      rgb[to] = rgba[from] ?? 0
      rgb[to + 1] = rgba[from + 1] ?? 0
      rgb[to + 2] = rgba[from + 2] ?? 0
    }
    return { width: bitmap.width, height: bitmap.height, raster: { width, height, rgb } }
  } finally {
    bitmap.close()
  }
}

export async function pageDocument(
  bytes: Uint8Array,
  decode: (bytes: Uint8Array) => Promise<DecodedPicture> = decodePicture
): Promise<Uint8Array> {
  if (startsWith(bytes, PDF_MAGIC)) return bytes
  const jpeg = readJpeg(bytes)
  if (jpeg?.colorSpace) {
    const { width, height, orientation, colorSpace } = jpeg
    return onePagePdf(placed(orientation, width, height), {
      width,
      height,
      colorSpace,
      filter: 'DCTDecode',
      data: withoutExif(bytes),
    })
  }
  const picture = await decode(bytes)
  const { raster } = picture
  return onePagePdf(placed(1, picture.width, picture.height), {
    width: raster.width,
    height: raster.height,
    colorSpace: 'DeviceRGB',
    filter: 'FlateDecode',
    data: await deflated(raster.rgb),
  })
}

export async function fetchPageDocument(src: string, signal: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(src, { signal })
  if (!response.ok) throw new Error(`The picture could not be read (${response.status})`)
  return pageDocument(new Uint8Array(await response.arrayBuffer()))
}
