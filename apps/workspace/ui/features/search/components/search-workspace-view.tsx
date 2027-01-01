'use client'

import type { JSX, KeyboardEvent, ReactNode } from 'react'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowUpNarrowWide, BookOpenCheck, FilterX, HardDrive, History, Hourglass, List, SearchX, SlidersHorizontal, Table2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { LoadError } from '@/components/ui/load-error'
import { SearchField } from '@/components/ui/search-field'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { MobileLayoutOnly } from '@/components/ui/layout-only'
import { PHONE_QUERY } from '@/hooks/use-is-mobile'
import { useIsMobileOnceKnown } from '@/hooks/use-is-mobile-once-known'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useLocale, useTranslations } from '@/i18n'
import { searchCopy } from '@/i18n/namespaces/search'
import { PRODUCT_NAME } from '@/lib/brand'
import type { SearchView } from '@/lib/search/saved-search-wire'
import { SEARCH_KINDS, type DocumentHit, type SearchFacetDimension, type SearchHit, type SearchKind, type SearchResponse } from '@/lib/search/search-wire'
import { clearFilters } from '../lib/active-filters'
import type { SearchExportFormat } from '../lib/search-client'
import { toggleFacet } from '../lib/search-facets'
import { hitHref } from '../lib/search-hrefs'
import { useFilterNames } from '../hooks/use-filter-names'
import { useSearchPageLink, useSearchReturn } from '../hooks/use-search-return'
import { surfaceScope, type SearchSurface } from '../lib/search-surface'
import { activeFilterCount, filtersByReading, officeSearchHref, preferredProject, narrowsDocuments, severalKinds, withOlderRevisions, type SearchUrlState } from '../lib/search-url'
import { kindCountsKnown, withHitsFirst, type SectionView } from '../lib/sections'
import { HitMenuProvider, type HitMenuState } from './hit-actions-menu'
import { SearchActiveFilters } from './search-active-filters'
import { UnderstoodChips, understoodNone } from './understood-chips'
import {
  ChoiceStrip,
  EmptyActions,
  FieldShortcut,
  FilterSheet,
  KeysHint,
  KindCount,
  ResultsBody,
  ResultsSkeleton,
  ResultsStatus,
  SearchFrame,
  SearchNote,
  SearchToolbar,
  useAnsweredChoice,
  useSwitchedView,
} from './search-atoms'
import { SearchExportMenu } from './search-export-menu'
import { SearchFacetRail } from './search-facet-rail'
import { CitesFilter, PartyNameFilter, SearchFilterForm, SearchKeyFilters } from './search-filter-form'
import { SearchRegister, SearchRegisterBar } from './search-register'
import { SearchResultList } from './search-result-list'

const ALL_KINDS = 'all'

export interface SearchWorkspaceViewProps {
  surface: SearchSurface
  state: SearchUrlState
  onStateChange: (next: SearchUrlState) => void
  fieldValue: string
  onFieldChange: (value: string) => void
  response: SearchResponse | null
  sections: Partial<Record<SearchKind, SectionView>>
  loading: boolean
  failed: boolean
  onRetry: () => void
  onLoadMore: (kind: SearchKind) => void
  onExport?: (format: SearchExportFormat) => void
  exporting?: boolean
  savedSearches?: ReactNode
  leading?: ReactNode
  currentUserId?: string
  autoFocus?: boolean
  filtersOpen?: boolean
  /** What the office’s server has under these words. Asked for only where a project in reach has folders there. */
  onServer?: (words: string, projectId: string | null) => ReactNode
}

function walkOrder(view: SearchView, sections: Partial<Record<SearchKind, SectionView>>): SearchHit[] {
  if (view === 'register') return sections.document?.hits ?? []
  return SEARCH_KINDS.flatMap((kind) => sections[kind]?.hits ?? [])
}

const hitKey = (hit: SearchHit): string => `${hit.kind}:${hit.id}`

export const isMenuKey = (event: Pick<KeyboardEvent, 'key' | 'shiftKey'>): boolean =>
  event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)

export function SearchWorkspaceView({
  surface,
  state,
  onStateChange,
  fieldValue,
  onFieldChange,
  response,
  sections,
  loading,
  failed,
  onRetry,
  onLoadMore,
  onExport,
  exporting = false,
  savedSearches,
  leading,
  currentUserId,
  autoFocus = false,
  filtersOpen = false,
  onServer,
}: SearchWorkspaceViewProps): JSX.Element {
  const t = useTranslations(searchCopy)
  const { locale } = useLocale()
  const router = useRouter()
  const from = useSearchReturn()
  const toSearchPage = useSearchPageLink()
  const sheetLayout = useIsMobileOnceKnown() === true
  const phone = useMediaQuery(PHONE_QUERY)
  const [sheetOpen, setSheetOpen] = useState(filtersOpen)
  const field = useRef<HTMLInputElement | null>(null)
  const filterCount = activeFilterCount(state)
  const answeredKinds = useAnsweredChoice(response, state.kinds?.join() ?? '')
  const shownAs = `${state.view}:${answeredKinds}`
  const switched = useSwitchedView(shownAs)
  const officeWide = surface.kind === 'office'

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      event.preventDefault()
      event.stopImmediatePropagation()
      field.current?.focus()
      field.current?.select()
    }
    window.addEventListener('keydown', onKey, { capture: true })
    return () => window.removeEventListener('keydown', onKey, { capture: true })
  }, [])

  useEffect(() => {
    if (autoFocus) field.current?.focus()
  }, [autoFocus])

  const order = useMemo(() => walkOrder(state.view, sections), [state.view, sections])
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const [fieldFocused, setFieldFocused] = useState(false)
  const [menuKey, setMenuKey] = useState<string | null>(null)
  const hitMenus = useMemo<HitMenuState>(() => ({ openKey: menuKey, onOpenKeyChange: setMenuKey }), [menuKey])
  const idPrefix = useId()
  const listId = (kind: SearchKind): string => `${idPrefix}-list-${kind}`
  const registerId = `${idPrefix}-register`
  const optionId = (hit: SearchHit): string => `${idPrefix}-${hitKey(hit).replace(':', '-')}`
  const activeHit = order.find((hit) => hitKey(hit) === activeKey)
  const controls =
    state.view === 'register' ? registerId : SEARCH_KINDS.filter((kind) => (sections[kind]?.hits.length ?? 0) > 0).map(listId).join(' ')
  const [seen, setSeen] = useState(response)
  if (seen !== response) {
    setSeen(response)
    setActiveKey(null)
  }

  const onFieldKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (order.length === 0) return
      event.preventDefault()
      const at = order.findIndex((hit) => hitKey(hit) === activeKey)
      const next = event.key === 'ArrowDown' ? Math.min(order.length - 1, at + 1) : Math.max(0, at - 1)
      setActiveKey(hitKey(order[next]))
      return
    }
    if (isMenuKey(event)) {
      const hit = order.find((entry) => hitKey(entry) === activeKey)
      if (hit?.kind !== 'document') return
      event.preventDefault()
      setMenuKey(hitKey(hit))
      return
    }
    if (event.key === 'Enter') {
      const hit = order.find((entry) => hitKey(entry) === activeKey)
      if (!hit) return
      event.preventDefault()
      router.push(hitHref(hit, from))
      return
    }
    if (event.key === 'Escape' && fieldValue !== '') {
      event.preventDefault()
      onFieldChange('')
    }
  }

  const names = useFilterNames(response, currentUserId)

  const onFacet = (dimension: SearchFacetDimension, value: string): void => onStateChange(toggleFacet(state, dimension, value))
  const visibleSections = (state.view === 'register' ? [sections.document] : Object.values(sections)).filter(
    (section): section is SectionView => Boolean(section)
  )
  const anyHits = visibleSections.some((section) => section.hits.length > 0)
  const total = visibleSections.reduce((sum, section) => sum + section.total, 0)
  const similar = visibleSections.reduce((sum, section) => sum + (section.similar ?? 0), 0)
  const lowerBound = visibleSections.some((section) => section.totalIsLowerBound)
  const olderHidden = Boolean(state.filters.currentOnly) && visibleSections.some((section) => section.olderHidden)
  const showOlder = (): void => onStateChange(withOlderRevisions(state, true))
  const near = officeWide ? preferredProject(state) : null
  const nearName = near ? (response?.facets?.project?.find((facet) => facet.value === near)?.label ?? null) : null
  const documents = sections.document as SectionView<DocumentHit> | undefined
  const placeholder = phone ? t('field.placeholderShort') : t(`field.placeholder.${surface.kind}`)
  const building = response?.building.length ?? 0
  const stillReading = response?.stillReading ?? 0
  const suggestion = response?.suggestion ?? null
  const oneKind = state.view === 'list' && state.kinds?.length === 1 ? state.kinds[0] : null
  const setAside = state.view === 'list' ? (response?.setAside ?? {}) : {}
  const kinds = SEARCH_KINDS.filter((kind) => officeWide || kind !== 'project')
  const countsKnown = kindCountsKnown(response, kinds)
  const kindTabs = phone && countsKnown && response ? withHitsFirst(kinds, response.sections) : kinds
  const setAsideNotes = (['document_filters', 'annotation_filters'] as const).flatMap((reason) => {
    const named = SEARCH_KINDS.filter((kind) => setAside[kind] === reason && (officeWide || kind !== 'project'))
    if (named.length === 0) return []
    const kinds = new Intl.ListFormat(locale, { type: 'conjunction' }).format(named.map((kind) => t(`kinds.${kind}`)))
    return [{ reason, long: t(`setAside.${reason}`, { kinds }), short: t('setAside.short', { kinds }) }]
  })
  const setAsideNote = setAsideNotes.map((note) => (phone ? note.short : note.long))

  const contentFailed = response?.contentFailed === true
  const status = failed || (contentFailed && !anyHits && !loading)
    ? null
    : response === null || loading
      ? t('loading')
      : lowerBound
        ? t('summaryAtLeast', { count: total })
        : similar > 0 && similar < total
          ? `${t('total', { count: total - similar })} · ${t('similar.status', { count: similar })}`
          : t('total', { count: total })
  const buildingNote = filtersByReading(state) && !phone ? 'notes.buildingFiltered' : 'notes.buildingShort'
  const waiting = [
    building > 0 ? t(buildingNote, { count: building }) : null,
    stillReading > 0 ? t('stillReading.short', { count: stillReading }) : null,
  ].filter(Boolean)
  const statusLine = status && anyHits && !loading ? [status, ...waiting].join(' · ') : status

  const rail = (
    <>
      <SearchKeyFilters state={state} onChange={onStateChange} />
      <SearchFacetRail
        state={state}
        facets={response?.facets ?? null}
        onToggle={onFacet}
        withoutDetails={response?.withoutDetails ?? null}
        showProjects={officeWide}
        extras={{ partyRole: <PartyNameFilter state={state} onChange={onStateChange} />, cites: <CitesFilter state={state} onChange={onStateChange} /> }}
      />
      {response || failed ? <SearchFilterForm state={state} onChange={onStateChange} currentUserId={currentUserId} defaultOpen={filtersOpen} /> : null}
    </>
  )

  const emptyActions = [
    contentFailed ? (
      <Button key="retry" type="button" variant={suggestion ? 'secondary' : 'default'} size="sm" onClick={onRetry} data-testid="search-empty-retry">
        {t('retry')}
      </Button>
    ) : null,
    suggestion ? (
      <Button key="suggestion" type="button" size="sm" onClick={() => onStateChange({ ...state, text: suggestion })} data-testid="search-empty-suggestion">
        {t('suggestion.search', { text: suggestion })}
      </Button>
    ) : null,
    olderHidden ? (
      <Button key="older" type="button" variant="secondary" size="sm" onClick={showOlder} data-testid="search-empty-older">
        {t('older.show')}
      </Button>
    ) : null,
    filterCount > 0 ? (
      <Button key="clear" type="button" variant="secondary" size="sm" onClick={() => onStateChange(clearFilters(state))} data-testid="search-empty-clear">
        {t('filters.clearAll')}
      </Button>
    ) : null,
    oneKind ? (
      <Button key="kinds" type="button" variant="secondary" size="sm" onClick={() => onStateChange({ ...state, kinds: null })} data-testid="search-empty-all-kinds">
        {t('empty.allKinds')}
      </Button>
    ) : null,
    state.filters.includeArchived ? null : (
      <Button
        key="archived"
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => onStateChange({ ...state, filters: { ...state.filters, includeArchived: true } })}
        data-testid="search-empty-archived"
      >
        {t('empty.includeArchived')}
      </Button>
    ),
    officeWide ? null : (
      <Button key="office" asChild variant="secondary" size="sm">
        <Link href={toSearchPage(officeSearchHref(state))} data-testid="search-empty-office">
          {t('empty.wholeOffice')}
        </Link>
      </Button>
    ),
  ].filter(Boolean)
  const understoodEmpty = understoodNone(t, response?.understood, !officeWide, locale)
  const readingEmpty = stillReading > 0 ? t('stillReading.none', { count: stillReading }) : null
  const typedWords = state.text.trim().split(/\s+/).filter(Boolean).length
  const emptyTip =
    typedWords === 0
      ? undefined
      : response?.planNumbersKnown
        ? t('empty.description')
        : t(`empty.tip.${typedWords > 1 ? 'words' : 'word'}.${officeWide ? 'office' : 'place'}`)
  const emptyDescription = contentFailed
    ? [t('contentFailed.empty'), suggestion ? t('suggestion.ask', { text: suggestion }) : null].filter(Boolean).join(' ')
    : suggestion
    ? [t('suggestion.ask', { text: suggestion }), readingEmpty].filter(Boolean).join(' ')
    : olderHidden
    ? t('older.onlyOlder')
    : readingEmpty
    ? readingEmpty
    : building > 0
      ? t('empty.reading', { count: building })
      : understoodEmpty
        ? understoodEmpty
        : filterCount > 0
        ? t('empty.withFilters')
        : oneKind
          ? t('empty.oneKind', { kind: t(`kinds.${oneKind}`) })
          : emptyTip

  const words = state.text.trim()
  const beside = !onServer || !response?.projectsOnServer || words === '' ? null : narrowsDocuments(state) ? (
    <SearchNote
      icon={HardDrive}
      testId="search-note-on-server"
      action={
        <Button type="button" variant="link" size="sm" onClick={() => onStateChange({ ...clearFilters(state), projectId: state.projectId, view: 'list' })} data-testid="search-on-server">
          {t('onServer.search')}
        </Button>
      }
    >
      {t('onServer.narrowed')}
    </SearchNote>
  ) : (
    onServer(response.understood?.parts.length ? response.understood.terms.join(' ') || words : words, state.projectId)
  )

  return (
    <SearchFrame
      rail={rail}
      toolbar={
        <>
          <SearchToolbar
            field={
              <SearchField
                type="search"
                value={fieldValue}
                onChange={onFieldChange}
                onKeyDown={onFieldKeyDown}
                onFocusChange={setFieldFocused}
                placeholder={placeholder}
                label={t('field.label')}
                clearLabel={t('field.clear')}
                inputRef={field}
                hint={<FieldShortcut />}
                combobox={{ controls, expanded: order.length > 0, activeDescendant: activeHit ? optionId(activeHit) : null }}
              />
            }
            controls={
              <>
                {leading}
                <ToggleGroup
                  type="single"
                  segmented
                  size="icon-sm"
                  value={state.view}
                  onValueChange={(value) => {
                    if (value === 'list' || value === 'register') onStateChange({ ...state, view: value })
                  }}
                  aria-label={t('views.label')}
                >
                  <ToggleGroupItem value="list" aria-label={t('views.list')} title={t('views.list')} data-testid="search-view-list">
                    <List aria-hidden />
                  </ToggleGroupItem>
                  <ToggleGroupItem value="register" aria-label={t('views.register')} title={t('views.register')} data-testid="search-view-register">
                    <Table2 aria-hidden />
                  </ToggleGroupItem>
                </ToggleGroup>
                <MobileLayoutOnly>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    aria-haspopup="dialog"
                    aria-expanded={sheetOpen}
                    onClick={() => setSheetOpen(true)}
                    data-testid="search-rail-toggle"
                  >
                    <SlidersHorizontal aria-hidden />
                    {filterCount > 0 ? t('filters.toggleCount', { count: filterCount }) : t('filters.toggle')}
                  </Button>
                </MobileLayoutOnly>
                {savedSearches}
                {onExport && state.view === 'register' ? <SearchExportMenu onExport={onExport} busy={exporting} /> : null}
              </>
            }
          />
          {response ? (
            state.text.trim() && response.understood?.parts.length ? (
            <UnderstoodChips understood={response.understood} text={state.text} onText={(text) => onStateChange({ ...state, text })} />
          ) : null
          ) : null}
          {sheetLayout ? (
            <FilterSheet
              open={sheetOpen}
              onOpenChange={setSheetOpen}
              title={t('filters.sheetTitle')}
              description={t('filters.sheetDescription')}
              closeLabel={t('filters.sheetClose')}
              clearLabel={t('filters.clearAllShort')}
              canClear={filterCount > 0}
              onClear={() => onStateChange(clearFilters(state))}
              showLabel={response === null || loading ? t('loading') : total > 0 ? t('filters.showResults', { count: total }) : t('filters.showNone')}
            >
              {rail}
            </FilterSheet>
          ) : null}
        </>
      }
    >
      {state.view === 'list' ? (
        <ChoiceStrip label={t('kindFilter.label')}>
          <ToggleGroup
            type="single"
            segmented
            size="sm"
            value={severalKinds(state) ? '' : (state.kinds?.[0] ?? ALL_KINDS)}
            onValueChange={(value) => {
              if (value) onStateChange({ ...state, kinds: value === ALL_KINDS ? null : [value as SearchKind] })
            }}
            aria-label={t('kindFilter.label')}
            data-testid="search-kind"
          >
            <ToggleGroupItem value={ALL_KINDS}>{t('kindFilter.all')}</ToggleGroupItem>
            {kindTabs.map((kind) => {
              const section = countsKnown ? response?.sections[kind] : undefined
              const asideReason = setAside[kind]
              return (
                <ToggleGroupItem
                  key={kind}
                  value={kind}
                  disabled={Boolean(asideReason) && state.kinds?.[0] !== kind}
                  title={asideReason ? (setAsideNotes.find((note) => note.reason === asideReason)?.long ?? t('setAside.tab')) : undefined}
                  data-set-aside={asideReason}
                  data-testid={`search-kind-${kind}`}
                >
                  {t(`kinds.${kind}`)}
                  {section && !(section.totalIsLowerBound && section.total === 0) ? <KindCount>{section.totalIsLowerBound ? `${section.total}+` : section.total}</KindCount> : null}
                </ToggleGroupItem>
              )
            })}
          </ToggleGroup>
        </ChoiceStrip>
      ) : (
        <SearchRegisterBar state={state} onStateChange={onStateChange} hideProject={!officeWide} />
      )}
      <ResultsStatus busy={loading && !failed}>
        {statusLine ? statusLine : null}
        {status && anyHits && fieldFocused && activeKey === null ? <KeysHint>{` · ${t('keys')}`}</KeysHint> : null}
      </ResultsStatus>
      <SearchActiveFilters state={state} onChange={onStateChange} names={names} />
      {/* Mounted with the first answer, so what it already says is simply there. */}
      {response ? (
        <>
          {setAsideNote.length > 0 ? (
            <div className="flex flex-col gap-3">
              {setAsideNote.map((note) => (
                <SearchNote key={note} icon={FilterX} testId="search-note-set-aside">
                  {note}
                </SearchNote>
              ))}
            </div>
          ) : null}
          {contentFailed && anyHits && !failed ? (
            <SearchNote
              icon={SearchX}
              testId="search-note-content-failed"
              action={
                <Button type="button" variant="link" size="sm" onClick={onRetry} data-testid="search-content-retry">
                  {t('retry')}
                </Button>
              }
            >
              {t('contentFailed.hits')}
            </SearchNote>
          ) : null}
          {response?.contentPartial && !contentFailed ? (
            <SearchNote icon={BookOpenCheck} testId="search-note-partial">
              {t('notes.contentPartial')}
            </SearchNote>
          ) : null}
          {near && anyHits && !failed ? (
            <SearchNote
              icon={ArrowUpNarrowWide}
              testId="search-note-near"
              action={
                <Button type="button" variant="link" size="sm" onClick={() => onStateChange({ ...state, nearProjectId: null })} data-testid="search-near-off">
                  {t('near.off')}
                </Button>
              }
            >
              {nearName ? t('near.named', { project: nearName }) : t('near.unnamed')}
            </SearchNote>
          ) : null}
          {olderHidden && anyHits && !failed ? (
            <SearchNote
              icon={History}
              testId="search-note-older"
              action={
                <Button type="button" variant="link" size="sm" onClick={showOlder} data-testid="search-show-older">
                  {t('older.show')}
                </Button>
              }
            >
              {t('older.hidden')}
            </SearchNote>
          ) : null}
        </>
      ) : null}
      {failed ? (
        <LoadError title={t('error')} description={t('errorHint')} onRetry={onRetry} />
      ) : response === null ? (
        loading ? <ResultsSkeleton headed={state.view === 'list'} /> : null
      ) : !anyHits ? (
        <EmptyState
          icon={!contentFailed && building + stillReading > 0 ? Hourglass : SearchX}
          title={contentFailed ? t('contentFailed.title') : building + stillReading > 0 ? t('empty.readingTitle') : beside ? t('empty.titleBeside', { productName: PRODUCT_NAME }) : t('empty.title')}
          description={emptyDescription}
          action={emptyActions.length > 0 ? <EmptyActions>{emptyActions}</EmptyActions> : undefined}
          variant="bare"
          data-testid="search-empty"
        />
      ) : (
        <ResultsBody key={shownAs} switched={switched} stale={loading}>
          <HitMenuProvider value={hitMenus}>
          {state.view === 'register' ? (
            <SearchRegister
              state={state}
              section={documents}
              onStateChange={onStateChange}
              onLoadMore={() => onLoadMore('document')}
              hideProject={!officeWide}
              activeKey={activeKey}
              listId={registerId}
              optionId={optionId}
            />
          ) : (
            <SearchResultList
              sections={sections}
              onLoadMore={onLoadMore}
              text={response?.understood ? response.understood.terms.join(' ') : state.text}
              activeKey={activeKey}
              listId={listId}
              optionId={optionId}
              scope={surfaceScope(surface, state)}
            />
          )}
          </HitMenuProvider>
        </ResultsBody>
      )}
      {!failed && beside}
    </SearchFrame>
  )
}
