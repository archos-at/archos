import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { readPageNames } from '../lib/page-names'

export function usePageNames(doc: PDFDocumentProxy | null): readonly string[] | null {
  const [names, setNames] = useState<readonly string[] | null>(null)

  useEffect(() => {
    setNames(null)
    if (!doc) return
    let current = true
    void readPageNames(doc).then(
      (read) => {
        if (current) setNames(read)
      },
      () => undefined
    )
    return () => {
      current = false
    }
  }, [doc])

  return names
}
