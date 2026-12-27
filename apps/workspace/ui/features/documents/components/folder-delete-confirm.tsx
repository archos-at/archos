'use client'

import type { ReactNode } from 'react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { FolderDeleteConfirm } from '../hooks/use-folder-tree'

export function FolderDeleteConfirmDialog({ ask }: { ask: FolderDeleteConfirm | null }): ReactNode {
  const t = useTranslations(filesCopy)
  const [title, ...rest] = (ask?.question ?? '').split('\n\n')
  return (
    <ConfirmDialog
      open={ask !== null}
      onOpenChange={(open) => {
        if (!open) ask?.answer(false)
      }}
      title={title ?? ''}
      description={rest.length > 0 ? rest.join('\n\n') : undefined}
      confirmLabel={t(ask?.toBin ? 'workspace.binFolderConfirmAction' : 'workspace.deleteFolderConfirmAction')}
      cancelLabel={t('workspace.deleteFolderConfirmCancel')}
      onConfirm={() => ask?.answer(true)}
      confirmTestId="folder-delete-confirm"
    />
  )
}
