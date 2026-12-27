import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { readNamedPages, type NamedPages } from '../lib/named-pages'

export function useNamedPages(doc: PDFDocumentProxy | null): NamedPages | null {
  const [named, setNamed] = useState<NamedPages | null>(null)

  useEffect(() => {
    setNamed(null)
    if (!doc) return
    let current = true
    void readNamedPages(doc).then(
      (read) => {
        if (current) setNamed(read)
      },
      () => undefined
    )
    return () => {
      current = false
    }
  }, [doc])

  return named
}
