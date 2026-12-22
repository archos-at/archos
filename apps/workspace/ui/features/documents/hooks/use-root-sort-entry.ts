'use client'

import { useCallback, useMemo, useState } from 'react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { RootSortShelf } from '@/lib/filing/root-sort-types'
import type { FileShelf } from '../lib/file-shelf'
import { useRootSortParam } from './use-root-sort-param'

export function useRootSortEntry(shelf: FileShelf, mayRootSort: boolean, topLevelOccupied: boolean) {
  const t = useTranslations(filesCopy)
  const [rootSortOpen, setRootSortOpen] = useState(false)
  const rootSortShelf = useMemo<RootSortShelf>(
    () => (shelf.projectId ? { kind: 'project', projectId: shelf.projectId } : { kind: 'office_shelf' }),
    [shelf.projectId]
  )
  const openRootSort = useCallback(() => setRootSortOpen(true), [])
  useRootSortParam(mayRootSort, openRootSort)
  const advancedEntries: ActionMenuEntry[] | undefined = mayRootSort && topLevelOccupied
    ? [
        { type: 'label', label: t('rootSort.advanced') },
        { type: 'item', id: 'root-sort', label: t('rootSort.menuItem'), onSelect: openRootSort, testId: 'root-sort-trigger' },
      ]
    : undefined
  return { mayRootSort, rootSortShelf, rootSortOpen, setRootSortOpen, advancedEntries }
}
