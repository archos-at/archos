'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { useSearchParams } from 'next/navigation'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { createDocumentByNameClient } from '@/features/documents/lib/document-lookup-client'
import { shelfSummaryUrl, type LevelPageRequest } from '@/lib/documents/level-client'
import type { FileItem, FolderItem } from '../file-types'
import type { DocumentWireRow } from '../lib/file-item'
import type { FileShelf } from '../lib/file-shelf'
import { LEVEL_SEARCH_DEBOUNCE_MS, fileSortOf, levelSortOf, readFamiliesOf, readsWholeShelf } from '../lib/level-view'
import { NO_FILE_FILTERS, type FileFilters } from '../lib/file-filters'
import { COMPARE_PARAM } from '../lib/revision-compare-link'
import { mergeById } from '../lib/merge-by-id'
import { useFileSearch } from './use-file-search'
import { useFileListing } from './use-file-listing'
import { useShelfSummary } from './use-shelf-summary'
import { useFolderTree } from './use-folder-tree'
import { useLevelListing } from './use-level-listing'
import { useLinkedDocuments } from './use-linked-documents'
import { useDropMissingLink } from './use-drop-missing-link'
import { useFolderParam } from './use-folder-param'
import { useSortPreference } from './use-sort-preference'
import { useViewPreference } from './use-view-preference'
import { useSearchWithin } from './use-search-within'
import { usePagesLeft } from './use-pages-left'
import { useNewPagesLeft } from '../lib/new-pages-left'

function useWithoutPagesLeft<Listing extends { files: FileItem[] }>(listing: Listing): Listing {
  const leaving = useNewPagesLeft((state) => state.leaving)
  const files = useMemo(() => (leaving.size === 0 ? listing.files : listing.files.filter(({ id }) => !leaving.has(id))), [leaving, listing.files])
  return { ...listing, files }
}

export function useFileWorkspaceListing({
  shelf,
  initialFolders,
  initialFiles,
  initialNextCursor,
  initialFolderId,
}: {
  shelf: FileShelf
  initialFolders?: readonly FolderItem[]
  initialFiles?: readonly DocumentWireRow[]
  initialNextCursor: string | null
  initialFolderId: string | null
}) {
  const { canCollaborate } = shelf
  const t = useTranslations(filesCopy)
  const searchParams = useSearchParams()

  const [chosenView, selectView] = useViewPreference()
  const [selectedFolderId, selectFolder] = useFolderParam()
  const [filters, setFilters] = useState<FileFilters>(NO_FILE_FILTERS)
  const [sort, setSort] = useSortPreference()
  const within = useSearchWithin()
  const typed = useFileSearch(shelf.endpoints, within.folderId)
  const serverQuery = useDebouncedValue(typed.query.trim(), LEVEL_SEARCH_DEBOUNCE_MS)

  const wholeShelf = readsWholeShelf(filters, sort, canCollaborate)
  const [detailsWanted, setDetailsWanted] = useState(false)
  const pagedView = !wholeShelf

  const wholeListing = useFileListing({
    endpoints: shelf.endpoints,
    agentAuthoredOnly: filters.agentAuthoredOnly,
    includeArchived: filters.includeArchived,
    enabled: wholeShelf || detailsWanted,
  })
  const listing = useWithoutPagesLeft(wholeListing)
  const shelfSummary = useShelfSummary({
    url: shelfSummaryUrl(shelf.endpoints, {
      agentAuthoredOnly: filters.agentAuthoredOnly,
      includeArchived: filters.includeArchived,
      includeOlder: filters.showOlderRevisions,
    }),
  })

  const reloadFilesRef = useRef<() => Promise<void>>(() => Promise.resolve())
  const reloadFiles = useCallback(() => reloadFilesRef.current(), [])

  const tree = useFolderTree({
    foldersUrl: shelf.endpoints.folders,
    initialFolders,
    initialRootAccess: shelf.folderAccess?.initialRootAccess,
    selectedFolderId,
    onSelectFolder: selectFolder,
    reloadFiles,
    binHref: shelf.bin?.href,
  })

  const levelSort = levelSortOf(sort)
  const searchingServer = serverQuery !== ''
  const searchFolderId = tree.error ? null : within.folderId
  const levelFolderId = tree.error ? undefined : searchingServer ? (searchFolderId ?? undefined) : selectedFolderId
  const levelRequest = useMemo((): Omit<LevelPageRequest, 'limit'> | null => {
    if (!pagedView || levelSort === null) return null
    return {
      list: shelf.endpoints.list,
      listParams: shelf.endpoints.listParams,
      folderId: levelFolderId,
      subtree: searchingServer && searchFolderId !== null,
      sort: levelSort,
      dir: sort.direction,
      q: searchingServer ? serverQuery : undefined,
      states: readFamiliesOf(filters.statuses),
      agentAuthoredOnly: filters.agentAuthoredOnly,
      includeArchived: filters.includeArchived,
    }
  }, [
    pagedView,
    levelSort,
    sort.direction,
    shelf.endpoints.list,
    shelf.endpoints.listParams,
    levelFolderId,
    searchFolderId,
    searchingServer,
    serverQuery,
    filters.statuses,
    filters.agentAuthoredOnly,
    filters.includeArchived,
  ])
  const [levelSeed] = useState(() =>
    initialFiles !== undefined && selectedFolderId === initialFolderId
      ? { rows: initialFiles, nextCursor: initialNextCursor }
      : undefined
  )
  const levelListing = useLevelListing({
    request: levelRequest,
    resetKey: searchingServer ? `search:${searchFolderId ?? 'shelf'}` : levelFolderId === undefined ? 'shelf' : `folder:${levelFolderId ?? 'root'}`,
    initialPage: levelSeed,
    onSortFailed: (rowsAreIn) => {
      setSort(fileSortOf(rowsAreIn))
      toast.error(t('workspace.sortError'))
    },
  })
  const level = useWithoutPagesLeft(levelListing)
  const { orderWhileSorting } = level
  const isSorting = pagedView && orderWhileSorting !== null
  const rowSort = useMemo(() => (isSorting ? fileSortOf(orderWhileSorting) : sort), [isSorting, orderWhileSorting, sort])

  const unasked = pagedView && serverQuery !== typed.query.trim()
  const suggestion = pagedView && !unasked ? level.suggestion : null
  const search = { ...typed, suggestion, unasked }

  const paneFiles = pagedView ? level.files : listing.files
  const collectionName = shelf.collectionName ?? level.collectionName ?? listing.collectionName

  const byNameClient = useMemo(() => createDocumentByNameClient(), [])
  const resolveOfficeShelfByName = useCallback((name: string) => byNameClient.officeShelf([name]), [byNameClient])
  const loadedFiles = useMemo(
    () => (listing.files.length === 0 ? level.files : mergeById(level.files, listing.files)),
    [level.files, listing.files]
  )
  const linked = useLinkedDocuments({
    known: loadedFiles,
    ids: [searchParams?.get('doc'), searchParams?.get(COMPARE_PARAM)],
    byName:
      shelf.showModels && shelf.projectId === null
        ? { name: searchParams?.get('model')?.trim() || null, resolve: resolveOfficeShelfByName }
        : undefined,
  })
  const files = useMemo(
    () => (linked.files.length === 0 ? loadedFiles : [...loadedFiles, ...linked.files]),
    [loadedFiles, linked.files]
  )
  useDropMissingLink(linked, files)

  const { setFiles: setLevelFiles } = level
  const { setFiles: setListingFiles } = listing
  const { setFiles: setLinkedFiles } = linked
  const setFiles = useCallback<Dispatch<SetStateAction<FileItem[]>>>(
    (action) => {
      setLevelFiles(action)
      setListingFiles(action)
      setLinkedFiles(action)
    },
    [setLevelFiles, setListingFiles, setLinkedFiles]
  )

  const { reload: reloadLevel } = level
  const { reload: reloadSummary } = shelfSummary
  const { load: loadListing, reloadQuietly: reloadListingQuietly } = listing
  const reloadAll = useCallback(async () => {
    await Promise.all([reloadLevel(true), reloadSummary(), loadListing(true)])
  }, [reloadLevel, reloadSummary, loadListing])
  const reloadQuietly = useCallback(() => {
    void reloadLevel(true)
    void reloadSummary()
    reloadListingQuietly()
  }, [reloadLevel, reloadSummary, reloadListingQuietly])
  useEffect(() => {
    reloadFilesRef.current = reloadAll
  }, [reloadAll])
  usePagesLeft({ openId: searchParams?.get('doc') ?? null, setFiles, reload: reloadAll })
  const listNew = (file: FileItem): void => {
    const added = (held: FileItem[]): FileItem[] => (held.some(({ id }) => id === file.id) ? held : [file, ...held])
    if (!searchingServer && (levelFolderId === undefined || levelFolderId === file.folderId)) setLevelFiles(added)
    if (listing.files.length > 0) setListingFiles(added)
  }
  return {
    chosenView,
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
    within,
    searchFolderId,
    wholeShelf,
    detailsWanted,
    setDetailsWanted,
    pagedView,
    listing,
    shelfSummary,
    tree,
    reloadFiles,
    reloadQuietly,
    reloadSummary,
    reloadAll,
    level,
    paneFiles,
    collectionName,
    linked,
    listNew,
    files,
    setFiles,
  }
}

export type FileWorkspaceListing = ReturnType<typeof useFileWorkspaceListing>
