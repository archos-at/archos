import { createContext } from 'react'
import type { FileListColumns } from './file-list-columns'

export const FILE_LIST_CELL = 'px-2 py-1'

export interface FileListLayout {
  picking: boolean
  showRank: boolean
  columns: FileListColumns
  actions: boolean
}
export const FileListLayoutContext = createContext<FileListLayout>({
  picking: false,
  showRank: false,
  columns: { index: false, approval: false, responsible: false, pages: false, size: true },
  actions: true,
})

export const FILE_LIST_META_LINE = 'text-meta text-muted-foreground block truncate font-normal tabular-nums @xl/filelist:hidden'
export const FILE_LIST_INDEX_CELL = 'hidden @xl/filelist:table-cell'
export const FILE_LIST_APPROVAL_CELL = 'hidden @xl/filelist:table-cell'
export const FILE_LIST_RESPONSIBLE_CELL = 'hidden @3xl/filelist:table-cell'

export const FILE_LIST_DATE_CELL = 'hidden whitespace-nowrap text-left text-xs text-muted-foreground tabular-nums @2xl/filelist:table-cell'
export const FILE_LIST_DATE_WIDTH = 'w-[144px]'
export const FILE_LIST_SIZE_CELL = 'hidden whitespace-nowrap text-right text-xs text-muted-foreground tabular-nums @xl/filelist:table-cell'
/** The ⋯, or its mark while picking: one width for both, over the narrower one a table cell gives a checkbox. A finger's ⋯ is 44px. */
export const FILE_LIST_END_CELL = 'w-10 px-1! py-1 text-right pointer-coarse:w-11! pointer-coarse:px-0!'
export const FILE_LIST_PLACE_WIDTH = 'hidden @xl/filelist:table-cell @xl/filelist:w-[200px] @3xl/filelist:w-[240px]'
export const FILE_LIST_NAME = 'grow basis-[min(100%,14rem)] @4xl/filelist:grow-[2]'

/** Dimmed only when the server takes longer than a moment to sort. */
export const WAITS_FOR_THE_ORDER = 'opacity-60 transition-opacity delay-500 duration-base ease-out motion-reduce:transition-none motion-reduce:opacity-100'
