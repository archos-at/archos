'use client'

import { DesktopLayoutOnly } from '@/components/ui/layout-only'
import { FolderTree, type FolderTreeProps } from './folder-tree'

export function FolderTreeColumn({ shown, ...props }: FolderTreeProps & { shown: boolean }) {
  if (!shown || props.folderNav.folders.length === 0) return null
  return (
    <DesktopLayoutOnly>
      <div className="arrives scroll-fade-bottom min-h-0 w-60 shrink-0 overflow-y-auto py-4 pl-4 pr-2" data-testid="folder-tree-column">
        <FolderTree {...props} />
      </div>
    </DesktopLayoutOnly>
  )
}
