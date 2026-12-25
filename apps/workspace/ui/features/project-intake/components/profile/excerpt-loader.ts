import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist'
import { resolveDocumentsByName } from '@/features/documents/lib/documents-by-name'
import { resolveDocumentsById } from '@/features/documents/documents-by-id'
import { documentNameMatchKey } from '@/lib/documents/name-match'
import { isUuidString } from '@/lib/ids'
import { maxCanvasPixels, rasterFor } from '@/features/knowledge/lib/pdf-raster'
import { pageTextChunks } from '@/features/knowledge/lib/pdf-text-chunks'
import { locatePassage, passageBounds } from '@/features/knowledge/lib/passage-highlight'
import { documentParameters, loadPdfjs, readPageTextItems } from '@/features/knowledge/lib/pdfjs-runtime'
import { documentFileUrl } from '@/lib/documents/urls'
import type { ProfileEvidence } from '@/lib/project-intake/types'
import { excerptOf, type Excerpt } from './excerpt-geometry'

export type DocumentEvidence = Extract<ProfileEvidence, { kind: 'document' }> & { documentId?: string | null }

export function hasExcerpt(evidence: ProfileEvidence): evidence is DocumentEvidence & { page: number } {
  return evidence.kind === 'document' && evidence.page !== null && /\.pdf$/i.test(evidence.fileName.trim())
}

const KEEP_DOCUMENTS = 4
const opened = new Map<string, { task: PDFDocumentLoadingTask; promise: Promise<PDFDocumentProxy> }>()

async function openDocument(documentId: string): Promise<PDFDocumentProxy> {
  const kept = opened.get(documentId)
  if (kept) {
    opened.delete(documentId)
    opened.set(documentId, kept)
    return kept.promise
  }
  const pdfjs = await loadPdfjs()
  const task = pdfjs.getDocument(documentParameters(documentFileUrl(documentId)))
  const entry = { task, promise: task.promise }
  opened.set(documentId, entry)
  entry.promise.catch(() => opened.delete(documentId))
  for (const [id, old] of opened) {
    if (opened.size <= KEEP_DOCUMENTS) break
    opened.delete(id)
    void old.task.destroy()
  }
  return entry.promise
}

export function resetExcerptDocuments(): void {
  for (const { task } of opened.values()) void task.destroy()
  opened.clear()
}

async function documentIdOf(projectId: string | null, evidence: DocumentEvidence): Promise<string | null> {
  if (isUuidString(evidence.documentId)) {
    return (await resolveDocumentsById(projectId, [evidence.documentId])).get(evidence.documentId)?.project?.id ?? null
  }
  const named = (await resolveDocumentsByName(projectId, [evidence.fileName])).get(documentNameMatchKey(evidence.fileName))
  const pdfs = named?.project.filter((candidate) => !candidate.contentType || candidate.contentType === 'application/pdf') ?? []
  return pdfs.length === 1 ? pdfs[0].id : null
}

export interface DrawnExcerpt {
  mark: Excerpt['mark']
  crop: Excerpt['crop']
}

export async function drawExcerpt(options: {
  projectId: string | null
  evidence: DocumentEvidence & { page: number }
  canvas: HTMLCanvasElement
  cssWidth: number
  signal: AbortSignal
}): Promise<DrawnExcerpt | null> {
  const { evidence, canvas, cssWidth, signal } = options
  try {
    const documentId = await documentIdOf(options.projectId, evidence)
    if (!documentId || signal.aborted) return null
    const doc = await openDocument(documentId)
    if (signal.aborted || evidence.page > doc.numPages) return null
    const page = await doc.getPage(evidence.page)
    const base = page.getViewport({ scale: 1 })
    const chunks = pageTextChunks(await readPageTextItems(page), base.transform)
    const match = locatePassage(chunks, evidence.quote)
    const { crop, mark } = excerptOf(base, match ? passageBounds(match.rects) : null)
    if (signal.aborted) return null

    const scale = cssWidth / crop.width
    const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches === true
    const raster = rasterFor({
      width: cssWidth,
      height: crop.height * scale,
      dpr: typeof window === 'undefined' ? 1 : window.devicePixelRatio,
      maxPixels: maxCanvasPixels(coarse),
    })
    const pixels = scale * raster.ratio
    const viewport = page.getViewport({ scale: pixels, offsetX: -crop.x * pixels, offsetY: -crop.y * pixels })
    canvas.width = raster.width
    canvas.height = raster.height
    const task = page.render({ canvas, viewport })
    signal.addEventListener('abort', () => task.cancel(), { once: true })
    await task.promise
    return signal.aborted ? null : { crop, mark }
  } catch {
    return null
  }
}
