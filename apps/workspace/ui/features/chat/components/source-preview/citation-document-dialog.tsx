'use client'

import { useState, type FC } from 'react'
import { Copy, Download, Link2, PanelRight, TextSearch } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { knowledgeCopy } from '@/i18n/namespaces/knowledge'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { DocumentSidePanel } from '@/components/ui/document-frame'
import { PdfViewerDialog } from '@/features/knowledge/components/pdf-viewer-dialog'
import { SimilarPassagesPanel } from '@/features/similar-passages/components/similar-passages-panel'
import { openedPassageView } from '@/features/similar-passages/components/similar-passages-dialog'
import {
  useSimilarPassagesViewer,
  type DocumentSrcOf,
  type SimilarPassagesLoader,
} from '@/features/similar-passages/lib/use-similar-passages'
import { SIMILAR_PASSAGE_TEXT_MIN, type SimilarSourceDocument } from '@/lib/similar-passages/types'
import type { SourceTint } from '@/lib/source-kinds'
import { citationViewerAction, runViewerActionNow, useViewerBesideChat } from '../../lib/viewer-actions'
import { toQuoteList } from '../../lib/source-citation'
import type { CitationLocus, CitationRef } from '../../lib/citations'
import { useChatStore } from '../../store'
import { useSourceCitationCopy } from '../CopyCitation'
import { useCitationLinkCopy } from '../CopyCitationLink'
import {
  asDownloadTarget,
  isImageTarget,
  isRenditionTarget,
  navigableLoci,
  type DocumentTarget,
} from './document-target'
import { useCitationDownload } from './use-citation-download'
import { useCitationStyles } from '../../hooks/use-citation-styles'
import { LocusList, LocusStepper } from './locus-list'
import { CitedPassageBox } from './cited-passage-box'
import { EVIDENCE_INK } from '@/shared/cards/look'

const LOCI_PANEL_ID = 'citation-loci'

export const CitationDocumentDialog: FC<{
  target: DocumentTarget
  citation?: CitationRef
  activeLocus?: CitationLocus
  onSelectLocus: (locus: CitationLocus) => void
  src?: string
  open: boolean
  onOpenChange: (open: boolean) => void
  similarFixtures?: { load: SimilarPassagesLoader; srcOf: DocumentSrcOf }
}> = ({ target, citation, activeLocus, onSelectLocus, src, open, onOpenChange, similarFixtures }) => {
  const t = useTranslations(chatCopy)
  const tKnowledge = useTranslations(knowledgeCopy)
  const styles = useCitationStyles()
  const copySource = useSourceCitationCopy()
  const copyLink = useCitationLinkCopy()
  const [lociOpen, setLociOpen] = useState(false)
  const projectId = useChatStore((s) => s.projectId)
  const headerSignal: SourceTint =
    citation?.document.tint ?? (target.document.type === 'base' ? 'law' : 'project')
  const page = activeLocus?.page ?? target.page
  const regions = activeLocus?.regions
  const passage = regions?.length ? undefined : (activeLocus?.snippet ?? target.snippet)
  const railLoci = citation ? navigableLoci(citation.document) : []
  const passageInRail =
    Boolean(activeLocus?.snippet) && railLoci.some((locus) => locus.key === activeLocus?.key)
  const shown: CitationRef | undefined = citation && {
    document: citation.document,
    locus: activeLocus,
  }
  const rendition = isRenditionTarget(target)
  const { isDownloading, download } = useCitationDownload(
    rendition ? asDownloadTarget(target) : null
  )

  const similar = useSimilarPassagesViewer()
  const sourceDocument: SimilarSourceDocument =
    target.document.type === 'stored'
      ? { kind: 'stored', documentId: target.document.id }
      : { kind: 'base', fileName: target.document.fileName }
  const findSimilar = (text: string, passagePage: number | null, cited: boolean): void =>
    similar.start({ document: sourceDocument, passage: { text, page: passagePage, cited }, projectId })
  const citedSearchable = !!passage && passage.trim().length >= SIMILAR_PASSAGE_TEXT_MIN
  const closeDialog = (next: boolean): void => {
    if (!next) similar.close()
    onOpenChange(next)
  }
  const besideChat = useViewerBesideChat()
  const beside =
    besideChat && target.document.type === 'stored' && target.document.shelf !== 'session' ? target.document : null
  const openBeside = async (): Promise<void> => {
    if (!beside) return
    const result = await runViewerActionNow(
      citationViewerAction({
        documentId: beside.id,
        documentName: beside.filename,
        page: page ?? null,
        passage,
        regions,
      })
    )
    if (result.outcome === 'shown') closeDialog(false)
    else if (result.outcome !== 'superseded')
      toast.error(t(result.outcome === 'refused' ? `viewerActions.refused.${result.reason}` : 'viewerActions.status.failed'))
  }
  const similarRail = similar.request && (
    <SimilarPassagesPanel
      request={similar.request}
      opened={similar.opened}
      onOpen={similar.open}
      onBackToSource={similar.backToSource}
      onClose={similar.close}
      load={similarFixtures?.load}
    />
  )

  const openedView = similar.opened ? openedPassageView(similar.opened, similarFixtures?.srcOf) : null

  const menu: ActionMenuEntry[] = [
    ...(shown
      ? [
          {
            type: 'item' as const,
            id: 'copy-citation',
            label: t('answerSources.copyCitation'),
            icon: Copy,
            onSelect: () => void copySource(shown, () => toast.success(t('answerSources.citationCopied'))),
            attr: 'citation-copy',
          },
          {
            type: 'item' as const,
            id: 'copy-link',
            label: t('citationPeek.copyLink'),
            icon: Link2,
            onSelect: () => void copyLink(shown, () => toast.success(t('citationPeek.linkCopied'))),
            attr: 'citation-copy-link',
          },
        ]
      : []),
    ...(citedSearchable
      ? [
          {
            type: 'item' as const,
            id: 'find-similar',
            label: tKnowledge('similar.action'),
            hint: tKnowledge('similar.forPassage'),
            icon: TextSearch,
            onSelect: () => {
              if (passage) findSimilar(passage, page ?? null, true)
            },
            testId: 'citation-find-similar',
            attr: 'citation-find-similar',
          },
        ]
      : []),
    ...(beside
      ? [
          {
            type: 'item' as const,
            id: 'open-beside',
            label: t('sourcePreview.openBesideChat'),
            icon: PanelRight,
            onSelect: () => void openBeside(),
            attr: 'chat-open-beside',
          },
        ]
      : []),
    ...(rendition
      ? [
          {
            type: 'item' as const,
            id: 'download-original',
            label: t('sourcePreview.downloadOriginal'),
            hint: t('sourcePreview.renditionNote'),
            icon: Download,
            disabled: isDownloading,
            onSelect: () => void download(),
            testId: 'citation-download-original',
            attr: 'citation-download-original',
          },
        ]
      : []),
  ]

  return (
    <PdfViewerDialog
      open={open}
      onOpenChange={closeDialog}
      fileName={
        target.document.type === 'base' ? target.document.fileName : target.document.filename
      }
      page={page ?? null}
      title={target.title}
      src={src}
      isImage={isImageTarget(target)}
      highlight={passage}
      regions={openedView ? undefined : regions}
      highlightColor={!openedView && regions?.length ? EVIDENCE_INK : `var(--source-${headerSignal})`}
      quoteFormat={
        citation && !openedView
          ? ({ text, page: quotedPage }) =>
              toQuoteList(
                [
                  {
                    document: citation.document,
                    locus: { key: 'selection', page: quotedPage, snippet: text, isCited: true },
                  },
                ],
                new Date(),
                styles
              )
          : undefined
      }
      onFindSimilar={
        openedView ? undefined : ({ text, page: selectedPage }) => findSimilar(text, selectedPage, false)
      }
      description={rendition ? t('sourcePreview.renditionNote') : undefined}
      toolbarLead={
        !openedView &&
        citation &&
        railLoci.length > 1 && (
          <LocusStepper
            document={citation.document}
            activeKey={activeLocus?.key}
            onSelect={onSelectLocus}
            listOpen={lociOpen}
            listId={LOCI_PANEL_ID}
            onToggleList={() => setLociOpen((was) => !was)}
          />
        )
      }
      menu={openedView ? [] : menu}
      aside={({ wide }) =>
        similarRail ||
        (citation && lociOpen && railLoci.length > 1 && (
          <DocumentSidePanel
            id={LOCI_PANEL_ID}
            side={wide}
            label={t('citationPeek.lociAria')}
            heading={t('citationPeek.loci')}
            onClose={() => setLociOpen(false)}
            closeLabel={t('citationPeek.closeLoci')}
            testId="citation-loci"
          >
            <LocusList
              document={citation.document}
              activeKey={activeLocus?.key}
              onSelect={(locus) => {
                onSelectLocus(locus)
                if (!wide) setLociOpen(false)
              }}
            />
          </DocumentSidePanel>
        ))
      }
      {...openedView}
    >
      {!openedView && passage && !passageInRail && (
        <CitedPassageBox snippet={passage} signal={headerSignal} reading={activeLocus?.snippet ? activeLocus.reading : undefined} />
      )}
    </PdfViewerDialog>
  )
}
