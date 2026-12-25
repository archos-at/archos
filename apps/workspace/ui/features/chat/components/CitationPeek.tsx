'use client'

import { type FC } from 'react'
import Link from 'next/link'
import { CircleAlert, FolderOpen, Link2 } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { AsksYouChip } from '@/components/ui/asks-you-chip'
import { Chip } from '@/components/ui/chip'
import type { RevisionRef } from '@/lib/documents/revision-links'
import { EVIDENCE_INK } from '@/shared/cards/look'
import { passageInWords } from '@/lib/documents/passage-in-words'
import { isTextFileName } from '@/lib/documents/text-file-name'
import { refPage, type CitationRef, type CitedDocument } from '../lib/citations'
import { isPrecedent } from '../lib/precedent'
import { useCitedVersion, type CitedVersionState } from '../hooks/use-cited-version'
import { useOpenCurrentRevision } from '../hooks/use-open-current-revision'
import { useChatStore } from '../store'
import { CopySourceCitationButton } from './CopyCitation'
import { CopyCitationLinkButton } from './CopyCitationLink'
import { CitationPageThumbnail } from './CitationPageThumbnail'
import { CitationTitle } from './CitationTitle'
import { documentProjectId } from './source-preview/citation-label'
import {
  CitationCard,
  CitationOpenButton,
  ExternalSourceLink,
  LocusLine,
  PEEK_ACTION_CLASSES,
  PeekDownloadButton,
  SHEET_OPEN_CLASSES,
  WAY_ON,
  sameWords,
  type PeekPresentation,
} from './citation-card'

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
  presentation?: PeekPresentation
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

const DocumentHomeLink: FC<{ document: CitedDocument }> = ({ document }) => {
  const t = useTranslations(chatCopy)
  const projectId = documentProjectId(document, useChatStore((s) => s.projectId))
  const { shelf } = document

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
  const openCurrent = useOpenCurrentRevision(documentProjectId(citation.document, useChatStore((s) => s.projectId)))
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
    <CitationCard
      presentation={presentation}
      tint={tint}
      kind={kindLabel}
      tier={
        <>
          {laneLabel && <span className="text-xs font-medium text-muted-foreground">{laneLabel}</span>}
          <BindingStatusChip status={doc.bindingStatus} />
        </>
      }
      corner={<VersionMarker citation={citation} standing={standing} supersededBy={supersededBy} onOpen={onOpen} />}
      title={<CitationTitle pressedNumber={pressedNumber} document={doc} />}
      place={
        <>
          <SourceMeta citation={citation} standing={standing} supersededBy={supersededBy} />
          {sheet && supersededBy && (
            <p className="break-words text-xs text-muted-foreground" data-citation-replaced-by="">
              {supersededBy.filename}
            </p>
          )}
        </>
      }
      page={
        thumbnailDocumentId && thumbnailPage != null && regions && regions.length > 0 ? (
          <CitationPageThumbnail
            documentId={thumbnailDocumentId}
            page={thumbnailPage}
            regions={regions}
            color={EVIDENCE_INK}
            wide={sheet}
          />
        ) : null
      }
      binding={doc.bindingNote}
      words={snippet && passageInWords(doc.fileName, snippet)}
      isReading={citation.locus?.reading}
      notes={
        <>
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
        </>
      }
      actions={
        <>
          {onOpen && <CitationOpenButton tint={tint} onOpen={onOpen} className={sheet ? SHEET_OPEN_CLASSES : undefined} />}
          {onDownload && !onOpen && (
            <PeekDownloadButton tint={tint} onDownload={onDownload} pending={downloadPending} />
          )}
          {url && <ExternalSourceLink url={url} tint={tint} label={doc.line?.site_name} />}
          <DocumentHomeLink document={doc} />
        </>
      }
      tools={
        <div className="-me-1 ms-auto flex shrink-0 items-center gap-0.5" data-citation-copies="">
          <CopyCitationLinkButton
            citation={citation}
            iconOnly
            icon={<Link2 aria-hidden="true" className="size-3.5 pointer-coarse:size-4" />}
          />
          <CopySourceCitationButton citation={citation} iconOnly />
        </div>
      }
    />
  )
}
