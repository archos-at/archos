'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { CheckSquare, FolderPlus, NotebookText } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { pagesCopy } from '@/i18n/namespaces/pages'
import type { NewPage } from '@/hooks/use-new-page-offer'
import { NewFolderDialog } from './new-folder-dialog'

export function usePhoneRootTools({
  active,
  newPage,
  onStartSelection,
  onCreateFolder,
}: {
  active: boolean
  newPage?: NewPage
  onStartSelection?: () => void
  onCreateFolder?: (name: string) => Promise<boolean>
}): { entries: ActionMenuEntry[]; dialog: JSX.Element | null } {
  const t = useTranslations(filesCopy)
  const tPages = useTranslations(pagesCopy)
  const [open, setOpen] = useState(false)
  if (!active) return { entries: [], dialog: null }
  const entries: ActionMenuEntry[] = [
    ...(newPage
      ? [
          {
            type: 'item' as const,
            id: 'new-page',
            label: tPages('create'),
            icon: NotebookText,
            disabled: newPage.creating,
            onSelect: () => void newPage.create(),
            testId: 'files-tools-new-page',
            attr: 'files-tools-new-page',
          },
        ]
      : []),
    ...(onStartSelection
      ? [{ type: 'item' as const, id: 'select', label: t('selection.start'), icon: CheckSquare, onSelect: onStartSelection, testId: 'selection-start' }]
      : []),
    ...(onCreateFolder
      ? [{ type: 'item' as const, id: 'new-folder', label: t('folders.newFolder'), icon: FolderPlus, onSelect: () => setOpen(true), testId: 'files-new-folder' }]
      : []),
  ]
  const dialog = onCreateFolder ? <NewFolderDialog open={open} onOpenChange={setOpen} onCreate={onCreateFolder} /> : null
  return { entries, dialog }
}
