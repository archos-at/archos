'use client'

import type { FC } from 'react'
import { ChevronLeft, ChevronRight, TextQuote } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { SectionLabel } from '@/components/ui/section-label'
import { TOOLBAR_WORD, ToolbarIconButton, ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { sourceSignalStyle } from '@/features/layout/components/SourceSignalChip'
import { locusNumbers, type CitationLocus, type CitedDocument } from '../../lib/citations'
import { navigableLoci } from './document-target'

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
      <ol className="flex flex-col gap-1.5">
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
                  'duration-snap w-full rounded-surface border px-2.5 py-2 text-left transition-colors ease-out',
                  'focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-2',
                  isActive ? 'border-transparent' : 'border-border bg-card hover:bg-sheet-hover'
                )}
                style={isActive ? sourceSignalStyle(doc.tint) : undefined}
              >
                <span className="flex items-center gap-1.5">
                  {locus.number != null ? (
                    <span className="shrink-0 text-xs font-semibold tabular-nums opacity-70">
                      [{locusNumbers(locus).join(', ')}]
                    </span>
                  ) : (
                    <SectionLabel className={cn('shrink-0', isActive && 'text-current opacity-70')}>
                      {t('citationPeek.retrievedOnly')}
                    </SectionLabel>
                  )}
                  <span className="flex-1" />
                  <span className="shrink-0 text-xs font-medium tabular-nums">
                    {locus.clause
                      ? t('answerSources.clausePage', { clause: locus.clause, page: locus.page! })
                      : t('answerSources.page', { page: locus.page! })}
                  </span>
                </span>
                {locus.snippet && (
                  <span
                    className={cn(
                      'mt-1 block text-xs leading-snug',
                      isActive ? 'opacity-80' : 'text-muted-foreground line-clamp-2'
                    )}
                  >
                    {locus.snippet}
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
