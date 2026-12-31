import { stat } from 'node:fs/promises'
import { type Identity, openProven } from '../folders/anchored.ts'
import { decodeText, Locked, type Pages, type Source, sourceOf, Unreadable, whole } from './binary.ts'
import { CompoundFile, isCompoundFile } from './compound-file.ts'
import { readExcel } from './excel.ts'
import { readMail, readOutlook } from './mail.ts'
import { readOldExcel } from './old-excel.ts'
import { readOldSlides } from './old-slides.ts'
import { readOldWord } from './old-word.ts'
import { readOpenDocument } from './open-document.ts'
import { packPages } from './packed.ts'
import { readPdf } from './pdf.ts'
import { isRtf, readRtf } from './rtf.ts'
import { readSlides } from './slides.ts'
import type { ReadText, TextState } from './store.ts'
import { readWeb } from './web.ts'
import { cleanPage, foldPage } from './wording.ts'
import { readWord } from './word.ts'
import { Archive } from './zip.ts'

export type ExtractorName = 'pdf' | 'office' | 'plain' | 'web' | 'mail'

const MOST_CHARACTERS = 20_000_000
const MOST_PLAIN_BYTES = 40 * 1024 * 1024
/** How long a document may take before what is read so far has to do. */
export const PATIENCE_MS = 60_000
/** The file is held or closed only for now, or only for this program. */
const TRY_AGAIN_MS = 60 * 60 * 1000
const CHANGED_MS = 60_000
const PASSING = new Set(['EACCES', 'EPERM', 'EBUSY', 'EAGAIN', 'EMFILE', 'ENFILE', 'EIO', 'ETIMEDOUT', 'ENOENT', 'ESTALE', 'EHOSTDOWN', 'ENOTCONN', 'UNKNOWN'])

async function readPlain(source: Source): Promise<Pages> {
  const bytes = await source.read(0, MOST_PLAIN_BYTES)
  if (source.size <= MOST_PLAIN_BYTES) return [decodeText(bytes)]
  return [decodeText(bytes.subarray(0, bytes.lastIndexOf(10) + 1)), null]
}

/** By what the file is, not by what it is called: many a `.doc` is RTF and many an `.xls` a web page. */
async function readOffice(source: Source): Promise<Pages> {
  const head = await source.read(0, 8)
  if (head.subarray(0, 2).toString('latin1') === 'PK') {
    const archive = await Archive.open(source)
    if (archive.has('content.xml')) return readOpenDocument(archive)
    const names = archive.names()
    if (names.some((name) => name.startsWith('xl/'))) return readExcel(archive)
    if (names.some((name) => name.startsWith('ppt/'))) return readSlides(archive)
    if (names.some((name) => name.startsWith('word/')) || archive.has('[Content_Types].xml')) return readWord(archive)
    throw new Unreadable('an archive of another kind')
  }
  const bytes = await whole(source)
  if (isRtf(bytes)) return readRtf(bytes)
  if (!isCompoundFile(head)) {
    const text = decodeText(bytes)
    if (/<(?:html|table|body)\b/i.test(text.slice(0, 4000))) return readWeb(text)
    if (text.slice(0, 4000).includes('\0')) throw new Unreadable('of no known kind')
    return [text]
  }
  const file = new CompoundFile(bytes)
  const names = new Set(file.names())
  if (names.has('EncryptedPackage')) throw new Locked()
  if (names.has('WordDocument')) return readOldWord(file)
  if (names.has('Workbook') || names.has('Book')) return readOldExcel(file)
  if (names.has('PowerPoint Document')) return readOldSlides(file)
  if (names.has('__properties_version1.0')) return readOutlook(file)
  throw new Unreadable('of no known kind')
}

const readers: Record<ExtractorName, (source: Source, enough: (text: string) => boolean) => Promise<Pages>> = {
  pdf: readPdf,
  office: readOffice,
  plain: readPlain,
  web: async (source) => readWeb(decodeText(await whole(source))),
  mail: async (source) => readMail(await whole(source)),
}

const without = (state: TextState, pages = 0, againAt: number | null = null): ReadText => ({ state, pages, gaps: [], againAt, original: null, key: null })

export function describe(found: Pages): ReadText {
  const gaps: number[] = []
  let left = MOST_CHARACTERS
  const pages = found.map((page, index) => {
    const text = page === null ? '' : cleanPage(page.length > left ? page.slice(0, left) : page)
    if (page === null || page.length > left) gaps.push(index + 1)
    left = Math.max(0, left - text.length)
    return text
  })
  if (pages.every((page) => page === '')) return without(gaps.length > 0 ? 'no_text' : 'empty', pages.length)
  return { state: 'text', pages: pages.length, gaps, againAt: null, original: packPages(pages), key: packPages(pages.map((page) => foldPage(page).key)) }
}

export interface Extraction {
  real: string
  identity: Identity
  kind: ExtractorName
}

const isThere = (real: string): Promise<boolean> => stat(real).then(() => true, () => false)

/** Null when the file cannot even be seen any more: its disk or its share is away, which says nothing about the file. */
export async function extract({ real, identity, kind }: Extraction): Promise<ReadText | null> {
  const until = Date.now() + PATIENCE_MS
  let characters = 0
  const enough = (text: string): boolean => {
    characters += text.length
    return characters > MOST_CHARACTERS || Date.now() > until
  }
  try {
    const handle = await openProven(real, identity)
    try {
      if (identity.size === 0) return without('empty')
      const text = describe(await readers[kind](sourceOf(handle, identity.size), enough))
      const { size, mtimeMs } = await handle.stat()
      return size === identity.size && mtimeMs === identity.mtimeMs ? text : without('unreadable', 0, Date.now() + CHANGED_MS)
    } finally {
      await handle.close()
    }
  } catch (error) {
    if (error instanceof Locked) return without('locked')
    if (!(await isThere(real))) return null
    const { code } = error as NodeJS.ErrnoException
    if (code === 'ECHANGED') return without('unreadable', 0, Date.now() + CHANGED_MS)
    return without('unreadable', 0, code !== undefined && PASSING.has(code) ? Date.now() + TRY_AGAIN_MS : null)
  }
}
