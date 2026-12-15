'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { documentDisplayName } from '@/lib/documents/display-name'
import type { DocumentScope } from './document-actions'
import type { FileItem } from './project-file-workspace'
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
    <Dialog open={file !== null} onOpenChange={(open) => !open && onClose()}>
      {file && (
        <DialogContent
          className="flex h-dvh max-h-dvh w-full max-w-full flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-[85dvh] sm:max-h-[85dvh] sm:max-w-[960px] sm:rounded-overlay phone:inset-0 phone:h-dvh phone:max-h-dvh phone:max-w-none phone:translate-x-0 phone:translate-y-0 phone:rounded-none phone:border-0"
          mobilePresentation="none"
          showCloseButton={false}
          onEscapeKeyDown={(event) => {
            if (view.current?.stepBack()) event.preventDefault()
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
            {t('preview.dialogLabel', { name: documentDisplayName(file) })}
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
      )}
    </Dialog>
  )
}
