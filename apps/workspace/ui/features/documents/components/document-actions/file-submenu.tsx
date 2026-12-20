'use client'

import type { JSX } from 'react'
import { FileText } from 'lucide-react'
import { DropdownMenuEntries, type ActionMenuEntry } from '@/components/ui/action-menu'
import { DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '@/components/ui/dropdown-menu'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'

/** The file's own actions, the head's ⋯ one step down: the last line of every right-click in the file view. */
export function FileSubmenu({ entries }: { entries: readonly ActionMenuEntry[] }): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger data-testid="sheet-menu-file" data-attr="sheet-menu-file">
        <FileText aria-hidden />
        {t('review.menu.file')}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-64">
        <DropdownMenuEntries entries={entries} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
