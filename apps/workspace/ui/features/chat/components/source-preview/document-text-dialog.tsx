'use client'

import type { FC, ReactNode } from 'react'
import { MoreHorizontal, X } from 'lucide-react'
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
import { commonCopy } from '@/i18n/namespaces/common'
import { filesCopy } from '@/i18n/namespaces/files'
import { knowledgeCopy } from '@/i18n/namespaces/knowledge'
import type { DocumentText } from '@/lib/documents/text-client'
import { cn } from '@/lib/utils'

export const DocumentTextDialog: FC<{
  open?: boolean
  title: string
  text: DocumentText
  contentType: string | null
  entries: ActionMenuEntry[]
  above?: ReactNode
  onClose: () => void
}> = ({ open = true, title, text, contentType, entries, above, onClose }) => {
  const tCommon = useTranslations(commonCopy)
  const tFiles = useTranslations(filesCopy)
  const tKnowledge = useTranslations(knowledgeCopy)
  useBackCloses(open, onClose)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent mobilePresentation="none" showCloseButton={false} data-testid="citation-text-dialog" className={DOCUMENT_DIALOG_FRAME}>
        <div className={DOCUMENT_FRAME_ROOT}>
          <DocumentHeader>
            <DialogTitle className={cn(DOCUMENT_HEADER_NAME, 'flex flex-1 leading-normal')}>
              <MiddleTruncate text={title} />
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
                    aria-label={tKnowledge('viewer.actions', { name: title })}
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
          {above && <div className="shrink-0 px-4 pb-2.5 @max-sm:px-3">{above}</div>}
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
