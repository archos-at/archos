'use client'

import type { JSX } from 'react'
import { ChevronRight, Ellipsis, Folder } from 'lucide-react'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { SectionLabel } from '@/components/ui/section-label'
import { FileGrid, FileTileBody, FOLDER_GRID, FOLDER_WELL, FolderCardFrame, FolderName, RovingGrid, TileShell } from '@/features/documents'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { CLAUSE_JOIN } from '@/lib/format'
import type { DecisionFolder } from '@/lib/project-decisions/wire'
import { cn } from '@/lib/utils'
import { sizeOf } from '../lib/folders'

export function useFolderCount(): (folder: DecisionFolder) => string {
  const t = useTranslations(decisionsCopy)
  return (folder) => {
    const { holds, unconfirmed, open } = folder
    if (sizeOf(folder) === 0) return ''
    if (unconfirmed + open === 0) return t('folders.count', { count: holds })
    return [holds > 0 && t('folders.holds', { count: holds }), unconfirmed > 0 && t('folders.unconfirmed', { count: unconfirmed }), open > 0 && t('folders.open', { count: open })].filter(Boolean).join(CLAUSE_JOIN)
  }
}

interface FoldersProps {
  phone: boolean
  folders: readonly DecisionFolder[]
  onOpen: (name: string) => void
  /** Null where the reader may not rename. */
  onRename: ((folder: DecisionFolder) => void) | null
}

/** The folders of the log, on the same sheets and rows as the folders of the files. */
export function DecisionFolders({ phone, folders, onOpen, onRename }: FoldersProps): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const counted = useFolderCount()
  const menu = (folder: DecisionFolder): JSX.Element | null =>
    onRename && (
      <ActionMenu
        mode="dropdown"
        subject={folder.name}
        entries={[{ type: 'item', id: 'rename', label: t('folders.rename'), onSelect: () => onRename(folder), movesFocus: true, testId: 'decision-folder-rename', attr: 'decision-folder-rename' }]}
        trigger={
          <Button variant="ghost" size="icon" className="relative z-[1] shrink-0" aria-label={t('folders.menu', { name: folder.name })} data-testid="decision-folder-menu" data-attr="decision-folder-menu">
            <Ellipsis aria-hidden />
          </Button>
        }
      />
    )
  if (phone)
    return (
      <ul className="flex flex-col" data-testid="decision-folders">
        {folders.map((folder) => (
          <li key={folder.name} className={cn(ROW_HAIRLINE, 'flex min-h-14 items-center gap-2.5 [--row-text:42px]')} data-testid="decision-folder">
            <span className="flex w-8 shrink-0 items-center">
              <Folder className="text-muted-foreground size-4" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <FolderName text={folder.name} className="text-foreground text-[13px] font-medium" />
              <span className="text-meta text-muted-foreground block truncate tabular-nums">
                <span className="block truncate">{counted(folder)}</span>
              </span>
            </span>
            <button type="button" className="focus-visible:ring-ring absolute inset-0 rounded-control focus-visible:ring-2" aria-label={t('folders.openOne', { name: folder.name })} onClick={() => onOpen(folder.name)} data-attr="decision-folder-open" />
            {menu(folder)}
          </li>
        ))}
      </ul>
    )
  return (
    <section aria-label={t('folders.heading')} data-testid="decision-folders">
      <SectionLabel as="p" className="mb-1.5 px-0">
        {t('folders.heading')}
      </SectionLabel>
      <RovingGrid>
        <FileGrid className={FOLDER_GRID}>
          {folders.map((folder) => (
            <TileShell key={folder.name} interactive className="group" data-testid="decision-folder">
              <FolderCardFrame folderId={folder.name} name={folder.name} editing={false} onOpen={() => onOpen(folder.name)} openLabel={t('folders.openOne', { name: folder.name })} title={`${folder.name} (${sizeOf(folder)})`}>
                <FileTileBody className="flex h-14 min-w-0 flex-1 items-center gap-3 px-3 py-2">
                  <span className={FOLDER_WELL}>
                    <Folder className="text-muted-foreground size-[18px]" strokeWidth={1.6} aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <FolderName text={folder.name} className="text-name text-foreground" />
                    <p className="text-muted-foreground mt-0.5 truncate text-xs tabular-nums">
                      <span className="block truncate">{counted(folder)}</span>
                    </p>
                  </div>
                  <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
                </FileTileBody>
              </FolderCardFrame>
              {onRename && (
                <div className="duration-quick absolute top-1/2 right-9 z-[1] -translate-y-1/2 opacity-0 transition-opacity ease-out group-focus-within:opacity-100 group-hover:opacity-100 has-[[data-state=open]]:opacity-100 pointer-coarse:opacity-100 motion-reduce:transition-none">{menu(folder)}</div>
              )}
            </TileShell>
          ))}
        </FileGrid>
      </RovingGrid>
    </section>
  )
}
