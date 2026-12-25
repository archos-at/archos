'use client'

import type { JSX } from 'react'
import { CitationFace, MARKER_PILL, faceClasses, faceStyle, markerTint } from '@/features/chat/cited-source'
import { documentClauses, documentPages, refHost, type CitedDocument } from '@/features/chat/cited-documents'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { PRESSABLE } from '@/components/ui/press'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { citedPlace } from '@/lib/pages/cited-place'
import { cn } from '@/lib/utils'
import { isInDoubt, sourcesOfDocument, type PageSource, type PageSources as Sources } from '../lib/cited-documents'
import { viewerOf } from '../lib/cited-viewer'
import { PAGE_GUTTER } from '../lib/page-surface'

function usePlaces(): (document: CitedDocument) => string | undefined {
  const t = useTranslations(pagesCopy)
  const tChat = useTranslations(chatCopy)
  return (document) => {
    const pages = documentPages(document)
    const clauses = documentClauses(document).flatMap((clause) => citedPlace({ clause, page: null }, t))
    const [only, ...more] = pages
    const inPages = only === undefined ? null : more.length > 0 ? tChat('answerSources.pages', { pages: pages.join(', ') }) : tChat('answerSources.page', { page: only })
    const places = [clauses.join(', '), inPages].filter(Boolean)
    return places.length > 0 ? places.join(' · ') : refHost({ document })
  }
}

/** The sources of a page at its foot, one row per document: its numbers lead back into the text, its name into the document. */
export function PageSources({ sources, onOpen, onShow }: { sources: Sources; onOpen: (key: string, from: HTMLElement) => void; onShow: (key: string, byKeyboard: boolean) => void }): JSX.Element | null {
  const t = useTranslations(pagesCopy)
  const tChat = useTranslations(chatCopy)
  const placesOf = usePlaces()
  if (sources.documents.length === 0) return null

  const row = (document: CitedDocument, [first, ...others]: PageSource[]): JSX.Element | null => {
    if (!first) return null
    const { title, tint } = document
    const { isKnown } = first
    const face = <CitationFace signal={tint} label={title} authority={document.authority} />
    const style = isKnown ? faceStyle('chip', tint) : undefined
    const openable = [first, ...others].find((source) => viewerOf(source) !== null)
    return (
      <li key={document.id} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pointer-coarse:gap-y-3 pointer-coarse:py-1.5" data-testid="page-source">
        <span className="flex flex-wrap gap-0.5 pointer-coarse:gap-3">
          {[first, ...others].map((source) => (
            <button
              key={source.key}
              type="button"
              className={cn(MARKER_PILL, PRESSABLE, FOCUS_RING, 'touch-target hover:brightness-95 dark:hover:brightness-125', !isKnown && 'bg-muted text-muted-foreground', isInDoubt(source) && 'border border-dashed border-current')}
              style={isKnown ? markerTint(tint) : undefined}
              aria-label={t('citations.toText', { number: source.number })}
              data-attr="page-source-number"
              onClick={(event) => onShow(source.key, event.detail === 0)}
            >
              {source.number}
            </button>
          ))}
        </span>
        {openable ? (
          <button type="button" className={faceClasses('chip')} style={style} aria-label={tChat('sourcePreview.chipAria', { label: title })} data-attr="page-source-open" onClick={(event) => onOpen(openable.key, event.currentTarget)}>
            {face}
          </button>
        ) : (
          <span className={cn(faceClasses('chip'), 'cursor-default')} style={style}>
            {face}
          </span>
        )}
        <span className="text-muted-foreground text-xs tabular-nums">{placesOf(document)}</span>
      </li>
    )
  }

  return (
    <section aria-label={t('citations.heading')} className={cn(PAGE_GUTTER, 'space-y-2 pb-8')} data-testid="page-sources">
      <SectionLabel as="h2">{t('citations.heading')}</SectionLabel>
      <ul className="space-y-1.5">{sources.documents.map((document) => row(document, sourcesOfDocument(sources, document)))}</ul>
    </section>
  )
}
