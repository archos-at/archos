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

export interface SelectionDeleteOptions {
  selection: Pick<DocumentSelection, 'selectedIds' | 'exit'>
  scope: DocumentScope
  binMany: (documentIds: readonly string[]) => Promise<void>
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
  const count = selection.selectedIds.size
  const openDialog = useCallback(() => setOpen(true), [])
  const { exit, selectedIds } = selection

  const confirm = useCallback(() => {
    const ids = [...selectedIds]
    setOpen(false)
    exit()
    void binMany(ids)
  }, [selectedIds, exit, binMany])

  const description = erases
    ? t('bulkDelete.eraseConfirm', { count })
    : until
      ? t('bulkDelete.binConfirm', { count, date: formatCalendarDate(until, locale) })
      : t('bulkDelete.binConfirmUndated', { count })

  const entry = useMemo<ActionMenuItemEntry>(
    () => ({
      type: 'item',
      id: 'selection-delete',
      label: t('bulkDelete.menuItem', { count }),
      icon: Trash2,
      variant: 'destructive',
      onSelect: openDialog,
      testId: 'selection-menu-delete',
      attr: 'files-selection-delete',
    }),
    [t, count, openDialog]
  )

  return {
    entry,
    openDialog,
    dialog: (
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('bulkDelete.title', { count })}
        description={description}
        confirmLabel={t(erases ? 'bulkDelete.eraseConfirmAction' : 'bulkDelete.binConfirmAction')}
        cancelLabel={t('bulkDelete.cancel')}
        confirmTestId="selection-delete-confirm"
        onConfirm={confirm}
      />
    ),
  }
}
