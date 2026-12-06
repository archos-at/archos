'use client'

import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DesktopLayoutOnly } from '@/components/ui/layout-only'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { FolderTree, type FolderTreeProps } from './folder-tree'

export function FolderTreeToggle({ shown, onShownChange }: { shown: boolean; onShownChange: (next: boolean) => void }) {
  const t = useTranslations(filesCopy)
  const label = t(shown ? 'folders.treeHide' : 'folders.treeShow')
  const Glyph = shown ? PanelLeftClose : PanelLeftOpen
  return (
    <DesktopLayoutOnly as="span">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={label}
            aria-pressed={shown}
            onClick={() => onShownChange(!shown)}
            data-attr="files-tree-column"
            data-testid="folder-tree-toggle"
          >
            <Glyph aria-hidden />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </DesktopLayoutOnly>
  )
}

export function FolderTreeColumn({ shown, ...props }: FolderTreeProps & { shown: boolean }) {
  if (!shown || props.folderNav.folders.length === 0) return null
  return (
    <DesktopLayoutOnly>
      <div className="scroll-fade-bottom min-h-0 w-60 shrink-0 overflow-y-auto py-4 pl-4 pr-2" data-testid="folder-tree-column">
        <FolderTree {...props} />
      </div>
    </DesktopLayoutOnly>
  )
}
