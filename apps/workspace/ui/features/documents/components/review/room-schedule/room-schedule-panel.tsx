'use client'

import { useState, type JSX } from 'react'
import { ChevronDown, Flag, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations } from '@/i18n'
import { roomScheduleCopy } from '@/i18n/namespaces/room-schedule'
import type { RoomScheduleComparison } from '@/lib/documents/room-schedule-compare-wire'
import { cn } from '@/lib/utils'
import type { DocumentReview } from '../../../hooks/use-document-review'
import type { RoomScheduleCheck } from '../../../hooks/use-room-schedule-check'
import { GROUPS, differenceNumbers, unreadLine, type Finding, type FindingGroup } from '../../../lib/room-schedule-findings'
import { FindingRow, GROUP_ICON } from './finding-row'
import { useMarkDeviations } from './use-mark-deviations'
import { NotRaisedEarlier } from '@/features/plan-checks'

type Filter = FindingGroup | 'all'

const FAILURES = new Set(['not_stored', 'restricted_folder', 'not_a_schedule', 'not_a_pdf', 'different_collection'])

export const panelShown = (check: RoomScheduleCheck): boolean =>
  check.phase === 'running' || check.phase === 'done' || check.phase === 'failed' || (check.phase === 'picking' && check.result !== null)

function Summary({
  items,
  filter,
  setFilter,
}: {
  items: readonly Finding[]
  filter: Filter
  setFilter: (filter: Filter) => void
}): JSX.Element {
  const t = useTranslations(roomScheduleCopy)
  const options: Filter[] = ['all', ...GROUPS]
  return (
    <div role="group" aria-label={t('panel.summary')} className="flex flex-wrap gap-1.5 px-4 pb-3" data-testid="room-schedule-summary">
      {options.map((option) => {
        const count = option === 'all' ? items.length : items.filter((item) => item.group === option).length
        const Icon = option === 'all' ? null : GROUP_ICON[option].icon
        return (
          <button
            key={option}
            type="button"
            aria-pressed={filter === option}
            data-testid={`room-schedule-count-${option}`}
            onClick={() => setFilter(option)}
            className={cn(
              'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium transition-colors duration-quick ease-out pointer-coarse:h-11',
              filter === option ? 'bg-foreground text-background border-transparent' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {Icon && <Icon className="size-3.5" aria-hidden />}
            {option === 'all' ? t('panel.filterAll') : t(`counts.${option}`)}
            <span className="tabular-nums">{count}</span>
          </button>
        )
      })}
    </div>
  )
}

function Notes({ result }: { result: RoomScheduleComparison }): JSX.Element {
  const t = useTranslations(roomScheduleCopy)
  const { locale } = useLocale()
  const share = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(result.tolerance.share)
  const floor = new Intl.NumberFormat(locale, { minimumFractionDigits: 2 }).format(result.tolerance.floor_m2)
  const columns = Object.values(result.columns).map((title) => t('panel.quoted', { title }))
  return (
    <div className="text-muted-foreground space-y-1 px-4 py-3 text-[11px] leading-4" data-testid="room-schedule-notes">
      {result.unread.length > 0 && (
        <section aria-label={t('unread.title')} data-testid="room-schedule-unread">
          <h3 className="text-foreground font-medium">{t('unread.title')}</h3>
          <ul>
            {result.unread.map((entry) => (
              <li key={`${entry.source}:${entry.page}:${entry.reason}`}>{unreadLine(t, entry, result.documents)}</li>
            ))}
          </ul>
        </section>
      )}
      <Collapsible>
        <CollapsibleTrigger
          className="hover:text-foreground touch-target flex items-center gap-1 transition-colors duration-quick ease-out [&[data-state=open]>svg]:rotate-180"
          data-testid="room-schedule-how"
          data-attr="room-schedule-how"
        >
          {t('panel.howChecked')}
          <ChevronDown aria-hidden className="size-3 transition-transform duration-quick ease-out motion-reduce:transition-none" />
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-1 pt-1">
          {columns.length > 0 && <p>{t('panel.columns', { columns: columns.join(', ') })}</p>}
          {result.ignored_columns.length > 0 && (
            <p>{t('panel.ignored', { columns: result.ignored_columns.map((title) => t('panel.quoted', { title })).join(', ') })}</p>
          )}
          <p>{t('panel.tolerance', { share, floor })}</p>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}

function MarkBar({ review, check }: { review: DocumentReview; check: RoomScheduleCheck }): JSX.Element | null {
  const t = useTranslations(roomScheduleCopy)
  const { planned, open, state, mark } = useMarkDeviations(review, check)
  if (!review.canAnnotate || planned === 0) return null
  const running = state.phase === 'running'
  const said =
    state.phase === 'running'
      ? t('mark.running', { done: state.done, count: state.count })
      : state.phase === 'done'
        ? state.count === 0 && state.notRaised.length > 0
          ? null
          : t('mark.done', { count: state.count })
        : state.phase === 'failed'
          ? t('mark.failed')
          : open === 0
            ? t('mark.already')
            : null
  return (
    <div className="space-y-1.5 border-t px-4 py-3">
      <Button
        type="button"
        size="sm"
        className="w-full gap-1.5"
        disabled={running || open === 0}
        data-testid="room-schedule-mark"
        onClick={() => void mark()}
      >
        {running ? <Spinner size="sm" /> : <Flag className="size-3.5" aria-hidden />}
        {t('mark.action')}
      </Button>
      <p role="status" className="text-muted-foreground min-h-4 text-center text-[11px]">
        {said}
      </p>
      {state.phase === 'done' && <NotRaisedEarlier items={state.notRaised} />}
    </div>
  )
}

function Findings({ check, onShow }: { check: RoomScheduleCheck; onShow: (finding: Finding) => void }): JSX.Element {
  const t = useTranslations(roomScheduleCopy)
  const [filter, setFilter] = useState<Filter>('all')
  const groups = GROUPS.filter((group) => filter === 'all' || group === filter)
  const numbers = differenceNumbers(check.items)
  return (
    <>
      <Summary items={check.items} filter={filter} setFilter={setFilter} />
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {check.items.length === 0 && <p className="text-muted-foreground px-2.5 py-6 text-sm">{t('panel.noRooms')}</p>}
        {groups.map((group) => {
          const items = check.items.filter((item) => item.group === group)
          if (items.length === 0) return filter === group ? <p key={group} className="text-muted-foreground px-2.5 py-6 text-sm">{t('panel.nothing')}</p> : null
          return (
            <section key={group} aria-labelledby={`room-schedule-${group}`} data-testid={`room-schedule-group-${group}`}>
              <h3 id={`room-schedule-${group}`} className="text-muted-foreground px-2.5 pt-3 pb-1 text-[11px] font-medium">
                {t(`counts.${group}`)} · <span className="tabular-nums">{items.length}</span>
              </h3>
              <ul className="space-y-0.5">
                {items.map((item) => (
                  <FindingRow key={item.key} finding={item} active={item.key === check.activeKey} onShow={onShow} number={numbers.get(item.key) ?? null} />
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </>
  )
}

export function RoomSchedulePanel({
  check,
  review,
  onShow,
}: {
  check: RoomScheduleCheck
  review: DocumentReview
  onShow: (finding: Finding) => void
}): JSX.Element {
  const t = useTranslations(roomScheduleCopy)
  const failure = `panel.failed.${FAILURES.has(check.failure) ? check.failure : 'default'}`
  return (
    <aside
      data-testid="room-schedule-panel"
      aria-labelledby="room-schedule-title"
      className="bg-background flex h-full w-[22rem] shrink-0 flex-col border-l max-lg:absolute max-lg:inset-y-0 max-lg:right-0 max-lg:z-40 max-lg:w-full max-lg:max-w-sm max-lg:shadow-lg"
    >
      <div className="flex items-start gap-2 px-4 pt-4 pb-3">
        <div className="min-w-0 flex-1">
          <h2 id="room-schedule-title" className="text-foreground text-sm font-medium">
            {t('panel.title')}
          </h2>
          {check.schedule && (
            <p className="text-muted-foreground flex text-xs">
              <MiddleTruncate text={t('panel.against', { name: check.schedule.filename })} tail={10} />
            </p>
          )}
        </div>
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={check.choose} disabled={check.phase === 'running'} data-testid="room-schedule-choose-other">
          {t('panel.other')}
        </Button>
        <Button type="button" variant="ghost" size="icon" className="size-7 pointer-coarse:size-11" aria-label={t('panel.close')} onClick={check.close} data-testid="room-schedule-close">
          <X className="size-4" aria-hidden />
        </Button>
      </div>
      {check.phase === 'running' && (
        <p role="status" className="text-muted-foreground flex items-center gap-2 px-4 py-8 text-sm">
          <Spinner size="sm" />
          {t('panel.running')}
        </p>
      )}
      {check.phase === 'failed' && (
        <div role="alert" className="space-y-3 px-4 py-6 text-sm">
          <p className="text-foreground">{t(failure)}</p>
          <Button type="button" variant="secondary" size="sm" onClick={check.retry} data-testid="room-schedule-retry">
            {t('panel.retry')}
          </Button>
        </div>
      )}
      {(check.phase === 'done' || check.phase === 'picking') && check.result && (
        <>
          <Findings check={check} onShow={onShow} />
          <MarkBar review={review} check={check} />
          <Notes result={check.result} />
        </>
      )}
    </aside>
  )
}
