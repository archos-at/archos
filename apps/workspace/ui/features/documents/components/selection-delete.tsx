'use client'

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Trash2 } from 'lucide-react'
import type { ActionMenuItemEntry } from '@/components/ui/action-menu'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { formatCalendarDate } from '@/lib/format'
import { fetchDocumentBinTerms } from '@/lib/projects/document-bin-runs/client'
import { scopeHasBin, type DocumentScope } from './document-actions/document-scope'
import type { DocumentSelection } from '../hooks/use-document-selection'
import { folderIdsOf, type SelectionKey } from '../lib/selection-key'

export interface SelectionDeleteOptions {
  selection: Pick<DocumentSelection, 'selectedKeys' | 'exit'>
  scope: DocumentScope
  binMany: (keys: readonly SelectionKey[]) => Promise<void>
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

export function useSelectionDelete({ selection, scope, binMany }: SelectionDeleteOptions): SelectionDelete {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const [open, setOpen] = useState(false)
  const erases = !scopeHasBin(scope)
  const until = useRestorableUntil(open && !erases)
  const count = selection.selectedKeys.size
  const openDialog = useCallback(() => setOpen(true), [])
  const { exit, selectedKeys } = selection
  const copy = folderIdsOf(selectedKeys).length > 0 ? 'bulkDelete.mixed' : 'bulkDelete'

  const confirm = useCallback(() => {
    const keys = [...selectedKeys]
    setOpen(false)
    exit()
    void binMany(keys)
  }, [selectedKeys, exit, binMany])

  const description = erases
    ? t(`${copy}.eraseConfirm`, { count })
    : until
      ? t(`${copy}.binConfirm`, { count, date: formatCalendarDate(until, locale) })
      : t(`${copy}.binConfirmUndated`, { count })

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
        confirmLabel={t(erases ? 'bulkDelete.eraseConfirmAction' : 'bulkDelete.binConfirmAction')}
        cancelLabel={t('bulkDelete.cancel')}
        confirmTestId="selection-delete-confirm"
        onConfirm={confirm}
      />
    ),
  }
}
