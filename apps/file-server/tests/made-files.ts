import { constants, deflateRawSync } from 'node:zlib'

export type PdfPage = { text: string[] } | 'scan' | 'blank' | 'drawing' | { content: Buffer } | { unpacks: number }

const latin = (text: string): Buffer => Buffer.from(text, 'latin1')
const escaped = (text: string): string => text.replace(/[\\()]/g, '\\$&')

function contentOf(page: Exclude<PdfPage, { unpacks: number }>): Buffer {
  if (page === 'scan') return latin('q 595 0 0 842 0 0 cm /Im0 Do Q')
  if (page === 'blank') return latin('')
  if (page === 'drawing') return latin('1 w 100 100 m 400 400 l S 50 50 200 100 re S')
  if ('content' in page) return page.content
  return latin(`BT /F1 11 Tf 14 TL 50 780 Td ${page.text.map((line) => `(${escaped(line)}) Tj T*`).join(' ')} ET`)
}

const PIECE = 16 * 1024 * 1024

/** A few megabytes that unpack to as many bytes as somebody likes. */
function bomb(bytes: number): Buffer {
  const piece = deflateRawSync(Buffer.alloc(PIECE, ' '), { finishFlush: constants.Z_FULL_FLUSH })
  return Buffer.concat([Buffer.from([0x78, 0x9c]), ...Array.from({ length: Math.ceil(bytes / PIECE) }, () => piece), Buffer.from([0x03, 0x00])])
}

/** A PDF as a program writes it, with nothing in it but what a test is about. */
export function madePdf(pages: readonly PdfPage[], { ballast = 0 }: { ballast?: number } = {}): Buffer {
  const objects: Buffer[] = []
  const stream = (head: string, content: Buffer): Buffer => Buffer.concat([latin(`<< ${head} /Length ${content.length} >>\nstream\n`), content, latin('\nendstream')])
  const pageNumber = (index: number): number => 6 + index * 2
  objects.push(latin('<< /Type /Catalog /Pages 2 0 R >>'))
  objects.push(latin(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${pageNumber(index)} 0 R`).join(' ')}] >>`))
  objects.push(latin('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'))
  objects.push(stream('/Type /XObject /Subtype /Image /Width 8 /Height 8 /ColorSpace /DeviceGray /BitsPerComponent 8', Buffer.alloc(64, 0x80)))
  objects.push(stream('/Type /Ballast', Buffer.alloc(ballast, 0x41)))
  for (const [index, page] of pages.entries()) {
    objects.push(latin(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> /XObject << /Im0 4 0 R >> >> /Contents ${pageNumber(index) + 1} 0 R >>`))
    objects.push(typeof page === 'object' && 'unpacks' in page ? stream('/Filter /FlateDecode', bomb(page.unpacks)) : stream('', contentOf(page)))
  }
  const parts: Buffer[] = [latin('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n')]
  const places: number[] = []
  let length = (parts[0] as Buffer).length
  for (const [index, object] of objects.entries()) {
    places.push(length)
    const written = Buffer.concat([latin(`${index + 1} 0 obj\n`), object, latin('\nendobj\n')])
    parts.push(written)
    length += written.length
  }
  parts.push(latin(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${places.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${length}\n%%EOF\n`))
  return Buffer.concat(parts)
}

/** A zip archive, as every Office file since 2007 is one. */
export function madeArchive(files: Record<string, string | Buffer>, claimed?: number): Buffer {
  const parts: Buffer[] = []
  const list: Buffer[] = []
  let at = 0
  for (const [name, content] of Object.entries(files)) {
    const plain = Buffer.from(content)
    const packed = deflateRawSync(plain)
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0)
    head.writeUInt16LE(8, 8)
    head.writeUInt32LE(packed.length, 18)
    head.writeUInt32LE(plain.length, 22)
    head.writeUInt16LE(Buffer.byteLength(name), 26)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt16LE(8, 10)
    entry.writeUInt32LE(packed.length, 20)
    entry.writeUInt32LE(claimed ?? plain.length, 24)
    entry.writeUInt16LE(Buffer.byteLength(name), 28)
    entry.writeUInt32LE(at, 42)
    parts.push(head, Buffer.from(name), packed)
    list.push(entry, Buffer.from(name))
    at += 30 + Buffer.byteLength(name) + packed.length
  }
  const entries = Buffer.concat(list)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(Object.keys(files).length, 8)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(entries.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, entries, end])
}

const relationships = (list: string): string => `<?xml version="1.0"?><Relationships xmlns="r">${list}</Relationships>`

export const madeWord = (body: string, more: Record<string, string | Buffer> = {}): Buffer =>
  madeArchive({
    '[Content_Types].xml': '<Types/>',
    '_rels/.rels': relationships('<Relationship Id="rId1" Type="http://x/officeDocument" Target="word/document.xml"/>'),
    'word/document.xml': `<?xml version="1.0"?><w:document xmlns:w="w"><w:body>${body}</w:body></w:document>`,
    ...more,
  })

export const wordParagraph = (text: string): string => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`

const SECTOR = 512
const FREE = 0xffffffff
const END = 0xfffffffe

/** A compound file with its streams in the root or, with a slash, in one storage. Every stream has sectors of its own. */
export function madeCompoundFile(streams: Record<string, Buffer>): Buffer {
  interface Entry { name: string; kind: number; content: Buffer; children: number[]; start: number }
  const entries: Entry[] = [{ name: 'Root Entry', kind: 5, content: Buffer.alloc(0), children: [], start: END }]
  const storages = new Map<string, number>()
  for (const [way, content] of Object.entries(streams)) {
    const [storage, name] = way.includes('/') ? (way.split('/') as [string, string]) : [null, way]
    let parent = 0
    if (storage !== null) {
      parent = storages.get(storage) ?? entries.push({ name: storage, kind: 1, content: Buffer.alloc(0), children: [], start: 0 }) - 1
      if (!storages.has(storage)) entries[0]?.children.push(parent)
      storages.set(storage, parent)
    }
    entries[parent]?.children.push(entries.push({ name, kind: 2, content, children: [], start: END }) - 1)
  }
  const table: number[] = []
  const sectors: Buffer[] = []
  const place = (content: Buffer): number => {
    const count = Math.ceil(content.length / SECTOR)
    const first = sectors.length
    for (let index = 0; index < count; index += 1) {
      const sector = Buffer.alloc(SECTOR)
      content.copy(sector, 0, index * SECTOR, (index + 1) * SECTOR)
      sectors.push(sector)
      table.push(index === count - 1 ? END : first + index + 1)
    }
    return count === 0 ? END : first
  }
  for (const entry of entries) if (entry.kind === 2) entry.start = place(entry.content)
  const directory = Buffer.alloc(Math.ceil((entries.length * 128) / SECTOR) * SECTOR)
  const next = new Map<number, number>()
  for (const { children } of entries) for (const [index, child] of children.entries()) next.set(child, children[index + 1] ?? FREE)
  for (const [index, { name, kind, content, children, start }] of entries.entries()) {
    const at = index * 128
    directory.write(name, at, 'utf16le')
    directory.writeUInt16LE(name.length * 2 + 2, at + 64)
    directory[at + 66] = kind
    directory.writeUInt32LE(FREE, at + 68)
    directory.writeUInt32LE(next.get(index) ?? FREE, at + 72)
    directory.writeUInt32LE(children[0] ?? FREE, at + 76)
    directory.writeUInt32LE(start, at + 116)
    directory.writeUInt32LE(content.length, at + 120)
  }
  const directoryAt = place(directory)
  const tableSectors = Math.ceil((table.length + 8) / (SECTOR / 4))
  const tableAt = sectors.length
  for (let index = 0; index < tableSectors; index += 1) table.push(0xfffffffd)
  while (table.length < tableSectors * (SECTOR / 4)) table.push(FREE)
  const head = Buffer.alloc(SECTOR, 0xff)
  head.fill(0, 0, 76)
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(head)
  head.writeUInt16LE(3, 26)
  head.writeUInt16LE(9, 30)
  head.writeUInt16LE(6, 32)
  head.writeUInt32LE(tableSectors, 44)
  head.writeUInt32LE(directoryAt, 48)
  head.writeUInt32LE(0, 56)
  head.writeUInt32LE(END, 60)
  head.writeUInt32LE(END, 68)
  for (let index = 0; index < tableSectors; index += 1) head.writeUInt32LE(tableAt + index, 76 + index * 4)
  const written = Buffer.alloc(tableSectors * SECTOR)
  for (const [index, sector] of table.entries()) written.writeUInt32LE(sector, index * 4)
  return Buffer.concat([head, ...sectors, written, Buffer.alloc(SECTOR)])
}
