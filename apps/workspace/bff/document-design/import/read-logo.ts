import { Buffer } from 'node:buffer'
import { partNamed, xmlElements, type OoxmlEntries } from '@/lib/documents/ooxml-check'
import { attribute, decoder, elements, first, numberOf, relationships, text } from './office-xml'
import { say, type FoundFile, type Reading } from './reading'

type Edge = 'top' | 'bottom'
type Side = 'left' | 'right'

interface Placed {
  readonly path: string
  readonly part: string
  readonly edge: Edge | null
  readonly side: Side | null
}

const RASTERS: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' }
const EMU_PER_TWIP = 635
const LOGO_PATH = 'assets/logo.svg'

function pngSize(data: DataView): [number, number] | null {
  return data.byteLength > 24 && data.getUint32(0) === 0x89504e47 ? [data.getUint32(16), data.getUint32(20)] : null
}

/** A JPEG states its size in its start-of-frame segment. */
function jpegSize(data: DataView): [number, number] | null {
  if (data.byteLength < 4 || data.getUint16(0) !== 0xffd8) return null
  for (let at = 2; at + 9 < data.byteLength; at += 2 + data.getUint16(at + 2)) {
    const marker = data.getUint16(at)
    if (marker >= 0xffc0 && marker <= 0xffcf && ![0xffc4, 0xffc8, 0xffcc].includes(marker)) return [data.getUint16(at + 7), data.getUint16(at + 5)]
    if (marker < 0xff01) return null
  }
  return null
}

/** The slot takes an SVG, so a picture is wrapped into one, unchanged. */
function wrapped(bytes: Uint8Array, mediaType: string): Uint8Array | null {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const size = pngSize(data) ?? jpegSize(data)
  if (!size || size.some((side) => side === 0)) return null
  const [width, height] = size
  return new TextEncoder().encode(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"><image width="${width}" height="${height}" href="data:${mediaType};base64,${Buffer.from(bytes).toString('base64')}"/></svg>`,
  )
}

const embedded = (xml: string): string[] => [...xmlElements(xml, 'blip'), ...xmlElements(xml, 'svgBlip')].flatMap((blip) => attribute(blip, 'embed') ?? [])

function pageWidth(entries: OoxmlEntries): number {
  const size = first(text(entries, 'word/document.xml') ?? undefined, 'pgSz')?.attributes
  return (numberOf(attribute(size, 'w')) ?? 11906) * EMU_PER_TWIP
}

function sideInWord(paragraph: string, width: number): Side | null {
  const anchor = first(paragraph, 'anchor')?.body
  if (anchor) {
    const across = first(anchor, 'positionH')
    const align = first(across?.body, 'align')?.body.trim()
    if (align) return align === 'right' || align === 'outside' ? 'right' : align === 'center' ? null : 'left'
    const offset = numberOf(first(across?.body, 'posOffset')?.body.trim())
    const own = numberOf(attribute(first(anchor, 'extent')?.attributes, 'cx')) ?? 0
    return offset === null ? null : offset + own / 2 > width / 2 ? 'right' : 'left'
  }
  const align = attribute(first(first(paragraph, 'pPr')?.body, 'jc')?.attributes, 'val')
  if (align === 'center') return null
  if (align === 'right' || align === 'end') return 'right'
  const drawing = paragraph.search(/<(?:[\w.-]+:)?drawing\b/)
  return (paragraph.slice(0, drawing).match(/<(?:[\w.-]+:)?tab\s*\/>/g) ?? []).length >= 2 ? 'right' : 'left'
}

const FURNITURE = { header: /^word\/header\d*\.xml$/i, footer: /^word\/footer\d*\.xml$/i }

function inWord(entries: OoxmlEntries): Placed[] {
  const width = pageWidth(entries)
  return (['header', 'footer'] as const).flatMap((furniture) =>
    Object.keys(entries)
      .filter((name) => FURNITURE[furniture].test(name))
      .flatMap((part) => {
        const targets = relationships(entries, part)
        return elements(decoder.decode(entries[part]), 'p').flatMap((paragraph) =>
          embedded(paragraph.body).map((id): Placed => ({ path: targets.get(id) ?? '', part: furniture, edge: furniture === 'header' ? 'top' : 'bottom', side: sideInWord(paragraph.body, width) })),
        )
      }),
  )
}

function onSlides(entries: OoxmlEntries): Placed[] {
  const part = partNamed(entries, 'ppt/slideMasters/slideMaster1.xml')
  if (!part) return []
  const slide = first(text(entries, 'ppt/presentation.xml') ?? undefined, 'sldSz')?.attributes
  const [width, height] = [numberOf(attribute(slide, 'cx')), numberOf(attribute(slide, 'cy'))]
  const targets = relationships(entries, part)
  return elements(decoder.decode(entries[part]), 'pic').flatMap((picture) => {
    const frame = first(picture.body, 'xfrm')?.body
    const at = (name: string, key: string) => numberOf(attribute(first(frame, name)?.attributes, key))
    const middle = (start: number | null, size: number | null) => (start === null || size === null ? null : start + size / 2)
    const [x, y] = [middle(at('off', 'x'), at('ext', 'cx')), middle(at('off', 'y'), at('ext', 'cy'))]
    const edge = y === null || !height ? null : y > height / 2 ? 'bottom' : 'top'
    const side = x === null || !width ? null : x > width / 2 ? 'right' : 'left'
    return embedded(picture.body).map((id): Placed => ({ path: targets.get(id) ?? '', part: 'slide master', edge, side }))
  })
}

function chosenFrom(pictures: readonly Placed[]): Placed | null {
  const kinds = [pictures.filter(({ path }) => /\.svg$/i.test(path)), pictures.filter(({ path }) => !/\.svg$/i.test(path))]
  const kind = kinds.find((held) => held.length > 0) ?? []
  return new Set(kind.map(({ path }) => path)).size === 1 ? kind[0] : null
}

/** The logo and its place: the one picture of the header or slide master, else the one of the footer. */
export function readLogo(reading: Reading, entries: OoxmlEntries, flavour: 'word' | 'slides' | 'sheet'): void {
  const pictures = (flavour === 'word' ? inWord(entries) : flavour === 'slides' ? onSlides(entries) : []).filter(({ path }) => entries[path])
  const header = pictures.filter(({ part }) => part !== 'footer')
  const chosen = chosenFrom(header.length > 0 ? header : pictures)
  if (!chosen) {
    if (pictures.length > 0) reading.notes.push(`${reading.file} shows ${new Set(pictures.map(({ path }) => path)).size} pictures on every page, so none is plainly the logo.`)
    return
  }
  const extension = chosen.path.slice(chosen.path.lastIndexOf('.') + 1).toLowerCase()
  const source = `${reading.file} › ${chosen.path}`
  const mediaType = RASTERS[extension]
  const svg = extension === 'svg' ? entries[chosen.path] : mediaType ? wrapped(entries[chosen.path], mediaType) : null
  const found: Omit<FoundFile, 'path' | 'mediaType' | 'bytes'> = { kind: 'logo', source }
  if (!svg) {
    reading.files.push({ ...found, path: null, mediaType: mediaType ?? 'application/octet-stream', bytes: entries[chosen.path] })
    reading.notes.push(`The logo of ${reading.file} is a ${extension.toUpperCase()} picture the import cannot use; ask for it as SVG or PNG.`)
    return
  }
  reading.files.push({ ...found, path: LOGO_PATH, slot: 'assets.logo', mediaType: 'image/svg+xml', bytes: svg })
  if (chosen.edge && chosen.side) say(reading, 'language.logo', `${chosen.edge}-${chosen.side}`, `${chosen.part} › ${chosen.path}`)
  else reading.notes.push(`${reading.file} sets its logo in the middle; a logo stands in a corner, so pick the nearest one and say the rest in the words.`)
}
