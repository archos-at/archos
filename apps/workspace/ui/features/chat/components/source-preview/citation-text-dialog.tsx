'use client'

import type { FC } from 'react'
import { Download, MoreHorizontal, X } from 'lucide-react'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import {
  DOCUMENT_DIALOG_FRAME,
  DOCUMENT_FRAME_ROOT,
  DOCUMENT_HEADER_ICON,
  DOCUMENT_HEADER_NAME,
  DocumentHeader,
} from '@/components/ui/document-frame'
import { InsetStage } from '@/components/ui/inset-stage'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { FileTextPage } from '@/features/documents/chat-card-parts'
import { useBackCloses } from '@/hooks/use-back-closes'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { commonCopy } from '@/i18n/namespaces/common'
import { filesCopy } from '@/i18n/namespaces/files'
import { knowledgeCopy } from '@/i18n/namespaces/knowledge'
import type { DocumentText } from '@/lib/documents/text-client'
import type { SourceTint } from '@/lib/source-kinds'
import { cn } from '@/lib/utils'
import { mimeTypeForFileName } from '@/shared/config/file-upload'
import { passageInWords } from '@/lib/documents/text-source'
import type { CitationLocus, CitationRef } from '../../lib/citations'
import { CitedPassageBox } from './cited-passage-box'
import { asDownloadTarget, type DocumentTarget } from './document-target'
import { useBesideChatEntries, useCitationCopyEntries } from './use-citation-dialog-entries'
import { useCitationDownload } from './use-citation-download'

export const CitationTextDialog: FC<{
  target: DocumentTarget
  citation?: CitationRef
  activeLocus?: CitationLocus
  text: DocumentText
  onClose: () => void
}> = ({ target, citation, activeLocus, text, onClose }) => {
  const t = useTranslations(chatCopy)
  const tCommon = useTranslations(commonCopy)
  const tFiles = useTranslations(filesCopy)
  const tKnowledge = useTranslations(knowledgeCopy)
  useBackCloses(true, onClose)
  const { document } = target
  const fileName = document.type === 'stored' ? document.filename : document.fileName
  const contentType = document.type === 'stored' ? document.contentType : mimeTypeForFileName(fileName)
  const passage = activeLocus?.snippet ?? target.snippet
  const signal: SourceTint = citation?.document.tint ?? (document.type === 'base' ? 'law' : 'project')
  const downloadTarget = asDownloadTarget(target)
  const { isDownloading, download } = useCitationDownload(downloadTarget)
  const copyEntries = useCitationCopyEntries(citation && { document: citation.document, locus: activeLocus })
  const besideEntries = useBesideChatEntries(target, { page: null, passage }, onClose)
  const entries: ActionMenuEntry[] = [
    ...copyEntries,
    ...besideEntries,
    ...(downloadTarget
      ? [
          {
            type: 'item' as const,
            id: 'download-original',
            label: t('sourcePreview.downloadOriginal'),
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
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent mobilePresentation="none" showCloseButton={false} data-testid="citation-text-dialog" className={DOCUMENT_DIALOG_FRAME}>
        <div className={DOCUMENT_FRAME_ROOT}>
          <DocumentHeader>
            <DialogTitle className={cn(DOCUMENT_HEADER_NAME, 'flex flex-1 leading-normal')}>
              <MiddleTruncate text={target.title || fileName} />
            </DialogTitle>
            {entries.length > 0 && (
              <ActionMenu
                mode="dropdown"
                entries={entries}
                align="end"
                trigger={
                  <Button
                    type="button"
                    variant="secondary"
                    size="icon"
                    className={DOCUMENT_HEADER_ICON}
                    aria-label={tKnowledge('viewer.actions', { name: target.title || fileName })}
                    title={tKnowledge('viewer.actionsMenu')}
                    data-testid="citation-text-actions"
                  >
                    <MoreHorizontal className="size-4" aria-hidden />
                  </Button>
                }
              />
            )}
            <DialogClose asChild>
              <Button variant="ghost" size="icon" className={DOCUMENT_HEADER_ICON} aria-label={tCommon('actions.close')} data-testid="citation-text-close">
                <X className="size-4" aria-hidden />
              </Button>
            </DialogClose>
          </DocumentHeader>
          <DialogDescription className="sr-only">{tKnowledge('viewer.description')}</DialogDescription>
          {passage && (
            <div className="shrink-0 px-4 pb-2.5 @max-sm:px-3">
              <CitedPassageBox snippet={passageInWords(fileName, passage)} signal={signal} reading={activeLocus?.snippet ? activeLocus.reading : undefined} />
            </div>
          )}
          <InsetStage className="min-h-0 w-full flex-1 overflow-auto overscroll-contain p-3">
            <FileTextPage
              text={text.text}
              truncated={text.truncated}
              contentType={contentType}
              truncatedLabel={tFiles('preview.textTruncated')}
              className="mx-auto"
            />
          </InsetStage>
        </div>
      </DialogContent>
    </Dialog>
  )
}
