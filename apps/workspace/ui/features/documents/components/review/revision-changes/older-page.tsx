'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { alignedTransform } from '../../revision-compare/compare-stage'
import { openPageSource } from '../../revision-compare/lib/page-source'
import { PageCanvas } from '../../revision-compare/page-canvas'
import { NotComparableError, type CompareAlignment, type CompareFile, type PageSource } from '../../revision-compare/types'
import { usePageSize, usePageSource } from '../../revision-compare/use-page-sources'

const NONE: CompareFile = { id: '', filename: '' }
const refuse = (): Promise<PageSource> => Promise.reject(new NotComparableError())

/** The revision before, opened as soon as the two are aligned, so that holding B shows it at once. */
export function useOlderSheet(file: CompareFile | null): PageSource | null {
  const state = usePageSource(file ?? NONE, file ? openPageSource : refuse)
  return state.status === 'ready' ? state.source : null
}

/** One page of the revision before, laid on the page it was compared with: under the pins, at the zoom and scroll the sheet has (v15). */
export function OlderPage({
  source,
  page,
  number,
  matrix,
}: {
  source: PageSource
  page: number
  number: number
  matrix: CompareAlignment | null
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const hostRef = useRef<HTMLDivElement | null>(null)
  const [box, setBox] = useState({ width: 0, height: 0 })
  const size = usePageSize(source, page)
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const measure = () => setBox({ width: host.clientWidth, height: host.clientHeight })
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(host)
    return () => observer.disconnect()
  }, [])
  const scale = size && size.width > 0 ? box.width / size.width : 0
  return (
    <div ref={hostRef} data-testid="review-older-page" className="absolute inset-0 overflow-hidden bg-white">
      {size && scale > 0 && (
        <PageCanvas
          source={source}
          page={page}
          size={size}
          scale={scale}
          label={t('review.revisionChanges.showing', { number })}
          style={alignedTransform(matrix, { width: size.width * scale, height: size.height * scale }, box)}
        />
      )}
    </div>
  )
}
