'use client'

import { useState, type CSSProperties, type FC, type ReactNode } from 'react'
import { ChevronRight, Globe, Lock } from 'lucide-react'
import { FOCUS_RING } from '@/components/ui/focus-ring'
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
import { WholeChipsLine } from './whole-chips-line'
import { LIT_RING, lightSources, useIsSourceLit } from '../source-light'
import { useCurrentProject } from '@/features/projects/lib/current-project'
import { useAnswerFooter, type AnswerFooterControls } from './agent-response/footer-context'

interface AnswerSourcesRowProps {
  documents: CitedDocument[]
  anchorPrefix?: string
  routingDecision?: 'meta' | 'shallow' | 'deep' | 'error'
  /** The answer rests on workspace records (a file listing, a workspace read), not on general knowledge. */
  restsOnRecords?: boolean
  isStreaming?: boolean
  /** `strip`: one line of whole chips and how many more there are, for the answer footer's single row. */
  /** `list`: every source from `from` on, wrapped, with no label: the footer drawer's full list. */
  layout?: 'strip' | 'list'
  from?: number
}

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
  restsOnRecords = false,
  isStreaming = false,
  layout = 'strip',
  from = 0,
}) => {
  const t = useTranslations(chatCopy)
  const footer = useAnswerFooter()
  const [arrivesLive] = useState(isStreaming)
  const entrance = arrivesLive
    ? 'animate-in fade-in-0 duration-base ease-entrance motion-reduce:animate-none'
    : undefined
  const evidence = answerDocuments(allDocuments)
  const documents = evidence.filter(({ isNamedByCard }) => !isNamedByCard).slice(from)
  if (documents.length === 0) {
    if (evidence.length > 0) return null
    const isSubstantive = routingDecision !== 'meta' && routingDecision !== 'error'
    if (!isSubstantive || restsOnRecords) return null
    if (isStreaming) {
      return <div className="min-h-6" aria-hidden="true" />
    }

    return (
      <div
        className={cn('flex min-h-6 flex-wrap items-center gap-1.5', entrance)}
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

  const chips = (standing = documents.length): ReactNode =>
    documents.map((doc, index) => (
      <SourceChip
        key={doc.id}
        doc={doc}
        anchorPrefix={anchorPrefix}
        arrivesLive={arrivesLive}
        className={index >= standing ? 'invisible absolute' : standing === 1 ? 'min-w-0' : 'shrink-0'}
      />
    ))

  if (layout === 'list') {
    return (
      <div role="list" aria-label={t('answerSources.ariaLabel')} className={cn('flex flex-wrap gap-1.5 pointer-coarse:gap-y-3', ON_PHONE_FULL_ROWS)}>
        {chips()}
      </div>
    )
  }

  return (
    <div className={cn('flex min-w-0 flex-1 items-center gap-1.5', entrance)}>
      <SectionLabel className={cn(footer && 'phone:hidden')}>{t('answerSources.label')}</SectionLabel>
      {footer && (
        <button
          data-attr="answer-sources-open"
          type="button"
          onClick={() => footer.send({ type: 'toggle', panel: 'sources' })}
          aria-haspopup="dialog"
          aria-expanded={footer.panel === 'sources'}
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
      {footer ? (
        <WholeChipsLine
          label={t('answerSources.ariaLabel')}
          standing={footer.standingSources}
          onStanding={footer.setStandingSources}
          chips={chips(footer.standingSources)}
          rest={<RemainingSources footer={footer} documents={documents} />}
        />
      ) : (
        <div role="list" aria-label={t('answerSources.ariaLabel')} className="flex min-w-0 flex-wrap gap-1.5">
          {chips()}
        </div>
      )}
    </div>
  )
}

const SourceChip: FC<{ doc: CitedDocument; anchorPrefix?: string; arrivesLive: boolean; className?: string }> = ({
  doc,
  anchorPrefix,
  arrivesLive,
  className,
}) => {
  const metaFor = useSourceMeta()
  const closedNote = useClosedProjectNote()(doc)
  const scope = useCitationScope()
  const numbers = citationNumbers(doc)
  const isFocused = scope?.focused != null && numbers.includes(scope.focused)
  const isLit = useIsSourceLit(scope?.anchorPrefix, numbers)
  const light = (on: boolean) => () => scope && lightSources(scope.anchorPrefix, numbers, on)
  return (
    <span
      role="listitem"
      onPointerEnter={light(true)}
      onPointerLeave={light(false)}
      className={cn(
        'inline-flex max-w-full',
        arrivesLive &&
          'animate-in fade-in-0 slide-in-from-bottom-1 duration-base ease-entrance [animation-fill-mode:backwards] motion-reduce:animate-none',
        className
      )}
    >
      {/* The mark lives on an INNER element. On the list item it swapped
        the entrance class for the pulse and back, and removing the pulse
        re-added the entrance, so the chip played its entrance again
        2.2s after a citation click. */}
      <span
        data-focused={isFocused || undefined}
        data-lit={isLit || undefined}
        className={cn(
          'inline-flex max-w-full scroll-mt-6 rounded-control',
          LIT_RING,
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
        {closedNote && (
          <span className="text-muted-foreground ml-1 inline-flex items-center align-middle" title={closedNote}>
            <Lock className="size-3" aria-hidden />
            <span className="sr-only">{closedNote}</span>
          </span>
        )}
      </span>
    </span>
  )
}

const RemainingSources: FC<{ footer: AnswerFooterControls; documents: readonly CitedDocument[] }> = ({
  footer,
  documents,
}) => {
  const t = useTranslations(chatCopy)
  const scope = useCitationScope()
  const remaining = documents.slice(footer.standingSources)
  const isLit = useIsSourceLit(scope?.anchorPrefix, remaining.flatMap(citationNumbers))
  const listOpen = footer.panel === 'sources'
  if (remaining.length === 0) return null
  return (
    <button
      data-attr="answer-sources-count"
      type="button"
      onClick={() => footer.send({ type: 'toggle', panel: 'sources' })}
      aria-expanded={listOpen}
      aria-controls={listOpen ? footer.drawerId : undefined}
      aria-label={listOpen ? t('answerSources.less') : t('answerSources.showAll', { count: documents.length })}
      data-testid="answer-sources-count"
      data-lit={isLit || undefined}
      className={cn(
        'rounded-control text-muted-foreground duration-quick hover:bg-hover hover:text-foreground focus-visible:ring-ring/60 inline-flex h-5 min-w-5 shrink-0 items-center justify-center px-1 text-xs font-medium tabular-nums transition-colors ease-out focus-visible:ring-2 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
        LIT_RING,
        listOpen && 'bg-hover text-foreground'
      )}
    >
      {`+${remaining.length}`}
    </button>
  )
}
