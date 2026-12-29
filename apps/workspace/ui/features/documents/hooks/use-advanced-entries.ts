'use client'

import { useCallback, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { FolderInput, ListTodo } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { RootSortShelf } from '@/lib/filing/root-sort-types'
import type { FileShelf } from '../lib/file-shelf'
import { useRootSortParam } from './use-root-sort-param'

export function useAdvancedEntries(shelf: FileShelf, mayRootSort: boolean, topLevelOccupied: boolean) {
  const t = useTranslations(filesCopy)
  const router = useRouter()
  const [rootSortOpen, setRootSortOpen] = useState(false)
  const rootSortShelf = useMemo<RootSortShelf>(
    () => (shelf.projectId ? { kind: 'project', projectId: shelf.projectId } : { kind: 'office_shelf' }),
    [shelf.projectId]
  )
  const openRootSort = useCallback(() => setRootSortOpen(true), [])
  useRootSortParam(mayRootSort, openRootSort)
  const advanced: ActionMenuEntry[] = []
  if (shelf.source === 'project' && shelf.projectId) {
    const openPointsHref = `/app/projects/${encodeURIComponent(shelf.projectId)}/open-points`
    advanced.push({
      type: 'item',
      id: 'open-points',
      label: t('rootSort.openPoints'),
      icon: ListTodo,
      onSelect: () => router.push(openPointsHref),
      testId: 'files-open-points',
      attr: 'files-open-points',
    })
  }
  if (mayRootSort && topLevelOccupied) {
    advanced.push({ type: 'item', id: 'root-sort', label: t('rootSort.menuItem'), icon: FolderInput, onSelect: openRootSort, testId: 'root-sort-trigger' })
  }
  const advancedEntries: ActionMenuEntry[] = advanced.length > 0 ? [{ type: 'label', label: t('rootSort.advanced') }, ...advanced] : []
  return { mayRootSort, rootSortShelf, rootSortOpen, setRootSortOpen, advancedEntries }
}
