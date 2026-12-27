'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
} from 'react'
import { ChevronRight, Pencil, Plus, Trash2, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { ROW_HAIRLINE_LINE } from '@/components/ui/row-hairline'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadChangeRow } from '@/lib/cad/wire'
import { formatCount } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useShowElement, useShownStore } from '../hooks/shown-element'
import { usePointAt } from '../hooks/pointed-elements'
import type { ChangeSelection } from '../hooks/use-change-selection'
import { useElementWords, type ElementWords } from '../hooks/use-element-words'
import { tickedOf } from '../lib/change-decision'
import {
  saysNothing,
  tableLines,
  typeOfGroup,
  visibleLines,
  type ChangeAction,
  type ChangeGroup,
  type TableLine,
} from '../lib/change-table'
import { Tick } from './change-tick'

const ROW_PX = 48
const GROUP_PX = 40
const FOLD_ABOVE = 9
const FOLDED_LINES = 7
const REGION_PX = 384
const COLUMNS = 'grid grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-x-3'

const ACTION_ICON: Record<ChangeAction, LucideIcon> = {
  set: Pencil,
  modify: Pencil,
  create: Plus,
  delete: Trash2,
}

const heightOf = (line: TableLine): number => (line.kind === 'group' ? GROUP_PX : ROW_PX)

export interface ChangeTableProps {
  projectId: string
  changeId: string
  groups: readonly ChangeGroup[]
  selection?: ChangeSelection
}

export function ChangeRows({ count, ...table }: ChangeTableProps & { count: number }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  return (
    <Collapsible className="group/rows flex min-w-0 flex-col">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground -ml-2 self-start px-2"
          data-attr="cad-change-values-toggle"
        >
          <ChevronRight
            className="duration-quick transition-transform ease-out group-data-[state=open]/rows:rotate-90 motion-reduce:transition-none"
            aria-hidden
          />
          {t(table.selection ? 'table.choose' : 'table.each', { count, shown: formatCount(count, locale) })}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2">
        <ChangeTable {...table} />
      </CollapsibleContent>
    </Collapsible>
  )
}

function ChangeTable({ projectId, changeId, groups, selection }: ChangeTableProps): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const words = useElementWords()
  const lines = useMemo(() => tableLines(groups), [groups])
  const heights = useMemo(() => lines.map(heightOf), [lines])
  const folds = lines.length > FOLD_ABOVE
  const [unfolded, setUnfolded] = useState(false)
  const [scrollTop, setScrollTop] = useState(0)
  const [cursor, setCursor] = useState<number | null>(null)
  const region = useRef<HTMLDivElement>(null)
  const wantsFocus = useRef(false)
  const { toggle } = useShowElement(projectId)
  const pointAt = usePointAt(changeId)
  useEffect(() => () => pointAt([]), [pointAt])
  const shownKey = useShownStore((state) => state.key)

  const shownLines = folds && !unfolded ? lines.slice(0, FOLDED_LINES) : lines
  const scrolls = folds && unfolded
  const range = visibleLines(
    heights.slice(0, shownLines.length),
    scrollTop,
    scrolls ? REGION_PX : Number.POSITIVE_INFINITY
  )
  const firstRow = shownLines.findIndex((line) => line.kind === 'row')
  const stop = cursor !== null && cursor < shownLines.length ? cursor : firstRow
  const drawn = useMemo(() => {
    const indexes: number[] = []
    for (let index = range.first; index <= range.last; index += 1) indexes.push(index)
    if (stop >= 0 && !indexes.includes(stop)) indexes.push(stop)
    return indexes.sort((a, b) => a - b)
  }, [range.first, range.last, stop])

  const keyOf = useCallback((line: TableLine) => `${changeId}:${line.key}`, [changeId])

  const moveTo = (index: number): void => {
    const line = shownLines[index]
    if (line?.kind !== 'row') return
    setCursor(index)
    wantsFocus.current = true
    const box = region.current
    if (box && scrolls) {
      const top = range.offsets[index]
      if (top < box.scrollTop + GROUP_PX) box.scrollTop = Math.max(0, top - GROUP_PX)
      else if (top + ROW_PX > box.scrollTop + box.clientHeight)
        box.scrollTop = top + ROW_PX - box.clientHeight
    }
    pointAt(line.row.guid ? [line.row.guid] : [])
  }

  useEffect(() => {
    if (!wantsFocus.current || cursor === null) return
    wantsFocus.current = false
    region.current
      ?.querySelector<HTMLElement>(`[data-line="${cursor}"]`)
      ?.focus({ preventScroll: true })
  }, [cursor])

  const onKeyDown = (event: KeyboardEvent): void => {
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (step === 0) return
    event.preventDefault()
    let next = stop + step
    while (shownLines[next] && shownLines[next].kind !== 'row') next += step
    moveTo(next)
  }

  const active = lines.find((line) => line.kind === 'row' && keyOf(line) === shownKey)
  const last = lines.at(-1)
  const rowCount = last?.kind === 'row' ? last.position : 0

  return (
    <div className="-mx-2 flex min-w-0 flex-col" data-testid="cad-change-table">
      <div
        className={cn(
          COLUMNS,
          'text-meta text-muted-foreground mx-2 border-b pb-1.5',
          selection && 'pl-7'
        )}
        aria-hidden
      >
        <span>{t('table.element')}</span>
        <span>{t('table.before')}</span>
        <span>{t('table.after')}</span>
      </div>
      <div
        ref={region}
        role="list"
        aria-label={t('table.label')}
        onKeyDown={onKeyDown}
        onPointerLeave={() => pointAt([])}
        onBlur={() => pointAt([])}
        onScroll={scrolls ? (event) => setScrollTop(event.currentTarget.scrollTop) : undefined}
        className={cn('relative', scrolls && 'max-h-96 overflow-y-auto overscroll-contain')}
      >
        <div className="relative" style={{ height: range.height }}>
          {drawn.map((index) => {
            const line = shownLines[index]
            if (!line) return null
            const style = {
              height: heights[index],
              transform: `translateY(${range.offsets[index]}px)`,
            }
            return line.kind === 'group' ? (
              <GroupLine
                key={line.key}
                group={line.group}
                words={words}
                style={style}
                selection={selection}
              />
            ) : (
              <RowLine
                key={line.key}
                line={line}
                index={index}
                count={rowCount}
                words={words}
                style={style}
                focusable={index === stop}
                shown={keyOf(line) === shownKey}
                selection={selection}
                onRest={() => {
                  pointAt(line.row.guid ? [line.row.guid] : [])
                }}
                onPress={() => {
                  setCursor(index)
                  if (line.row.guid) toggle({ key: keyOf(line), guids: [line.row.guid] })
                }}
              />
            )
          })}
        </div>
      </div>
      {folds && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="mt-1 self-start px-2"
          data-attr="cad-change-rows-toggle"
          onClick={() => {
            setUnfolded(!unfolded)
            setScrollTop(0)
          }}
        >
          {unfolded
            ? t('table.showLess')
            : t('table.showAll', { count: rowCount, shown: formatCount(rowCount, locale) })}
        </Button>
      )}
      {active?.kind === 'row' && <WholeValue row={active.row} words={words} />}
    </div>
  )
}

function GroupLine({
  group,
  words,
  style,
  selection,
}: {
  group: ChangeGroup
  words: ElementWords
  style: React.CSSProperties
  selection?: ChangeSelection
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const Icon = ACTION_ICON[group.action]
  const removes = group.action === 'delete'
  const verb = t(`table.${group.action === 'set' ? 'modify' : group.action}`)
  const name = group.field ? words.heading(group.field, group.rows) : verb
  return (
    <div
      role="presentation"
      style={style}
      className="absolute inset-x-0 top-0 flex items-end gap-1.5 px-2 pb-1.5"
    >
      {selection && (
        <Tick
          rows={group.rows}
          selection={selection}
          label={t('table.takeAll', { name })}
          className="mr-1.5 mb-0.5"
        />
      )}
      <Icon
        className={cn('mb-0.5 size-3.5 shrink-0', removes ? 'text-error' : 'text-muted-foreground')}
        aria-hidden
      />
      <span className="text-name text-foreground truncate">{name}</span>
      <span className="text-meta text-muted-foreground ml-auto shrink-0 pb-0.5 pl-2 tabular-nums">
        {words.counted(group.rows, group.rows.length)}
      </span>
    </div>
  )
}

function RowLine({
  line,
  index,
  count,
  words,
  style,
  focusable,
  shown,
  selection,
  onRest,
  onPress,
}: {
  line: Extract<TableLine, { kind: 'row' }>
  index: number
  count: number
  words: ElementWords
  style: React.CSSProperties
  focusable: boolean
  shown: boolean
  selection?: ChangeSelection
  onRest: () => void
  onPress: () => void
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { row } = line
  const name = row.elementId ?? t('table.noId')
  const out = selection !== undefined && tickedOf([row], selection.without) === 'none'
  const values = sidesOf(row, words, { gone: t('table.gone'), fresh: t('table.fresh') })
  const cells = (
    <>
      <span className="min-w-0">
        <span
          className={cn(
            'text-name block truncate',
            row.elementId ? 'text-foreground' : 'text-muted-foreground'
          )}
        >
          {name}
        </span>
        <span className="text-meta text-muted-foreground block truncate">
          {words.place(typeOfGroup(line.group) && row.story !== null ? null : row.type, row.story)}
        </span>
      </span>
      <span className="text-muted-foreground truncate text-[0.8125rem] leading-5 tabular-nums">
        {values.before}
      </span>
      <span
        className={cn(
          'text-name truncate tabular-nums',
          row.action === 'delete' ? 'text-error' : 'text-foreground'
        )}
      >
        {values.after}
      </span>
    </>
  )
  return (
    <div
      role="listitem"
      aria-setsize={count}
      aria-posinset={line.position}
      style={style}
      className="absolute inset-x-0 top-0"
    >
      <div
        className={cn(
          ROW_HAIRLINE_LINE,
          'flex h-full items-center [--row-end:0.5rem] [--row-text:0.5rem]'
        )}
        onPointerEnter={(event) => {
          if (event.pointerType === 'mouse') onRest()
        }}
      >
        {selection && (
          <span className="flex w-7 shrink-0 justify-start pl-2">
            <Tick
              rows={[row]}
              selection={selection}
              label={t('table.take', { name })}
              tabIndex={focusable ? 0 : -1}
            />
          </span>
        )}
        {row.guid ? (
          <button
            type="button"
            data-line={index}
            data-attr="cad-change-row-show"
            aria-pressed={shown}
            tabIndex={focusable ? 0 : -1}
            title={t('table.show', { name })}
            onClick={onPress}
            className={cn(
              COLUMNS,
              'rounded-control hover:bg-hover h-full min-w-0 flex-1 items-center px-2 text-left',
              FOCUS_RING_INSET,
              out && 'opacity-50',
              shown && 'bg-selected hover:bg-selected'
            )}
          >
            {cells}
          </button>
        ) : (
          <div data-line={index} className={cn(COLUMNS, 'h-full min-w-0 flex-1 items-center px-2')}>
            {cells}
          </div>
        )}
      </div>
    </div>
  )
}

function sidesOf(
  row: CadChangeRow,
  words: ElementWords,
  fixed: { gone: string; fresh: string }
): { before: string; after: string } {
  if (row.action !== 'delete' && row.action !== 'create' && saysNothing(row))
    return { before: '', after: '' }
  const pair = words.pair(row.before, row.after, row.field)
  if (row.action === 'delete')
    return {
      before: row.before === null || row.before === undefined ? '' : pair.before,
      after: fixed.gone,
    }
  if (row.action === 'create')
    return {
      before: '',
      after: row.after === null || row.after === undefined ? fixed.fresh : pair.after,
    }
  return pair
}

const LONG_VALUE = 14

function WholeValue({
  row,
  words,
}: {
  row: CadChangeRow
  words: ElementWords
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { before, after } = words.pair(row.before, row.after, row.field)
  if (row.action === 'delete' || (before.length <= LONG_VALUE && after.length <= LONG_VALUE))
    return null
  return (
    <dl
      className="text-meta mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 px-2 py-1"
      data-testid="cad-whole-value"
    >
      <dt className="text-muted-foreground">{t('table.before')}</dt>
      <dd className="text-muted-foreground [overflow-wrap:anywhere]">{before}</dd>
      <dt className="text-muted-foreground">{t('table.after')}</dt>
      <dd className="text-foreground [overflow-wrap:anywhere]">{after}</dd>
    </dl>
  )
}
