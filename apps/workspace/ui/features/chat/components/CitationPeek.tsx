'use client'

import { type FC } from 'react'
import Link from 'next/link'
import { ChevronRight, CircleAlert, Download, ExternalLink, FileSearch, FolderOpen, Link2 } from 'lucide-react'
import { useTranslations, type Translator } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { PRESSABLE } from '@/components/ui/press'
import { AsksYouChip } from '@/components/ui/asks-you-chip'
import { Chip } from '@/components/ui/chip'
import { Quote } from '@/components/ui/quote'
import { SectionLabel } from '@/components/ui/section-label'
import { Spinner } from '@/components/ui/spinner'
import { useDelayedFlag } from '@/hooks/use-transient-flag'
import type { RevisionRef } from '@/lib/documents/revision-links'
import { SourceSignalLabel } from '@/features/layout/components/SourceSignalChip'
import { EVIDENCE_INK } from '@/shared/cards/look'
import { passageInWords } from '@/lib/documents/passage-in-words'
import { isTextFileName } from '@/lib/documents/text-file-name'
import {
  documentClauses,
  documentPages,
  refPage,
  type CitationRef,
  type CitedDocument,
} from '../lib/citations'
import { isPrecedent } from '../lib/precedent'
import type { Shelf } from '@/lib/source-kinds'
import { useCitedVersion, type CitedVersionState } from '../hooks/use-cited-version'
import { useOpenCurrentRevision } from '../hooks/use-open-current-revision'
import { useChatStore } from '../store'
import { CopySourceCitationButton } from './CopyCitation'
import { CopyCitationLinkButton } from './CopyCitationLink'
import { CitationPageThumbnail } from './CitationPageThumbnail'
import { CitationTitle } from './CitationTitle'

interface CitationPeekProps {
  citation: CitationRef
  pressedNumber?: number
  snippet?: string
  onOpen?: () => void
  url?: string
  unavailable?: boolean
  onDownload?: () => void
  downloadPending?: boolean
  supersededBy?: RevisionRef | null
  presentation?: 'popover' | 'sheet'
  thumbnailDocumentId?: string
}

const BINDING_TONE: Record<string, string> = {
  binding: 'border-transparent bg-[var(--source-law,var(--foreground))] text-[var(--background)]',
  declared_binding: 'border-[var(--source-law,var(--foreground))] text-foreground',
  interpretive: 'border-border text-muted-foreground',
}

const BindingStatusChip: FC<{ status?: string }> = ({ status }) => {
  const t = useTranslations(chatCopy)
  if (!status || !(status in BINDING_TONE)) return null
  return (
    <span
      className={cn(
        'rounded-full border px-1.5 py-0.5 text-[0.65rem] font-medium leading-none pointer-coarse:text-xs',
        BINDING_TONE[status]
      )}
    >
      {t(`sourcePreview.binding.${status}`)}
    </span>
  )
}

export const sameWords = (a: string | undefined, b: string): boolean =>
  !!a && a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase()

export const PEEK_ACTION_CLASSES = cn(
  'inline-flex items-center gap-1 rounded-control text-xs font-medium text-foreground hover:underline pointer-coarse:min-h-11',
  PRESSABLE,
  FOCUS_RING
)

const SHEET_OPEN_CLASSES =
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

const WAY_ON = <ChevronRight aria-hidden="true" className="size-3.5 text-muted-foreground" />

const DocumentHomeLink: FC<{ shelf?: Shelf }> = ({ shelf }) => {
  const t = useTranslations(chatCopy)
  const projectId = useChatStore((s) => s.projectId)

  const target =
    shelf === 'project' && projectId
      ? {
          href: `/app/projects/${encodeURIComponent(projectId)}/files`,
          label: t('documentAnswer.openInFiles'),
        }
      : shelf === 'office_shelf'
        ? { href: '/app/office-shelf', label: t('documentAnswer.openInOfficeShelf') }
        : null
  if (!target) return null

  return (
    <Link
      href={target.href}
      data-citation-home=""
      className={PEEK_ACTION_CLASSES}
    >
      <FolderOpen aria-hidden="true" className="size-3.5" />
      {target.label}
      {WAY_ON}
    </Link>
  )
}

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
      data-citation-download=""
      className={cn(PEEK_ACTION_CLASSES, pending && 'cursor-progress')}
    >
      {showBusy ? (
        <Spinner size="xs" aria-hidden="true" />
      ) : (
        <Download aria-hidden="true" className="size-3.5" />
      )}
      {t(showBusy ? 'citationPeek.downloading' : 'citationPeek.download')}
    </button>
  )
}

/** The page, then every way the quoted Fassung is not simply today's: its number, a draft, a replaced file. */
const SourceMeta: FC<{
  citation: CitationRef
  standing: CitedVersionState
  supersededBy: RevisionRef | null | undefined
}> = ({ citation, standing, supersededBy }) => {
  const t = useTranslations(chatCopy)
  const { cited, newerThanCited, draftCited, citedNumber, unchecked } = standing
  const also = [
    cited &&
      citedNumber !== null &&
      (newerThanCited || draftCited) &&
      t('citationPeek.citedVersion', { number: citedNumber }),
    supersededBy && draftCited && t('citationPeek.draftVersion'),
    supersededBy && t('citationPeek.olderRevision'),
    unchecked && !supersededBy && t('citationPeek.versionUnchecked'),
  ]
    .filter(Boolean)
    .join(' · ')
  return <LocusLine citation={citation} also={also} />
}

/** The one marker in the source's label row: a replaced file or a newer Fassung is the press that opens the current one, a quoted draft a word. */
const VersionMarker: FC<{
  citation: CitationRef
  standing: CitedVersionState
  supersededBy: RevisionRef | null | undefined
  onOpen?: () => void
}> = ({ citation, standing, supersededBy, onOpen }) => {
  const t = useTranslations(chatCopy)
  const openCurrent = useOpenCurrentRevision()
  const { cited, newerThanCited, draftCited, citedNumber, currentNumber } = standing
  const quoted = cited !== null && citedNumber !== null

  if (supersededBy) {
    return (
      <span data-citation-older-revision="" className="shrink-0">
        <AsksYouChip
          onPress={() => void openCurrent(supersededBy)}
          label={t('citationPeek.openCurrentRevisionAria', { name: supersededBy.filename })}
          title={supersededBy.filename}
          attr="chat-open-current"
        >
          {t('citationPeek.currentRevision')}
        </AsksYouChip>
      </span>
    )
  }

  if (quoted && draftCited) {
    const note = t('citationPeek.draftVersionNote')
    return (
      <Chip
        variant="outline"
        size="sm"
        data-citation-draft-version=""
        title={`${t('citationPeek.draftVersion')}, ${note}`}
        className="mt-0.5 text-foreground"
      >
        <CircleAlert aria-hidden="true" className="text-warning" />
        {t('citationPeek.draftVersion')}
        <span className="sr-only">, {note}</span>
      </Chip>
    )
  }

  if (quoted && newerThanCited && currentNumber !== null) {
    const { document } = citation
    const current = { id: cited.documentId, filename: document.fileName ?? document.title }
    const openAtPassage = isTextFileName(document.fileName) ? onOpen : undefined
    return (
      <span data-citation-newer-version="" className="shrink-0">
        <AsksYouChip
          onPress={openAtPassage ?? (() => void openCurrent(current))}
          label={t('citationPeek.openCurrentVersion', { number: currentNumber })}
          attr="chat-open-current-version"
        >
          {t('citationPeek.currentVersion', { number: currentNumber })}
        </AsksYouChip>
      </span>
    )
  }

  return null
}

export const CitationPeek: FC<CitationPeekProps> = ({
  citation,
  pressedNumber,
  snippet,
  onOpen,
  url,
  unavailable,
  onDownload,
  downloadPending,
  supersededBy,
  presentation = 'popover',
  thumbnailDocumentId,
}) => {
  const t = useTranslations(chatCopy)
  const projectId = useChatStore((s) => s.projectId)
  const { document: doc } = citation
  const tint = doc.tint
  const sheet = presentation === 'sheet'
  const regions = citation.locus?.regions
  const thumbnailPage = refPage(citation)
  const kindLabel = t(isPrecedent(doc, projectId) ? 'sourcePreview.kinds.praezedenz' : `sourcePreview.kinds.${doc.kind}`)
  const laneLabel = sameWords(doc.laneLabel, kindLabel) ? undefined : doc.laneLabel
  const standing = useCitedVersion(citation)

  return (
    <div
      className={sheet ? 'flex min-h-0 flex-1 flex-col gap-3' : 'space-y-2'}
      data-presentation={presentation}
    >
      <div className={sheet ? '-m-1 min-h-0 flex-1 space-y-2.5 overflow-y-auto p-1' : 'space-y-2'} data-citation-body="">
      {/* What kind of source this is — the answer to "can I rely on it?" */}
      <div className="flex flex-wrap items-center gap-1.5">
        <SourceSignalLabel signal={tint}>{kindLabel}</SourceSignalLabel>
        {laneLabel && <span className="text-xs font-medium text-muted-foreground">{laneLabel}</span>}
        <BindingStatusChip status={doc.bindingStatus} />
        <div className={cn('ms-auto flex empty:hidden', !sheet && '-my-1.5')}>
          <VersionMarker citation={citation} standing={standing} supersededBy={supersededBy} onOpen={onOpen} />
        </div>
      </div>

      {/* The source in one quiet line under the full-width title. A tooltip never opens on touch, so the sheet names the file that replaced it. */}
      <div>
        {!sheet && (
          <p className="break-words text-sm font-medium text-foreground">
            <CitationTitle pressedNumber={pressedNumber} document={doc} />
          </p>
        )}
        <SourceMeta citation={citation} standing={standing} supersededBy={supersededBy} />
        {sheet && supersededBy && (
          <p className="break-words text-xs text-muted-foreground" data-citation-replaced-by="">
            {supersededBy.filename}
          </p>
        )}
      </div>

      {/* The place itself: the sheet with the box on it, before the words that describe it. */}
      {thumbnailDocumentId && thumbnailPage != null && regions && regions.length > 0 && (
        <CitationPageThumbnail
          documentId={thumbnailDocumentId}
          page={thumbnailPage}
          regions={regions}
          color={EVIDENCE_INK}
          wide={sheet}
        />
      )}

      {/* Does this actually bind me? The highest-value fact for a legal source. */}
      {doc.bindingNote && (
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
          <p className="mt-0.5 text-xs leading-relaxed text-foreground">{doc.bindingNote}</p>
        </div>
      )}

      {/* The words themselves — the whole point of checking a citation, so the card's one surface. */}
      {snippet && (
        <figure className="min-w-0">
          {citation.locus?.reading ? (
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
              {passageInWords(doc.fileName, snippet)}
            </p>
          </Quote>
        </figure>
      )}

      {/* WHY there is no viewer, before the control that works around it. Said
          in the popover rather than left to the reader's inference: "this
          format opens outside the app" is a fact about the file, and without it
          a download button beside a document chip reads as an arbitrary second
          choice. */}
      {onDownload && !onOpen && (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t('citationPeek.noInlineViewer')}
        </p>
      )}

      {/* A source with nothing to open is said in a sentence, never as a row that
          looks like a disabled control: it used to read as a row that could not
          open beside the copy buttons, a dead action on the one source the
          reader tapped to check. */}
      {unavailable && !onOpen && !onDownload && (
        <p className="text-xs leading-relaxed text-muted-foreground" data-citation-unavailable="">
          {t('citationPeek.notOpenable')}
        </p>
      )}

      </div>

      {/* The ways on, in ink, and the two copies as glyphs on the same row; in a sheet this foot stays on screen. */}
      <div className={cn('flex items-start gap-3', sheet && 'shrink-0 pt-1')} data-citation-actions="">
        <div className="flex min-w-0 flex-1 flex-col items-start gap-1 py-1 pointer-coarse:py-0 empty:hidden">
          {onOpen && <CitationOpenButton tint={tint} onOpen={onOpen} className={sheet ? SHEET_OPEN_CLASSES : undefined} />}
          {onDownload && !onOpen && (
            <PeekDownloadButton tint={tint} onDownload={onDownload} pending={downloadPending} />
          )}
          {url && <ExternalSourceLink url={url} tint={tint} label={doc.line?.site_name} />}
          <DocumentHomeLink shelf={doc.shelf} />
        </div>
        <div className="-me-1 ms-auto flex shrink-0 items-center gap-0.5" data-citation-copies="">
          <CopyCitationLinkButton
            citation={citation}
            iconOnly
            icon={<Link2 aria-hidden="true" className="size-3.5 pointer-coarse:size-4" />}
          />
          <CopySourceCitationButton citation={citation} iconOnly />
        </div>
      </div>
    </div>
  )
}
