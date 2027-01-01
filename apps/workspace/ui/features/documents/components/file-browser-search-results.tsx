'use client'

import { Fragment, type ComponentProps, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { cn } from '@/lib/utils'
import { searchCopy } from '@/i18n/namespaces/search'
import type { FolderItem } from '../file-types'
import type { SearchHits } from '../hooks/use-search-hits'
import { CONTENT_MAX } from './file-browser-skeleton'
import type { FileCardRenderer } from './file-browser-tile'
import { FileListView } from './file-list-view'
import { FoldersThenFiles } from './folders-then-files'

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
  /** What another place found for the same words. */
  beside?: ReactNode
  heading?: string
}

export function NameSearchResults({ hits, query, view, namesOnly, onClear, suggestion, onSuggestion, pending, footer, list, fileCard, folderTile, whereOf, beside, heading }: NameSearchResultsProps): ReactNode {
  const t = useTranslations(filesCopy)
  const tSearch = useTranslations(searchCopy)
  const { files, folders } = hits
  const besideRoom = beside && <div className={cn(CONTENT_MAX, 'px-4 pt-6 pb-8')}>{beside}</div>
  if (files.length === 0 && folders.length === 0 && !pending) {
    if (beside) {
      return (
        <>
          <p role="status" className={cn(CONTENT_MAX, 'text-muted-foreground px-4 pt-6 text-sm [overflow-wrap:anywhere]')} data-testid="files-search-nothing-here">
            {t('browser.noMatchHere', { query })}{' '}
            {suggestion && (
              <Button type="button" variant="inline" className="touch-target" onClick={() => onSuggestion(suggestion)} data-testid="files-search-suggestion">
                {tSearch('suggestion.search', { text: suggestion })}
              </Button>
            )}
          </p>
          {besideRoom}
        </>
      )
    }
    return (
      <div key="no-match" className="arrives p-8">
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
        {heading && (
          <SectionLabel as="h2" className="px-4 pt-6" data-testid="files-own-heading">
            {heading}
          </SectionLabel>
        )}
        <FileListView
          {...list}
          files={files}
          folderRows={folders.length > 0 ? folders.map((folder) => <Fragment key={folder.id}>{folderTile(folder, true)}</Fragment>) : undefined}
        />
        {footer}
        {besideRoom}
      </div>
    )
  }
  return (
    <div className={`${CONTENT_MAX} p-4`}>
      <FoldersThenFiles
        folders={folders}
        files={files}
        folderTile={(folder) => folderTile(folder, false)}
        fileCard={(file) => fileCard(file, { where: whereOf(file.folderId) })}
        foldersTestId="found-folders"
        heading={heading}
      />
      {footer}
      {beside && <div className="pt-6 pb-4">{beside}</div>}
    </div>
  )
}
