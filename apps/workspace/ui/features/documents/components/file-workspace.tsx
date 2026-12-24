'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AlertCircle } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { cn } from '@/lib/utils'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { pagesCopy } from '@/i18n/namespaces/pages'
import type { FileItem, FolderItem } from '../file-types'
import type { DocumentWireRow } from '../lib/file-item'
import { mayChangeFile, mayWritePages, type FileShelf } from '../lib/file-shelf'
import { SearchWorkspace, ShelfSearchBack, useShelfSearchMode, type SearchSurface } from '@/features/search'
import { activeFilterCount } from '../lib/file-filters'
import { usePhoneLayout } from '../hooks/use-phone-layout'
import { useFileWorkspaceListing } from '../hooks/use-file-workspace-listing'
import { useFileWorkspaceChanges } from '../hooks/use-file-workspace-changes'
import { useFileWorkspacePreview } from '../hooks/use-file-workspace-preview'
import { useFileWorkspaceNewPage } from '../hooks/use-file-workspace-new-page'
import { useFileWorkspaceUploads } from '../hooks/use-file-workspace-uploads'
import { useFileWorkspaceDrop } from '../hooks/use-file-workspace-drop'
import { useFileWorkspaceView } from '../hooks/use-file-workspace-view'
import { useCompletionToast } from '../hooks/use-completion-toast'
import { useErrorToast } from '../hooks/use-error-toast'
import { useDocumentsStore } from '../store'
import { useDocumentSelection } from '../hooks/use-document-selection'
import { useRootSortEntry } from '../hooks/use-root-sort-entry'
import { useLevelScroll } from '../hooks/use-level-scroll'
import { useUndoShortcut } from '../hooks/use-undo-shortcut'
import { usePasteShortcut } from '../hooks/use-paste-shortcut'
import { useZipDownload, ZipDownloadContext } from '../hooks/use-zip-download'
import { NewPageContext } from '../hooks/use-new-page'
import { UploadIntoContext } from '../hooks/use-upload-into'
import { useShowInFolder } from '../hooks/use-show-in-folder'
import { useSearchWithin } from '../hooks/use-search-within'
import { useSearchPicking } from '../hooks/use-search-picking'
import { SearchWithinSwitch } from './search-within-switch'
import {
  DocumentActionsTrigger,
  DocumentObjectMenu,
  type PageMenuHost,
} from './document-actions'
import { copyTargetOfShelf } from '../lib/copy-shelf'
import { SelectionGroupProvider, useSelectionGroup } from './selection-group'
import { FolderCreateContext, type FolderCreate } from './folder-picker-create'
import { CopyHereProvider } from './copy-here'
import { FolderDeleteConfirmDialog } from './folder-delete-confirm'
import { usePreviewWalk } from './preview-steps'
import { sortFiles } from '../lib/file-sort'
import { FileBrowserPane } from './file-browser-pane'
import { InboundMailWaitingLine } from './inbound-mail-waiting-line'
import { FileDropOverlay } from './file-drop-overlay'
import { FileFilterMenu } from './file-filter-menu'
import { RootSortDialog } from './root-sort/root-sort-dialog'
import { SelectionBar } from './selection-bar'
import { sortedFolderDestinations } from '../lib/folder-path-label'
import { documentKey } from '../lib/selection-key'
import { FilesHeaderControls } from './files-header-controls'
import { usePhoneRootTools } from './phone-root-tools'
import { FolderAccessDialog } from './folder-access-dialog'
import { FolderDescriptionDialog } from './folder-description-dialog'
import { FilingSuggestionsProvider } from './filing-suggestion'
import { FolderUploadDialog } from './folder-upload-dialog'
import { NameConflictDialog } from './name-conflict/name-conflict-dialog'
import { NameConflictAskContext } from '../hooks/use-name-conflict-prompt'
import { ProjectUppyUpload } from './project-uppy-upload'
import { PageImportDialog } from '../page-import/components/page-import-dialog'
import { RevisionSeriesNotice } from './revision-series-notice'
import { UploadTray } from './upload-tray'
import { UPLOAD_TRAY_SHEET } from './upload-tray-sheet'
import { UploadProblemAlert } from './upload-anyway'
import { NewFolderDialog } from './new-folder-dialog'
import { UploadFab } from './upload-fab'
import { PaneLoadError } from './pane-load-error'
import { FolderTreeColumn } from './folder-tree-column'
import { useOfferNewPageInFiles } from '@/hooks/use-new-page-offer'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { useFolderNavigation } from '../hooks/use-folder-navigation'
import { useFolderTreeShown } from '../hooks/use-folder-tree-state'


export interface FileWorkspaceProps {
  shelf: FileShelf
  renderHeader: (controls: ReactNode, state: { count: number | null }) => ReactNode
  moreEntries?: readonly ActionMenuEntry[]
  initialFolders?: readonly FolderItem[]
  initialFiles?: readonly DocumentWireRow[]
  initialNextCursor?: string | null
  initialFolderId?: string | null
  initialPhone?: boolean
  renderLevelNotice?: (level: { folderId: string | null; files: readonly FileItem[]; revision: string; reload: () => void }) => ReactNode
}

const renderDocumentActions = (): ReactNode => <DocumentActionsTrigger />

const SEARCH_PLACEHOLDER = {
  project: 'browser.searchPlaceholderProject',
  office: 'browser.searchPlaceholderOffice',
  personal: 'browser.searchPlaceholderPersonal',
} as const

const SEARCH_BACK = {
  project: 'backToFiles',
  office: 'backToShelf',
  personal: 'backToShelf',
} as const

function searchSurface(shelf: FileShelf, folderId: string | null): SearchSurface {
  if (shelf.source === 'project' && shelf.projectId) return { kind: 'project', projectId: shelf.projectId, folderId }
  return { kind: shelf.source === 'office' ? 'office_shelf' : 'personal', folderId }
}

export function FileWorkspace(props: FileWorkspaceProps) {
  const search = useShelfSearchMode()
  const within = useSearchWithin()
  if (!search.active) return <ShelfListing {...props} />
  const { shelf, renderHeader } = props
  const leading = within.offered ? <SearchWithinSwitch value={within.within} onChange={within.choose} /> : undefined
  return (
    <div className="flex h-full min-h-0 flex-col" data-testid="shelf-search">
      {renderHeader(<ShelfSearchBack onClose={search.close} label={SEARCH_BACK[shelf.source]} />, { count: null })}
      <div className="min-h-0 flex-1">
        <SearchWorkspace surface={searchSurface(shelf, search.folderId)} leading={leading} currentUserId={shelf.currentUserId} inset autoFocus />
      </div>
    </div>
  )
}

function ShelfListing({
  shelf,
  renderHeader,
  moreEntries,
  initialFolders,
  initialFiles,
  initialNextCursor = null,
  initialFolderId = null,
  initialPhone = false,
  renderLevelNotice,
}: FileWorkspaceProps) {
  const t = useTranslations(filesCopy)
  const tPages = useTranslations(pagesCopy)
  const { locale } = useLocale()
  const phone = usePhoneLayout(initialPhone)
  const { canManage, canCollaborate } = shelf
  const state = useFileWorkspaceListing({ shelf, initialFolders, initialFiles, initialNextCursor, initialFolderId })
  const {
    selectView,
    selectedFolderId,
    selectFolder,
    filters,
    setFilters,
    sort,
    rowSort,
    isSorting,
    setSort,
    search,
    pagedView,
    listing,
    level,
    tree,
    paneFiles,
    reloadSummary,
    reloadAll,
  } = state
  const { folders } = tree
  const changes = useFileWorkspaceChanges({ shelf, state })
  const {
    upload,
    isUploading,
    error,
    copyItems,
    moved,
    shelfUpload,
    pageImport,
    handleUpload,
    access,
    writableHere,
  } = changes
  const {
    handlers,
    channel,
    compareElement,
    selectFile,
  } = useFileWorkspacePreview({ shelf, state, copyItems })
  const { newPage: newPageInFolders, openPage } = useFileWorkspaceNewPage({ shelf, state, open: channel.open })
  const addsPages = mayWritePages(shelf)
  const newPage = addsPages && writableHere ? newPageInFolders : undefined
  useOfferNewPageInFiles(newPage ?? null)
  useCompletionToast(paneFiles, shelf)
  const errorToasts = useDocumentsStore((s) => s.errorToasts)
  useErrorToast(errorToasts ? error : null)
  const {
    activeUploads,
    filing,
    onFilingSettled,
    folderPathOf,
  } = useFileWorkspaceUploads({ shelf, state, changes })
  const [describingFolderId, setDescribingFolderId] = useState<string | null>(null)
  const {
    isDragging,
    isUnsupportedDrag,
    dropRefusal,
    surfaceDragHandlers,
    dropTargetLabel,
    fileAim,
    setFileAim,
    dropFilesInFolder,
  } = useFileWorkspaceDrop({ shelf, state, changes })
  const {
    view,
    tagOptions,
    filteredFiles,
    levelFiles,
    summaryTallies,
    topLevelOccupied,
    folderStats,
    briefSurface,
    filterEmptyNotice,
    shelfCount,
    listingError,
    retryListing,
  } = useFileWorkspaceView({ shelf, state, writableHere, handlers, phone })
  const [treeShown, setTreeShown] = useFolderTreeShown()
  useUndoShortcut()
  const levelScrollRef = useLevelScroll<HTMLDivElement>({ folderId: selectedFolderId, folders, loading: (pagedView ? level.isLoading : listing.isLoading) || tree.isFirstLoad, waitForLoad: pagedView })
  const selection = useDocumentSelection()
  const { exit: exitSelection, start: startSelection, replace: replaceSelection } = selection
  const searchingNow = search.query.trim() !== '' || search.semantic.active
  const sliceOpen = briefSurface.slice !== undefined
  const showInFolder = useShowInFolder({ searching: searchingNow, currentFolderId: selectedFolderId, foldersKnown: !tree.error, clearSearch: search.clear })
  const { within } = state
  useEffect(() => {
    exitSelection()
  }, [selectedFolderId, searchingNow, sliceOpen, exitSelection])
  const picking = useSearchPicking({ state, changes, searchFiles: filteredFiles, levelFiles, selection, shelf })
  const { pickable, mayChange } = picking
  const levelRevision = useMemo(() => levelFiles.map((file) => `${file.id}:${file.status ?? ''}`).join('|'), [levelFiles])
  const reloadLevel = useCallback(() => void reloadAll(), [reloadAll])
  const levelNotice = searchingNow || sliceOpen ? null : renderLevelNotice?.({ folderId: selectedFolderId, files: levelFiles, revision: levelRevision, reload: reloadLevel })

  const pickFilesRef = useRef<((folderId?: string | null) => void) | null>(null)
  const uploadInto = useCallback((folderId: string) => pickFilesRef.current?.(folderId), [])
  const pickFolderRef = useRef<(() => void) | null>(null)
  const [namingFolder, setNamingFolder] = useState(false)
  const takesFiles = canManage && writableHere
  const uploader = (props: Partial<Parameters<typeof ProjectUppyUpload>[0]>) => (
    <ProjectUppyUpload
      folderId={selectedFolderId}
      onUpload={handleUpload}
      isUploading={isUploading}
      onSendByMail={shelf.inboundMail?.openAddress}
      onImportMailArchive={shelf.openMailImport}
      onImportPages={() => pageImport.choose(selectedFolderId)}
      acceptsMailArchives={Boolean(shelf.takeMailArchives)}
      {...props}
    />
  )
  const add = (props: Partial<Parameters<typeof ProjectUppyUpload>[0]> = {}) =>
    takesFiles || newPage
      ? uploader({ allowFolders: true, takesFiles, newPage, onNewFolder: takesFiles && !tree.error ? () => setNamingFolder(true) : undefined, pickFilesRef, pickFolderRef, ...props })
      : undefined

  const { mayRootSort, rootSortShelf, rootSortOpen, setRootSortOpen, advancedEntries } = useRootSortEntry(shelf, canManage && access.mayWriteAt(null), topLevelOccupied)

  const rootToolsInMenu = phone && !tree.error
  const mayStartSelection = !sliceOpen && !search.semantic.active && pickable.length > 0
  const levelEntries = usePhoneRootTools({
    active: rootToolsInMenu,
    selecting: selection.active,
    onToggleSelection: selection.active ? exitSelection : mayStartSelection ? () => startSelection() : undefined,
  })
  const selectionToggleRef = useRef<HTMLButtonElement>(null)
  const closeSelectionBar = (): void => {
    exitSelection()
    selectionToggleRef.current?.focus()
  }

  const controls = (
    <FilesHeaderControls
      phone={phone}
      view={view}
      onViewChange={selectView}
      binHref={shelf.bin?.href}
      openPointsHref={shelf.source === 'project' ? undefined : shelf.openPoints?.href}
      inboundMail={shelf.source !== 'project' && shelf.inboundMail ? { href: shelf.inboundMail.href, waiting: shelf.inboundMail.waiting } : undefined}
      filterCount={activeFilterCount(filters, canCollaborate)}
      renderFilter={(compact, anchored) => (
        <FileFilterMenu
          anchored={anchored}
          canCollaborate={canCollaborate}
          filters={filters}
          onFiltersChange={setFilters}
          sort={sort}
          onSortChange={setSort}
          sortDisabled={search.semantic.active}
          tagOptions={tagOptions}
          compact={compact}
        />
      )}
      search={{
        value: search.query,
        onChange: search.setQuery,
        onSubmit: search.run,
        onClear: search.clear,
        placeholder: t(SEARCH_PLACEHOLDER[shelf.source]),
        within: within.offered && !tree.error && (search.query.trim() !== '' || within.within === 'folder') ? <SearchWithinSwitch value={within.within} onChange={within.choose} /> : undefined,
      }}
      add={phone ? undefined : add()}
      tree={tree.error || folders.length === 0 ? undefined : { shown: treeShown, onShownChange: setTreeShown }}
      moreEntries={moreEntries}
      levelEntries={levelEntries}
      moreRef={rootToolsInMenu ? selectionToggleRef : undefined}
      advancedEntries={advancedEntries}
    />
  )

  const inSheet = shelf.source === 'office'
  const uploadFab = phone && !selection.active ? add({ glyphOnly: true }) : undefined

  const folderDestinations = useMemo(() => sortedFolderDestinations(folders), [folders])
  const { documentActionsAt } = access
  const { documentScope, fileActions } = shelf
  const askable = shelf.askAbout !== undefined
  const askAbout = useStableCallback((file: FileItem) => shelf.askAbout?.(file))
  const { source, projectId: shelfProjectId } = shelf
  const openMade = useStableCallback(openPage)
  const pages = useMemo((): PageMenuHost | undefined => {
    const target = copyTargetOfShelf({ source, projectId: shelfProjectId })
    return target ? { shelf: target, openMade, onArranged: handlers.onArranged } : undefined
  }, [source, shelfProjectId, openMade, handlers])
  const mayChangeThis = useCallback((file: FileItem) => mayChangeFile({ source, canManage }, file), [source, canManage])
  const objectMenu = useCallback(
    (file: FileItem, node: ReactNode, asChild: boolean) => (
      <DocumentObjectMenu
        asChild={asChild}
        document={file}
        scope={documentScope}
        canManage={mayChangeThis(file)}
        actions={documentActionsAt(file.folderId)}
        destinations={folderDestinations}
        onOpen={() => selectFile(file.id)}
        onAsk={askable ? () => askAbout(file) : undefined}
        extraEntries={fileActions?.(file)}
        onRenamed={handlers.onRenamed}
        onDeleted={handlers.onDeleted}
        onMoved={moved}
        onCopy={copyItems}
        pages={pages}
        onReingested={handlers.onReingested}
        onSelectMode={search.semantic.active ? undefined : () => startSelection(documentKey(file.id))}
        onShowInFolder={showInFolder.offeredFor(file) ? () => showInFolder.open(file) : undefined}
        linkable
        onTagsUpdated={handlers.onTagsUpdated}
      >
        {node}
      </DocumentObjectMenu>
    ),
    [
      documentScope,
      mayChangeThis,
      documentActionsAt,
      folderDestinations,
      selectFile,
      askable,
      askAbout,
      fileActions,
      handlers,
      moved,
      copyItems,
      pages,
      search.semantic.active,
      startSelection,
      showInFolder,
    ]
  )
  const { slice } = briefSurface
  const { hits: contentHits, active: searchingContent } = search.semantic
  const { searching: searchingNames, hitFiles } = picking
  const filesOnScreen = useMemo(() => {
    if (searchingContent) return contentHits
    if (searchingNames) return hitFiles
    return slice ? sortFiles(slice.files, sort, locale) : sortFiles(levelFiles, rowSort, locale)
  }, [searchingContent, contentHits, searchingNames, hitFiles, slice, levelFiles, sort, rowSort, locale])
  usePreviewWalk(filesOnScreen, channel.openId, selectFile, pagedView && !searchingContent && !slice ? level : undefined)
  const zip = useZipDownload(shelf)
  const group = useSelectionGroup({ selection, pickable, more: pagedView ? level : undefined, destinations: folderDestinations, currentFolderId: tree.error ? undefined : selectedFolderId, dropInFolder: picking.dropInFolder, moveItems: picking.moveItems, copyItems, reloadSummary, downloadZip: zip.downloadDocuments, binMany: picking.binMany, mayWriteFolder: picking.mayWriteFolder, mayChange, mayCopy: true, pagesOnly: picking.pagesOnly })
  usePasteShortcut(group.hasClipboard && mayChange && !searchingNow ? () => group.paste(selectedFolderId) : undefined)
  const { createFolder } = tree
  const folderCreate = useMemo<FolderCreate | null>(
    () => (canManage && !tree.error ? { create: (name, parentId) => createFolder(name, parentId ?? undefined), mayCreateIn: access.mayWriteAt } : null),
    [canManage, tree.error, createFolder, access.mayWriteAt]
  )
  const wrapFile = useCallback((file: FileItem, card: ReactNode) => objectMenu(file, card, false), [objectMenu])
  const wrapFileRow = useCallback((file: FileItem, row: ReactNode) => objectMenu(file, row, true), [objectMenu])

  const { folderNav, drops: folderDrops } = useFolderNavigation({
    tree,
    accessNav: access.folderNav,
    currentFolderId: selectedFolderId,
    canManage,
    movesPages: addsPages,
    selectFolder,
    describeFolder: setDescribingFolderId,
    copyItems,
    dropDocuments: group.dropDocumentsInFolder,
    dropFiles: dropFilesInFolder,
  })
  const drops = { ...folderDrops, onFileAim: setFileAim }

  return (
    <SelectionGroupProvider group={group}>
    <ZipDownloadContext.Provider value={zip}>
    <UploadIntoContext.Provider value={canManage ? uploadInto : null}>
    <NewPageContext.Provider value={addsPages ? newPageInFolders : null}>
    <FilingSuggestionsProvider
      byDocument={filing.byDocument}
      byFolder={filing.byFolder}
      onSettled={onFilingSettled}
      folderPathOf={folderPathOf}
    >
    <NameConflictAskContext.Provider value={changes.conflictPrompt.ask}>
    <FolderCreateContext.Provider value={folderCreate}>
    <CopyHereProvider shelf={shelf}>
    <div className="relative flex h-full flex-col" {...(canManage ? surfaceDragHandlers : {})} data-testid="workspace-dropzone">
      <FileDropOverlay
        show={canManage && isDragging}
        isUnsupported={isUnsupportedDrag}
        uploadLabel={dropTargetLabel}
        unsupportedLabel={t('workspace.dropUnsupported')}
        refusal={fileAim ? fileAim.refusal : dropRefusal}
        testId="workspace-drop-overlay"
      />

      {/* The count is a claim about the whole shelf: the summary's on a paged
          level, the drained listing's once its last page is in. */}
      {renderHeader(controls, { count: shelfCount })}

      {error && <UploadProblemAlert message={error} onDismiss={upload.clearError} />}

      <div className="flex min-h-0 flex-1">
      {folderNav && <FolderTreeColumn shown={treeShown} folderNav={folderNav} shelfKey={`${shelf.source}:${shelf.projectId ?? ''}`} {...drops} />}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="listing-container shrink-0 px-4 md:px-8">
        <UploadTray
          files={activeUploads}
          onRetry={(id) => void upload.retryFile(id)}
          onCancel={upload.cancelFile}
          onCancelAll={upload.cancelUpload}
          onDismiss={upload.dismissFiles}
          onOpenDocument={handlers.onOpenDocument}
          className={UPLOAD_TRAY_SHEET}
        />
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* Folder listing failed: say so once, above a browser that falls open
            to the whole corpus, instead of hiding every filed document. */}
        {tree.error && (
          <div className={NOTICE_STRIP}>
            <PaneLoadError message={t('workspace.foldersLoadError')} onRetry={() => void tree.load()} inline />
          </div>
        )}
        {/* The drain hit its ceiling: say which documents are missing rather
            than let search, filters and the upload plan pretend to be whole. */}
        {!pagedView && listing.truncated && (
          <div className={NOTICE_STRIP}>
            <Alert>
              <AlertCircle className="size-4" />
              <AlertDescription>{t('workspace.listTruncated', { count: listing.files.length })}</AlertDescription>
            </Alert>
          </div>
        )}

        {/* Mail waiting in the E-Mail-Eingang, said once above the root of a shelf without Dateien's tabs: in a
            project the E-Mail-Eingang tab carries the count, and a line here said it twice. */}
        {shelf.source !== 'project' && shelf.inboundMail && selectedFolderId === null && (shelf.inboundMail.waiting ?? 0) > 0 && (
          <div className={NOTICE_STRIP}>
            <InboundMailWaitingLine href={shelf.inboundMail.href} count={shelf.inboundMail.waiting ?? 0} more={shelf.inboundMail.more} />
          </div>
        )}

        <div ref={levelScrollRef} className={cn('scroll-fade-bottom min-h-0 min-w-0 flex-1 overflow-y-auto', inSheet && 'pb-[env(safe-area-inset-bottom)]')}>
          {levelNotice && <div className={cn(NOTICE_STRIP, 'pb-1')}>{levelNotice}</div>}
          {canManage && !searchingNow && !sliceOpen && (
            <div className={cn(NOTICE_STRIP, 'pb-1 empty:hidden')}>
              <RevisionSeriesNotice files={levelFiles} onChanged={reloadLevel} />
            </div>
          )}
          {listingError ? (
            <PaneLoadError message={t('workspace.documentsLoadError')} onRetry={retryListing} />
          ) : (
            <FileBrowserPane
              files={levelFiles}
              shelfSource={shelf.source}
              searchFiles={filteredFiles}
              showOlderRevisions={filters.showOlderRevisions}
              selectedFileId={channel.openId}
              onSelectFile={selectFile}
              isLoading={(pagedView ? level.isLoading : listing.isLoading) || tree.isFirstLoad}
              {...(pagedView
                ? {
                    paging: {
                      hasMore: level.hasMore,
                      loading: level.isLoadingMore || isSorting,
                      failed: level.moreError,
                      onLoadMore: level.loadMore,
                    },
                    folderStats,
                    shelfEmpty: summaryTallies ? summaryTallies.total === 0 : undefined,
                    searchMatchesNamesOnly: true,
                  }
                : {})}
              search={search}
              view={view}
              onViewChange={selectView}
              sort={sort}
              rowSort={rowSort}
              isSorting={isSorting}
              onSortChange={setSort}
              showAssignment={canCollaborate}
              filterEmptyNotice={filterEmptyNotice}
              onDropDocumentInFolder={drops.onDropDocument}
              mayMoveFile={mayChangeThis}
              onDropFolderInFolder={drops.onDropFolder}
              onDropFilesInFolder={drops.onDropFiles}
              onFileAim={setFileAim}
              onPickFiles={canManage ? () => pickFilesRef.current?.() : undefined}
              onPickFolder={canManage ? () => pickFolderRef.current?.() : undefined}
              wrapFile={wrapFile}
              wrapFileRow={wrapFileRow}
              renderActions={renderDocumentActions}
              folderNav={folderNav}
              newPage={newPage}
              uploadControl={takesFiles ? uploader({ variant: phone ? 'secondary' : 'default', size: 'default', label: t('workspace.uploadDocuments') }) : undefined}
              brief={briefSurface.brief}
              unreadHint={briefSurface.unreadHint}
              slice={briefSurface.slice}
              rootToolsInMenu={rootToolsInMenu}
              onShowInFolder={tree.error ? undefined : showInFolder.open}
              searchFolderId={state.searchFolderId}
              selection={{
                active: selection.active,
                selectedKeys: selection.selectedKeys,
                onToggle: selection.toggle,
                onStart: sliceOpen ? undefined : () => startSelection(),
                toggleRef: selectionToggleRef,
                onReplace: sliceOpen ? undefined : replaceSelection,
                onClear: exitSelection,
                onSelectAll: group.selectAll,
                onDelete: mayChange ? group.openDeleteDialog : undefined,
                onCut: mayChange ? group.cut : undefined,
                onCopy: canManage ? group.copy : undefined,
              }}
            />
          )}
        </div>
      </div>
      </div>
      </div>

      <Arrival>
        {selection.active && (
          <SelectionBar
            count={selection.selectedKeys.size}
            total={pickable.length}
            more={group.selectingAll || (pagedView && level.hasMore)}
            canMove={mayChange && folderDestinations.length > 0}
            onSelectAll={group.selectAll}
            onMove={group.openMoveSheet}
            onCopy={group.openCopySheet}
            onDownloadZip={group.downloadSelection}
            onDelete={mayChange ? group.openDeleteDialog : undefined}
            onDone={closeSelectionBar}
          />
        )}
      </Arrival>
      {uploadFab && <UploadFab inSheet={inSheet}>{uploadFab}</UploadFab>}
      <NewFolderDialog open={namingFolder} onOpenChange={setNamingFolder} onCreate={(name) => tree.create(name, selectedFolderId ?? undefined)} />
      <p role="status" className="sr-only">
        {newPageInFolders.creating ? tPages('creating') : null}
      </p>
      {group.moveSheet}
      {group.deleteDialog}
      <FolderDeleteConfirmDialog ask={tree.deleteConfirm} />

      {/* „Wollen Sie aktualisieren?" — the plan a dropped folder opens, before
          anything moves. Rendered unconditionally so its own exit transition
          runs; `open` is what decides. */}
      <FolderUploadDialog
        open={shelfUpload.decision.open}
        onOpenChange={shelfUpload.decision.setOpen}
        plan={shelfUpload.decision.plan}
        currentFolderName={
          selectedFolderId ? (folders.find((folder) => folder.id === selectedFolderId)?.name ?? null) : null
        }
        onConfirm={shelfUpload.applyFolderPlan}
        pending={shelfUpload.decision.pending}
        kind={shelfUpload.decision.kind}
        onReleaseChange={shelfUpload.onReleaseChange}
        onRevisionChange={shelfUpload.onRevisionChange}
        onConflictChange={shelfUpload.onConflictChange}
      />

      {/* A name another document already holds in the target folder, met at the
          server after the plan was shown (a race, a loose file, a move). */}
      <NameConflictDialog prompt={shelfUpload.conflictPrompt} />

      <PageImportDialog
        pageImport={pageImport}
        onUploadAsFiles={(files, folderId) => handleUpload(files, { folderId, asFiles: true })}
        onOpenPage={openPage}
      />

      {/* What belongs in a folder (migration 0145), on both shelves. */}
      <FolderDescriptionDialog
        folder={folders.find((folder) => folder.id === describingFolderId) ?? null}
        onOpenChange={(next) => !next && setDescribingFolderId(null)}
        onSave={tree.describe}
      />

      {/* Who may read and write a folder (ADR-0088), a project's only. Saving
          moves and re-reads the folder's documents, so both listings are read
          again. */}
      {mayRootSort && (
        <RootSortDialog
          shelf={rootSortShelf}
          open={rootSortOpen}
          onOpenChange={setRootSortOpen}
          onApplied={() => void reloadAll()}
        />
      )}

      {shelf.folderAccess && (
        <FolderAccessDialog
          open={access.editingFolderId !== null}
          onOpenChange={(next) => !next && access.setEditingFolderId(null)}
          projectId={shelf.folderAccess.projectId}
          folder={folders.find((folder) => folder.id === access.editingFolderId) ?? null}
          onSaved={() => {
            void tree.load()
            void reloadAll()
          }}
        />
      )}

      {compareElement}
    </div>
    </CopyHereProvider>
    </FolderCreateContext.Provider>
    </NameConflictAskContext.Provider>
    </FilingSuggestionsProvider>
    </NewPageContext.Provider>
    </UploadIntoContext.Provider>
    </ZipDownloadContext.Provider>
    </SelectionGroupProvider>
  )
}

const NOTICE_STRIP = 'listing-container px-4 pt-3 md:px-8'
