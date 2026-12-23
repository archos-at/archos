'use client'

import { type FC, type MutableRefObject, type ReactNode, useEffect, useRef, useState } from 'react'
import { PRESSABLE } from '@/components/ui/press'
import { cn } from '@/lib/utils'
import { useBackCloses } from '@/hooks/use-back-closes'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { commonCopy } from '@/i18n/namespaces/common'
import { HoverPeekPanel } from '@/components/ui/hover-peek-panel'
import { dragAway } from '@/components/ui/drag-away'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { citationSnippet, type CitationRef } from '../lib/citations'
import { useHoverPopover } from '@/hooks/use-hover-popover'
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
import { useCoarsePointer } from '../hooks/use-coarse-pointer'
import { MARKER_PILL, markerTint } from './marker-pill'

/** Out of running text a marker catches a whole touch target around its pill; in a sentence it keeps to its line. */
const OUT_OF_TEXT = 'touch-target pointer-coarse:h-6 pointer-coarse:min-w-6'

export const CitationMarker: FC<{ href: string; fallback: ReactNode; inText?: boolean }> = ({
  href,
  fallback,
  inText = true,
}) => {
  const scope = useCitationScope()
  const t = useTranslations(chatCopy)
  const [openDocument, setOpenDocument] = useState<CitationRef | null>(null)
  const peek = useHoverPopover()
  const live = useAnswerLive()
  const touch = useCoarsePointer()
  const returningFocus = useRef(false)
  const openFromMarker = useRef<(() => void) | null>(null)

  const pending = numberFromHref(href, PENDING_CITATION_ANCHOR_PREFIX)
  if (pending != null) return live ? <PendingCitationMarker number={pending} inText={inText} /> : <>{`[${pending}]`}</>
  const number = scope ? numberFromHref(href, scope.anchorPrefix) : null
  const ref = number != null ? scope?.referenceFor(number) : undefined
  if (!scope || number == null || !ref) return <>{fallback}</>

  const snippet = ref.locus?.snippet ?? citationSnippet({ content: ref.document.snippet ?? '' })

  return (
    <>
      <button
        type="button"
        data-citation-marker={number}
        {...peek.triggerProps}
        onFocus={() => {
          if (touch || returningFocus.current) peek.triggerProps.onPointerDown()
          else peek.triggerProps.onFocus()
        }}
        onClick={() => {
          scope.focus(number)
          const open = touch ? null : openFromMarker.current
          if (open) open()
          else peek.triggerProps.onClick()
        }}
        aria-label={t('citationPeek.markerAria', {
          number,
          label: ref.document.title,
        })}
        className={cn(
          MARKER_PILL,
          !inText && OUT_OF_TEXT,
          PRESSABLE,
          'focus-visible:ring-2 focus-visible:ring-ring/50',
          'hover:brightness-95 dark:hover:brightness-125'
        )}
        style={markerTint(ref.document.tint)}
      >
        {number}
      </button>
      {/* Beside the marker, not around it, and mounted on first engagement:
          see `HoverPeekPanel`. A read answer holds dozens of these. On a touch
          device the same content is the body of a bottom sheet instead. */}
      {touch ? (
        peek.engaged && (
          <CitationSheet
            open={peek.open}
            onOpenChange={peek.onOpenChange}
            onInteractOutside={peek.contentProps.onInteractOutside}
            title={<CitationTitle pressedNumber={number} document={ref.document} />}
            onReturnFocus={() => {
              returningFocus.current = true
              peek.anchorRef.current?.focus({ preventScroll: true })
              returningFocus.current = false
            }}
          >
            <ResolvedCitationPeek
              citation={ref}
              snippet={snippet}
              presentation="sheet"
              onOpen={() => {
                peek.dismiss()
                setOpenDocument(ref)
              }}
            />
          </CitationSheet>
        )
      ) : (
        <HoverPeekPanel peek={peek} className="w-80 p-3">
          <ResolvedCitationPeek
            citation={ref}
            pressedNumber={number}
            snippet={snippet}
            openFromMarker={openFromMarker}
            onOpen={() => {
              peek.dismiss()
              setOpenDocument(ref)
            }}
          />
        </HoverPeekPanel>
      )}
      {/* Mounted only once opened, so a page of markers costs no fetches. */}
      {/* The reference carries the page, so the dialog needs nothing else. */}
      {openDocument && (
        <SourceDocumentDialog citation={openDocument} onClose={() => setOpenDocument(null)} />
      )}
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

export const CitationSheet: FC<{
  open: boolean
  onOpenChange: (open: boolean) => void
  onInteractOutside?: (event: Event) => void
  title: ReactNode
  description?: string
  onReturnFocus: () => void
  children: ReactNode
}> = ({ open, onOpenChange, onInteractOutside, title, description, onReturnFocus, children }) => {
  const t = useTranslations(chatCopy)
  const tCommon = useTranslations(commonCopy)
  useBackCloses(open, () => onOpenChange(false))
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        closeLabel={tCommon('actions.close')}
        onInteractOutside={onInteractOutside}
        onTouchStart={(event) => dragAway(event, 'down', () => onOpenChange(false))}
        data-citation-sheet=""
        className="mx-auto max-h-[82dvh] max-w-xl gap-3 overflow-hidden rounded-t-[1.25rem] border-t-0 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2"
        onCloseAutoFocus={(event) => {
          event.preventDefault()
          onReturnFocus()
        }}
      >
        <span aria-hidden className="bg-muted-foreground/35 mx-auto h-1 w-9 shrink-0 rounded-full" />
        <SheetHeader className="pr-11">
          <SheetTitle className="break-words text-base leading-snug">{title}</SheetTitle>
          <SheetDescription className="sr-only">{description ?? t('citationPeek.sheetDescription')}</SheetDescription>
        </SheetHeader>
        {children}
      </SheetContent>
    </Sheet>
  )
}

const PendingCitationMarker: FC<{ number: number; inText: boolean }> = ({ number, inText }) => {
  const t = useTranslations(chatCopy)
  return (
    <span
      data-citation-pending={number}
      role="img"
      aria-label={t('citationPeek.pendingAria', { number })}
      className={cn(MARKER_PILL, !inText && OUT_OF_TEXT, 'bg-muted text-muted-foreground')}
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
  presentation?: 'popover' | 'sheet'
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
