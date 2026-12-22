'use client'

import type { JSX, ReactNode } from 'react'
import { useState } from 'react'
import { Check, ChevronDown, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { intakeQuestionsStepCopy } from '@/i18n/namespaces/intake-questions-step'
import type { IntakeBuilding } from '@/lib/project-intake/types'
import { cn } from '@/lib/utils'
import { ROUND_GROUPS } from '../../lib/question-round'
import type { RoundRow } from './use-round-memory'

export const MANY_QUESTIONS = 12
const SHOWN_ROWS = 8

type ListGroup = (typeof ROUND_GROUPS)[number] | 'done'

interface RowProps {
  currentId: string | null
  onChoose: (id: string) => void
}

function Marker({ done, current }: { done: boolean; current: boolean }): JSX.Element {
  if (done) {
    return (
      <span aria-hidden className="bg-muted-foreground text-background mt-px flex size-[18px] shrink-0 items-center justify-center rounded-full">
        <Check className="size-2.5" strokeWidth={4} />
      </span>
    )
  }
  return (
    <span
      aria-hidden
      className={cn('mt-px flex size-[18px] shrink-0 items-center justify-center rounded-full border', current ? 'border-foreground' : 'border-muted-foreground')}
    >
      {current && <span className="bg-foreground size-2 rounded-full" />}
    </span>
  )
}

export function RoundList({
  rows,
  buildings,
  note,
  footer,
  ...choose
}: RowProps & {
  rows: readonly RoundRow[]
  buildings: readonly IntakeBuilding[]
  note?: ReactNode
  footer?: ReactNode
}): JSX.Element {
  const t = useTranslations(intakeQuestionsStepCopy)
  const many = rows.length > MANY_QUESTIONS
  const groups: Array<{ id: ListGroup; rows: RoundRow[] }> = ROUND_GROUPS.map((id) => ({
    id,
    rows: rows.filter((row) => row.group === id && !(many && row.done)),
  }))
  if (many) groups.push({ id: 'done', rows: rows.filter((row) => row.done) })
  return (
    <aside aria-label={t('list.label')} className="hidden w-[280px] shrink-0 md:block" data-testid="questions-list">
      {note && <div className="text-muted-foreground mb-4 text-[13px] leading-snug">{note}</div>}
      <div className={many ? 'divide-border/70 divide-y' : 'space-y-4'}>
        {groups
          .filter((group) => group.rows.length > 0)
          .map((group) => (
            <Group key={group.id} id={group.id} rows={group.rows} folds={many} buildings={buildings} {...choose} />
          ))}
      </div>
      {footer && <div className="mt-5">{footer}</div>}
    </aside>
  )
}

function Group({
  id,
  rows,
  folds,
  buildings,
  ...choose
}: RowProps & {
  id: ListGroup
  rows: readonly RoundRow[]
  folds: boolean
  buildings: readonly IntakeBuilding[]
}): JSX.Element {
  const t = useTranslations(intakeQuestionsStepCopy)
  const holdsCurrent = rows.some((row) => row.id === choose.currentId)
  const [folded, setFolded] = useState<boolean | null>(null)
  const [all, setAll] = useState(false)
  const open = !folds || (folded === null ? holdsCurrent : !folded)
  const currentAt = rows.findIndex((row) => row.id === choose.currentId)
  const cut = folds && !all && rows.length > SHOWN_ROWS ? Math.max(SHOWN_ROWS, currentAt + 1) : rows.length
  const shown = rows.slice(0, cut)
  const headingId = `questions-group-${id}`
  const listId = `${headingId}-list`
  const waits = id !== 'done'
  return (
    <section aria-labelledby={headingId} data-testid={headingId}>
      <div className={cn('relative flex items-center gap-2', folds ? 'min-h-11' : 'mb-1.5')}>
        {folds && (open ? <ChevronDown className="size-3.5 shrink-0" aria-hidden /> : <ChevronRight className="size-3.5 shrink-0" aria-hidden />)}
        <SectionLabel as="h2" id={headingId} className="min-w-0">
          {folds ? (
            <button
              type="button"
              className="focus-visible:ring-ring/60 text-left after:absolute after:inset-0 focus-visible:ring-2"
              aria-expanded={open}
              aria-controls={listId}
              onClick={() => setFolded(open)}
              data-attr="intake-questions-fold"
            >
              {t(`groups.${id}`)}
            </button>
          ) : (
            t(`groups.${id}`)
          )}
        </SectionLabel>
        <span className={cn('ml-auto shrink-0 text-[13px] tabular-nums', folds && open && waits ? 'text-warning' : 'text-muted-foreground')}>
          {folds && waits ? t('list.openCount', { count: rows.length }) : rows.length}
        </span>
      </div>
      {open && (
        <div id={listId} className={folds ? 'pb-3' : undefined}>
          {buildings.length > 1 && shown.some((row) => row.buildingId) ? (
            [null, ...buildings].map((building) => {
              const own = shown.filter((row) => (building ? row.buildingId === building.id : !buildings.some(({ id: known }) => known === row.buildingId)))
              if (own.length === 0) return null
              return (
                <div key={building?.id ?? 'project'} className="mt-2 first:mt-0">
                  {building && (
                    <h3 className="flex items-baseline justify-between gap-2 pb-1 pl-7 text-[13px] font-medium">
                      <span className="truncate">{building.name}</span>
                      <span className="text-muted-foreground font-normal tabular-nums">{rows.filter((row) => row.buildingId === building.id).length}</span>
                    </h3>
                  )}
                  <Rows rows={own} {...choose} />
                </div>
              )
            })
          ) : (
            <Rows rows={shown} {...choose} />
          )}
          {cut < rows.length && (
            <Button type="button" variant="inline" className="text-muted-foreground touch-target ml-7 mt-1 text-sm font-normal" data-attr="intake-questions-more" onClick={() => setAll(true)}>
              {t('list.more', { count: rows.length - cut })}
            </Button>
          )}
        </div>
      )}
    </section>
  )
}

function Rows({ rows, currentId, onChoose }: RowProps & { rows: readonly RoundRow[] }): JSX.Element {
  const t = useTranslations(intakeQuestionsStepCopy)
  return (
    <ul>
      {rows.map((row) => {
        const current = row.id === currentId
        const body = (
          <>
            <Marker done={row.done} current={current} />
            <span className="line-clamp-2 min-w-0 flex-1">{row.label}</span>
            {row.value && <span className="max-w-[45%] shrink-0 truncate text-[13px]">{row.value}</span>}
            <span className="sr-only">{t(`list.${row.done ? 'done' : current ? 'current' : 'open'}`)}</span>
          </>
        )
        const rowClass = '-ml-2.5 flex w-[calc(100%+0.625rem)] items-start gap-2.5 rounded-control px-2.5 py-2 text-left text-sm'
        return (
          <li key={row.id} title={row.label}>
            {row.done ? (
              <div className={cn(rowClass, 'text-muted-foreground')}>{body}</div>
            ) : (
              <button
                data-attr="intake-choose"
                type="button"
                aria-current={current ? 'true' : undefined}
                onClick={() => onChoose(row.id)}
                className={cn(
                  rowClass,
                  'focus-visible:ring-ring/60 focus-visible:ring-2',
                  current ? 'bg-selected font-medium' : 'text-muted-foreground hover:bg-hover hover:text-foreground'
                )}
              >
                {body}
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}
