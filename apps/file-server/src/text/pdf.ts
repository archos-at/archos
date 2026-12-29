import { getResolvedPDFJS } from 'unpdf'
import { Locked, type Pages, type Source, Unreadable } from './binary.ts'

type PdfJs = Awaited<ReturnType<typeof getResolvedPDFJS>>
type Document = Awaited<ReturnType<PdfJs['getDocument']>['promise']>
type Page = Awaited<ReturnType<Document['getPage']>>

const PIECE_BYTES = 256 * 1024
/** A page heavier than this shows something, without looking what. */
const SURELY_DRAWN_BYTES = 60_000
const LOOK_MS = 5_000

async function openPdf(source: Source): Promise<{ pdf: Document; close: () => Promise<void> }> {
  const pdfjs = await getResolvedPDFJS()
  const reads = new pdfjs.PDFDataRangeTransport(source.size, new Uint8Array(0))
  let broken: (error: unknown) => void = () => {}
  const failure = new Promise<never>((_, reject) => {
    broken = reject
  })
  failure.catch(() => {})
  reads.requestDataRange = (begin: number, end: number) => {
    source.read(begin, end - begin).then((piece) => reads.onDataRange(begin, new Uint8Array(piece)), broken)
  }
  const task = pdfjs.getDocument({
    range: reads,
    rangeChunkSize: PIECE_BYTES,
    disableAutoFetch: true,
    disableStream: true,
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: pdfjs.VerbosityLevel.ERRORS,
  } as Parameters<PdfJs['getDocument']>[0])
  try {
    return { pdf: await Promise.race([task.promise, failure]), close: () => task.destroy() }
  } catch (error) {
    await task.destroy().catch(() => {})
    if ((error as Error).name === 'PasswordException') throw new Locked()
    throw new Unreadable((error as Error).message)
  }
}

async function textOf(page: Page): Promise<string> {
  const { items } = await page.getTextContent()
  let text = ''
  for (const item of items) if ('str' in item) text += item.hasEOL ? `${item.str}\n` : item.str
  return text
}

/** Whether something is painted on a page without text: a scan, or a plan whose letters are lines. */
async function showsSomething(page: Page): Promise<boolean> {
  const { OPS } = await getResolvedPDFJS()
  const painting = new Set(Object.entries(OPS).filter(([name]) => /^(?:paint|stroke|fill|eoFill|shading|constructPath|rawFill|closeStroke|closeFill)/i.test(name) && name !== 'fillStroke').map(([, code]) => code))
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<true>((resolve) => {
    timer = setTimeout(resolve, LOOK_MS, true)
  })
  try {
    return await Promise.race([late, page.getOperatorList().then(({ fnArray }) => fnArray.some((code) => painting.has(code)))])
  } catch {
    return true
  } finally {
    clearTimeout(timer)
  }
}

/** Page by page, until `enough` says that time or room is up: what was read so far counts. */
export async function readPdf(source: Source, enough: (text: string) => boolean): Promise<Pages> {
  const { pdf, close } = await openPdf(source)
  try {
    const pages: Pages = []
    const drawn = source.size / pdf.numPages > SURELY_DRAWN_BYTES
    let stopped = false
    for (let number = 1; number <= pdf.numPages; number += 1) {
      if (stopped) {
        pages.push(null)
        continue
      }
      try {
        const page = await pdf.getPage(number)
        const text = await textOf(page)
        pages.push(text.trim() !== '' ? text : drawn || (await showsSomething(page)) ? null : '')
        page.cleanup()
        stopped = enough(text)
      } catch {
        pages.push(null)
      }
    }
    return pages
  } finally {
    await close().catch(() => {})
  }
}
