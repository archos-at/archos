'use client'

import { SourceDeletedNote } from '@/components/projects/source-deleted-note'
import { ModelCopyNote } from './model-copy-note'
import { isModelRead } from '../lib/in-flight-wording'
import { contentSince, lastEditOf } from '../lib/file-item'
import { memo, useCallback, useContext, useDeferredValue, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, Mail, NotebookText } from 'lucide-react'
import type { FileItem } from './project-file-workspace'
import { DocumentStatusBadge, showsStatusBadge } from './document-status'
import { Checkbox } from '@/components/ui/checkbox'
import { DocumentVersionStateBadge, documentVersionStateLabel } from './document-version-badge'
import { RevisionCount, OlderRevisionBadge, UnconfirmedNewerBadge, isOlderRevisionEntry, useNewestWords } from './revision-badge'
import { documentBadgeState } from '../lib/document-lifecycle'
import { approvalSubjectOf, indexCodeOf, listColumns, type FileListColumns } from './file-list-columns'
import { AssignmentFaces } from './assignment-faces'
import { FILE_LIST_APPROVAL_CELL, FILE_LIST_CELL as CELL, FILE_LIST_DATE_CELL, FILE_LIST_DATE_WIDTH, FILE_LIST_INDEX_CELL, FILE_LIST_META_LINE, FILE_LIST_NAME, FILE_LIST_RESPONSIBLE_CELL, FILE_LIST_PLACE_WIDTH as PLACE_WIDTH, FILE_LIST_SIZE_CELL, FileListLayoutContext } from './file-list-layout'

export { FILE_LIST_CELL, FILE_LIST_DATE_CELL, FILE_LIST_SIZE_CELL, FileListLayoutContext } from './file-list-layout'
export { FileListSkeleton } from './file-list-skeleton'
import { fileExtensionLabel, isPageFile } from '../document-kind'
import { MarkedSnippet } from './semantic-match'
import { DEFAULT_FILE_SORT, RELEVANCE_SORT, nextSort, sortFiles, type FileSort, type FileSortKey } from '../lib/file-sort'
import { useLocale, useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { CLAUSE_JOIN, formatAbsoluteTime, formatBytes, formatRelativeTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useStableCallback } from '@/hooks/use-stable-callback'
import { MailThreadFileFacts, listedFileName, useMailThreadFileFacts } from './mail-thread/mail-thread-file'
import { useDocumentDragProps } from '../hooks/use-document-drag'
import { FilingSuggestionSlot, useFilingHighlighted } from './filing-suggestion'
import { HIGHLIGHT_OUTLINE_INSET } from '@/components/ui/highlight'
import { ROW_REVEAL, TABLE_ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { FileName } from './file-name'
import { OpenMarksChip } from './open-marks-chip'
import { BaseKnowledgeChip } from './base-knowledge-chip'
import { RovingFocusContext, rovingKey, useRovingArea, useRovingItem } from '../hooks/use-roving-focus'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { FilePlace } from '../hooks/use-file-place'
import { WAITS_FOR_THE_ORDER } from './file-list-layout'
import { FolderPlace } from './folder-place'

import { documentKey, type SelectionKey } from '../lib/selection-key'
import type { FileBrowserSelection } from '../lib/file-browser-contract'

export type FileListRow = FileItem & { snippet?: string; page?: number | null; rank?: number }

interface FileListViewProps {
  files: FileListRow[]
  selectedFileId: string | null
  onSelectFile: (id: string | null) => void
  renderActions?: (file: FileItem) => ReactNode
  wrapRow?: (file: FileItem, row: ReactNode) => ReactNode
  semantic?: boolean
  query?: string | null
  sort?: FileSort
  rowSort?: FileSort
  isSorting?: boolean
  onSortChange?: (next: FileSort) => void
  draggable?: boolean | ((file: FileItem) => boolean)
  selection?: Pick<FileBrowserSelection, 'active' | 'selectedKeys' | 'onToggle'>
  folderRows?: ReactNode
  place?: FilePlace
}

export function FileListView({
  files,
  selectedFileId,
  onSelectFile,
  renderActions,
  wrapRow,
  semantic = false,
  query = null,
  sort: controlledSort,
  rowSort,
  isSorting = false,
  onSortChange,
  draggable = false,
  selection,
  folderRows,
  place,
}: FileListViewProps) {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const [uncontrolledSort, setUncontrolledSort] = useState<FileSort>(
    semantic ? RELEVANCE_SORT : DEFAULT_FILE_SORT
  )
  const sort = semantic || !controlledSort ? uncontrolledSort : controlledSort
  const shownDate: ShownDate = sort.key === 'added' ? 'added' : 'edited'
  const showRank = semantic && sort.key !== 'relevance'
  const setSort = semantic || !onSortChange ? setUncontrolledSort : onSortChange

  const shownSort = useDeferredValue(semantic ? sort : (rowSort ?? sort)) /* the arrow in the head moves first, then the rows */
  const rows = useMemo(() => sortFiles(files, shownSort, locale), [files, shownSort, locale])
  const columns = useListColumns(files, Boolean(folderRows))

  const picking = selection?.active === true
  const actions = renderActions !== undefined
  const wantedLayout = useMemo(() => ({ picking, showRank, columns, actions }), [picking, showRank, columns, actions])
  const layout = useDeferredValue(wantedLayout) /* the press answers first: a new column lays out every row */
  const onToggle = selection?.onToggle
  const activate = useStableCallback((id: string | null) => {
    if (picking && id !== null) onToggle?.(documentKey(id))
    else onSelectFile(id)
  })

  const openRef = useRef(selectedFileId)
  useEffect(() => {
    openRef.current = selectedFileId
  }, [selectedFileId])
  const follow = useCallback(
    (from: HTMLElement, to: HTMLElement) => {
      const following = !picking && openRef.current !== null && openRef.current === from.dataset.fileId
      const nextId = to.hasAttribute('data-file-row') ? to.dataset.fileId : undefined
      if (following && nextId) onSelectFile(nextId)
    },
    [picking, onSelectFile]
  )
  const area = useRovingArea<HTMLTableSectionElement>('rows', follow)
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLTableRowElement>, id: string) => {
      if (event.target !== event.currentTarget) return
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        activate(id)
      }
    },
    [activate]
  )

  return (
    <div className="@container/filelist px-2 pb-4 pt-1 md:-mx-2 md:px-0">
      {/* `table-fixed` IS THE TRUNCATION. Every filename cell below already
          carries `truncate`, and under the browser's default `table-layout: auto`
          that class did nothing at all: auto layout sizes a column to its
          content's minimum, a filename does not wrap, so the minimum IS the whole
          name. Measured on a 390px phone the Name column came out 437px inside a
          308px wrapper — the `overflow-x-auto` on the Table primitive caught it,
          so nothing looked broken, and the reader simply had to drag the list
          sideways to find out what any of their documents were called.
          Dropping columns as the list narrows (below) never touched this: it
          removes the columns that were not the problem.

          Fixed layout makes the declared widths mean what they say and hands the
          rest to the one `w-auto` column, so the name gets whatever the viewport
          has left and the ellipsis finally engages. Desktop is unchanged in
          practice — there the name column was already taking the remainder. */}
      <FileListLayoutContext.Provider value={layout}>
      <RovingFocusContext.Provider value={area.store}>
      <Table
        scrollX={false}
        role="grid"
        aria-multiselectable={picking || undefined}
        className="table-fixed border-separate border-spacing-0 text-left"
        data-testid="file-list-view"
      >
        {/* Below the reference columns the head is a lone „Name“ over the one column, a head that says nothing: the
            filter menu sorts there. */}
        {/* Pinned while a long level scrolls under it (240 drawings, finding 22), on the page's paper. */}
        <TableHeader className="bg-background sticky top-0 z-10 hidden @xl/filelist:table-header-group">
          <TableRow className="hover:bg-transparent">
            {layout.picking && <TableHead scope="col" className="h-auto w-11 p-0" aria-label={t('selection.column')} />}
            <SortHeader
              label={t('list.columns.name')}
              column="name"
              sort={sort}
              onSort={setSort}
              className="w-auto [&>button]:pl-[50px]" /* over the names, past the 32px format column */
            />
            {place && (
              <TableHead scope="col" className={cn('h-auto px-2 py-1.5', PLACE_WIDTH)}>
                {t('list.columns.place')}
              </TableHead>
            )}
            {/* Only while another column orders the rows: sorted by relevance the order IS the rank, and a column of
                „1, 2, 3“, or an empty one under its header, only repeated it. Its header is the way back. */}
            {layout.showRank && (
              <SortHeader
                label={t('list.columns.relevance')}
                column="relevance"
                sort={sort}
                onSort={setSort}
                align="right"
                className="hidden w-[92px] @3xl/filelist:table-cell"
              />
            )}
            {/* A column steps in only when a row has something to say (`listColumns`), and where the name keeps ~200px.
                What is in progress or open on a document („Wird gelesen“, „4 offen“) stands after its name, in one
                place, as the tile carries both on itself: a Status column held one and not the other. Sorting by
                status stays in the filter menu. */}
            {layout.columns.index && (
              <TableHead scope="col" className={cn('h-auto w-[64px] px-2 py-1.5', FILE_LIST_INDEX_CELL)}>
                {t('list.columns.index')}
              </TableHead>
            )}
            {layout.columns.approval && (
              <TableHead scope="col" className={cn('h-auto w-[120px] px-2 py-1.5', FILE_LIST_APPROVAL_CELL)}>
                {t('list.columns.approval')}
              </TableHead>
            )}
            {layout.columns.responsible && (
              <TableHead scope="col" className={cn('h-auto w-[96px] px-2 py-1.5', FILE_LIST_RESPONSIBLE_CELL)}>
                {t('assignment.responsible')}
              </TableHead>
            )}
            {layout.columns.pages && (
              <TableHead scope="col" className="hidden h-auto w-[76px] px-2 py-1.5 text-right @5xl/filelist:table-cell">
                {t('list.columns.pages')}
              </TableHead>
            )}
            {layout.columns.size && (
              <SortHeader
                label={t('list.columns.size')}
                column="size"
                sort={sort}
                onSort={setSort}
                align="right"
                className="hidden w-[104px] @xl/filelist:table-cell"
              />
            )}
            {/* Dates left-align, as their head reads; numbers (Größe, Seiten, Relevanz) right-align to theirs. */}
            <SortHeader
              label={t(`list.columns.${shownDate}`)}
              column={shownDate}
              sort={sort}
              onSort={setSort}
              className={cn('hidden @2xl/filelist:table-cell', FILE_LIST_DATE_WIDTH)}
            />
            {renderActions && <TableHead scope="col" className="h-auto w-10 p-0" />}
          </TableRow>
        </TableHeader>
        <TableBody aria-busy={isSorting || undefined} className={cn(isSorting && WAITS_FOR_THE_ORDER)} ref={area.ref} onKeyDown={area.onKeyDown}>
          {folderRows}
          {rows.map((file) => (
            <FileListRowItem
              key={file.id}
              file={file}
              isSelected={selectedFileId === file.id}
              semantic={semantic}
              query={query}
              showRank={layout.showRank}
              columns={layout.columns}
              draggable={typeof draggable === 'function' ? draggable(file) : draggable}
              ariaSelected={picking ? selection?.selectedKeys.has(documentKey(file.id)) === true : selectedFileId === file.id}
              checked={picking && selection?.selectedKeys.has(documentKey(file.id)) === true}
              onSelectFile={activate}
              onToggle={onToggle}
              onRowKeyDown={handleKeyDown}
              renderActions={renderActions}
              wrapRow={wrapRow}
              place={place}
              shownDate={shownDate}
            />
          ))}
        </TableBody>
      </Table>
      </RovingFocusContext.Provider>
      </FileListLayoutContext.Provider>
    </div>
  )
}

type ShownDate = 'added' | 'edited'

interface FileListRowItemProps {
  file: FileListRow
  isSelected: boolean
  semantic: boolean
  query: string | null
  showRank: boolean
  columns: FileListColumns
  draggable: boolean
  ariaSelected: boolean
  checked: boolean
  onToggle?: (key: SelectionKey) => void
  onSelectFile: (id: string | null) => void
  onRowKeyDown: (event: KeyboardEvent<HTMLTableRowElement>, id: string) => void
  renderActions?: (file: FileItem) => ReactNode
  wrapRow?: (file: FileItem, row: ReactNode) => ReactNode
  place?: FilePlace
  shownDate: ShownDate
}

const FileListRowItem = memo(function FileListRowItem({
  file,
  isSelected,
  semantic,
  query,
  showRank,
  columns,
  draggable,
  ariaSelected,
  checked,
  onToggle,
  onSelectFile,
  onRowKeyDown,
  renderActions,
  wrapRow,
  place,
  shownDate,
}: FileListRowItemProps): ReactNode {
  const t = useTranslations(filesCopy)
  const { locale } = useLocale()
  const approvalSubject = approvalSubjectOf(file)
  const threadFacts = useMailThreadFileFacts(file)
  const page = isPageFile(file)
  const parentPage = page ? (file.pageFacts?.parent ?? null) : null
  const date = shownDate === 'added' ? contentSince(file) : lastEditOf(file)
  const approvalState = documentBadgeState(approvalSubject)
  const older = isOlderRevisionEntry(file)
  const newest = useNewestWords()(file)
  const indexCode = indexCodeOf(file)
  const narrowFacts = [
    place?.of(file.folderId),
    parentPage && t('list.inPage', { title: parentPage.title }),
    indexCode && t('list.indexNamed', { index: indexCode }),
    older ? t('revisionBadge.older') : newest ? newest.label : approvalState && !file.mailThread ? documentVersionStateLabel(approvalState, t) : null,
    threadFacts ?? (page ? t('preview.formats.page') : typeof file.fileSize === 'number' ? formatBytes(file.fileSize, locale) : null),
    !file.modelCopy && formatRelativeTime(date, locale),
  ]
  const lit = useFilingHighlighted(file.id)
  const dragProps = useDocumentDragProps(file.id, file.folderId ?? null, draggable, file)
  const roving = useRovingItem(rovingKey('file', file.id), listedFileName(file))
  const row = (
    <TableRow
      data-file-row
      data-file-id={file.id}
      data-select-key={documentKey(file.id)}
      data-testid="file-list-row"
      {...dragProps}
      data-state={isSelected || checked ? 'selected' : undefined}
      data-filled={isSelected || checked || undefined}
      tabIndex={-1}
      {...roving}
      aria-selected={ariaSelected}
      onClick={() => onSelectFile(file.id)}
      onKeyDown={(event) => onRowKeyDown(event, file.id)}
      className={cn(
        'group/row cursor-pointer border-b-0 [--row-end:8px] [--row-lead:50px]', TABLE_ROW_HAIRLINE,
        lit && HIGHLIGHT_OUTLINE_INSET,
        'transition-colors duration-snap ease-out motion-reduce:transition-none',
        isSelected || checked ? 'bg-selected hover:bg-selected data-[state=selected]:bg-selected' : 'hover:bg-hover',
        'focus-visible:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50'
      )}
    >
      <RowCheckCell file={file} checked={checked} onToggle={onToggle} />
      <TableCell className={CELL} data-row-text>
        <div className="flex min-h-8 min-w-0 items-start gap-2.5 py-1.5" /* the format on the name's first line, wrapped or not */>
          {/* The format in words, as the tile's meta writes it (8.5px in a disc was illegible); 32px, a folder's glyph column. */}
          <span className="text-muted-foreground w-8 shrink-0 text-[11px] font-medium uppercase leading-5 phone:self-center" aria-hidden>
            {file.mailThread ? (
              <Mail className="mt-0.5 size-4" strokeWidth={1.75} data-testid="file-list-mail-thread" />
            ) : page ? (
              file.pageFacts?.icon ? (
                <span className="text-base leading-5" data-testid="file-list-page">
                  {file.pageFacts.icon}
                </span>
              ) : (
                <NotebookText className="mt-0.5 size-4" strokeWidth={1.75} data-testid="file-list-page" />
              )
            ) : (
              fileExtensionLabel(file.filename) || '—'
            )}
          </span>
          <span className="min-w-0 flex-1">
            {/* „· 3 Fassungen" after the name, on the same line: the
                history belongs to the document, not to the „Freigabe"
                column, and here it never makes a row taller. */}
            {/* Wraps rather than cut the name: a chip that does not fit beside it takes the next line (a phone's
                „E…_Index-C.pdf“ beside „4 offen · 2 für Sie“ was the name cut to its last letters). */}
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[13px] leading-5" /* 13px, a 20px line a chip fits */>
              <FileName text={listedFileName(file)} className={cn(FILE_LIST_NAME, older ? 'text-muted-foreground font-normal' : 'text-foreground font-medium')} /* room to tell two plans apart first, or the chips take the next line */ />
              {/* A Verlauf's mails beside its name at desk width; a narrow list says them on its second line. */}
              {file.mailThread ? <MailThreadFileFacts file={file} className="hidden shrink-0 font-normal @xl/filelist:inline" /> : <RevisionCount file={file} />}
              {parentPage && (
                <span className="text-muted-foreground hidden max-w-[45%] min-w-0 self-center truncate text-xs leading-5 @xl/filelist:block" title={parentPage.title} data-testid="file-list-in-page">
                  {t('list.inPage', { title: parentPage.title })}
                </span>
              )}
              <BaseKnowledgeChip file={file} className="self-center" />
              {showsStatusBadge(file) && !isModelRead(file.inFlight) && (
                <DocumentStatusBadge status={file.status} inFlight={file.inFlight} className="h-5 shrink-0 self-center px-2 py-0" /* 20px, the open-marks chip's: a 22px badge made its row 42 */ />
              )}
              {/* What is still open on its pages; a press opens the review, not the row. */}
              <OpenMarksChip file={file} name={listedFileName(file)} className="self-center" />
              {/* Where the agent would file it: the same chip as on the card,
                  right after the name, so the row keeps its one height. */}
              <FilingSuggestionSlot documentId={file.id} className="my-0 max-w-[45%] shrink-0 self-center @4xl/filelist:-my-1" />
              {/* The summary on the name's line, in what is left of it (Gmail's snippet): one 40px row, not two lines.
                  A narrow list (a phone) has nothing left of it, so there it is the second line. */}
              {!semantic && file.summary && <span className="text-meta text-muted-foreground hidden min-w-0 truncate font-normal @4xl/filelist:block @4xl/filelist:flex-1 @4xl/filelist:basis-0" title={file.summary}>{file.summary}</span>}
            </span>
            {/* A narrow list's second line: what the columns say at desk width (a phone's 56px row, finding 14). */}
            <span className="flex min-w-0 items-center gap-1.5 @xl/filelist:hidden">
              <span className={FILE_LIST_META_LINE} data-testid="file-list-meta" suppressHydrationWarning>
                {narrowFacts.filter(Boolean).join(CLAUSE_JOIN)}
              </span>
              {(file.assignees?.length ?? 0) > 0 && <AssignmentFaces assignees={file.assignees} size="xs" className="shrink-0" />}
            </span>
            {file.modelCopy && <ModelCopyNote copy={file.modelCopy} />}
            {file.sourceDeletedAt && <SourceDeletedNote at={file.sourceDeletedAt} />}
            {/* In a ranked result the second line is WHY this row is here: the snippet answers the query, and a
                search result that hides it asks the reader to take the ranking on trust. */}
            {semantic && (file.snippet ?? '') !== '' && (
                <span
                  className="block truncate text-xs leading-tight text-muted-foreground"
                  title={file.snippet}
                  data-testid="file-list-snippet"
                >
                  {file.page !== null && file.page !== undefined && (
                    <span className="mr-1 font-medium tabular-nums">{t('browser.semantic.page', { page: String(file.page) })}</span>
                  )}
                  <MarkedSnippet text={file.snippet ?? ''} query={query} />
                </span>
            )}
          </span>
        </div>
      </TableCell>
      {place && (
        <TableCell className={cn(PLACE_WIDTH, CELL, 'text-xs text-muted-foreground')}>
          <RowPlace file={file} place={place} />
        </TableCell>
      )}
      {showRank && (
        <TableCell
          className={cn(
            'hidden whitespace-nowrap text-right text-xs tabular-nums @3xl/filelist:table-cell',
            CELL,
          )}
        >
          {file.rank !== undefined && (
            <span
              className="font-medium text-foreground"
              title={t('browser.semantic.rank', { rank: String(file.rank) })}
              data-testid="file-list-relevance"
            >
              {file.rank}
            </span>
          )}
        </TableCell>
      )}
      {columns.index && (
        <TableCell
          className={cn(FILE_LIST_INDEX_CELL, CELL, 'truncate text-[13px] tabular-nums', older ? 'text-muted-foreground' : 'text-foreground font-medium')}
          title={indexCode ?? undefined}
          data-testid="file-list-index"
        >
          {indexCode ?? <span className="text-muted-foreground text-xs font-normal">—</span>}
        </TableCell>
      )}
      {columns.approval && (
        <TableCell className={cn(FILE_LIST_APPROVAL_CELL, CELL)}>
          {/* The editorial state in the card badge's words, silent by the same rule; an older Fassung is one badge. */}
          {older ? (
            <OlderRevisionBadge file={file} className="max-w-full truncate" />
          ) : newest ? (
            <UnconfirmedNewerBadge file={file} className="max-w-full truncate" />
          ) : approvalState && !file.mailThread ? (
            <DocumentVersionStateBadge
              versionState={approvalSubject.versionState}
              versionCount={approvalSubject.versionCount}
              lifecycle={approvalSubject.lifecycle}
              authoredBy={approvalSubject.authoredBy}
              isPage={approvalSubject.isPage}
              className="max-w-full truncate"
            />
          ) : (
            <span className="text-xs text-muted-foreground" data-testid="file-list-approval-empty">
              —
            </span>
          )}
        </TableCell>
      )}
      {columns.responsible && (
        <TableCell className={cn(FILE_LIST_RESPONSIBLE_CELL, CELL)} data-testid="file-list-responsible">
          {(file.assignees?.length ?? 0) > 0 ? <AssignmentFaces assignees={file.assignees} /> : <span className="text-muted-foreground text-xs">—</span>}
        </TableCell>
      )}
      {columns.pages && (
        <TableCell
          className={cn('hidden whitespace-nowrap text-right text-xs text-muted-foreground tabular-nums @5xl/filelist:table-cell', CELL)}
        >
          {file.pageCount ?? '—'}
        </TableCell>
      )}
      {columns.size && (
        <TableCell className={cn(FILE_LIST_SIZE_CELL, CELL)}>
          {!page && typeof file.fileSize === 'number' ? formatBytes(file.fileSize, locale) : '—'}
        </TableCell>
      )}
      <TableCell className={cn(FILE_LIST_DATE_CELL, CELL)}>
        <time
          dateTime={date}
          title={formatAbsoluteTime(date, locale)}
          suppressHydrationWarning
        >
          {formatRelativeTime(date, locale)}
        </time>
      </TableCell>
      {renderActions && (
        <TableCell
          className="w-10 px-1 py-1 text-right pointer-coarse:w-11 pointer-coarse:px-0" /* a finger's ⋯ is 44px: in 32px it ran 8px past the table and the list scrolled sideways */
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {/* Every row offers the same menu: at rest it waits, under the pointer, on focus and on the selected row it
              shows, and a finger always sees it (`ROW_REVEAL`, principle 6), as a folder row's does. */}
          <RowActions>{renderActions(file)}</RowActions>
        </TableCell>
      )}
    </TableRow>
  )
  return wrapRow ? wrapRow(file, row) : row
})

function RowCheckCell({ file, checked, onToggle }: Pick<FileListRowItemProps, 'file' | 'checked' | 'onToggle'>): ReactNode {
  const { picking } = useContext(FileListLayoutContext)
  if (!picking) return null
  return (
    <TableCell className="w-11 p-0 text-center" data-row-skip onClick={(event) => event.stopPropagation()}>
      <Checkbox
        checked={checked}
        onCheckedChange={() => onToggle?.(documentKey(file.id))}
        aria-label={listedFileName(file)}
        data-testid="file-list-check"
      />
    </TableCell>
  )
}

function RowPlace({ file, place }: { file: FileListRow; place: FilePlace }): ReactNode {
  const { picking } = useContext(FileListLayoutContext)
  return (
    <FolderPlace
      place={place.of(file.folderId)}
      onOpen={place.open && !picking ? () => place.open?.(file) : undefined}
      tabIndex={-1}
      testId="file-list-place"
    />
  )
}

function RowActions({ children }: { children: ReactNode }): ReactNode {
  const { picking } = useContext(FileListLayoutContext)
  return (
    <span hidden={picking} className={cn('inline-flex', ROW_REVEAL, picking && 'hidden')}>
      {children}
    </span>
  )
}

function useListColumns(files: readonly FileItem[], hasFolderRows: boolean): FileListColumns {
  const { index, approval, responsible, pages, size } = useMemo(() => listColumns(files), [files])
  return useMemo(
    () => ({ index, approval, responsible, pages, size: size || hasFolderRows }),
    [index, approval, responsible, pages, size, hasFolderRows]
  )
}

function SortHeader({
  label,
  column,
  sort,
  onSort,
  align = 'left',
  className,
}: {
  label: string
  column: FileSortKey
  sort: FileSort
  onSort: (sort: FileSort) => void
  align?: 'left' | 'right'
  className?: string
}) {
  const isActive = sort.key === column
  const Arrow = sort.direction === 'asc' ? ArrowUp : ArrowDown

  return (
    <TableHead
      scope="col"
      aria-sort={isActive ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn('h-auto p-0', className)}
    >
      <button data-attr="files-sort"
        type="button"
        onClick={() => onSort(nextSort(sort, column))}
        className={cn(
          'flex w-full items-center gap-1 px-2 py-1.5 pointer-coarse:min-h-11 text-xs font-medium transition-colors duration-snap ease-out focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50 motion-reduce:transition-none',
          align === 'right' && 'flex-row-reverse',
          isActive ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
        )}
      >
        {label}
        {/* The arrow is reserved space on every header, so activating a sort
            does not shift the row it lives in. */}
        <Arrow
          className={cn(
            'size-3 shrink-0 transition-opacity duration-snap ease-out motion-reduce:transition-none',
            isActive ? 'opacity-100' : 'opacity-0'
          )}
          aria-hidden
        />
      </button>
    </TableHead>
  )
}
