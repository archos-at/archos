import { readFont } from '@/shared/document-design/compiler/font.mjs'
import { PAGE_SIZES } from '@/shared/document-design/compiler/slots.mjs'

/** A value one of the office's files states, and where: `Briefpapier.docx › word/theme/theme1.xml › accent1`. */
export interface Said<T> {
  readonly value: T
  readonly source: string
}

export type FaceSlot = 'heading' | 'body'

export interface NamedFace {
  readonly slot: FaceSlot
  readonly family: string
  readonly source: string
}

export type Embedding = 'installable' | 'editable' | 'print-and-preview' | 'restricted'

export type FoundKind = 'font' | 'template' | 'logo'

/** A file found in the material: `path` is where design-system-change `act: file-put` takes it, null where no slot takes it. */
export interface FoundFile {
  readonly kind: FoundKind
  readonly path: string | null
  readonly source: string
  readonly mediaType: string
  readonly bytes: Uint8Array
  readonly slot?: string
  readonly family?: string
  readonly weight?: number
  readonly italic?: boolean
  readonly embedding?: Embedding
  readonly subset?: boolean
  readonly documentId?: string
}

export interface Reading {
  readonly file: string
  readonly kind: 'office' | 'pdf'
  readonly slots: Map<string, Said<unknown>>
  readonly faces: NamedFace[]
  readonly files: FoundFile[]
  readonly notes: string[]
}

export function emptyReading(file: string, kind: Reading['kind']): Reading {
  return { file, kind, slots: new Map(), faces: [], files: [], notes: [] }
}

export function say(reading: Reading, slot: string, value: unknown, where: string): void {
  if (!reading.slots.has(slot)) reading.slots.set(slot, { value, source: `${reading.file} › ${where}` })
}

const OS2_FS_TYPE = 8

function tableOffset(bytes: Uint8Array, tag: string): number | null {
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let i = 0; i < data.getUint16(4); i += 1) {
    const at = 12 + i * 16
    if (String.fromCharCode(...bytes.subarray(at, at + 4)) === tag) return data.getUint32(at + 8)
  }
  return null
}

/** OS/2 `fsType`: what the face's maker allows a document to embed. The licence still decides. */
export function embeddingOf(bytes: Uint8Array): Embedding | null {
  try {
    const os2 = tableOffset(bytes, 'OS/2')
    if (os2 === null) return null
    const fsType = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint16(os2 + OS2_FS_TYPE)
    if (fsType & 0x0008) return 'editable'
    if (fsType & 0x0004) return 'print-and-preview'
    if (fsType & 0x0002) return 'restricted'
    return 'installable'
  } catch {
    return null
  }
}

const OPEN_TYPE = 0x4f54544f

export function fontFile(bytes: Uint8Array, source: string, extra: Partial<FoundFile> = {}): FoundFile | null {
  const facts = readFont(bytes) as { family?: string; weight: number; italic: boolean } | null
  if (!facts?.family) return null
  const openType = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0) === OPEN_TYPE
  const stem = facts.family.replace(/[^A-Za-z0-9]+/g, '') || 'Face'
  return {
    kind: 'font',
    path: `fonts/${stem}-${facts.weight}${facts.italic ? 'italic' : ''}.${openType ? 'otf' : 'ttf'}`,
    source,
    mediaType: openType ? 'font/otf' : 'font/ttf',
    bytes,
    family: facts.family,
    weight: facts.weight,
    italic: facts.italic,
    embedding: embeddingOf(bytes) ?? undefined,
    ...extra,
  }
}

export const roundTo = (value: number, step: number): number => Number((Math.round(value / step) * step).toFixed(4))

const PAGE_TOLERANCE_MM = 3

export function namedPageSize(widthMm: number, heightMm: number): string | null {
  const sides = [widthMm, heightMm].sort((a, b) => a - b)
  const named = Object.entries(PAGE_SIZES as Record<string, number[]>).find(([, mm]) =>
    mm.every((side, index) => Math.abs(side - sides[index]) <= PAGE_TOLERANCE_MM),
  )
  return named?.[0] ?? null
}
