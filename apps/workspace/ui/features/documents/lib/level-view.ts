import type { DocumentReadFamily } from '@/lib/documents/document-status'
import { DOCUMENT_LEVEL_SORTS, type DocumentLevelSort } from '@/lib/documents/list-cursor'
import type { FileFilters, FileStatusGroup } from './file-filters'
import { DEFAULT_FILE_SORT, type FileSort } from './file-sort'

export const LEVEL_SEARCH_DEBOUNCE_MS = 250

export interface LevelOrder {
  sort: string
  dir: FileSort['direction']
}

export function fileSortOf({ sort, dir }: LevelOrder): FileSort {
  return { key: DOCUMENT_LEVEL_SORTS.find((key) => key === sort) ?? DEFAULT_FILE_SORT.key, direction: dir }
}

export function levelSortOf(sort: FileSort): DocumentLevelSort | null {
  switch (sort.key) {
    case 'added':
    case 'edited':
    case 'name':
    case 'size':
      return sort.key
    case 'status':
    case 'type':
    case 'relevance':
      return null
  }
}

const FAMILY_OF_GROUP: Record<FileStatusGroup, DocumentReadFamily> = {
  ready: 'readable',
  processing: 'reading',
  failed: 'failed',
}

export function readFamiliesOf(groups: readonly FileStatusGroup[]): DocumentReadFamily[] {
  return groups.map((group) => FAMILY_OF_GROUP[group])
}

export function filtersNeedWholeShelf(filters: FileFilters, canCollaborate: boolean): boolean {
  return (
    (canCollaborate && filters.assignment !== 'all') ||
    filters.reviewPendingOnly ||
    filters.kinds.length > 0 ||
    filters.tags.length > 0
  )
}

export function readsWholeShelf(filters: FileFilters, sort: FileSort, canCollaborate: boolean): boolean {
  return levelSortOf(sort) === null || filtersNeedWholeShelf(filters, canCollaborate)
}
