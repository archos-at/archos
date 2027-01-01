import type { Dispatch, RefObject, SetStateAction } from 'react'
import { useEffect } from 'react'
import { flushSync } from 'react-dom'
import type { PDFDocumentProxy } from 'pdfjs-dist'

import { ringForKeys } from '@/components/ui/overlay-focus'

import { documentDataParameters, documentParameters, loadPdfjs } from '../lib/pdfjs-runtime'
import { fetchPageDocument } from '../lib/picture-page'
import { nextStageFrame, type StageFrame } from '../lib/stage-frame'
import type { PassageIndex } from '../lib/passage-highlight'
import type { PdfDocumentViewProps } from '../components/pdf-document-view-props'
import { didNotOpen, notFoundState, passwordState, type LoadState, type PassageHit } from '../components/pdf-document-view-helpers'

export interface PdfDocumentLoadArgs extends Pick<PdfDocumentViewProps, 'src' | 'picture' | 'page' | 'highlight' | 'onLoadError'> {
  password: string | null
  attempt: number
  doc: PDFDocumentProxy | null
  setDoc: Dispatch<SetStateAction<PDFDocumentProxy | null>>
  loadState: LoadState
  setLoadState: Dispatch<SetStateAction<LoadState>>
  pageIndexes: RefObject<Map<number, PassageIndex>>
  foundRef: RefObject<boolean>
  scrollRef: RefObject<HTMLDivElement | null>
  setHit: Dispatch<SetStateAction<PassageHit | null>>
  setMissed: Dispatch<SetStateAction<number[]>>
  setDefaultAspect: Dispatch<SetStateAction<number | null>>
  setFirstPageWidth: Dispatch<SetStateAction<number | null>>
  setFrame: Dispatch<SetStateAction<StageFrame>>
}

export function usePdfDocumentLoad({
  src,
  picture = false,
  page,
  highlight,
  onLoadError,
  password,
  attempt,
  doc,
  setDoc,
  loadState,
  setLoadState,
  pageIndexes,
  foundRef,
  scrollRef,
  setHit,
  setMissed,
  setDefaultAspect,
  setFirstPageWidth,
  setFrame,
}: PdfDocumentLoadArgs) {
  useEffect(() => {
    let cancelled = false
    setDoc(null)
    setLoadState('loading')
    const reading = new AbortController()
    const source = picture
      ? fetchPageDocument(src, reading.signal).then(documentDataParameters)
      : Promise.resolve(documentParameters(src))
    const task = Promise.all([loadPdfjs(), source]).then(([pdfjs, parameters]) =>
      pdfjs.getDocument(password ? { ...parameters, password } : parameters)
    )
    task
      .then((loading) => loading.promise)
      .then(async (loaded) => {
        const first = await loaded.getPage(1).then((opened) => opened.getViewport({ scale: 1 }), () => null)
        if (cancelled) return
        if (first) {
          setDefaultAspect(first.height / first.width)
          setFirstPageWidth(first.width)
        }
        setDoc(loaded)
        setLoadState('ready')
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoadState(passwordState(error) ?? notFoundState(error) ?? 'failed')
      })
    return () => {
      cancelled = true
      reading.abort()
      void task.then((loading) => loading.destroy()).catch(() => {})
    }
  }, [src, picture, password, attempt])

  useEffect(() => {
    pageIndexes.current = new Map()
  }, [doc])

  useEffect(() => {
    if (didNotOpen(loadState)) onLoadError?.()
  }, [loadState, onLoadError])

  useEffect(() => {
    foundRef.current = false
    setHit(null)
    setMissed([])
  }, [page, highlight])

  useEffect(() => {
    const node = scrollRef.current
    if (!node || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect
      // Before this frame paints, so the page re-centres and takes its new size in one step.
      if (rect?.width) flushSync(() => setFrame((before) => nextStageFrame(before, node, { width: rect.width, height: rect.height || 0 })))
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [doc])

  useEffect(() => {
    const node = scrollRef.current
    if (doc && node && document.activeElement?.contains(node)) node.focus({ preventScroll: true, ...ringForKeys() })
  }, [doc])
}
