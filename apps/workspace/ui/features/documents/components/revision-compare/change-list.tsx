'use client'

import type { JSX, ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import { ArrowRight, ChevronDown, ChevronUp, PanelRightClose, PanelRightOpen, RotateCw } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { PlaceDot } from '@/components/ui/place-dot'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { isMinor } from '@/lib/documents/revision-compare-types'
import { cn } from '@/lib/utils'
import { Hinted } from './compare-toolbar'
import type { ChangeGroup, ChangeRow } from './lib/regions'
import type { ActiveRegion } from './use-active-region'

export interface ChangeListProps {
  groups: ChangeGroup[]
  current: number
  activeRegion: ActiveRegion
  onShow: (number: number) => void
  /** Goes to the change before or after the one in hand. */
  onStep?: (delta: 1 | -1) => void
  loadingPage: number | null
  error: { message: string; retryable: boolean } | null
  onRetry: () => void
  action?: ReactNode
  openings?: ReactNode
  findings?: ReactNode
  held?: ReadonlyMap<number, readonly string[]>
  recheck?: ReactNode
  onFold?: () => void
  id?: string
  className?: string
}

/** The change list folded beside the stage: one press opens it again, its count under it; the markers stay on the sheet. */
export function ChangesRail({
  count,
  busy,
  controls,
  onUnfold,
}: {
  count: number
  busy: boolean
  controls: string
  onUnfold: () => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  return (
    <div className="flex w-12 shrink-0 flex-col items-center gap-1.5 py-3" data-testid="compare-changes-rail">
      <Hinted hint={t('compare.changesUnfold')} keys="L">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('compare.changesUnfold')}
          aria-expanded={false}
          aria-controls={controls}
          aria-keyshortcuts="L"
          data-testid="compare-changes-unfold"
          data-attr="revision-compare-changes-unfold"
          onClick={onUnfold}
        >
          {busy ? <Spinner size="xs" aria-hidden /> : <PanelRightOpen aria-hidden />}
        </Button>
      </Hinted>
      {count > 0 && (
        <span
          aria-hidden
          className="bg-foreground text-background rounded-full px-1.5 text-[11px] leading-4 font-semibold tabular-nums"
          data-testid="compare-changes-rail-count"
        >
          {count}
        </span>
      )}
    </div>
  )
}

export function ChangeList({
  groups,
  current,
  activeRegion,
  onShow,
  onStep,
  loadingPage,
  error,
  onRetry,
  action,
  openings,
  findings,
  held,
  recheck,
  onFold,
  id,
  className,
}: ChangeListProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const listRef = useRef<HTMLElement | null>(null)
  const rows = groups.flatMap((group) => group.rows)
  const count = rows.length
  const { pinned } = activeRegion

  useEffect(() => {
    const list = listRef.current
    if (pinned === null || !list) return
    const row = list.querySelector<HTMLElement>(`[data-change="${pinned}"]`)
    if (!row) return
    const top = row.offsetTop
    if (top < list.scrollTop || top + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = top - list.clientHeight / 2 + row.offsetHeight / 2
    }
  }, [pinned])

  const pagesShown = new Set(groups.map((group) => group.page))
  const listsChanges = count > 0 || groups.length > 0 || loadingPage !== null
  const heading = (
    <div className="flex min-h-6 items-center gap-1">
      <h2 id="compare-changes-heading" className="text-base font-semibold">
        {t('compare.changesHeading', { count })}
      </h2>
      {onStep && count > 1 && (
        <>
          <Hinted hint={t('compare.previousChange')} keys="K">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="-my-2 ml-1"
              aria-label={t('compare.previousChange')}
              aria-keyshortcuts="K"
              data-testid="compare-change-previous"
              data-attr="revision-compare-change-previous"
              onClick={() => onStep(-1)}
            >
              <ChevronUp aria-hidden />
            </Button>
          </Hinted>
          <Hinted hint={t('compare.nextChange')} keys="J">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="-my-2"
              aria-label={t('compare.nextChange')}
              aria-keyshortcuts="J"
              data-testid="compare-change-next"
              data-attr="revision-compare-change-next"
              onClick={() => onStep(1)}
            >
              <ChevronDown aria-hidden />
            </Button>
          </Hinted>
        </>
      )}
    </div>
  )
  return (
    <aside
      ref={listRef}
      id={id}
      aria-label={t('compare.changesRegion')}
      className={cn('relative flex flex-col gap-4 overflow-y-auto p-4 *:shrink-0', className)}
      data-testid="compare-changes"
    >
      {onFold && (
        <div className="absolute top-2.5 right-2">
          <Hinted hint={t('compare.changesFold')} keys="L">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t('compare.changesFold')}
              aria-keyshortcuts="L"
              data-testid="compare-changes-fold"
              data-attr="revision-compare-changes-fold"
              onClick={onFold}
            >
              <PanelRightClose aria-hidden />
            </Button>
          </Hinted>
        </div>
      )}
      {action}
      <Arrival>
        {error && (
          <Alert variant="destructive" data-testid="compare-mark-error">
            <AlertDescription className="text-error">
              <p>{error.message}</p>
              {error.retryable && (
                <Button variant="secondary" size="sm" className="mt-1" onClick={onRetry} data-testid="compare-mark-retry">
                  <RotateCw aria-hidden />
                  {t('compare.retry')}
                </Button>
              )}
            </AlertDescription>
          </Alert>
        )}
      </Arrival>

      {openings}

      {listsChanges && (
        <section className="space-y-3" aria-labelledby="compare-changes-heading">
          {heading}
          {groups.map((group) => (
            <PageGroup
              key={group.page}
              group={group}
              shownNow={group.page === current}
              activeRegion={activeRegion}
              onShow={onShow}
              loading={loadingPage === group.page}
              held={held}
            />
          ))}
          {loadingPage !== null && !pagesShown.has(loadingPage) && (
            <PageGroup
              group={{ page: loadingPage, rows: [], notes: [] }}
              shownNow={loadingPage === current}
              activeRegion={activeRegion}
              onShow={onShow}
              loading
            />
          )}
          {count > 0 && <p className="text-muted-foreground text-xs">{t('compare.caveat')}</p>}
        </section>
      )}

      {findings}
      {recheck}
    </aside>
  )
}

function PageGroup({
  group,
  shownNow,
  activeRegion,
  onShow,
  loading,
  held,
}: {
  group: ChangeGroup
  shownNow: boolean
  activeRegion: ActiveRegion
  onShow: (number: number) => void
  loading: boolean
  held?: ReadonlyMap<number, readonly string[]>
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const minor = group.rows.filter((row) => isMinor(row.region))
  const worth = group.rows.filter((row) => !isMinor(row.region))
  return (
    <div className="space-y-1" data-testid="compare-page-group" data-page={group.page}>
      <h3 className="text-muted-foreground text-xs">
        {t('compare.pageGroup', { page: group.page })}
        {shownNow && <span className="sr-only"> {t('compare.pageGroupShown')}</span>}
      </h3>
      {worth.length > 0 && (
        <ol className="divide-y">
          {worth.map((row) => (
            <ChangeRowButton key={row.number} row={row} activeRegion={activeRegion} onShow={onShow} moves={held?.get(row.number)} />
          ))}
        </ol>
      )}
      {minor.length > 0 && (
        <div className="pt-3" data-testid="compare-minor">
          <h4 className="text-muted-foreground text-xs">{t('compare.minorHeading')}</h4>
          <ol className="divide-y">
            {minor.map((row) => (
              <ChangeRowButton key={row.number} row={row} activeRegion={activeRegion} onShow={onShow} moves={held?.get(row.number)} />
            ))}
          </ol>
        </div>
      )}
      {group.notes.map((note) => (
        <p key={note} className="text-muted-foreground px-2 text-sm">
          {note}
        </p>
      ))}
      {loading && (
        <div className="space-y-2 px-2 pt-1" data-testid="compare-mark-loading">
          {[0, 1, 2].map((index) => (
            <div key={index} className="flex items-center gap-2">
              <Skeleton className="size-5 rounded-surface" />
              <Skeleton className="h-4 flex-1" />
            </div>
          ))}
          <p className="text-muted-foreground text-xs">{t('compare.markSlow')}</p>
        </div>
      )}
    </div>
  )
}

function ChangeRowButton({
  row,
  activeRegion,
  onShow,
  moves,
}: {
  row: ChangeRow
  activeRegion: ActiveRegion
  onShow: (number: number) => void
  moves?: readonly string[]
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const { number, region, sentence } = row
  const { active, pinned, preview } = activeRegion
  const isActive = active === number
  const sentenceId = `compare-change-${number}-sentence`
  return (
    <li>
      <button data-attr="compare-change"
        type="button"
        data-testid="compare-change"
        data-change={number}
        data-active={isActive || undefined}
        aria-current={pinned === number ? 'true' : undefined}
        aria-label={t('compare.changeShow', { number, label: region.triage ? `${t(`compare.kind.${region.triage.kind}`)}: ${region.label}` : region.label })}
        aria-describedby={sentence ? sentenceId : undefined}
        onPointerEnter={() => preview(number)}
        onPointerLeave={() => preview(null)}
        onFocus={() => preview(number)}
        onBlur={() => preview(null)}
        onClick={() => onShow(number)}
        className={cn(
          'duration-quick -mx-2 my-1 flex w-[calc(100%+1rem)] items-start gap-3 rounded-control p-2 text-left text-sm transition-colors ease-out hover:bg-hover active:bg-pressed pointer-coarse:min-h-11',
          isActive && 'bg-selected hover:bg-selected',
        )}
      >
        <PlaceDot mark={number} quiet={isMinor(region)} />
        <span className="min-w-0 flex-1">
          <span className={cn('block', isMinor(region) ? 'text-muted-foreground' : 'font-semibold')}>{region.label}</span>
          {sentence && (
            <span id={sentenceId} className="text-muted-foreground mt-0.5 block leading-relaxed">
              {sentence}
            </span>
          )}
          {moves?.map((measured) => (
            <span key={measured} className="mt-1 flex items-center gap-1.5 text-xs font-medium tabular-nums" data-testid="compare-change-moved">
              <ArrowRight className="text-muted-foreground size-3 shrink-0" aria-hidden />
              {measured}
            </span>
          ))}
        </span>
      </button>
    </li>
  )
}
