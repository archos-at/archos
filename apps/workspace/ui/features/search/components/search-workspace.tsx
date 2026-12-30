'use client'

import type { JSX, ReactNode } from 'react'
import { useCallback, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'

import { useTranslations } from '@/i18n'
import { searchCopy } from '@/i18n/namespaces/search'
import { capturePosthog } from '@/lib/analytics/posthog'
import { SEARCH_LIMIT_DEFAULT } from '@/lib/search/search-wire'
import { useFilterNames } from '../hooks/use-filter-names'
import { SuggestSourceProvider, type SuggestSource } from '../hooks/use-filter-suggestions'
import { useSavedSearches } from '../hooks/use-saved-searches'
import { SearchReturnProvider, useSearchPageLink } from '../hooks/use-search-return'
import { useSearchResults, type AnsweredSearch } from '../hooks/use-search-results'
import { useOpenedHitCapture, useSearchTracker } from '../hooks/use-search-tracker'
import { useSearchUrlState } from '../hooks/use-search-url-state'
import { useSuggestedSearchName } from '../hooks/use-suggested-search-name'
import { exportSearch, postSuggest, type SearchExportFormat } from '../lib/search-client'
import { savedSearchHref } from '../lib/search-hrefs'
import { captureRefinements, captureSavedSearchRun, filterDimensions, parseServerTiming, telemetrySurface } from '../lib/search-telemetry'
import { fromSearchBody, savedDisplay, toSearchBody, type SearchUrlState } from '../lib/search-url'
import { projectFromSavedScope, savedScopeRunsOn, surfaceScope, type SearchSurface } from '../lib/search-surface'
import { SavedSearchesMenu } from './saved-searches-menu'
import { SearchInset } from './search-atoms'
import { SearchWorkspaceView, type SearchWorkspaceViewProps } from './search-workspace-view'

const REGISTER_LIMIT = 100

const extraDimensions = (state: SearchUrlState) => ({ kinds: state.view !== 'register' && state.kinds !== null, project: state.projectId !== null })

const stateDimensions = (state: SearchUrlState): string[] => filterDimensions(toSearchBody(state), extraDimensions(state))

export interface SearchWorkspaceProps {
  surface: SearchSurface
  leading?: ReactNode
  currentUserId?: string
  autoFocus?: boolean
  inset?: boolean
  onServer?: SearchWorkspaceViewProps['onServer']
}

export function SearchWorkspace({ surface, leading, currentUserId, autoFocus = false, inset = false, onServer }: SearchWorkspaceProps): JSX.Element {
  const t = useTranslations(searchCopy)
  const router = useRouter()
  const toSearchPage = useSearchPageLink()
  const { state, setState, fieldValue, setFieldValue } = useSearchUrlState()
  const scope = useMemo(() => surfaceScope(surface, state), [surface, state])
  const body = useMemo(
    () => toSearchBody(state, { limit: state.view === 'register' ? REGISTER_LIMIT : SEARCH_LIMIT_DEFAULT, facets: true }),
    [state]
  )
  const filters = body.filters
  const suggest = useCallback<SuggestSource>(
    async (question, signal) => (await postSuggest(scope, { ...question, ...(filters ? { filters } : {}) }, signal)).values,
    [scope, filters]
  )
  const tracker = useSearchTracker(telemetrySurface(surface))
  const onAnswered = useCallback(
    (answer: AnsweredSearch) =>
      tracker.answered({ ...answer, serverTiming: parseServerTiming(answer.serverTiming), view: state.view, extraDimensions: extraDimensions(state) }),
    [tracker, state]
  )
  const results = useSearchResults(scope, body, onAnswered)
  useOpenedHitCapture(tracker, results.sections)
  const onRemoveFailed = useCallback(() => toast.error(t('saved.deleteFailed')), [t])
  const onUndoFailed = useCallback(() => toast.error(t('saved.undoFailed')), [t])
  const saved = useSavedSearches({ onRemoveFailed, onUndoFailed })
  const suggestedName = useSuggestedSearchName(state, useFilterNames(results.response))
  const names = useFilterNames(results.response, currentUserId)
  const [exporting, setExporting] = useState(false)

  const onExport = async (format: SearchExportFormat): Promise<void> => {
    setExporting(true)
    const outcome = await exportSearch(scope, toSearchBody(state), format, t('export.fileName'))
    setExporting(false)
    if (!outcome.saved) toast.error(t('export.failed'))
    else capturePosthog('report_exported', { kind: 'plan_list', format })
  }

  const view = (
    <SearchWorkspaceView
      surface={surface}
      state={state}
      onStateChange={(next) => {
        captureRefinements(stateDimensions(state), stateDimensions(next))
        setState(next)
      }}
      fieldValue={fieldValue}
      onFieldChange={setFieldValue}
      response={results.response}
      sections={results.sections}
      loading={results.loading}
      failed={results.failed}
      onRetry={results.retry}
      onLoadMore={results.loadMore}
      onExport={(format) => void onExport(format)}
      exporting={exporting}
      leading={leading}
      currentUserId={currentUserId}
      autoFocus={autoFocus}
      onServer={onServer}
      savedSearches={
        <SavedSearchesMenu
          items={saved.items}
          failed={saved.failed}
          onApply={(item) => {
            captureSavedSearchRun(item)
            if (savedScopeRunsOn(surface, item.scope)) setState(fromSearchBody(item.query, projectFromSavedScope(surface, item.scope), item.display))
            else router.push(toSearchPage(savedSearchHref(item)))
          }}
          onToggleShare={(item) => {
            void saved.toggleShare(item).then((ok) => {
              if (!ok) toast.error(t('saved.changeFailed'))
            })
          }}
          onRename={saved.rename}
          onDelete={saved.remove}
          onUndoDelete={saved.undoRemove}
          suggestedName={suggestedName}
          names={names}
          onSave={async ({ name, shared }) => {
            const outcome = await saved.save({ name, shared, scope, query: toSearchBody(state), display: savedDisplay(state) })
            if (outcome === 'saved') toast.success(t('saved.savedToast'))
            else if (outcome === 'failed') toast.error(t('saved.saveFailed'))
            return outcome
          }}
        />
      }
    />
  )
  return (
    <SearchReturnProvider>
      <SuggestSourceProvider value={suggest}>{inset ? <SearchInset>{view}</SearchInset> : view}</SuggestSourceProvider>
    </SearchReturnProvider>
  )
}
