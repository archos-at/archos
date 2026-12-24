'use client'

import { type FC, type MutableRefObject, type ReactNode, useEffect, useState } from 'react'
import { WhileOpen } from '@/components/ui/while-open'
import { cn } from '@/lib/utils'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { citationSnippet, type CitationRef } from '../lib/citations'
import { useCitationScope } from './CitationScope'
import { thumbnailDocumentId } from './CitationPageThumbnail'
import { CitationPeek } from './CitationPeek'
import { CitationTitle } from './CitationTitle'
import { SourceDocumentDialog } from './source-preview/source-document-dialog'
import { useCitationDownload } from './source-preview/use-citation-download'
import { useSourcePreviewIndex } from './source-preview/use-source-preview-index'
import { citedFileName, resolveCitationTarget } from '../lib/citations/target'
import { useChatStore } from '../store'
import { PENDING_CITATION_ANCHOR_PREFIX } from '@/features/layout/lib/citation-markers'
import { useAnswerLive } from './CardSlotArrival'
import { CitedMarker, OUT_OF_TEXT, PENDING_LOOK } from './cited-marker'
import type { PeekPresentation } from './citation-card'
import { MARKER_PILL } from './marker-pill'

export const CitationMarker: FC<{ href: string; fallback: ReactNode; inText?: boolean }> = ({
  href,
  fallback,
  inText = true,
}) => {
  const scope = useCitationScope()
  const [openDocument, setOpenDocument] = useState<CitationRef | null>(null)
  const live = useAnswerLive()

  const pending = numberFromHref(href, PENDING_CITATION_ANCHOR_PREFIX)
  if (pending != null) return live ? <PendingCitationMarker number={pending} inText={inText} /> : <>{`[${pending}]`}</>
  const number = scope ? numberFromHref(href, scope.anchorPrefix) : null
  const ref = number != null ? scope?.referenceFor(number) : undefined
  if (!scope || number == null || !ref) return <>{fallback}</>

  const snippet = ref.locus?.snippet ?? citationSnippet({ content: ref.document.snippet ?? '' })

  return (
    <>
      <CitedMarker
        number={number}
        name={ref.document.title}
        tint={ref.document.tint}
        sheetTitle={<CitationTitle pressedNumber={number} document={ref.document} />}
        inText={inText}
        onPress={() => scope.focus(number)}
      >
        {({ presentation, dismiss, openFromMarker }) => (
          <ResolvedCitationPeek
            citation={ref}
            pressedNumber={presentation === 'popover' ? number : undefined}
            snippet={snippet}
            presentation={presentation}
            openFromMarker={openFromMarker}
            onOpen={() => {
              dismiss()
              setOpenDocument(ref)
            }}
          />
        )}
      </CitedMarker>
      {/* Mounted only once opened, so a page of markers costs no fetches. */}
      {/* The reference carries the page, so the dialog needs nothing else. */}
      <WhileOpen value={openDocument}>
        {(citation, open) => <SourceDocumentDialog open={open} citation={citation} onClose={() => setOpenDocument(null)} />}
      </WhileOpen>
    </>
  )
}

export const CitationMarkers: FC<{ numbers: readonly number[]; className?: string }> = ({
  numbers,
  className,
}) => {
  const scope = useCitationScope()
  if (numbers.length === 0) return null
  return (
    <span data-citation-markers="" className={cn('inline-flex flex-wrap items-baseline gap-1 pointer-coarse:gap-2.5', className)}>
      {numbers.map((number) =>
        scope ? (
          <CitationMarker
            key={number}
            href={`#${scope.anchorPrefix}${number}`}
            fallback={<>{`[${number}]`}</>}
            inText={false}
          />
        ) : (
          <span key={number}>{`[${number}]`}</span>
        )
      )}
    </span>
  )
}

const PendingCitationMarker: FC<{ number: number; inText: boolean }> = ({ number, inText }) => {
  const t = useTranslations(chatCopy)
  return (
    <span
      data-citation-pending={number}
      role="img"
      aria-label={t('citationPeek.pendingAria', { number })}
      className={cn(MARKER_PILL, !inText && OUT_OF_TEXT, PENDING_LOOK)}
    >
      {number}
    </span>
  )
}

const ResolvedCitationPeek: FC<{
  citation: CitationRef
  pressedNumber?: number
  snippet?: string
  onOpen: () => void
  presentation?: PeekPresentation
  openFromMarker?: MutableRefObject<(() => void) | null>
}> = ({ citation, pressedNumber, snippet, onOpen, presentation, openFromMarker }) => {
  const projectId = useChatStore((s) => s.projectId)
  const conversationId = useChatStore((s) => s.currentConversation?.id ?? null)
  const url = citation.document.url
  const previewIndex = useSourcePreviewIndex(
    projectId,
    conversationId,
    !url,
    citedFileName(citation.document),
    citation.document.storedDocumentId ?? null
  )

  const target = resolveCitationTarget(citation.document, {
    locus: citation.locus,
    storedDocuments: previewIndex?.storedDocuments,
    baseCorpusFiles: previewIndex?.baseCorpusFiles,
  })

  const resolving = !url && previewIndex === null
  const downloadTarget = target.kind === 'download' ? target : null
  const { isDownloading, download } = useCitationDownload(downloadTarget)
  const openable = target.kind === 'document' || target.kind === 'ris'
  const webUrl = target.kind === 'url' ? target.url : url
  useEffect(() => {
    if (!openFromMarker) return
    openFromMarker.current = openable ? onOpen : webUrl ? () => window.open(webUrl, '_blank', 'noopener,noreferrer') : null
    return () => {
      openFromMarker.current = null
    }
  })

  return (
    <CitationPeek
      citation={citation}
      pressedNumber={pressedNumber}
      snippet={snippet}
      url={url}
      presentation={presentation}
      thumbnailDocumentId={thumbnailDocumentId(target)}
      onOpen={openable ? onOpen : undefined}
      onDownload={downloadTarget ? () => void download() : undefined}
      downloadPending={isDownloading}
      unavailable={!url && !resolving && !downloadTarget && !openable}
      supersededBy={target.kind === 'document' || target.kind === 'download' ? target.supersededBy : undefined}
    />
  )
}

const numberFromHref = (href: string, anchorPrefix: string): number | null => {
  const id = href.startsWith('#') ? href.slice(1) : href
  if (!id.startsWith(anchorPrefix)) return null
  const number = Number(id.slice(anchorPrefix.length))
  return Number.isInteger(number) && number > 0 ? number : null
}
