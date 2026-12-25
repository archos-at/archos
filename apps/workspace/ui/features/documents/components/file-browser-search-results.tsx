'use client'

import { Fragment, type ComponentProps, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { searchCopy } from '@/i18n/namespaces/search'
import type { FolderItem } from '../file-types'
import type { SearchHits } from '../hooks/use-search-hits'
import { CONTENT_MAX } from './file-browser-skeleton'
import type { FileCardRenderer } from './file-browser-tile'
import { FileGrid, FOLDER_GRID, RovingGrid } from './file-grid'
import { FileListView } from './file-list-view'

interface NameSearchResultsProps {
  hits: SearchHits
  query: string
  view: 'cards' | 'list'
  namesOnly: boolean
  onClear: () => void
  suggestion: string | null
  onSuggestion: (text: string) => void
  pending: boolean
  footer: ReactNode
  list: Omit<ComponentProps<typeof FileListView>, 'files' | 'folderRows'>
  fileCard: FileCardRenderer
  folderTile: (folder: FolderItem, asRow: boolean) => ReactNode
  whereOf: (folderId: string | null | undefined) => string | undefined
}

export function NameSearchResults({ hits, query, view, namesOnly, onClear, suggestion, onSuggestion, pending, footer, list, fileCard, folderTile, whereOf }: NameSearchResultsProps): ReactNode {
  const t = useTranslations(filesCopy)
  const tSearch = useTranslations(searchCopy)
  const { files, folders } = hits
  if (files.length === 0 && folders.length === 0 && !pending) {
    return (
      <div className="p-8">
        <EmptyState
          variant="bare"
          icon={Search}
          title={t('browser.noMatch', { query })}
          description={suggestion ? tSearch('suggestion.ask', { text: suggestion }) : t(namesOnly ? 'browser.noMatchNamesDescription' : 'browser.noMatchDescription')}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              {suggestion ? (
                <Button size="sm" onClick={() => onSuggestion(suggestion)} data-testid="files-search-suggestion">
                  {tSearch('suggestion.search', { text: suggestion })}
                </Button>
              ) : null}
              <Button variant="secondary" size="sm" onClick={onClear} data-attr="files-search-clear">
                {t('browser.clearSearch')}
              </Button>
            </div>
          }
        />
      </div>
    )
  }
  if (view === 'list') {
    return (
      <div className={CONTENT_MAX}>
        <FileListView
          {...list}
          files={files}
          folderRows={folders.length > 0 ? folders.map((folder) => <Fragment key={folder.id}>{folderTile(folder, true)}</Fragment>) : undefined}
        />
        {footer}
      </div>
    )
  }
  const bothKinds = folders.length > 0 && files.length > 0
  return (
    <div className={`${CONTENT_MAX} p-4`}>
      <RovingGrid>
        {folders.length > 0 && (
          <section aria-label={t('folders.heading')} data-testid="found-folders">
            {bothKinds && (
              <SectionLabel as="p" className="mb-1.5 px-0">
                {t('folders.heading')}
              </SectionLabel>
            )}
            <FileGrid className={FOLDER_GRID}>
              {folders.map((folder) => (
                <Fragment key={folder.id}>{folderTile(folder, false)}</Fragment>
              ))}
            </FileGrid>
          </section>
        )}
        {files.length > 0 && (
          <section aria-label={t('browser.recentlyUploaded')} className={cn(bothKinds && 'mt-8')}>
            {bothKinds && (
              <SectionLabel as="p" className="mb-1.5 px-0">
                {t('browser.recentlyUploaded')}
              </SectionLabel>
            )}
            <FileGrid>
              {files.map((file) => (
                <Fragment key={file.id}>{fileCard(file, { where: whereOf(file.folderId) })}</Fragment>
              ))}
            </FileGrid>
          </section>
        )}
      </RovingGrid>
      {footer}
    </div>
  )
}
