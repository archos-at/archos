'use client'

import { Fragment, type ReactNode } from 'react'
import { SearchX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { searchCopy } from '@/i18n/namespaces/search'
import type { FileItem } from '../file-types'
import type { FileSearch } from '../hooks/use-file-search'
import { CONTENT_MAX } from './file-browser-skeleton'
import type { FileCardRenderer } from './file-browser-tile'
import { FileGrid, FileCardSkeleton } from './file-grid'
import { FileListSkeleton, FileListView } from './file-list-view'
import type { FilePlace } from '../hooks/use-file-place'

interface SemanticSearchResultsProps {
  search: FileSearch
  view: 'cards' | 'list'
  selectedFileId: string | null
  onSelectFile: (id: string | null) => void
  renderActions?: (file: FileItem) => ReactNode
  wrapFileRow?: (file: FileItem, row: ReactNode) => ReactNode
  fileCard: FileCardRenderer
  place?: FilePlace
}

export function SemanticSearchResults({
  search,
  view,
  selectedFileId,
  onSelectFile,
  renderActions,
  wrapFileRow,
  fileCard,
  place,
}: SemanticSearchResultsProps): ReactNode {
  const t = useTranslations(filesCopy)
  const tSearch = useTranslations(searchCopy)
  const { semantic } = search
  const nothing = semantic.hits.length === 0
  const contentNote = semantic.contentFailed ? (
    <div className={`${CONTENT_MAX} text-muted-foreground flex flex-wrap items-center gap-x-2 px-4 pt-4 text-sm`} role="status" data-testid="semantic-content-failed">
      <span>{tSearch('contentFailed.hits')}</span>
      <Button variant="link" size="sm" onClick={search.run} data-testid="files-search-content-retry">
        {t('browser.semantic.retry')}
      </Button>
    </div>
  ) : null
  return (
    semantic.isSearching ? (
      view === 'list' ? (
        <div className={CONTENT_MAX}>
          <FileListSkeleton />
        </div>
      ) : (
        <div className={`${CONTENT_MAX} p-4`}>
          <FileGrid>
            {Array.from({ length: 6 }).map((_, i) => (
              <FileCardSkeleton key={i} />
            ))}
          </FileGrid>
        </div>
      )
    ) : semantic.error || (semantic.contentFailed && nothing) ? (
      <div key="failed" className="arrives p-8">
        <EmptyState
          variant="bare"
          icon={SearchX}
          title={semantic.error ? t('browser.semantic.failed') : tSearch('contentFailed.title')}
          description={semantic.error ? t('browser.semantic.failedDescription') : tSearch('contentFailed.empty')}
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
              {/* Retries the SAME query — offering only "show all files"
                  asks the reader to give up and retype a search they have
                  already made. */}
              <Button size="sm" onClick={search.run}>
                {t('browser.semantic.retry')}
              </Button>
              <Button variant="secondary" size="sm" onClick={search.clear}>
                {t('browser.semantic.reset')}
              </Button>
            </div>
          }
        />
      </div>
    ) : nothing ? (
      <div key="nothing" className="arrives p-8">
        <EmptyState
          variant="bare"
          icon={SearchX}
          title={t('browser.semantic.noResults', { query: semantic.query ?? '' })}
          description={t('browser.semantic.noResultsDescription')}
          action={
            <Button variant="secondary" size="sm" onClick={search.clear}>
              {t('browser.semantic.reset')}
            </Button>
          }
        />
      </div>
    ) : view === 'list' ? (
      <>
        {contentNote}
        <div className={`${CONTENT_MAX} arrives`}>
        <FileListView
          key={semantic.query ?? ''}
          semantic
          query={semantic.query}
          files={semantic.hits}
          selectedFileId={selectedFileId}
          onSelectFile={onSelectFile}
          renderActions={renderActions}
          wrapRow={wrapFileRow}
          place={place}
        />
        </div>
      </>
    ) : (
      <>
        {contentNote}
        <div className={`${CONTENT_MAX} arrives p-4`}>
        <FileGrid>
          {semantic.hits.map((hit) => (
            <Fragment key={hit.id}>
              {fileCard(hit, { match: { snippet: hit.snippet, page: hit.page, query: semantic.query }, where: place?.of(hit.folderId) })}
            </Fragment>
          ))}
        </FileGrid>
        </div>
      </>
    )
  )
}
