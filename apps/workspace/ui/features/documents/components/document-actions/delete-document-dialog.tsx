'use client'

import type { JSX } from 'react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { filesCopy } from '@/i18n/namespaces/files'
import { useServerLinked } from '../newer-on-server'
import type { DocumentActions } from './use-document-actions'
import { DOCUMENT_SCOPE_COPY, type DocumentScope } from './document-scope'

export interface DeleteDocumentDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  scope: DocumentScope
  actions: Pick<DocumentActions, 'name' | 'isDeleting' | 'erases' | 'remove'>
  onCloseAutoFocus?: (event: Event) => void
}

export function DeleteDocumentDialog({ open, onOpenChange, scope, actions, onCloseAutoFocus }: DeleteDocumentDialogProps): JSX.Element {
  const t = useTranslations(DOCUMENT_SCOPE_COPY[scope])
  const tFiles = useTranslations(filesCopy)
  const tServer = useTranslations(fileServerCopy)
  const onServer = useServerLinked()
  const heldFile = actions.erases
  const busyLabel = heldFile ? tFiles('erase.deleting') : t('delete.deleting')
  const confirmLabel = heldFile ? tFiles('erase.confirmAction') : t('delete.confirmAction')
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title={heldFile ? tFiles('erase.title', { name: actions.name }) : t('delete.title', { name: actions.name })}
      description={heldFile ? tFiles('erase.confirm') : scope === 'personal' ? tFiles('personalShelf.binConfirm') : `${t('delete.confirm')}${onServer ? ` ${tServer('place.deletedCopy')}` : ''}`}
      confirmLabel={actions.isDeleting ? busyLabel : confirmLabel}
      cancelLabel={t('delete.cancel')}
      pending={actions.isDeleting}
      confirmTestId="document-delete-confirm"
      onCloseAutoFocus={onCloseAutoFocus}
      onConfirm={async () => {
        if (await actions.remove()) onOpenChange(false)
      }}
    />
  )
}
