'use client'

import type { JSX } from 'react'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useRestorableUntil } from '@/features/documents'
import { useNumberFormats } from '@/hooks/use-number-formats'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import type { CopiesToDelete } from '@/lib/file-server/wire'
import { formatDate } from '@/lib/format'
import { howManyToDelete } from '../lib/copies-to-delete'

export interface DeleteCopiesDialogProps {
  copies: CopiesToDelete
  open: boolean
  onClose: () => void
  onConfirm: () => void
}

/** Says how many files of which projects go, and what stays, before anything does. */
export function DeleteCopiesDialog({ copies, open, onClose, onConfirm }: DeleteCopiesDialogProps): JSX.Element {
  const t = useTranslations(fileServerCopy)
  const { locale } = useLocale()
  const { count } = useNumberFormats(locale)
  const until = useRestorableUntil(open)
  const total = howManyToDelete(copies)
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      icon={null}
      title={t('copies.delete.title', { count: total, formatted: count(total) })}
      description={until ? t('copies.delete.restorable', { date: formatDate(until, locale) }) : t('copies.delete.restorableUndated')}
      confirmLabel={t('copies.delete.confirm')}
      cancelLabel={t('copies.delete.cancel')}
      onConfirm={onConfirm}
      confirmTestId="file-server-copies-delete-confirm"
    >
      <ul className="text-foreground my-3 flex max-h-[30dvh] flex-col gap-1.5 overflow-y-auto overscroll-contain" data-testid="file-server-copies-delete-projects">
        {copies.projects.map(({ projectId, projectName, documentIds }) => (
          <li key={projectId} className="flex justify-between gap-4">
            <span className="min-w-0 [overflow-wrap:anywhere]">{projectName}</span>
            <span className="text-muted-foreground tabular-nums">{count(documentIds.length)}</span>
          </li>
        ))}
      </ul>
      <p data-testid="file-server-copies-delete-stays">{copies.stay > 0 ? t('copies.delete.staysToo', { count: copies.stay, formatted: count(copies.stay) }) : t('copies.delete.stays')}</p>
    </ConfirmDialog>
  )
}
