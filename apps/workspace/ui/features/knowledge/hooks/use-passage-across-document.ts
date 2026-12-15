import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'

import { canvasMeasure } from '../lib/canvas-measure'
import { findPassagePage, passageScanOrder } from '../lib/passage-across-document'
import { pageTextChunks } from '../lib/pdf-text-chunks'
import { readPageTextItems } from '../lib/pdfjs-runtime'

export interface PassageAcrossDocument {
  located: number | null
  exhausted: boolean
}

const IDLE: PassageAcrossDocument = { located: null, exhausted: false }

export function usePassageAcrossDocument({
  doc,
  page,
  highlight,
  nearSearched,
}: {
  doc: PDFDocumentProxy | null
  page: number | null | undefined
  highlight: string | null | undefined
  nearSearched: readonly number[] | null
}): PassageAcrossDocument {
  const [result, setResult] = useState<{ doc: PDFDocumentProxy; key: string; value: PassageAcrossDocument } | null>(null)
  const passage = highlight?.trim() ? highlight : null
  const key = doc && passage ? `${page ?? ''}\u0000${passage}` : null
  const wanted = Boolean(key) && (!page || nearSearched !== null)

  useEffect(() => {
    if (!doc || !passage || !key || !wanted) return
    let cancelled = false
    const order = passageScanOrder(page, doc.numPages, nearSearched ?? [])
    const readChunks = async (number: number) => {
      const pdfPage = await doc.getPage(number)
      return pageTextChunks(await readPageTextItems(pdfPage), pdfPage.getViewport({ scale: 1 }).transform)
    }
    void findPassagePage(order, readChunks, passage, () => cancelled, canvasMeasure()).then((located) => {
      if (!cancelled) setResult({ doc, key, value: { located, exhausted: located === null } })
    })
    return () => {
      cancelled = true
    }
  }, [doc, key, wanted])

  return result && result.doc === doc && result.key === key ? result.value : IDLE
}
