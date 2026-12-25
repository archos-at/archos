import 'server-only'
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { readFont } from '@/shared/document-design/compiler/font.mjs'
import { emptyReading, namedPageSize, roundTo, say, type Reading } from './reading'

const PAGES_READ = 4
const READ_MS = 8000
const MM_PER_POINT = 25.4 / 72
const TITLE_OVER_BODY = 1.4
const CHROMA = 0.25

type Matrix = [number, number, number, number, number, number]
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

interface GraphicsState {
  readonly ctm: Matrix
  readonly fill: string
  readonly font: { readonly face: string | null; readonly size: number }
}
const INITIAL: GraphicsState = { ctm: IDENTITY, fill: '#000000', font: { face: null, size: 0 } }

const multiply = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[1] * n[2],
  m[0] * n[1] + m[1] * n[3],
  m[2] * n[0] + m[3] * n[2],
  m[2] * n[1] + m[3] * n[3],
  m[4] * n[0] + m[5] * n[2] + n[4],
  m[4] * n[1] + m[5] * n[3] + n[5],
]

interface PdfFace {
  readonly family: string
  readonly embedded: boolean
  readonly subset: boolean
}

/** Glyphs set per colour, size and face over the pages read, and the largest text. */
interface Tally {
  readonly colors: Map<string, number>
  readonly sizes: Map<number, number>
  readonly faces: Map<string, number>
  readonly known: Map<string, PdfFace>
  largest: { size: number; face: string | null } | null
}

const add = <K>(map: Map<K, number>, key: K, count: number) => map.set(key, (map.get(key) ?? 0) + count)
const most = <K>(map: Map<K, number>): K | null => [...map].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null

function chroma(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
  return Math.max(r, g, b) - Math.min(r, g, b)
}

function hexOf(args: unknown[]): string | null {
  const [first] = args
  if (typeof first === 'string' && /^#[0-9a-f]{6}$/i.test(first)) return first.toLowerCase()
  if (args.length >= 3 && args.every((value) => typeof value === 'number')) {
    return `#${(args as number[]).slice(0, 3).map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`
  }
  return null
}

/** `ABCDEF+CorporateSans-Bold`: the face's family from its own name table where embedded, else its PostScript name. */
function faceOf(font: { name?: string; data?: Uint8Array; missingFile?: boolean } | undefined): PdfFace | null {
  const name = font?.name ?? ''
  if (!name) return null
  const subset = /^[A-Z]{6}\+/.test(name)
  const facts = font?.data ? (readFont(font.data) as { family?: string } | null) : null
  const fromName = name.replace(/^[A-Z]{6}\+/, '').split(/[-,]/)[0].replace(/([a-z])([A-Z])/g, '$1 $2').trim()
  const family = facts?.family ?? fromName
  return family ? { family, embedded: Boolean(font?.data) && !font?.missingFile, subset } : null
}

const glyphsIn = (glyphs: unknown): number =>
  Array.isArray(glyphs) ? glyphs.filter((glyph) => typeof glyph === 'object' && glyph !== null && String((glyph as { unicode?: string }).unicode ?? '').trim()).length : 0

async function tallyPage(page: PDFPageProxy, ops: Record<string, number>, tally: Tally): Promise<void> {
  const list = await page.getOperatorList()
  let state = INITIAL
  const saved: GraphicsState[] = []
  let textMatrix: Matrix = IDENTITY
  const transform = (matrix: ArrayLike<number>) => {
    state = { ...state, ctm: multiply(Array.from(matrix).slice(0, 6) as Matrix, state.ctm) }
  }
  list.fnArray.forEach((fn, index) => {
    const args = (list.argsArray[index] ?? []) as unknown[]
    if (fn === ops.save) saved.push(state)
    else if (fn === ops.paintFormXObjectBegin) {
      saved.push(state)
      if (args[0]) transform(args[0] as ArrayLike<number>)
    } else if (fn === ops.restore || fn === ops.paintFormXObjectEnd) state = saved.pop() ?? INITIAL
    else if (fn === ops.transform) transform(args as number[])
    else if (fn === ops.beginText) textMatrix = IDENTITY
    else if (fn === ops.setTextMatrix) textMatrix = Array.from((Array.isArray(args[0]) || ArrayBuffer.isView(args[0]) ? args[0] : args) as ArrayLike<number>).slice(0, 6) as Matrix
    else if (fn === ops.setFillRGBColor) state = { ...state, fill: hexOf(args) ?? state.fill }
    else if (fn === ops.setFont) {
      const loaded = page.commonObjs.has(String(args[0])) ? (page.commonObjs.get(String(args[0])) as Parameters<typeof faceOf>[0]) : undefined
      const face = faceOf(loaded)
      if (face && !tally.known.has(face.family)) tally.known.set(face.family, face)
      state = { ...state, font: { face: face?.family ?? null, size: Number(args[1]) || 0 } }
    } else if (fn === ops.showText) {
      const count = glyphsIn(args[0])
      if (count === 0) return
      const { fill, font } = state
      const m = multiply(textMatrix, state.ctm)
      const size = roundTo(Math.abs(font.size) * Math.hypot(m[2], m[3]), 0.5)
      if (size <= 0) return
      add(tally.colors, fill, count)
      add(tally.sizes, size, count)
      if (font.face) add(tally.faces, font.face, count)
      if (!tally.largest || size > tally.largest.size) tally.largest = { size, face: font.face }
    }
  })
  page.cleanup()
}

function pageSize(reading: Reading, page: PDFPageProxy): void {
  const [x0, y0, x1, y1] = page.view
  const named = namedPageSize(Math.abs(x1 - x0) * MM_PER_POINT, Math.abs(y1 - y0) * MM_PER_POINT)
  if (named) say(reading, 'page.size', named, 'page 1 › MediaBox')
}

function conclude(reading: Reading, tally: Tally): void {
  const text = most(tally.colors)
  if (text) say(reading, 'color.text', text, 'the colour most text is set in')
  const accent = most(new Map([...tally.colors].filter(([color]) => color !== text && chroma(color) >= CHROMA)))
  if (accent) say(reading, 'color.accent', accent, 'the colour most coloured text is set in')
  const body = most(tally.sizes)
  if (body) say(reading, 'type.print.body.size', body, 'the size most text is set in')
  if (body && tally.largest && tally.largest.size >= body * TITLE_OVER_BODY) {
    say(reading, 'type.print.title.size', tally.largest.size, 'the largest text')
  }
  const bodyFace = most(tally.faces)
  const headingFace = tally.largest?.face ?? null
  for (const [slot, family, what] of [['body', bodyFace, 'the face most text is set in'], ['heading', headingFace, 'the face of the largest text']] as const) {
    if (!family) continue
    const face = tally.known.get(family)
    const how = face?.embedded ? (face.subset ? 'embedded as a subset' : 'embedded') : 'named, not embedded'
    reading.faces.push({ slot, family, source: `${reading.file} › ${what} (${how})` })
  }
  for (const face of tally.known.values()) {
    if (face.embedded) {
      reading.notes.push(
        `${reading.file} embeds "${face.family}"${face.subset ? ' as a subset' : ''}; a face inside a PDF is rewritten for display, so ask the office for its font files.`,
      )
    }
  }
}

async function readDocument(reading: Reading, document: PDFDocumentProxy): Promise<void> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const ops = pdfjs.OPS as unknown as Record<string, number>
  const tally: Tally = { colors: new Map(), sizes: new Map(), faces: new Map(), known: new Map(), largest: null }
  for (let number = 1; number <= Math.min(document.numPages, PAGES_READ); number += 1) {
    const page = await document.getPage(number)
    if (number === 1) pageSize(reading, page)
    await tallyPage(page, ops, tally)
  }
  conclude(reading, tally)
}

/** Reads the fonts a PDF sets its text in, the colours it fills text with, its sizes and its page, over its first pages. */
export async function readPdfFile(file: string, bytes: Uint8Array): Promise<Reading> {
  const reading = emptyReading(file, 'pdf')
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, disableFontFace: true, fontExtraProperties: true, useSystemFonts: false, enableXfa: false })
  let timer: ReturnType<typeof setTimeout> | undefined
  const expired = new Promise<'expired'>((resolve) => {
    timer = setTimeout(() => resolve('expired'), READ_MS)
  })
  try {
    const outcome = await Promise.race([task.promise.then((document) => readDocument(reading, document)), expired])
    if (outcome === 'expired') reading.notes.push(`${file} took too long to read, so nothing is taken from it.`)
  } catch {
    reading.notes.push(`${file} is not a PDF the import can open.`)
  } finally {
    clearTimeout(timer)
    void task.destroy()
  }
  return reading
}
