'use client'

import { type CSSProperties, type RefObject, useCallback, useLayoutEffect, useRef, useState } from 'react'
import type { ExtraProps } from 'react-markdown'
import { Chip } from '@/components/ui/chip'
import { HorizontalScroll } from '@/components/ui/horizontal-scroll'
import { useTranslations } from '@/i18n'
import { cn } from '@/lib/utils'
import { commonCopy } from '@/i18n/namespaces/common'
import { PassedCheck, TABLE_SCROLLER, tableClass, tableFrameClass, tableRowClass, tableVariant, useOutcomeLabel } from './answer-atoms'
import { useCaseMarks } from './case-marks'
import { CasesScope, hasCases } from './project-binding'
import { useMarkdownStreamState } from './render-state-context'
import { statusTone } from './status-marks'
import { parseTally, tableStack, type TableStack } from './table-shape'
import { CHIP_ENTER } from './table-cell-renderers'

export function MarkdownTable({ children, node }: React.ComponentPropsWithoutRef<'table'> & ExtraProps) {
  const t = useTranslations(commonCopy)
  const tally = parseTally(node?.properties?.dataTally)
  const shaped = tableStack(node?.properties?.dataStack)
  const settled = node?.properties?.dataSettled === 'true'
  const variant = tableVariant(node?.properties?.dataVariant)
  const outcomeLabel = useOutcomeLabel()
  const { streaming, streamedHere } = useMarkdownStreamState()
  const passed =
    node?.properties?.dataCollapsed === 'true' && !streaming && !streamedHere ? Number(node.properties.dataPassCount) : 0
  const reserve = node?.properties?.dataTallyReserve
  const reserved = tally.length === 0 && (reserve === 'true' || (reserve === 'closed' && streamedHere))
  const { tableRef, columns } = useStreamedColumns(streamedHere)
  const isCut = useIsCut(tableRef)
  const stack = useHeldStack(shaped, settled, streamedHere) ?? (isCut ? 'phone' : undefined)
  const labelFit = useLabelFit(tableRef, stack)
  const frame = (
    <div className={tableFrameClass(variant)} data-variant={variant === 'plain' ? undefined : variant}>
      {tally.length > 0 && !passed && (
        <p
          className={`flex flex-wrap items-center gap-1.5${streamedHere ? ` ${CHIP_ENTER}` : ''}`}
          data-testid="status-tally"
        >
          <span className="sr-only">{t('markdown.statusTally')}: </span>
          {tally.map(([word, count]) => (
            <Chip key={word} size="sm" variant={outcomeTone(word) ?? 'muted'}>
              <span className="font-medium tabular-nums">{count}</span> {outcomeLabel(word, 'tally')}
            </Chip>
          ))}
        </p>
      )}
      {reserved && (
        <p className="invisible flex items-center" aria-hidden="true" data-testid="status-tally-reserve">
          <Chip size="sm" variant="muted">0</Chip>
        </p>
      )}
      <HorizontalScroll className={TABLE_SCROLLER} data-table-scroller="" aria-label={t('markdown.scrollTable')}>
        <table
          ref={tableRef}
          data-stack={stack}
          data-columns={columns ? 'held' : undefined}
          className={cn(tableClass(variant), streamedHere && '[&_td]:align-top')}
          style={labelFit ? { ...columns?.style, ...labelFit } : columns?.style}
        >
          {columns && (
            <colgroup>
              {columns.widths.map((width, i) => (
                <col key={i} style={{ width: `${width}%` }} />
              ))}
            </colgroup>
          )}
          {children}
        </table>
      </HorizontalScroll>
    </div>
  )
  if (passed > 0) return <PassedCheck passed={passed}>{frame}</PassedCheck>
  return hasCases(node) ? <CasesScope node={node}>{frame}</CasesScope> : frame
}

function useHeldStack(shaped: TableStack | undefined, settled: boolean, streamedHere: boolean): TableStack | undefined {
  const [held, setHeld] = useState<TableStack | 'none' | null>(shaped ?? (settled ? 'none' : null))
  if (held === null && (shaped || settled)) setHeld(shaped ? 'phone' : 'none')
  if (!streamedHere) return shaped
  return held === 'none' || held === null ? undefined : held
}

const COLUMN_WIDTHS = '--column-widths'
const WHEN_CUT = '--when-cut'

const styleOf = (table: HTMLElement, name: string): string => getComputedStyle(table).getPropertyValue(name).trim()

/** Whether the frame has less room than the columns need, where the stylesheet turns such a table into a list. */
export function useIsCut(tableRef: RefObject<HTMLTableElement | null>): boolean {
  const [needed, setNeeded] = useState(0)
  const [room, setRoom] = useState(Infinity)
  const measure = useCallback(() => {
    const table = tableRef.current
    const scroller = table?.closest<HTMLElement>('[data-table-scroller]')
    if (!table || !scroller) return
    const width = scroller.clientWidth
    setRoom(styleOf(table, WHEN_CUT) === 'list' ? width : Infinity)
    if (table.offsetWidth > width) setNeeded(table.offsetWidth)
  }, [tableRef])
  useLayoutEffect(measure)
  useLayoutEffect(() => {
    const scroller = tableRef.current?.closest('[data-table-scroller]')
    if (!scroller || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(scroller)
    return () => observer.disconnect()
  }, [tableRef, measure])
  return needed > room
}

const LABEL_FIT = '--label-fit'
/** Where a label may wrap without breaking a word: at a space, and after a hyphen, a dash or a slash. */
const BETWEEN_WORDS = /\s+|(?<=[-\u2010-\u2014/])/

export const unbrokenWordsOf = (labels: readonly string[]): string[] =>
  [...new Set(labels.flatMap((label) => label.split(BETWEEN_WORDS)).filter(Boolean))]

/** A stacked table's label column is as wide as its longest label word, so no label breaks between two letters. */
export function useLabelFit(tableRef: RefObject<HTMLTableElement | null>, stack: TableStack | undefined): CSSProperties | null {
  const [fit, setFit] = useState<number | null>(null)
  useLayoutEffect(() => {
    const table = tableRef.current
    const cell = table?.querySelector('tbody td')
    if (stack !== 'phone' || !table || !cell) return
    const words = unbrokenWordsOf([...table.querySelectorAll('thead th')].map((head) => head.textContent ?? ''))
    const probe = document.createElement('span')
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;font-size:0.75rem;line-height:1.25rem'
    cell.append(probe)
    const widest = words.reduce((most, word) => {
      probe.textContent = word
      return Math.max(most, probe.getBoundingClientRect().width)
    }, 0)
    probe.remove()
    setFit(widest > 0 ? Math.ceil(widest) : null)
  }, [tableRef, stack])
  return stack === 'phone' && fit !== null ? ({ [LABEL_FIT]: `${fit}px` } as CSSProperties) : null
}

type HeldColumns = { widths: number[]; style: CSSProperties }

export function useStreamedColumns(streamedHere: boolean) {
  const tableRef = useRef<HTMLTableElement>(null)
  const [columns, setColumns] = useState<HeldColumns | null>(null)
  useLayoutEffect(() => {
    const table = tableRef.current
    if (!streamedHere || columns || !table) return
    const cells = [...(table.querySelector('tr')?.children ?? [])] as HTMLElement[]
    const total = table.offsetWidth
    if (cells.length === 0 || total <= 0 || getComputedStyle(table).display !== 'table') return
    if (styleOf(table, COLUMN_WIDTHS) === 'by-content') return
    setColumns({
      widths: cells.map((cell) => (cell.offsetWidth / total) * 100),
      style: { tableLayout: 'fixed', width: `max(100%, ${total}px)` },
    })
  }, [streamedHere, columns])
  return { tableRef, columns }
}

const outcomeTone = (word: string) =>
  word === '@pass' ? 'success' : word === '@fail' ? 'destructive' : word === '@conflict' ? 'warning' : statusTone(word)

export function MarkdownCaption({ children, node }: React.ComponentPropsWithoutRef<'caption'> & ExtraProps) {
  const t = useTranslations(commonCopy)
  return (
    <caption className="border-base text-muted-foreground border-t px-3 py-2 text-left text-xs">
      {t('markdown.sharedSource', { label: String(node?.properties?.dataLabel ?? '') })}: {children}
    </caption>
  )
}

export function MarkdownRow({ children, node }: React.ComponentPropsWithoutRef<'tr'> & ExtraProps) {
  const { active, muted } = useCaseMarks(node?.properties)
  const conflict = Boolean(node?.properties?.dataConflict)
  return (
    <tr
      data-active={active ? 'true' : undefined}
      data-conflict={conflict ? 'true' : undefined}
      aria-current={active ? 'true' : undefined}
      className={tableRowClass({ active, muted, conflict })}
    >
      {children}
    </tr>
  )
}
