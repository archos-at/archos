import type { PDFDocumentProxy } from 'pdfjs-dist'

type NamedPages = Pick<PDFDocumentProxy, 'numPages' | 'getOutline' | 'getDestination' | 'getPageIndex'>

export async function readPageNames(doc: NamedPages): Promise<readonly string[] | null> {
  if (doc.numPages < 2) return null
  const outline = await doc.getOutline()
  if (outline?.length !== doc.numPages) return null
  const placed = await Promise.all(
    outline.map(async ({ title, dest }) => {
      const target = typeof dest === 'string' ? await doc.getDestination(dest) : dest
      return { title: title.trim(), index: target ? await doc.getPageIndex(target[0]) : -1 }
    })
  )
  return placed.every(({ title, index }, at) => title !== '' && index === at) ? placed.map(({ title }) => title) : null
}
