'use client'

import { type ReactNode, useState } from 'react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { FolderDeleteConfirm } from '../hooks/use-folder-tree'

export function FolderDeleteConfirmDialog({ ask }: { ask: FolderDeleteConfirm | null }): ReactNode {
  const t = useTranslations(filesCopy)
  const [asked, setAsked] = useState(ask)
  if (ask && ask !== asked) setAsked(ask)
  const [title, ...rest] = (asked?.question ?? '').split('\n\n')
  return (
    <ConfirmDialog
      open={ask !== null}
      onOpenChange={(open) => {
        if (!open) ask?.cancel()
      }}
      title={title ?? ''}
      description={rest.length > 0 ? rest.join('\n\n') : undefined}
      confirmLabel={t(asked?.toBin ? 'workspace.binFolderConfirmAction' : 'workspace.deleteFolderConfirmAction')}
      cancelLabel={t('workspace.deleteFolderConfirmCancel')}
      onConfirm={() => ask?.confirm()}
      confirmTestId="folder-delete-confirm"
    />
  )
}
