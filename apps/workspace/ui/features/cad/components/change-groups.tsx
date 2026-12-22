'use client'

import type { JSX } from 'react'
import { ArrowRight, Plus, Trash2 } from 'lucide-react'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadChangeState } from '@/lib/cad/wire'
import { cn } from '@/lib/utils'
import { useShowElement, useShownStore } from '../hooks/shown-element'
import { useElementWords, type ElementWords } from '../hooks/use-element-words'
import { commonest, guidsOf, typeOfGroup, type ChangeGroup } from '../lib/change-table'

const SHOWN_GROUPS = 5

/** What changes, one line per field: how many elements, and from what to what. */
export function ChangeGroups({
  projectId,
  changeId,
  groups,
  status,
}: {
  projectId: string
  changeId: string
  groups: readonly ChangeGroup[]
  status: CadChangeState
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const { toggle } = useShowElement(projectId)
  const shownKey = useShownStore((state) => state.key)
  const more = groups.length - SHOWN_GROUPS
  return (
    <div className="-mx-2" data-testid="cad-change-groups">
      <ul className="flex flex-col">
        {groups.slice(0, SHOWN_GROUPS).map((group) => {
          const key = `${changeId}:group:${group.key}`
          const guids = status === 'applied' && group.action === 'delete' ? [] : guidsOf(group.rows)
          const content = <GroupContent group={group} words={words} applied={status === 'applied'} />
          return (
            <li
              key={group.key}
              className={cn(ROW_HAIRLINE, '[--row-end:0.5rem] [--row-text:0.5rem]')}
            >
              {guids.length > 0 ? (
                <button
                  type="button"
                  aria-pressed={shownKey === key}
                  title={t('shown.show')}
                  data-attr="cad-change-group-show"
                  onClick={() => toggle({ key, guids })}
                  className={cn(
                    'rounded-control hover:bg-hover block w-full px-2 py-2 text-left',
                    FOCUS_RING_INSET,
                    shownKey === key && 'bg-selected hover:bg-selected'
                  )}
                >
                  {content}
                </button>
              ) : (
                <div className="px-2 py-2">{content}</div>
              )}
            </li>
          )
        })}
      </ul>
      {more > 0 && (
        <p className="text-meta text-muted-foreground px-2 pt-2">
          {t('change.moreGroups', { count: more })}
        </p>
      )}
    </div>
  )
}

function GroupContent({
  group,
  words,
  applied,
}: {
  group: ChangeGroup
  words: ElementWords
  applied: boolean
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { action, field, rows } = group
  const count = words.count(typeOfGroup(group), rows.length)
  if (action === 'delete' || action === 'create') {
    const removes = action === 'delete'
    const Icon = removes ? Trash2 : Plus
    const names = commonest(rows.map((row) => row.elementId ?? t('table.noId')))
    return (
      <>
        <span className="flex items-center gap-1.5">
          <Icon
            className={cn('size-3.5 shrink-0', removes ? 'text-error' : 'text-muted-foreground')}
            aria-hidden
          />
          <span className={cn('text-name min-w-0 flex-1', removes && 'text-error')}>
            {t(removes ? (applied ? 'change.deleted' : 'change.deletes') : 'change.creates')}
          </span>
          <span className="text-meta text-muted-foreground shrink-0 tabular-nums">{count}</span>
        </span>
        <Values {...names} className="text-meta text-muted-foreground mt-0.5" />
      </>
    )
  }
  const pairs = rows.map((row) => words.pair(row.before, row.after))
  return (
    <>
      <span className="text-meta text-muted-foreground flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate">{field ?? t('table.modify')}</span>
        <span className="shrink-0 tabular-nums">{count}</span>
      </span>
      <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-sm">
        <span className="sr-only">{t('table.before')}</span>
        <Values {...commonest(pairs.map(({ before }) => before))} className="text-muted-foreground" />
        <span className="flex min-w-0 items-start gap-x-2">
          <ArrowRight className="text-muted-foreground mt-[3px] size-3.5 shrink-0" aria-hidden />
          <span className="sr-only">{t('table.after')}</span>
          <Values {...commonest(pairs.map(({ after }) => after))} className="font-medium" />
        </span>
      </span>
    </>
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
