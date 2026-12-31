'use client'

import type { JSX } from 'react'
import { RotateCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import type { RecheckedMark, RecheckVerdict } from '@/lib/annotations/recheck-wire'
import { cn } from '@/lib/utils'
import type { MarkOutcome, MarkRecheck, RecheckAction } from './use-mark-recheck'

const TONE: Record<RecheckVerdict | 'unread', 'success' | 'warning' | 'info' | 'secondary'> = {
  fixed: 'success',
  still: 'warning',
  changed: 'info',
  gone: 'secondary',
  unread: 'secondary',
}

export interface RecheckListProps {
  recheck: MarkRecheck
  shown: string | null
  onShow: (mark: RecheckedMark) => void
}

export function RecheckList({ recheck, shown, onShow }: RecheckListProps): JSX.Element | null {
  const t = useTranslations(filesCopy)
  const { state, outcomes, act, retry } = recheck
  if (state.status === 'loading') {
    return (
      <div className="space-y-2" data-testid="recheck-loading">
        <Skeleton className="h-4 w-2/3" />
        <p className="text-muted-foreground text-xs">{t('compare.recheck.loading')}</p>
      </div>
    )
  }
  if (state.status === 'none') return null
  if (state.status === 'error') {
    return (
      <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 gap-y-1 text-xs" data-testid="recheck-error">
        {t('compare.recheck.failed')}
        <button
          type="button"
          onClick={retry}
          data-testid="recheck-retry"
          data-attr="recheck-retry"
          className="text-foreground touch-target inline-flex items-center gap-1 rounded-control font-medium underline-offset-2 hover:underline focus-visible:underline"
        >
          <RotateCw aria-hidden className="size-3" />
          {t('compare.retry')}
        </button>
      </p>
    )
  }
  const { result } = state
  if (result.marks.length === 0) return null
  return (
    <section className="arrives space-y-2" aria-labelledby="recheck-heading" data-testid="recheck-list">
      <SectionLabel as="h2" id="recheck-heading">
        {t('compare.recheck.heading', { name: result.olderName })}
      </SectionLabel>
      {result.withheld && <p className="text-muted-foreground text-xs">{t('compare.recheck.withheld')}</p>}
      <ol className="space-y-1">
        {result.marks.map((mark) => (
          <RecheckRow
            key={mark.annotationId}
            mark={mark}
            outcome={outcomes.get(mark.annotationId)}
            shown={shown === mark.annotationId}
            onShow={() => onShow(mark)}
            onAct={(action) => void act(mark, action)}
          />
        ))}
      </ol>
    </section>
  )
}

function RecheckRow({
  mark,
  outcome,
  shown,
  onShow,
  onAct,
}: {
  mark: RecheckedMark
  outcome: MarkOutcome | undefined
  shown: boolean
  onShow: () => void
  onAct: (action: RecheckAction) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const verdict = mark.verdict ?? 'unread'
  return (
    <li
      className={cn('space-y-1.5 rounded-control p-2 text-sm', shown && 'bg-selected')}
      data-testid="recheck-mark"
      data-mark={mark.number}
      data-verdict={verdict}
    >
      <div className="flex items-start gap-2">
        <span className="text-muted-foreground shrink-0 tabular-nums">#{mark.number}</span>
        <span className="line-clamp-2 min-w-0 flex-1">{mark.body}</span>
        <Badge variant={TONE[verdict]} data-testid="recheck-verdict">
          {t(`compare.recheck.verdict.${verdict}`)}
        </Badge>
      </div>
      {mark.reason && <p className="text-muted-foreground text-xs">{t(`compare.recheck.reason.${mark.reason}`)}</p>}
      {mark.method === 'decision' && <p className="text-muted-foreground text-xs">{t('compare.recheck.suggested')}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button
          variant="ghost"
          size="sm"
          onClick={onShow}
          aria-label={t('compare.recheck.showLabel', { number: mark.number })}
          aria-pressed={shown}
          data-testid="recheck-show"
          data-attr="recheck-show"
        >
          {t('compare.recheck.show')}
        </Button>
        <RecheckActions mark={mark} outcome={outcome} onAct={onAct} />
      </div>
    </li>
  )
}

function RecheckActions({
  mark,
  outcome,
  onAct,
}: {
  mark: RecheckedMark
  outcome: MarkOutcome | undefined
  onAct: (action: RecheckAction) => void
}): JSX.Element | null {
  const t = useTranslations(filesCopy)
  if (outcome === 'resolved' || outcome === 'carried') {
    return (
      <span className="text-muted-foreground text-xs" role="status" data-testid="recheck-outcome">
        {t(`compare.recheck.${outcome}`)}
      </span>
    )
  }
  if (!mark.canEdit) return null
  const busy = outcome === 'busy'
  return (
    <>
      <Button variant="secondary" size="sm" disabled={busy} onClick={() => onAct('resolve')} data-testid="recheck-resolve" data-attr="recheck-resolve">
        {t('compare.recheck.resolve')}
      </Button>
      {mark.canCarry && (
        <Button variant="secondary" size="sm" disabled={busy} onClick={() => onAct('carry')} data-testid="recheck-carry" data-attr="recheck-carry">
          {t('compare.recheck.carry')}
        </Button>
      )}
      {outcome === 'failed' && (
        <span className="arrives text-error text-xs" role="alert" data-testid="recheck-action-failed">
          {t('compare.recheck.actionFailed')}
        </span>
      )}
    </>
  )
}
