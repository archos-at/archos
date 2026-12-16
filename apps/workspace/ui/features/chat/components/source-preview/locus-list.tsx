'use client'

import type { FC } from 'react'
import { ChevronLeft, ChevronRight, TextQuote } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { TOOLBAR_WORD, ToolbarIconButton, ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { Quote } from '@/components/ui/quote'
import { locusNumbers, type CitationLocus, type CitedDocument } from '../../lib/citations'
import { navigableLoci } from './document-target'
import { MARKER_PILL, markerTint } from '../marker-pill'

/** The passage `delta` steps away from the one shown; from none shown, the first or the last. */
const steppedLocus = (
  loci: readonly CitationLocus[],
  activeKey: string | undefined,
  delta: 1 | -1
): CitationLocus | undefined => {
  const at = loci.findIndex((locus) => locus.key === activeKey)
  if (at < 0) return delta > 0 ? loci[0] : loci[loci.length - 1]
  return loci[at + delta]
}

/** The passages at the thumb, in the document's bar: ‹ › step through them, the count opens the list. */
export const LocusStepper: FC<{
  document: CitedDocument
  activeKey: string | undefined
  onSelect: (locus: CitationLocus) => void
  listOpen: boolean
  listId: string
  onToggleList: () => void
}> = ({ document: doc, activeKey, onSelect, listOpen, listId, onToggleList }) => {
  const t = useTranslations(chatCopy)
  const loci = navigableLoci(doc)
  const at = loci.findIndex((locus) => locus.key === activeKey)
  const step = (delta: 1 | -1): void => {
    const next = steppedLocus(loci, activeKey, delta)
    if (next) onSelect(next)
  }
  return (
    <>
      <ToolbarIconButton
        aria-label={t('citationPeek.previousLocus')}
        title={t('citationPeek.previousLocus')}
        disabled={at === 0}
        onClick={() => step(-1)}
        data-attr="citation-locus-previous"
      >
        <ChevronLeft aria-hidden />
      </ToolbarIconButton>
      <ToolbarTextButton
        aria-expanded={listOpen}
        aria-controls={listOpen ? listId : undefined}
        onClick={onToggleList}
        className={cn('text-foreground', TOOLBAR_WORD, listOpen && 'bg-accent')}
        data-testid="citation-loci-toggle"
        data-attr="citation-loci-toggle"
      >
        <TextQuote aria-hidden />
        {at < 0
          ? t('citationPeek.lociLabel', { count: loci.length })
          : t('citationPeek.lociStep', { index: at + 1, count: loci.length })}
      </ToolbarTextButton>
      <ToolbarIconButton
        aria-label={t('citationPeek.nextLocus')}
        title={t('citationPeek.nextLocus')}
        disabled={at === loci.length - 1}
        onClick={() => step(1)}
        data-attr="citation-locus-next"
      >
        <ChevronRight aria-hidden />
      </ToolbarIconButton>
    </>
  )
}

/** Every passage of one document an answer read, in reading order; the arrow keys step through them. */
export const LocusList: FC<{
  document: CitedDocument
  activeKey: string | undefined
  onSelect: (locus: CitationLocus) => void
}> = ({ document: doc, activeKey, onSelect }) => {
  const t = useTranslations(chatCopy)
  const loci = navigableLoci(doc)
  if (!loci.length) return null

  const step = (delta: 1 | -1): void => {
    const next = steppedLocus(loci, activeKey, delta)
    if (next) onSelect(next)
  }

  return (
    <nav
      aria-label={t('citationPeek.lociAria')}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        step(event.key === 'ArrowDown' ? 1 : -1)
      }}
    >
      <ol className="flex flex-col gap-1">
        {loci.map((locus) => {
          const isActive = locus.key === activeKey
          return (
            <li key={locus.key}>
              <button
                data-attr="chat-select"
                type="button"
                ref={(node) => {
                  if (isActive) node?.scrollIntoView({ block: 'nearest' })
                }}
                onClick={() => onSelect(locus)}
                aria-current={isActive ? 'true' : undefined}
                className={cn(
                  'duration-snap flex w-full flex-col gap-2 rounded-surface p-3 text-left transition-[background-color,box-shadow] ease-out',
                  'focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-2',
                  isActive ? 'bg-popover shadow-md ring-1 ring-border/60' : 'hover:bg-muted/30'
                )}
              >
                <span className="flex items-center gap-1.5">
                  {locus.number != null ? (
                    <span className="-mx-0.5 flex">
                      {locusNumbers(locus).map((number) => (
                        <span key={number} className={MARKER_PILL} style={markerTint(doc.tint)}>
                          {number}
                        </span>
                      ))}
                    </span>
                  ) : (
                    <span className="text-xs font-medium text-muted-foreground">{t('citationPeek.retrievedOnly')}</span>
                  )}
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {locus.clause
                      ? t('answerSources.clausePage', { clause: locus.clause, page: locus.page! })
                      : t('answerSources.page', { page: locus.page! })}
                  </span>
                </span>
                {locus.snippet && (
                  <Quote as="span" variant="excerpt" className="block px-3 py-2 not-italic">
                    <span className={cn('line-clamp-2 text-sm leading-relaxed', !isActive && 'text-muted-foreground')}>
                      {locus.snippet}
                    </span>
                  </Quote>
                )}
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
