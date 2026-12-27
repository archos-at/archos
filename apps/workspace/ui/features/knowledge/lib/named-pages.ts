import type { PDFDocumentProxy } from 'pdfjs-dist'

type Bookmarked = Pick<PDFDocumentProxy, 'numPages' | 'getOutline' | 'getDestination' | 'getPageIndex' | 'getPage'>

export interface PageSize {
  width: number
  height: number
}

export interface NamedPages {
  names: readonly string[]
  sizes: readonly PageSize[]
}

export async function readNamedPages(doc: Bookmarked): Promise<NamedPages | null> {
  if (doc.numPages < 2) return null
  const outline = await doc.getOutline()
  if (outline?.length !== doc.numPages) return null
  const placed = await Promise.all(
    outline.map(async ({ title, dest }) => {
      const target = typeof dest === 'string' ? await doc.getDestination(dest) : dest
      return { title: title.trim(), index: target ? await doc.getPageIndex(target[0]) : -1 }
    })
  )
  if (!placed.every(({ title, index }, at) => title !== '' && index === at)) return null
  const sizes = await Promise.all(
    placed.map(async (_, at) => {
      const { width, height } = (await doc.getPage(at + 1)).getViewport({ scale: 1 })
      return { width, height }
    })
  )
  return { names: placed.map(({ title }) => title), sizes }
}
