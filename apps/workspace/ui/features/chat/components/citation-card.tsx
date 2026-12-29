'use client'

import type { FC, ReactNode } from 'react'
import { ChevronRight, Download, ExternalLink, FileSearch } from 'lucide-react'
import { useTranslations, type Translator } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { PRESSABLE } from '@/components/ui/press'
import { Quote } from '@/components/ui/quote'
import { SectionLabel } from '@/components/ui/section-label'
import { Spinner } from '@/components/ui/spinner'
import { TextSwap } from '@/components/motion/text-swap'
import { useDelayedFlag } from '@/hooks/use-transient-flag'
import { SourceSignalLabel } from '@/features/layout/source-signal'
import { isTextFileName } from '@/lib/documents/text-file-name'
import type { SourceTint } from '@/lib/source-kinds'
import { documentClauses, documentPages, refPage, type CitationRef, type CitedDocument } from '../lib/citations/model'

export const sameWords = (a: string | undefined, b: string): boolean =>
  !!a && a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase()

export const PEEK_ACTION_CLASSES = cn(
  'inline-flex items-center gap-1 rounded-control text-xs font-medium text-foreground hover:underline pointer-coarse:min-h-11',
  PRESSABLE,
  FOCUS_RING
)

export const SHEET_OPEN_CLASSES =
  'min-h-11 w-full justify-center gap-2 bg-foreground px-4 text-sm text-background hover:no-underline [&>svg:last-child]:hidden'

const siteHost = (url: string): string | null => {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || null
  } catch {
    return null
  }
}

export const ExternalSourceLink: FC<{ url: string; tint: string; label?: string }> = ({ url, label }) => {
  const t = useTranslations(chatCopy)
  const host = siteHost(url)
  if (!host) return null
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={PEEK_ACTION_CLASSES}
    >
      {label ? t('sourcePreview.openInSource', { label }) : t('sourcePreview.openAtSite', { host })}
      <ExternalLink aria-hidden="true" className="size-3" />
    </a>
  )
}

const textPlace = ({ document, locus }: CitationRef, t: Translator): string => {
  const clauses = locus ? [locus.clause?.trim()].filter(Boolean) : documentClauses(document)
  if (clauses.length > 0) return t('answerSources.clause', { clause: clauses.join(', ') })
  const quotes = locus ? Boolean(locus.snippet) : document.loci.some((held) => held.snippet)
  return quotes ? '' : t('citationPeek.wholeDocument')
}

export const LocusLine: FC<{ citation: CitationRef; also?: string | null }> = ({ citation, also }) => {
  const t = useTranslations(chatCopy)
  const page = refPage(citation)
  const pages = documentPages(citation.document)

  const clause = citation.locus?.clause?.trim()
  const text = isTextFileName(citation.document.fileName)
    ? textPlace(citation, t)
    : citation.locus
    ? page != null
      ? clause
        ? t('answerSources.clausePage', { clause, page })
        : t('answerSources.page', { page })
      : clause
        ? t('answerSources.clause', { clause })
        : t('citationPeek.wholeDocument')
    : pages.length === 1
      ? t('answerSources.page', { page: pages[0]! })
      : pages.length > 1
        ? t('answerSources.pages', { pages: pages.join(', ') })
        : t('citationPeek.wholeDocument')

  const line = [text, also].filter(Boolean).join(' · ')
  if (!line) return null
  return <p className="text-xs tabular-nums text-muted-foreground">{line}</p>
}

export const WAY_ON = <ChevronRight aria-hidden="true" className="size-3.5 text-muted-foreground" />

export const CitationOpenButton: FC<{
  tint: CitedDocument['tint']
  onOpen: () => void
  className?: string
}> = ({ onOpen, className }) => {
  const t = useTranslations(chatCopy)
  return (
    <button data-attr="chat-open"
      type="button"
      onClick={onOpen}
      data-citation-open=""
      className={cn(PEEK_ACTION_CLASSES, className)}
    >
      <FileSearch aria-hidden="true" className="size-3.5" />
      {t('citationPeek.openAtPage')}
      {WAY_ON}
    </button>
  )
}

export const PeekDownloadButton: FC<{
  tint: CitedDocument['tint']
  onDownload: () => void
  pending?: boolean
}> = ({ onDownload, pending = false }) => {
  const t = useTranslations(chatCopy)
  const showBusy = useDelayedFlag(pending)
  return (
    <button
      type="button"
      onClick={() => {
        if (!pending) onDownload()
      }}
      aria-disabled={pending || undefined}
      aria-busy={pending || undefined}
      data-attr="citation-peek-download"
      data-citation-download=""
      className={cn(PEEK_ACTION_CLASSES, pending && 'cursor-progress')}
    >
      {showBusy ? (
        <Spinner size="xs" aria-hidden="true" />
      ) : (
        <Download aria-hidden="true" className="size-3.5" />
      )}
      <TextSwap>{t(showBusy ? 'citationPeek.downloading' : 'citationPeek.download')}</TextSwap>
    </button>
  )
}

export type PeekPresentation = 'popover' | 'sheet'

/** What a citation shows of its source: the kind, the title and place, the page, the words, the ways on. Who asks fills the slots. */
export const CitationCard: FC<{
  presentation?: PeekPresentation
  tint: SourceTint
  kind: string
  tier?: ReactNode
  corner?: ReactNode
  title: ReactNode
  place: ReactNode
  page?: ReactNode
  binding?: ReactNode
  words?: string
  isReading?: boolean
  notes?: ReactNode
  actions: ReactNode
  tools?: ReactNode
}> = ({ presentation = 'popover', tint, kind, tier, corner, title, place, page, binding, words, isReading = false, notes, actions, tools }) => {
  const t = useTranslations(chatCopy)
  const sheet = presentation === 'sheet'
  return (
    <div
      className={sheet ? 'flex min-h-0 flex-1 flex-col gap-3' : 'space-y-2'}
      data-presentation={presentation}
    >
      <div className={sheet ? '-m-1 min-h-0 flex-1 space-y-2.5 overflow-y-auto p-1' : 'space-y-2'} data-citation-body="">
        <div className="flex flex-wrap items-center gap-1.5">
          <SourceSignalLabel signal={tint}>{kind}</SourceSignalLabel>
          {tier}
          <div className={cn('ms-auto flex empty:hidden', !sheet && '-my-1.5')}>{corner}</div>
        </div>
        <div>
          {!sheet && <p className="break-words text-sm font-medium text-foreground">{title}</p>}
          {place}
        </div>
        {page}
        {binding && (
          <div
            className="rounded-control px-2.5 py-1.5"
            style={{
              backgroundColor: `var(--source-${tint}-tint, var(--muted))`,
            }}
          >
            <SectionLabel
              as="p"
              style={{ color: `var(--source-${tint}-text, var(--muted-foreground))` }}
            >
              {t('sourcePreview.bindingLabel')}
            </SectionLabel>
            <p className="mt-0.5 text-xs leading-relaxed text-foreground">{binding}</p>
          </div>
        )}
        {words && (
          <figure className="min-w-0">
            {isReading ? (
              <figcaption className="mb-1">
                <SectionLabel as="span">{t('sourcePreview.readPassage')}</SectionLabel>
              </figcaption>
            ) : (
              <figcaption className="sr-only">{t('sourcePreview.citedPassage')}</figcaption>
            )}
            <Quote variant="excerpt" className="px-3 py-2 not-italic">
              <p
                className={cn(
                  'overflow-y-auto whitespace-pre-wrap leading-relaxed',
                  sheet ? 'max-h-[38dvh] text-base' : 'max-h-32 text-sm'
                )}
              >
                {words}
              </p>
            </Quote>
          </figure>
        )}
        {notes}
      </div>
      <div className={cn('flex items-start gap-3', sheet && 'shrink-0 pt-1')} data-citation-actions="">
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1 py-1 pointer-coarse:py-0 empty:hidden">{actions}</div>
        {tools}
      </div>
    </div>
  )
}
