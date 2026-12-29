'use client'

import { Fragment, type ReactNode } from 'react'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import type { FileItem, FolderItem } from '../file-types'
import { FileGrid, FOLDER_GRID, RovingGrid } from './file-grid'

/** Folders first, then files, each labelled when both are there: 32px apart, 12px over their tiles. */
export function FoldersThenFiles({
  folders,
  files,
  folderTile,
  fileCard,
  foldersTestId,
  heading,
}: {
  folders: readonly FolderItem[]
  files: readonly FileItem[]
  folderTile: (folder: FolderItem) => ReactNode
  fileCard: (file: FileItem) => ReactNode
  foldersTestId: string
  /** Said once over both, where files of another place stand beside them. */
  heading?: string
}): ReactNode {
  const t = useTranslations(filesCopy)
  const bothKinds = !heading && folders.length > 0 && files.length > 0
  return (
    <RovingGrid>
      {heading && (
        <SectionLabel as="h2" className="mb-1.5 px-0" data-testid="files-own-heading">
          {heading}
        </SectionLabel>
      )}
      {folders.length > 0 && (
        <section aria-label={t('folders.heading')} data-testid={foldersTestId}>
          {bothKinds && (
            <SectionLabel as="p" className="mb-1.5 px-0" data-testid="folders-label">
              {t('folders.heading')}
            </SectionLabel>
          )}
          <FileGrid className={FOLDER_GRID}>
            {folders.map((folder) => (
              <Fragment key={folder.id}>{folderTile(folder)}</Fragment>
            ))}
          </FileGrid>
        </section>
      )}
      {files.length > 0 && (
        <section aria-label={t('browser.recentlyUploaded')} className={cn(folders.length > 0 && (heading ? 'mt-3' : 'mt-8'))}>
          {bothKinds && (
            <SectionLabel as="p" className="mb-1.5 px-0">
              {t('browser.recentlyUploaded')}
            </SectionLabel>
          )}
          <FileGrid>
            {files.map((file) => (
              <Fragment key={file.id}>{fileCard(file)}</Fragment>
            ))}
          </FileGrid>
        </section>
      )}
    </RovingGrid>
  )
}
