'use client'

import { useRef, useState, type CSSProperties, type FC } from 'react'
import { useHeightGlide } from '@/components/motion/height-glide'
import { ChevronRight, Globe, Lock } from 'lucide-react'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { HorizontalScroll } from '@/components/ui/horizontal-scroll'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { projectsCopy } from '@/i18n/namespaces/projects'
import { cn } from '@/lib/utils'
import { isTextFileName } from '@/lib/documents/text-file-name'
import {
  answerDocuments,
  citationNumbers,
  documentClauses,
  documentPages,
  refHost,
  type CitedDocument,
} from '../lib/citations'
import { useChatStore } from '../store'
import { isPrecedent } from '../lib/precedent'
import { SourcePreviewChip } from './SourcePreview'
import { useCitationScope } from './CitationScope'
import { useCurrentProject } from '@/features/projects/lib/current-project'
import { useAnswerFooter } from './agent-response/footer-context'

interface AnswerSourcesRowProps {
  documents: CitedDocument[]
  anchorPrefix?: string
  routingDecision?: 'meta' | 'shallow' | 'deep' | 'error'
  isStreaming?: boolean
  withDivider?: boolean
  /** `strip`: one line that scrolls sideways, for the answer footer's single row. */
  /** `list`: every source, wrapped, with no label: the footer drawer's full list. */
  layout?: 'wrap' | 'strip' | 'list'
}

const MAX_ANSWER_SOURCES = 8

const useClosedProjectNote = (): ((doc: CitedDocument) => string | null) => {
  const tProjects = useTranslations(projectsCopy)
  const current = useCurrentProject()
  return (doc) => {
    if (doc.kind !== 'project') return null
    if (doc.project) return doc.project.status === 'closed' ? tProjects('lifecycle.fileChipNoName') : null
    return current?.status === 'closed' ? tProjects('lifecycle.fileChip', { name: current.name }) : null
  }
}

const usePrecedentNote = (): ((doc: CitedDocument) => string | null) => {
  const t = useTranslations(chatCopy)
  const chatProjectId = useChatStore((s) => s.projectId)
  return (doc) => {
    if (!doc.project || !isPrecedent(doc, chatProjectId)) return null
    const { name, status, federalStateNote } = doc.project
    const named = t('answerSources.precedentProject', {
      name,
      status: t(`answerSources.projectStatus.${status}`),
    })
    return federalStateNote ? `${named} · ${federalStateNote}` : named
  }
}

const useSourceMeta = (): ((doc: CitedDocument) => string | undefined) => {
  const t = useTranslations(chatCopy)
  const closedNoteFor = useClosedProjectNote()
  const precedentNoteFor = usePrecedentNote()
  const clausesOf = (doc: CitedDocument): string | undefined => {
    const clauses = isTextFileName(doc.fileName) ? documentClauses(doc) : []
    return clauses.length > 0 ? t('answerSources.clause', { clause: clauses.join(', ') }) : undefined
  }
  return (doc) => {
    const pages = documentPages(doc)
    const base =
      pages.length === 1
        ? t('answerSources.page', { page: pages[0]! })
        : pages.length > 1
          ? t('answerSources.pages', { pages: pages.join(', ') })
          : clausesOf(doc) ?? refHost({ document: doc })
    const note = precedentNoteFor(doc) ?? closedNoteFor(doc)
    if (!note) return base
    return base ? `${base} · ${note}` : note
  }
}

const ON_PHONE_FULL_ROWS = cn(
  'phone:flex-col phone:flex-nowrap phone:gap-2 phone:[&>[role=listitem]]:w-full phone:[&>[role=listitem]>span]:w-full',
  'phone:[&>[role=listitem]>span>:first-child]:h-auto! phone:[&>[role=listitem]>span>:first-child]:min-h-11 phone:[&>[role=listitem]>span>:first-child]:w-full phone:[&>[role=listitem]>span>:first-child]:justify-start phone:[&>[role=listitem]>span>:first-child]:gap-2',
  'phone:[&>[role=listitem]>span>:first-child]:px-3 phone:[&>[role=listitem]>span>:first-child]:py-2.5 phone:[&>[role=listitem]>span>:first-child]:text-left phone:[&>[role=listitem]>span>:first-child]:text-sm phone:[&>[role=listitem]>span>:first-child]:whitespace-normal',
  'phone:[&>[role=listitem]>span>:first-child_.truncate]:whitespace-normal'
)

export const AnswerSourcesRow: FC<AnswerSourcesRowProps> = ({
  documents: allDocuments,
  anchorPrefix,
  routingDecision,
  isStreaming = false,
  withDivider = true,
  layout = 'wrap',
}) => {
  const t = useTranslations(chatCopy)
  const metaFor = useSourceMeta()
  const closedNoteFor = useClosedProjectNote()
  const scope = useCitationScope()

  const [expanded, setExpanded] = useState(false)
  const [overflowing, setOverflowing] = useState(false)
  const strip = layout === 'strip'
  const footer = useAnswerFooter()
  const listOpen = footer?.panel === 'sources'
  const rowRef = useRef<HTMLDivElement>(null)
  useHeightGlide(rowRef, expanded)
  const [arrivesLive] = useState(isStreaming)
  const entrance = arrivesLive
    ? 'animate-in fade-in-0 duration-base ease-entrance motion-reduce:animate-none'
    : undefined
  const documents = answerDocuments(allDocuments)
  const numbered = documents.filter((doc) => citationNumbers(doc).length > 0)
  const rest = documents.filter((doc) => citationNumbers(doc).length === 0)
  const folded = Math.max(0, MAX_ANSWER_SOURCES - numbered.length)
  const collapsed = [...numbered, ...rest.slice(0, folded)]
  const shown = expanded || layout !== 'wrap' ? documents : collapsed
  const revealedIds = expanded && !strip ? new Set(documents.filter((doc) => !collapsed.includes(doc)).map((doc) => doc.id)) : null
  const hidden = documents.length - shown.length
  const display: CitedDocument[] = shown

  if (shown.length === 0) {
    const isSubstantive = routingDecision !== 'meta' && routingDecision !== 'error'
    if (!isSubstantive) return null
    if (isStreaming) {
      return <div className={cn('min-h-6', withDivider && 'border-t pt-2')} aria-hidden="true" />
    }

    return (
      <div
        className={cn(
          'flex min-h-6 flex-wrap items-center gap-1.5',
          withDivider && 'border-t pt-2',
          entrance
        )}
        role="note"
        aria-label={t('answerSources.gapAria')}
      >
        <span className="border-source-auto/40 bg-source-auto-tint text-source-auto-text inline-flex items-center gap-1.5 rounded-control border px-2 py-0.5 text-xs font-medium">
          <Globe className="size-3 shrink-0" aria-hidden="true" />
          <span className="phone:hidden">{t('answerSources.gapLabel')}</span>
          <span className="phone:inline hidden">{t('answerSources.gapLabelShort')}</span>
        </span>
      </div>
    )
  }

  const chips = display.map((doc) => {
        const numbers = citationNumbers(doc)
        const isFocused = scope?.focused != null && numbers.includes(scope.focused)
        return (
          <span
            role="listitem"
            key={doc.id}
            className={cn(
              'inline-flex max-w-full',
              arrivesLive &&
                'animate-in fade-in-0 slide-in-from-bottom-1 duration-base ease-entrance [animation-fill-mode:backwards] motion-reduce:animate-none',
              revealedIds?.has(doc.id) &&
                'animate-in fade-in-0 duration-base ease-out motion-reduce:animate-none'
            )}
          >
            {/* The mark lives on an INNER element. On the list item it swapped
              the entrance class for the pulse and back, and removing the pulse
              re-added the entrance, so the chip played its entrance again
              2.2s after a citation click. */}
            <span
              data-focused={isFocused || undefined}
              className={cn(
                'inline-flex max-w-full scroll-mt-6 rounded-control',
                isFocused && 'animate-citation-pulse motion-reduce:animate-none'
              )}
              style={
                isFocused
                  ? ({ ['--citation-pulse' as string]: `var(--source-${doc.tint})` } as CSSProperties)
                  : undefined
              }
            >
            {/* One anchor per [N] this document carries, all resolving to this
              chip. A document cited as [2] and [7] is one chip that both
              markers scroll to — which is the truth, and what the 1:1 shape
              could only fake by rendering the document twice. */}
            {anchorPrefix &&
              numbers.map((number) => (
                <span key={number} id={`${anchorPrefix}${number}`} className="scroll-mt-6" />
              ))}
            <SourcePreviewChip citation={{ document: doc }} meta={metaFor(doc)} />
            {/* On the face too, not only in the popover: a closed project's file. */}
            {closedNoteFor(doc) && (
              <span className="text-muted-foreground ml-1 inline-flex items-center align-middle" title={closedNoteFor(doc) ?? undefined}>
                <Lock className="size-3" aria-hidden />
                <span className="sr-only">{closedNoteFor(doc)}</span>
              </span>
            )}
            </span>
          </span>
        )
  })

  if (layout === 'list') {
    return (
      <div role="list" aria-label={t('answerSources.ariaLabel')} className={cn('flex flex-wrap gap-1.5 pointer-coarse:gap-y-3', ON_PHONE_FULL_ROWS)}>
        {chips}
      </div>
    )
  }

  if (strip) {
    return (
      <div className={cn('flex min-w-0 flex-1 items-center gap-1.5', entrance)}>
        <SectionLabel className={cn(footer && 'phone:hidden')}>{t('answerSources.label')}</SectionLabel>
        {footer && (
          <button
            data-attr="answer-sources-open"
            type="button"
            onClick={() => footer.send({ type: 'toggle', panel: 'sources' })}
            aria-haspopup="dialog"
            aria-expanded={listOpen}
            data-testid="answer-sources-open"
            className={cn(
              'text-muted-foreground active:text-foreground touch-target hidden min-h-9 items-center gap-1 rounded-control text-sm font-medium tabular-nums phone:inline-flex',
              FOCUS_RING
            )}
          >
            {t('answerSources.count', { count: documents.length })}
            <ChevronRight aria-hidden className="size-3.5" />
          </button>
        )}
        {footer && (overflowing || listOpen) && (
          <button
            data-attr="answer-sources-count"
            type="button"
            onClick={() => footer.send({ type: 'toggle', panel: 'sources' })}
            aria-expanded={listOpen}
            aria-controls={listOpen ? footer.drawerId : undefined}
            aria-label={
              listOpen
                ? t('answerSources.less')
                : t('answerSources.showAll', { count: documents.length })
            }
            data-testid="answer-sources-count"
            className={cn(
              'phone:hidden rounded-control text-muted-foreground duration-quick hover:bg-hover hover:text-foreground focus-visible:ring-ring/60 inline-flex h-5 min-w-5 shrink-0 items-center justify-center px-1 text-xs font-medium tabular-nums transition-colors ease-out focus-visible:ring-2 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
              listOpen && 'bg-hover text-foreground'
            )}
          >
            {documents.length}
          </button>
        )}
        <HorizontalScroll
          aria-label={t('answerSources.ariaLabel')}
          onOverflowChange={setOverflowing}
          className={cn('scrollbar-hide min-w-0 flex-1 pointer-coarse:py-1.5', footer && 'phone:hidden')}
        >
          <div role="list" aria-label={t('answerSources.ariaLabel')} className="flex gap-1.5 [&>*]:shrink-0">
            {chips}
          </div>
        </HorizontalScroll>
      </div>
    )
  }

  return (
    <div
      ref={rowRef}
      className={cn('flex min-h-6 flex-wrap items-center gap-1.5 pointer-coarse:gap-y-3', withDivider && 'border-t pt-2')}
    >
      <SectionLabel>{t('answerSources.label')}</SectionLabel>
      {/* The list holds only the sources; the fold button beside it is not a
          list item (axe aria-required-children). */}
      <div role="list" aria-label={t('answerSources.ariaLabel')} className="contents">
        {chips}
      </div>
      {(hidden > 0 || expanded) && documents.length > MAX_ANSWER_SOURCES && (
        <button data-attr="answer-sources-more"
          type="button"
          onClick={() => setExpanded((open) => !open)}
          aria-expanded={expanded}
          data-testid="answer-sources-more"
          className="rounded-control text-muted-foreground duration-quick hover:text-foreground focus-visible:ring-ring/60 cursor-pointer text-xs leading-relaxed underline decoration-dotted underline-offset-2 transition-colors ease-out focus-visible:ring-2 pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center pointer-coarse:px-2"
        >
          {expanded ? t('answerSources.less') : t('answerSources.more', { count: hidden })}
        </button>
      )}
    </div>
  )
}
