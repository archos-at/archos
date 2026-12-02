'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Trash2 } from 'lucide-react'
import type { ActionMenuItemEntry } from '@/components/ui/action-menu'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatCalendarDate } from '@/lib/format'
import { fetchDocumentBinTerms } from '@/lib/projects/document-bin-runs/client'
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
    ? t(`${copy}.binConfirm`, { count, date: formatCalendarDate(until, locale) })
    : t(`${copy}.binConfirmUndated`, { count })
  const description = readOnly > 0 ? `${binCopy} ${t('bulkDelete.readOnlyStay', { count: readOnly })}` : binCopy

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
