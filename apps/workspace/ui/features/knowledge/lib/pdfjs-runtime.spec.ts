/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import type { PDFPageProxy } from 'pdfjs-dist'
import { documentDataParameters, documentParameters, loadPdfjs, readPageTextItems } from './pdfjs-runtime'

type TextStream = ReturnType<PDFPageProxy['streamTextContent']>

const safariStream = (chunks: Array<{ items: unknown[]; styles?: Record<string, unknown> }>): TextStream => {
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue({ styles: {}, ...chunk, lang: null })
      controller.close()
    },
  })
  Object.defineProperty(stream, Symbol.asyncIterator, { value: undefined })
  return stream as unknown as TextStream
}

const run = (str: string) => ({
  str,
  dir: 'ltr',
  width: 40,
  height: 12,
  transform: [12, 0, 0, 12, 72, '700'],
  fontName: 'f1',
  hasEOL: false,
})

describe('readPageTextItems', () => {
  it('reads every chunk without iterating the stream', async () => {
    const page = {
      streamTextContent: () =>
        safariStream([{ items: [run('Die Sitztreppe')] }, { items: [run('im Innenhof')] }]),
    }

    await expect(async () => {
      for await (const _chunk of page.streamTextContent() as unknown as AsyncIterable<unknown>) {
        // unreachable
      }
    }).rejects.toThrow(TypeError)

    const items = await readPageTextItems(page)

    expect(items.map((item) => item.str)).toEqual(['Die Sitztreppe', 'im Innenhof'])
    expect(items[0]?.transform).toEqual([12, 0, 0, 12, 72, 700])
  })

  it("carries each run's font family, which the passage highlight measures in", async () => {
    const page = {
      streamTextContent: () => safariStream([{ items: [run('Treppenhaus')], styles: { f1: { fontFamily: 'sans-serif', ascent: 0.9, descent: -0.2, vertical: false } } }]),
    }

    const items = await readPageTextItems(page)

    expect(items[0]?.fontFamily).toBe('sans-serif')
  })

  it('drops marked-content entries, which carry structure and no text', async () => {
    const page = {
      streamTextContent: () =>
        safariStream([{ items: [{ type: 'beginMarkedContent', id: 'mc0' }, run('Absatz')] }]),
    }

    const items = await readPageTextItems(page)

    expect(items.map((item) => item.str)).toEqual(['Absatz'])
  })
})

describe('the parameters a document opens with', () => {
  it('point pdf.js at the wasm decoders, without which a JBIG2, CCITT fax or JPEG 2000 scan opens without its image', () => {
    expect(documentParameters('/api/documents/d/file').wasmUrl).toMatch(/\/pdfjs\/wasm\/$/)
    expect(documentDataParameters(new Uint8Array()).wasmUrl).toMatch(/\/pdfjs\/wasm\/$/)
  })

  it('keep the fetches on the page, so the wasm URL does not also switch on colour management', () => {
    expect(documentParameters('/api/documents/d/file').useWorkerFetch).toBe(false)
    expect(documentDataParameters(new Uint8Array()).useWorkerFetch).toBe(false)
  })
})

const ONE_PAGE_PDF = new TextEncoder().encode(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 100]>>endobj
trailer<</Root 1 0 R>>
%%EOF`)

const openOnePage = async () => {
  const pdfjs = await loadPdfjs()
  pdfjs.GlobalWorkerOptions.workerSrc = import.meta.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
  const task = pdfjs.getDocument({ data: ONE_PAGE_PDF.slice() })
  return { task, doc: await task.promise }
}

const settledWithin = async (promise: Promise<unknown>, ms: number): Promise<boolean> => {
  let settled = false
  void promise.then(
    () => (settled = true),
    () => (settled = true),
  )
  await new Promise((resolve) => setTimeout(resolve, ms))
  return settled
}

describe('a document loadPdfjs opens', () => {
  it('reads pages while it is open', async () => {
    const { task, doc } = await openOnePage()

    const page = await doc.getPage(1)

    expect(page.view).toEqual([0, 0, 200, 100])
    await task.destroy()
  })

  it('does nothing when asked for a page after it was destroyed, where pdf.js itself throws', async () => {
    const { task, doc } = await openOnePage()
    await task.destroy()

    let call: Promise<unknown> | undefined
    expect(() => {
      call = doc.getPage(1)
    }).not.toThrow()

    expect(call && (await settledWithin(call, 50))).toBe(false)
    expect(doc.cachedPageNumber({ num: 3, gen: 0 })).toBeNull()
    expect(doc.numPages).toBe(1)
  })
})
