import type * as PdfjsModule from 'pdfjs-dist'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import type { RawTextItem } from './pdf-text-chunks'

export type Pdfjs = typeof PdfjsModule

const ASSET_BASE = '/pdfjs/'

const SYNCHRONOUS_METHODS: ReadonlySet<PropertyKey> = new Set(['cachedPageNumber'])

const inertOnceDestroyed = (doc: PDFDocumentProxy): PDFDocumentProxy =>
  new Proxy(doc, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target)
      if (typeof value !== 'function') return value
      return (...args: unknown[]): unknown =>
        target.loadingTask.destroyed && !SYNCHRONOUS_METHODS.has(property)
          ? new Promise<never>(() => {})
          : Reflect.apply(value, target, args)
    },
  })

const openingInertOnceDestroyed = (task: PDFDocumentLoadingTask): PDFDocumentLoadingTask => {
  const opened = task.promise.then(inertOnceDestroyed)
  opened.catch(() => {})
  return Object.defineProperty(task, 'promise', { value: opened })
}

let runtime: Promise<Pdfjs> | null = null

export const loadPdfjs = (): Promise<Pdfjs> => {
  // oxlint-disable-next-line grid/no-restricted-browser-syntax -- the one place the browser loads pdf.js
  runtime ??= import('pdfjs-dist/legacy/build/pdf.mjs')
    .then((pdfjs: Pdfjs): Pdfjs => {
      pdfjs.GlobalWorkerOptions.workerSrc = `${ASSET_BASE}pdf.worker.min.mjs`
      return { ...pdfjs, getDocument: (source) => openingInertOnceDestroyed(pdfjs.getDocument(source)) }
    })
    .catch((error: unknown) => {
      runtime = null
      throw error
    })
  return runtime
}

const ASSETS = {
  cMapUrl: `${ASSET_BASE}cmaps/`,
  cMapPacked: true,
  standardFontDataUrl: `${ASSET_BASE}standard_fonts/`,
  wasmUrl: `${ASSET_BASE}wasm/`,
  useWorkerFetch: false,
}

export const documentParameters = (url: string) => ({ url, ...ASSETS })

export const documentDataParameters = (data: Uint8Array) => ({ data, ...ASSETS })

export interface TextLayerHandle {
  destroy: () => void
}

export const renderTextLayer = async (
  page: PDFPageProxy,
  container: HTMLElement,
): Promise<TextLayerHandle> => {
  const pdfjs = await loadPdfjs()
  const layer = new pdfjs.TextLayer({
    textContentSource: page.streamTextContent(),
    container,
    viewport: page.getViewport({ scale: 1 }),
  })
  void layer.render().catch(() => {})
  return {
    destroy: () => {
      layer.cancel()
      container.replaceChildren()
    },
  }
}

export const readPageTextItems = async (
  page: Pick<PDFPageProxy, 'streamTextContent'>,
): Promise<RawTextItem[]> => {
  const reader = page.streamTextContent().getReader()
  const items: RawTextItem[] = []
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return items
      for (const item of value.items) {
        if (!('str' in item)) continue
        const fontFamily = value.styles[item.fontName]?.fontFamily
        items.push({
          str: item.str,
          width: item.width,
          height: item.height,
          transform: item.transform.map(Number),
          ...(fontFamily ? { fontFamily } : {}),
        })
      }
    }
  } finally {
    reader.releaseLock()
  }
}
