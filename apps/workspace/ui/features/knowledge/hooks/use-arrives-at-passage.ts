import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'

/** When a passage takes longer to find than this, the document is shown without it. */
const LONGEST_WAIT_MS = 1200

/** Whether an opened document may be seen: one opened at a passage stands there already when it appears, instead of travelling to it. */
export function useArrivesAtPassage(doc: PDFDocumentProxy | null, { seeksPassage, isFound }: { seeksPassage: boolean; isFound: boolean }): boolean {
  const [shown, setShown] = useState<PDFDocumentProxy | null>(null)
  const waits = seeksPassage && (doc === null || shown !== doc)
  useEffect(() => {
    if (!doc || shown === doc) return
    if (!waits) return setShown(doc)
    if (!isFound) {
      const timer = window.setTimeout(() => setShown(doc), LONGEST_WAIT_MS)
      return () => window.clearTimeout(timer)
    }
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setShown(doc))
    })
    return () => cancelAnimationFrame(frame)
  }, [doc, shown, waits, isFound])
  return !waits
}
