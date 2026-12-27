import 'server-only'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { TitleBlockBox } from '@/lib/sheets/sheet-wire'
import type { TitleBlockReading } from './sheet-revisions-wire'
import { readTitleBlock, type PageText } from './title-block-reading'

export const TITLE_BLOCK_READ_MS = 2500
const PDF_MAGIC = '%PDF-'
const NOTHING: TitleBlockReading = { code: null, issuedOn: null }

async function pageRuns(document: PDFDocumentProxy, number: number): Promise<PageText[]> {
  const page = await document.getPage(Math.min(Math.max(1, number), document.numPages))
  try {
    const viewport = page.getViewport({ scale: 1 })
    const reader = page.streamTextContent().getReader()
    const runs: PageText[] = []
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) return runs
        for (const item of value.items) {
          if (!('str' in item) || item.str.trim() === '') continue
          const [, , c, d, e, f] = item.transform.map(Number)
          const size = Math.hypot(c, d) || item.height
          const [x, y] = viewport.convertToViewportPoint(e, f)
          runs.push({
            text: item.str,
            x: x / viewport.width,
            y: (y - size) / viewport.height,
            w: item.width / viewport.width,
            h: size / viewport.height,
          })
        }
      }
    } finally {
      reader.releaseLock()
    }
  } finally {
    page.cleanup()
  }
}

/** The title block of an uploaded PDF, read from its text layer before the file lands. Nothing when it cannot be read. */
export async function readUploadedTitleBlock(
  file: Blob,
  { page = 1, box, timeoutMs = TITLE_BLOCK_READ_MS }: { page?: number; box: TitleBlockBox | null; timeoutMs?: number }
): Promise<TitleBlockReading> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    if ((await file.slice(0, PDF_MAGIC.length).text()) !== PDF_MAGIC) return NOTHING
    const bytes = new Uint8Array(await file.arrayBuffer())
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const expired = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs)
    })
    const task = pdfjs.getDocument({ data: bytes, verbosity: 0, disableFontFace: true, useSystemFonts: false, enableXfa: false })
    try {
      const runs = await Promise.race([task.promise.then((document) => pageRuns(document, page)), expired])
      return runs ? readTitleBlock(runs, box) : NOTHING
    } finally {
      void task.destroy()
    }
  } catch {
    return NOTHING
  } finally {
    clearTimeout(timer)
  }
}
