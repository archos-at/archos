'use client'

import { cn } from '@/lib/utils'
import { Fragment, useCallback, useDeferredValue, useMemo, useState, type ReactNode } from 'react'
import type { FileItem, FolderItem } from '../file-types'
import { FilterX, FolderOpen } from 'lucide-react'
import { RisoPrint } from '@/components/brand/riso-print'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { ProjectSectionPlace, useSectionPlaceSlot, useSectionTabActionsSlot } from '@/components/shell/project-section-frame'
import { navCopy } from '@/i18n/namespaces/nav'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { pagesCopy } from '@/i18n/namespaces/pages'
import type { NewPage } from '@/hooks/use-new-page-offer'
import type { FileSearch } from '../hooks/use-file-search'
import { useCoarsePointer } from '@/hooks/use-coarse-pointer'
import { useUntilLoaded } from '../hooks/use-until-loaded'
import { useLevelDirection } from '../hooks/use-level-direction'
import { motion } from '@/components/motion'
import { ActionMenu } from '@/components/ui/action-menu'
import type { FileCardProps } from './file-card'
import { FileTile } from './file-browser-tile'
import { SemanticSearchResults } from './file-browser-semantic-results'
import { NameSearchResults } from './file-browser-search-results'
import { useNothingLoadedMatches, useSearchHits } from '../hooks/use-search-hits'
import { useSearchSpelling } from '../hooks/use-search-spelling'
import { BriefSliceListing } from './file-browser-slice-listing'
import { FilingViewBar } from './filing-bar'
import { WAITS_FOR_THE_ORDER } from './file-list-layout'
import { FileListView } from './file-list-view'
import { SectionLabel } from '@/components/ui/section-label'
import { FoldersThenFiles } from './folders-then-files'
import { LevelFolder } from './level-folder'
import { ListingEndRoom } from './listing-end-room'
import { SelectionToggle } from './selection-toggle'
import { useFolderDropRules } from '../hooks/use-folder-drop-rules'
import { FolderDescriptionLine } from './folder-description-dialog'
import { listingActionEntries } from './listing-action-entries'
import { NewFolderDialog } from './new-folder-dialog'
import { NewPageButton } from './new-page-button'
import type { FileShelf } from '../lib/file-shelf'
import type { FilesBeside } from '../lib/files-beside'
import { DEFAULT_FILE_SORT, sortFiles, sortFolders, type FileSort } from '../lib/file-sort'
import type { KnowledgeTally } from '../lib/folder-knowledge'
import { folderRollupsOf } from '../lib/folder-rollups'
import { LoadMore } from '@/components/ui/load-more'
import {
  FolderBreadcrumbRow,
  type DropFilesInFolder,
} from './folder-navigation'
import type { DropDocuments, FileDropAim } from '../hooks/use-document-drag'
import { CONTENT_MAX, FileBrowserSkeleton, levelTransition } from './file-browser-skeleton'
import { mayWriteAt, type BriefSlice, type FileBrowserSelection, type FolderNavigation } from '../lib/file-browser-contract'
import { folderDepthOf } from '../lib/folder-nesting'
import { useSelectionGestures } from '../hooks/use-selection-gestures'
import { useLevelUpKeys } from '../hooks/use-level-up-keys'
import { useFilePlace } from '../hooks/use-file-place'
import { documentKey, folderKey } from '../lib/selection-key'
export { mayWriteAt, type FileBrowserSelection, type FolderNavigation } from '../lib/file-browser-contract'

interface FileBrowserPaneProps {
  files: readonly FileItem[]
  sort?: FileSort
  /** The order the rows are in, behind `sort` until the server has sorted a partly loaded level. */
  rowSort?: FileSort
  isSorting?: boolean
  onSortChange?: (next: FileSort) => void
  selectedFileId: string | null
  onSelectFile: (id: string | null) => void
  isLoading: boolean
  filterEmptyNotice?: { title: string; description: string; onClear: () => void } | null
  onDropDocumentInFolder?: DropDocuments
  mayMoveFile?: (file: FileItem) => boolean
  onDropFolderInFolder?: (draggedFolderId: string, parentId: string | null) => void
  onDropFilesInFolder?: DropFilesInFolder
  onFileAim?: (aim: FileDropAim | null) => void
  uploadControl?: ReactNode
  newPage?: NewPage
  shelfSource?: FileShelf['source']
  folderNav?: FolderNavigation
  searchFiles?: readonly FileItem[]
  showOlderRevisions?: boolean
  search: FileSearch
  view?: 'cards' | 'list'
  showAssignment?: boolean
  renderActions?: (file: FileItem) => ReactNode
  wrapFile?: (file: FileItem, node: ReactNode) => ReactNode
  wrapFileRow?: (file: FileItem, row: ReactNode) => ReactNode
  onViewChange?: (view: 'cards' | 'list') => void
  onPickFiles?: () => void
  onPickFolder?: () => void
  brief?: ReactNode
  unreadHint?: ReactNode
  slice?: BriefSlice
  paging?: { hasMore: boolean; loading: boolean; failed: boolean; onLoadMore: () => void }
  folderStats?: { counts: ReadonlyMap<string, number>; tallies: ReadonlyMap<string, KnowledgeTally> }
  shelfEmpty?: boolean
  searchMatchesNamesOnly?: boolean
  selection?: FileBrowserSelection
  rootToolsInMenu?: boolean
  onShowInFolder?: (file: FileItem) => void
  searchFolderId?: string | null
  beside?: FilesBeside
}

export function FileBrowserPane(props: FileBrowserPaneProps) {
  const { search, files, searchFiles, folderNav, searchFolderId = null } = props
  const nothingYet = useNothingLoadedMatches({ query: search.query, files, searchFiles, folders: folderNav?.folders, searchFolderId })
  const isLoading = props.isLoading || (nothingYet && search.unasked === true)
  const { shown, waiting } = useUntilLoaded({ ...props, isLoading }, isLoading)
  return <FileBrowserLevel {...shown} waiting={waiting} />
}

function FileBrowserLevel({
  waiting,
  files,
  selectedFileId,
  onSelectFile,
  isLoading,
  uploadControl,
  newPage,
  shelfSource = 'project',
  folderNav,
  searchFiles,
  showOlderRevisions = false,
  search,
  view = 'cards',
  showAssignment = false,
  filterEmptyNotice,
  onDropDocumentInFolder,
  mayMoveFile,
  onDropFolderInFolder,
  onDropFilesInFolder,
  onFileAim,
  renderActions,
  wrapFile,
  wrapFileRow,
  onViewChange,
  onPickFiles,
  onPickFolder,
  sort = DEFAULT_FILE_SORT,
  rowSort = sort,
  isSorting = false,
  onSortChange,
  brief,
  unreadHint,
  slice,
  paging,
  folderStats,
  shelfEmpty,
  searchMatchesNamesOnly = false,
  selection,
  rootToolsInMenu = false,
  onShowInFolder,
  searchFolderId = null,
  beside,
}: FileBrowserPaneProps & { waiting: boolean }) {
  const t = useTranslations(filesCopy)
  const nav = useTranslations(navCopy)
  const tPages = useTranslations(pagesCopy)
  const { locale } = useLocale()
  const { semantic } = search
  const { clear: clearSearch } = search
  const searchUp = useMemo(() => ({ label: t('browser.clearSearch'), onSelect: clearSearch }), [t, clearSearch])
  const tabSlot = useSectionTabActionsSlot()
  const placeSlot = useSectionPlaceSlot()
  const toolsGone = tabSlot || rootToolsInMenu
  const rootRowGone = toolsGone && ((folderNav?.currentFolderId ?? null) === null || placeSlot)
  const query = useDeferredValue(search.query)

  const shownSort = useDeferredValue(rowSort)
  const orderedFiles = useMemo(() => sortFiles(files, shownSort, locale), [files, shownSort, locale])
  const levelDocumentIds = useMemo(() => files.map((file) => file.id), [files])
  const orderedSlice = useMemo(() => (slice ? sortFiles(slice.files, sort, locale) : []), [slice, sort, locale])

  const hits = useSearchHits({ query, files, searchFiles, folders: folderNav?.folders, searchFolderId, sort: rowSort, showOlderRevisions })
  const searching = hits.searching
  const suggestion = useSearchSpelling({ hits, query, files: searchFiles ?? files, folders: folderNav?.folders, searchFolderId, fromShelf: search.suggestion })

  const currentFolderId = folderNav?.currentFolderId ?? null
  const writableHere = mayWriteAt(folderNav, currentFolderId)
  const liftable = useCallback(
    (file: FileItem) =>
      Boolean(onDropDocumentInFolder) &&
      !semantic.active &&
      (searching ? mayWriteAt(folderNav, file.folderId ?? null) : writableHere) &&
      (mayMoveFile?.(file) ?? true),
    [onDropDocumentInFolder, semantic.active, searching, writableHere, folderNav, mayMoveFile]
  )
  const [createFolderIn, setCreateFolderIn] = useState<string | null | undefined>(undefined)
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null)

  const touch = useCoarsePointer()
  const listingEntries = useMemo(
    () =>
      listingActionEntries({
        labels: {
          newPage: tPages('create'),
          newFolder: t('folders.newFolder'),
          uploadFiles: t('upload.uploadFiles'),
          uploadFolder: t('upload.uploadFolder'),
          viewCards: t('workspace.view.cards'),
          viewList: t('workspace.view.list'),
          sortName: t('list.columns.name'),
          sortStatus: t('list.columns.status'),
          sortSize: t('list.columns.size'),
          sortType: t('list.columns.type'),
          sortAdded: t('list.columns.added'),
          sortEdited: t('list.columns.edited'),
        },
        view,
        sort,
        isCreatingPage: newPage?.creating,
        onNewPage: newPage && writableHere ? () => void newPage.create() : undefined,
        onNewFolder:
          folderNav && !folderNav.readOnly && writableHere && !semantic.active && query.trim() === ''
            ? () => setCreateFolderIn(currentFolderId)
            : undefined,
        onUploadFiles: writableHere ? onPickFiles : undefined,
        onUploadFolder: writableHere && !touch ? onPickFolder : undefined,
        onViewChange,
        onSortChange,
      }),
    [
      t,
      tPages,
      newPage,
      view,
      sort,
      folderNav,
      semantic.active,
      query,
      currentFolderId,
      writableHere,
      onPickFiles,
      onPickFolder,
      touch,
      onViewChange,
      onSortChange,
    ],
  )

  const picking = selection?.active === true
  const gestures = useSelectionGestures(selection?.onReplace && !semantic.active ? { ...selection, onReplace: selection.onReplace } : undefined, selectedFileId)
  useLevelUpKeys(gestures.ref, folderNav, !semantic.active && query.trim() === '', picking)
  const toggleSelected = selection?.onToggle ?? noToggle
  const place = useFilePlace(folderNav, onShowInFolder)

  const fileCard = (file: FileItem, extra: { match?: FileCardProps['match']; where?: string } = {}) => (
    <FileTile
      file={file}
      isSelected={selectedFileId === file.id}
      onSelectFile={onSelectFile}
      locale={locale}
      match={extra.match}
      showAssignment={showAssignment}
      renderActions={renderActions}
      wrapFile={wrapFile}
      draggable={liftable(file)}
      selecting={picking && !extra.match}
      checked={selection?.selectedKeys.has(documentKey(file.id)) === true}
      onToggle={toggleSelected}
      where={extra.where}
      onShowInFolder={place?.open}
    />
  )

  const navigate = folderNav?.onNavigate
  const openFound = useCallback(
    (id: string | null) => {
      clearSearch()
      navigate?.(id)
    },
    [clearSearch, navigate]
  )
  const folderTile = (folder: FolderItem, asRow: boolean, found = false) =>
    folderNav && (
      <LevelFolder
        folder={folder}
        asRow={asRow}
        folderNav={folderNav}
        where={found ? place?.of(folder.parentId) : undefined}
        itemCount={folderItemCount(folder.id)}
        lastModified={folderLastModified(folder.id)}
        knowledge={folderAggregates.tallies.get(folder.id)}
        onOpen={found ? openFound : folderNav.onNavigate}
        onDropDocument={onDropDocumentInFolder}
        onDropFolder={onDropFolderInFolder}
        onDropFiles={onDropFilesInFolder}
        onFileAim={onFileAim}
        canAcceptFolder={canAcceptFolder}
        canMoveFolderTo={canMoveFolderTo}
        editing={editingFolderId === folder.id}
        onEditFolder={setEditingFolderId}
        onNewInside={setCreateFolderIn}
        picking={!asRow && picking}
        checked={picking && selection?.selectedKeys.has(folderKey(folder.id)) === true}
        onToggle={toggleSelected}
      />
    )

  const folderDepth = useMemo(() => folderDepthOf(folderNav, currentFolderId), [folderNav, currentFolderId])

  const { canAcceptFolder, canMoveFolderTo } = useFolderDropRules(folderNav)

  const childFolders = useMemo(
    () => sortFolders((folderNav?.folders ?? []).filter((f) => f.parentId === currentFolderId), shownSort, locale),
    [folderNav?.folders, currentFolderId, shownSort, locale]
  )

  const levelEmpty = files.length === 0 && childFolders.length === 0 && !paging?.hasMore
  const listingShape = `${currentFolderId}:${view}:${searching}:${semantic.active}:${Boolean(slice)}:${!isLoading && levelEmpty}`
  const navDirection = useLevelDirection(folderDepth, listingShape)
  const arrivesInPlace = navDirection === 0 && 'arrives'
  const [drawnAs, setDrawnAs] = useState(isLoading ? null : listingShape)
  if (drawnAs !== null && drawnAs !== listingShape) setDrawnAs(null)
  const atOnce = drawnAs !== null || undefined

  const folderAggregates = useMemo(
    () => folderRollupsOf(folderStats, files, searchFiles, folderNav?.folders, showOlderRevisions),
    [folderStats, files, searchFiles, folderNav?.folders, showOlderRevisions]
  )

  const counted = folderStats !== undefined || paging === undefined
  const folderItemCount = (folderId: string): number | undefined => (counted ? (folderAggregates.counts.get(folderId) ?? 0) : undefined)

  const folderLastModified = (folderId: string): string | null =>
    folderAggregates.tallies.get(folderId)?.latest ?? null

  if (isLoading) {
    return (
      <>
        {folderNav?.folders.some((folder) => folder.id === currentFolderId) && !semantic.active && (
          <FolderBreadcrumbRow folders={folderNav.folders} currentFolderId={currentFolderId} onNavigate={folderNav.onNavigate} />
        )}
        <FileBrowserSkeleton view={view} withFolders={folderNav !== undefined} />
      </>
    )
  }

  if (filterEmptyNotice) {
    return (
      <div key="filter-empty" className="arrives flex min-h-full items-center justify-center p-8 phone:pb-32">
        <EmptyState
          variant="bare"
          icon={FilterX}
          title={filterEmptyNotice.title}
          description={filterEmptyNotice.description}
          action={
            <Button variant="secondary" size="sm" onClick={filterEmptyNotice.onClear}>
              {t('browser.clearFilters')}
            </Button>
          }
        />
      </div>
    )
  }

  const newPageControl = newPage && writableHere && <NewPageButton newPage={newPage} attr="files-empty-new-page" />
  const emptyLevelActions = newPageControl ? (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {uploadControl}
      {newPageControl}
    </div>
  ) : (
    uploadControl
  )

  const corpusEmpty = shelfEmpty ?? (searchFiles ?? files).length === 0
  if (corpusEmpty && (folderNav?.folders ?? []).length === 0 && !(beside && searching)) {
    if (beside) return <p className={cn(CONTENT_MAX, 'text-muted-foreground px-4 pt-6 text-sm')} data-testid="files-beside-empty">{beside.whileEmpty}</p>
    return (
      <div key="shelf-empty" className="arrives flex min-h-full items-center justify-center p-8 phone:pb-32">
        <EmptyState variant="bare"
          art={<RisoPrint id="vignetten/planschrank/empty" />}
          title={t('browser.noDocumentsTitle')}
          description={t(`browser.noDocumentsDescription.${shelfSource}`)}
          action={emptyLevelActions}
        />
      </div>
    )
  }

  const currentFolder =
    folderNav && currentFolderId ? (folderNav.folders.find((folder) => folder.id === currentFolderId) ?? null) : null
  const nothingToPick = searching ? hits.keys.length === 0 : orderedFiles.length === 0 && childFolders.length === 0

  const pagingFooter = paging ? (
    <LoadMore
      hasMore={paging.hasMore}
      loading={paging.loading}
      failed={paging.failed}
      onLoadMore={paging.onLoadMore}
      loadMoreLabel={t('browser.loadMore')}
      loadingLabel={t('browser.loadingMore')}
      failedLabel={t('browser.loadMoreFailed')}
    />
  ) : null

  return (
    <div ref={gestures.ref} {...gestures.handlers} tabIndex={-1} aria-busy={waiting || undefined} className={cn('arrives flex min-h-full flex-col', waiting && 'pointer-events-none')} data-after-placeholder={atOnce}>
      {gestures.overlay}
      {/* The path, Finder-style: where the reader stands, every ancestor a
          click back out, and "New folder" for the level they are in. Hidden
          while a query is active in either mode (the query is the context and
          its results span the corpus). */}
      {folderNav && !semantic.active && (
        <FolderBreadcrumbRow
          searching={searching}
          itemCount={currentFolderId === null ? undefined : folderItemCount(currentFolderId)}
          folders={folderNav.folders}
          currentFolderId={folderNav.currentFolderId}
          onNavigate={folderNav.onNavigate}
          onDropDocument={onDropDocumentInFolder}
          onDropFolder={onDropFolderInFolder}
          canAcceptFolder={canAcceptFolder}
          onDropFiles={onDropFilesInFolder}
          onFileAim={onFileAim}
          mayWriteAt={(folderId) => mayWriteAt(folderNav, folderId)}
          readOnly={!writableHere}
        >
          {/* Wherever the reader may file, at a level of folders only too (disabled, nothing to pick): a press that came
              and went moved the presses beside it under the pointer (finding 19). */}
          {selection?.onStart && (
            <SelectionToggle
              ref={selection.toggleRef}
              selecting={picking}
              nothingToPick={nothingToPick}
              glyphOnPhone={folderNav.currentFolderId !== null}
              onPress={picking ? selection.onClear : selection.onStart}
            />
          )}
        </FolderBreadcrumbRow>
      )}

      {/* While the field filters, the query is where the reader is: the title says it and how much it found, the crumb
          where it searches (all of Dateien or the chosen folder), and the phone's ← clears it (finding 13). */}
      {searching && placeSlot && (
        <ProjectSectionPlace
          title={t('browser.searchTitle', { query: query.trim() })}
          trail={<span className="min-w-0 truncate">{searchFolderId && place ? place.of(searchFolderId) : nav('sections.files')}</span>}
          up={searchUp}
          count={paging?.hasMore || hits.keys.length === 0 || (beside && searchFolderId === null) ? undefined : t('browser.searchCount', { count: hits.keys.length })}
        />
      )}
      {/* What the agent knows about the level's whole subtree. Hidden while a
          query runs for the same reason the breadcrumb is: the query is the
          context then, and its results span the corpus. */}
      {/* The folder's description, where it has one, as the first line under the tabs; „Beschreiben …“ is in the
          folder's ⋯ one level up. An empty line with its ghost press alone at the column's end was a row of nothing. */}
      {currentFolder?.description && !semantic.active && !searching && (
        <div className={cn(CONTENT_MAX, 'px-4', rootRowGone ? 'pt-0' : 'pt-3')}>
          <FolderDescriptionLine
            folder={currentFolder}
            canEdit={Boolean(folderNav?.onDescribeFolder) && writableHere}
            onEdit={() => folderNav?.onDescribeFolder?.(currentFolder.id)}
          />
        </div>
      )}
      {/* What could not be read, said at the top only when something was (KAN-86); the read state is the list's last line. */}
      {unreadHint && !semantic.active && !searching && <div className={cn(CONTENT_MAX, 'px-4 pt-4')}>{unreadHint}</div>}
      {/* The agent's filing suggestions for the documents of this level, one line
          per target folder, when one folder would collect two or more: the
          decision that moves several files, made where they are all in view. */}
      {!semantic.active && !searching && !slice && (
        <FilingViewBar documentIds={levelDocumentIds} className={`${CONTENT_MAX} px-4 pt-4`} />
      )}

      <ActionMenu mode="context" entries={listingEntries}>
      {semantic.active ? (
        <SemanticSearchResults
          search={search}
          view={view}
          selectedFileId={selectedFileId}
          onSelectFile={onSelectFile}
          renderActions={renderActions}
          wrapFileRow={wrapFileRow}
          fileCard={fileCard}
          place={place}
        />
      ) : searching ? (
        <NameSearchResults
          hits={hits}
          query={query}
          view={view}
          namesOnly={searchMatchesNamesOnly}
          onClear={search.clear}
          suggestion={suggestion}
          onSuggestion={search.setQuery}
          pending={Boolean(paging?.hasMore || paging?.loading)}
          footer={pagingFooter}
          list={{ selectedFileId, onSelectFile, renderActions, wrapRow: wrapFileRow, sort, rowSort, isSorting, onSortChange, selection, place, draggable: liftable }}
          fileCard={fileCard}
          folderTile={(folder, asRow) => folderTile(folder, asRow, true)}
          whereOf={(folderId) => place?.of(folderId)}
          beside={searchFolderId === null ? beside?.search(query.trim()) : undefined}
          heading={searchFolderId === null ? beside?.heading : undefined}
        />
      ) : slice ? (
        <BriefSliceListing
          slice={slice}
          orderedSlice={orderedSlice}
          view={view}
          sort={sort}
          onSortChange={onSortChange}
          selectedFileId={selectedFileId}
          onSelectFile={onSelectFile}
          renderActions={renderActions}
          wrapFileRow={wrapFileRow}
          selection={selection}
          fileCard={fileCard}
        />
      ) : levelEmpty ? (
        <motion.div
          key={`empty-${currentFolderId ?? 'root'}`}
          {...levelTransition(navDirection, 16)}
          className={cn(CONTENT_MAX, 'px-4 pt-6', arrivesInPlace)}
        >
          <EmptyState variant="bare" className="items-start py-0 text-left"
            icon={FolderOpen}
            title={t('browser.folderEmptyTitle')}
            description={t(touch ? 'browser.folderEmptyDescriptionTouch' : 'browser.folderEmptyDescription')}
            action={writableHere ? emptyLevelActions : undefined}
          />
        </motion.div>
      ) : view === 'list' ? (
        <motion.div
          key={`list-${currentFolderId ?? 'root'}`}
          {...levelTransition(navDirection, 16)}
          className={cn(CONTENT_MAX, arrivesInPlace)}
          data-after-placeholder={atOnce}
        >
            {beside && !currentFolderId && (
              <SectionLabel as="h2" className="px-4 pt-6" data-testid="files-own-heading">
                {beside.heading}
              </SectionLabel>
            )}
            {(orderedFiles.length > 0 || (folderNav && childFolders.length > 0)) && (
              <FileListView
                folderRows={folderNav && childFolders.length > 0 ? childFolders.map((folder) => <Fragment key={folder.id}>{folderTile(folder, true)}</Fragment>) : undefined}
                files={orderedFiles}
                selectedFileId={selectedFileId}
                onSelectFile={onSelectFile}
                renderActions={renderActions}
                wrapRow={wrapFileRow}
                sort={sort}
                rowSort={rowSort}
                isSorting={isSorting}
                onSortChange={onSortChange}
                draggable={liftable}
                selection={selection}
              />
            )}
            {pagingFooter}
        </motion.div>
      ) : (
        <motion.div
          key={`grid-${currentFolderId ?? 'root'}`}
          {...levelTransition(navDirection, 20)}
          aria-busy={isSorting || undefined}
          className={cn(CONTENT_MAX, 'px-4 pb-4 pt-6', arrivesInPlace)}
          data-after-placeholder={atOnce}
        >
            {/* ONE ENTRANCE FOR THE LEVEL, NOT ONE PER TILE. A `motion.div` per cell compounded with the level's own
                slide, and motion writes `initial` into the server's HTML, so every card shipped at `opacity: 0`
                until hydration. The level's transition carries the grid: one animation, a Finder-style drill. */}
            <div className={cn(isSorting && WAITS_FOR_THE_ORDER)}>
              <FoldersThenFiles
                folders={folderNav ? childFolders : []}
                files={orderedFiles}
                folderTile={(folder) => folderTile(folder, false)}
                fileCard={fileCard}
                foldersTestId="folder-tiles"
                heading={currentFolderId ? undefined : beside?.heading}
              />
            </div>
            {pagingFooter}
        </motion.div>
      )}
      </ActionMenu>
      {brief && !semantic.active && !searching && <div className={cn(CONTENT_MAX, 'arrives px-4 pb-8')} data-after-placeholder={atOnce}>{brief}</div>}
      {selection && <ListingEndRoom taken={picking} />}
      {folderNav && !folderNav.readOnly && (
        <NewFolderDialog
          open={createFolderIn !== undefined}
          onOpenChange={(open) => {
            if (!open) setCreateFolderIn(undefined)
          }}
          onCreate={(name) => folderNav.onCreateFolder(name, createFolderIn ?? undefined)}
        />
      )}
    </div>
  )
}

const noToggle = (): void => undefined
