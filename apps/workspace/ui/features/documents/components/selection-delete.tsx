'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Trash2 } from 'lucide-react'
import type { ActionMenuItemEntry } from '@/components/ui/action-menu'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useLocale, useTranslations } from '@/i18n'
import { fileServerCopy } from '@/i18n/namespaces/file-server'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatDate } from '@/lib/format'
import { fetchDocumentBinTerms } from '@/lib/projects/document-bin-runs/client'
import { useServerLinked } from './newer-on-server'
import type { DocumentSelection } from '../hooks/use-document-selection'
import { folderIdsOf, type SelectionKey } from '../lib/selection-key'

export interface SelectionDeleteOptions {
  selection: Pick<DocumentSelection, 'selectedKeys' | 'exit'>
  binMany: (keys: readonly SelectionKey[]) => Promise<void>
  mayWriteFolder?: (folderId: string) => boolean
}

export interface SelectionDelete {
  entry: ActionMenuItemEntry
  openDialog: () => void
  dialog: ReactNode
}

export function useRestorableUntil(asking: boolean): string | null {
  const [until, setUntil] = useState<string | null>(null)
  useEffect(() => {
    if (!asking) return
    let current = true
    fetchDocumentBinTerms()
      .then((terms) => {
        if (current) setUntil(terms.restorableUntil)
      })
      .catch(() => undefined)
    return () => {
      current = false
    }
  }, [asking])
  return until
}

export function useSelectionDelete({ selection, binMany, mayWriteFolder }: SelectionDeleteOptions): SelectionDelete {
  const t = useTranslations(filesCopy)
  const tServer = useTranslations(fileServerCopy)
  const onServer = useServerLinked()
  const { locale } = useLocale()
  const [open, setOpen] = useState(false)
  const until = useRestorableUntil(open)
  const count = selection.selectedKeys.size
  const openDialog = useCallback(() => setOpen(true), [])
  const { exit, selectedKeys } = selection
  const folderIds = folderIdsOf(selectedKeys)
  const copy = folderIds.length > 0 ? 'bulkDelete.mixed' : 'bulkDelete'
  const readOnly = mayWriteFolder ? folderIds.filter((id) => !mayWriteFolder(id)).length : 0

  const confirm = useCallback(() => {
    const keys = [...selectedKeys]
    setOpen(false)
    exit()
    void binMany(keys)
  }, [selectedKeys, exit, binMany])

  const binCopy = until
    ? t(`${copy}.binConfirm`, { count, date: formatDate(until, locale) })
    : t(`${copy}.binConfirmUndated`, { count })
  const description = [binCopy, readOnly > 0 && t('bulkDelete.readOnlyStay', { count: readOnly }), onServer && tServer('place.deletedCopies')].filter(Boolean).join(' ')

  const entry = useMemo<ActionMenuItemEntry>(
    () => ({
      type: 'item',
      id: 'selection-delete',
      label: t(`${copy}.menuItem`, { count }),
      icon: Trash2,
      variant: 'destructive',
      onSelect: openDialog,
      testId: 'selection-menu-delete',
      attr: 'files-selection-delete',
    }),
    [t, copy, count, openDialog]
  )

  return {
    entry,
    openDialog,
    dialog: (
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t(`${copy}.title`, { count })}
        description={description}
        confirmLabel={t('bulkDelete.binConfirmAction')}
        cancelLabel={t('bulkDelete.cancel')}
        confirmTestId="selection-delete-confirm"
        onConfirm={confirm}
      />
    ),
  }
}
