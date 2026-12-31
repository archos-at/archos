'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { DOCUMENT_DIALOG_FRAME } from '@/components/ui/document-frame'
import { WhileOpen } from '@/components/ui/while-open'
import { documentTitle } from '@/lib/documents/display-name'
import type { DocumentScope } from './document-actions'
import type { FileItem } from './project-file-workspace'
import { hasOwnEscape } from './review/composer'
import { DocumentView, type DocumentViewHandle } from './document-view/document-view'

interface FilePreviewDialogProps {
  file: FileItem | null
  onClose: () => void
  projectId?: string
  projectName?: string
  canManage?: boolean
  scope?: DocumentScope
  canCollaborate?: boolean
}

export function FilePreviewDialog({
  file,
  onClose,
  projectId,
  projectName,
  canManage,
  scope = 'files',
  canCollaborate,
}: FilePreviewDialogProps) {
  const t = useTranslations(filesCopy)

  const openerRef = useRef<HTMLElement | null>(null)
  const view = useRef<DocumentViewHandle | null>(null)
  const isOpen = file !== null

  useEffect(() => {
    if (isOpen) {
      const active = document.activeElement
      openerRef.current = active instanceof HTMLElement && active !== document.body ? active : null
    }
  }, [isOpen])

  return (
    <WhileOpen value={file}>
      {(file, open) => (
        <Dialog open={open} onOpenChange={(open) => !open && onClose()}>
          <DialogContent
            className={DOCUMENT_DIALOG_FRAME}
            mobilePresentation="none"
            showCloseButton={false}
            onEscapeKeyDown={(event) => {
              if (hasOwnEscape(event.target) || view.current?.stepBack()) event.preventDefault()
            }}
            onOpenAutoFocus={(event) => {
              event.preventDefault()
              ;(event.currentTarget as HTMLElement | null)?.focus()
            }}
            onCloseAutoFocus={(event) => {
              const opener = openerRef.current
              if (!opener?.isConnected) return
              event.preventDefault()
              opener.focus()
            }}
          >
            <DialogTitle className="sr-only">
              {t('preview.dialogLabel', { name: documentTitle(file) })}
            </DialogTitle>

            <DocumentView
              ref={view}
              file={file}
              placement="page"
              projectId={projectId}
              projectName={projectName}
              canManage={canManage}
              scope={scope}
              onClose={onClose}
              canCollaborate={canCollaborate}
            />
          </DialogContent>
        </Dialog>
      )}
    </WhileOpen>
  )
}
