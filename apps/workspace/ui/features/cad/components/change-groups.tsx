'use client'

import { useState, type JSX, type ReactNode } from 'react'
import { ArrowRight, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { elementsIn } from '@/lib/cad/change-selection'
import type { CadChangeRow, CadChangeState } from '@/lib/cad/wire'
import { cn } from '@/lib/utils'
import { useShowElement, useShownStore } from '../hooks/shown-element'
import { usePointAt } from '../hooks/pointed-elements'
import type { ChangeSelection } from '../hooks/use-change-selection'
import { useElementWords, type ElementWords } from '../hooks/use-element-words'
import { keptRows, tickedOf } from '../lib/change-decision'
import {
  commonest,
  EACH_AT_FIRST,
  EACH_AT_MOST,
  guidsOf,
  inOrderOfAfter,
  saysNothing,
  toldOneByOne,
  valueSteps,
  type ChangeGroup,
} from '../lib/change-table'
import { Tick } from './change-tick'

const SHOWN_GROUPS = 5

interface Shared {
  projectId: string
  changeId: string
  status: CadChangeState
  selection?: ChangeSelection
}

/** What changes, one line per value it had before: how many elements, and from what to what. A group of fewer elements than the change has of its kind, in `among`, says of how many it speaks. */
export function ChangeGroups({
  groups,
  among,
  ...shared
}: Shared & { groups: readonly ChangeGroup[]; among?: readonly CadChangeRow[] }): JSX.Element {
  const t = useTranslations(cadCopy)
  const more = groups.length - SHOWN_GROUPS
  return (
    <div className="flex flex-col gap-2" data-testid="cad-change-groups">
      {groups.slice(0, SHOWN_GROUPS).map((group) => (
        <Group key={group.key} group={group} among={among} {...shared} />
      ))}
      {more > 0 && (
        <p className="text-meta text-muted-foreground">
          {t('change.moreGroups', { count: more })}
        </p>
      )}
    </div>
  )
}

function Group({ group, among, ...shared }: Shared & { group: ChangeGroup; among?: readonly CadChangeRow[] }): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const { action, field, rows } = group
  const count = keptOfAll(group, words, shared.selection, among)
  if (action === 'delete' || action === 'create') {
    const removes = action === 'delete'
    const Icon = removes ? Trash2 : Plus
    const applied = shared.status === 'applied'
    return (
      <section>
        <p className="flex flex-wrap items-center gap-x-1.5" data-testid="cad-group-head">
          <Icon
            className={cn('size-3.5 shrink-0', removes ? 'text-error' : 'text-muted-foreground')}
            aria-hidden
          />
          <span className={cn('text-name grow', removes && 'text-error')}>
            {t(removes ? (applied ? 'change.deleted' : 'change.deletes') : 'change.creates')}
          </span>
          <span className="text-meta text-muted-foreground tabular-nums">{count}</span>
        </p>
        <Line {...shared} id={group.key} rows={rows} gone={removes && applied}>
          <Values
            {...commonest(rows.map((row) => row.elementId ?? t('table.noId')))}
            className="text-muted-foreground"
          />
        </Line>
      </section>
    )
  }
  if (rows.every(saysNothing))
    return (
      <section>
        <p className="text-meta text-muted-foreground">{field ? words.heading(field, rows) : t('table.modify')}</p>
        <Line {...shared} id={group.key} rows={rows}>
          <span className="tabular-nums">{count}</span>
        </Line>
      </section>
    )
  const pairs = rows.map((row) => words.pair(row.before, row.after, row.field))
  const [only, ...others] = new Set(pairs.map(({ after }) => after))
  const target = others.length === 0 ? only : null
  if (toldOneByOne(group)) return <OneByOne {...shared} group={group} count={count} />
  const steps = valueSteps(rows)
  return (
    <section>
      <GroupHead field={field} rows={rows} count={count} />
      {target !== null && (
        <p className="flex min-w-0 items-start gap-x-1.5 text-sm font-medium">
          <ArrowRight className="text-muted-foreground mt-[3px] size-3.5 shrink-0" aria-hidden />
          <span className="sr-only">{t('table.after')}</span>
          <span className="min-w-0 [overflow-wrap:anywhere]">{target}</span>
        </p>
      )}
      <ul className="flex flex-col">
        {(steps ?? [{ key: 'all', rows }]).map((step) => (
          <li key={step.key}>
            <Line {...shared} id={`${group.key}:${step.key}`} rows={step.rows}>
              <Before rows={step.rows} words={words} withAfter={target === null} />
            </Line>
          </li>
        ))}
      </ul>
    </section>
  )
}

function GroupHead({ field, rows, count }: { field: string | null; rows: readonly CadChangeRow[]; count: string }): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  return (
    <p className="text-meta text-muted-foreground flex flex-wrap items-baseline gap-x-2" data-testid="cad-group-head">
      <span className="grow [overflow-wrap:break-word]">{field ? words.heading(field, rows) : t('table.modify')}</span>
      <span className="tabular-nums">{count}</span>
    </p>
  )
}

function keptOfAll(group: ChangeGroup, words: ElementWords, selection?: ChangeSelection, among?: readonly CadChangeRow[]): string {
  const all = group.rows.length
  const kept = selection ? keptRows(group.rows, selection.without).length : all
  const ofItsKind = among ? elementsIn(among.filter((row) => sameKind(row, group.rows[0]))) : all
  if (kept < all) return words.countedPart(group.rows, kept, all)
  return ofItsKind > all ? words.countedPart(group.rows, all, ofItsKind) : words.counted(group.rows, all)
}

const sameKind = (row: CadChangeRow, other: CadChangeRow): boolean =>
  other.part ? row.part === other.part : !row.part && row.type === other.type

function OneByOne({ group, count, ...shared }: Shared & { group: ChangeGroup; count: string }): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const [all, setAll] = useState(false)
  const rows = inOrderOfAfter(group.rows)
  const listed = rows.slice(0, all ? EACH_AT_MOST : EACH_AT_FIRST)
  const more = rows.length - listed.length
  return (
    <section data-testid="cad-one-by-one">
      <GroupHead field={group.field} rows={group.rows} count={count} />
      <ul className="flex flex-col">
        {listed.map((row, index) => {
          const { before, after } = words.pair(row.before, row.after, row.field)
          const name = row.elementId !== null && row.elementId !== before ? row.elementId : null
          return (
            <li key={`${row.guid ?? 'new'}:${index}`}>
              <Line {...shared} id={`${group.key}:each:${row.guid ?? index}`} rows={[row]} name={row.elementId ?? undefined}>
                <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 tabular-nums [overflow-wrap:anywhere]">
                  {name && <span>{name}</span>}
                  {before && (
                    <>
                      <span className="text-muted-foreground">{before}</span>
                      <ArrowRight className="text-muted-foreground size-3.5 shrink-0 self-center" aria-hidden />
                    </>
                  )}
                  <span className="sr-only">{t('table.after')}</span>
                  <span className="font-medium">{after}</span>
                </span>
              </Line>
            </li>
          )
        })}
      </ul>
      {more > 0 && rows.length <= EACH_AT_MOST && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-muted-foreground -ml-2 px-2"
          onClick={() => setAll(true)}
          data-attr="cad-change-each-more"
        >
          {t('change.leftOutMore', { count: more })}
        </Button>
      )}
    </section>
  )
}

function Before({
  rows,
  words,
  withAfter,
}: {
  rows: readonly CadChangeRow[]
  words: ElementWords
  withAfter: boolean
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const pairs = rows.map((row) => words.pair(row.before, row.after, row.field))
  const names = rows.flatMap(({ elementId }) => elementId ?? [])
  const told = withAfter || pairs.some(({ before }) => before)
  return (
    <>
      <span className="shrink-0 tabular-nums">{t('change.times', { count: rows.length })}</span>
      <span className="flex min-w-0 flex-wrap items-start gap-x-1.5">
        {!told && names.length > 0 && <Values {...commonest(names)} className="text-muted-foreground" />}
        {pairs.some(({ before }) => before) && (
          <span className="text-muted-foreground flex min-w-0 gap-x-1">
            <span className="shrink-0">{t('change.was')}</span>
            <Values {...commonest(pairs.map(({ before }) => before))} />
          </span>
        )}
        {withAfter && (
          <span className="flex min-w-0 items-start gap-x-1.5">
            <ArrowRight className="text-muted-foreground mt-[3px] size-3.5 shrink-0" aria-hidden />
            <span className="sr-only">{t('table.after')}</span>
            <Values {...commonest(pairs.map(({ after }) => after))} className="font-medium" />
          </span>
        )}
      </span>
    </>
  )
}

/** Some elements of the change: press to see them in the model, untick to leave them as they are. */
function Line({
  projectId,
  changeId,
  selection,
  id,
  rows,
  name,
  gone = false,
  children,
}: Shared & {
  id: string
  rows: readonly CadChangeRow[]
  /** The one element of the line, where it has a name. */
  name?: string
  gone?: boolean
  children: ReactNode
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const { toggle } = useShowElement(projectId)
  const pointAt = usePointAt(changeId.split(':')[0])
  const key = `${changeId}:group:${id}`
  const pressed = useShownStore((state) => state.key === key)
  const guids = gone ? [] : guidsOf(rows)
  const out = selection !== undefined && tickedOf(rows, selection.without) === 'none'
  const content = 'flex min-w-0 flex-1 items-start gap-1.5 px-2 py-1.5 text-left text-sm'
  return (
    <div className="-mx-2 flex items-start">
      {selection && (
        <Tick
          rows={rows}
          selection={selection}
          label={t('table.take', { name: name ?? words.count(null, rows.length) })}
          className="mt-2 ml-2"
        />
      )}
      {guids.length > 0 ? (
        <button
          type="button"
          aria-pressed={pressed}
          title={t('shown.show')}
          data-attr="cad-change-group-show"
          onClick={() => toggle({ key, guids })}
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') pointAt(guids)
          }}
          onPointerLeave={() => pointAt([])}
          className={cn(
            content,
            'rounded-control hover:bg-hover',
            FOCUS_RING_INSET,
            pressed && 'bg-selected hover:bg-selected',
            out && 'opacity-50'
          )}
        >
          {children}
        </button>
      ) : (
        <div className={content}>{children}</div>
      )}
    </div>
  )
}

function Values({
  named,
  more,
  className,
}: {
  named: readonly string[]
  more: number
  className?: string
}): JSX.Element {
  return (
    <span className={cn('line-clamp-2 tabular-nums [overflow-wrap:anywhere]', className)}>
      {named.join(', ')}
      {more > 0 && ` +${more}`}
    </span>
  )
}
