'use client'

import type { JSX } from 'react'
import {
  AlertTriangle,
  CircleCheck,
  CircleDashed,
  CircleHelp,
  CircleSlash,
  Trash2,
  Undo2,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FactLine } from '@/components/ui/fact-line'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadChangeState, CadChangeView } from '@/lib/cad/wire'
import { formatCount } from '@/lib/format'
import { cn } from '@/lib/utils'
import { summarize } from '../lib/change-table'
import { ChangeTable } from './change-table'

export type AskAgent = (text: string) => void

const STATE_GLYPH: Record<
  Exclude<CadChangeState, 'applying'>,
  { icon: LucideIcon; ink: string }
> = {
  previewed: { icon: CircleDashed, ink: 'text-muted-foreground' },
  applied: { icon: CircleCheck, ink: 'text-success' },
  refused: { icon: CircleSlash, ink: 'text-muted-foreground' },
  unknown: { icon: CircleHelp, ink: 'text-warning' },
  superseded: { icon: CircleSlash, ink: 'text-muted-foreground' },
  dismissed: { icon: CircleSlash, ink: 'text-muted-foreground' },
  withdrawn: { icon: CircleSlash, ink: 'text-muted-foreground' },
}

export function ChangeStateGlyph({
  state,
  className,
}: {
  state: CadChangeState
  className?: string
}): JSX.Element {
  if (state === 'applying')
    return (
      <Spinner size="sm" aria-hidden className={cn('text-muted-foreground shrink-0', className)} />
    )
  const { icon: Icon, ink } = STATE_GLYPH[state]
  return <Icon className={cn('size-4 shrink-0', ink, className)} aria-hidden />
}

export interface ChangeBodyProps {
  change: CadChangeView
  onAsk?: AskAgent
}

/** The change as the model tells it: what it does, how it went, and what to do next. */
export function ChangeBody({ change, onAsk }: ChangeBodyProps): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const { status } = change
  const summary = summarize(change.changes)
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="cad-change" data-status={status}>
      <div className="flex min-w-0 items-start gap-2" role="status">
        <ChangeStateGlyph state={status} className="mt-0.5" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium [overflow-wrap:anywhere]">
            {status === 'previewed' ? change.title : t(`change.states.${status}`)}
          </p>
          <p className="text-meta text-muted-foreground mt-0.5 [overflow-wrap:anywhere]">
            {status === 'previewed' ? t('change.states.previewed') : change.title}
          </p>
        </div>
      </div>
      <Outcome change={change} />
      {change.changes.length === 0 ? (
        <p className="text-muted-foreground text-sm">{t('change.none')}</p>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <p className="text-meta text-muted-foreground tabular-nums">
              {t('change.summary', {
                rows: summary.rows,
                rowsShown: formatCount(summary.rows, locale),
                elements: summary.elements,
                elementsShown: formatCount(summary.elements, locale),
              })}
            </p>
            {summary.deletes > 0 && status !== 'refused' && status !== 'unknown' && (
              <FactLine icon={Trash2} tone={status === 'previewed' ? 'danger' : 'muted'}>
                {t(status === 'applied' ? 'change.deleted' : 'change.deletes', {
                  count: summary.deletes,
                })}
              </FactLine>
            )}
          </div>
          <ChangeTable projectId={change.projectId} changeId={change.id} changes={change.changes} />
        </>
      )}
      <NextStep change={change} onAsk={onAsk} />
    </div>
  )
}

function Outcome({ change }: { change: CadChangeView }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { status, outcome } = change
  if (status === 'applied') {
    const verified = outcome?.verified ?? 0
    const unverified = outcome?.unverified ?? 0
    return (
      <div className="flex flex-col gap-1.5">
        <p className="text-sm tabular-nums">
          {t('change.verified', { verified, total: verified + unverified })}
        </p>
        {unverified > 0 && (
          <FactLine icon={AlertTriangle} tone="warning">
            {t('change.unverified', { count: unverified })}
          </FactLine>
        )}
        {outcome?.undoName && (
          <FactLine icon={Undo2}>{t('change.undo', { name: outcome.undoName })}</FactLine>
        )}
      </div>
    )
  }
  if (status === 'refused') {
    const untouched = outcome?.error?.changed === 'none'
    return (
      <div className="flex flex-col gap-1 text-sm">
        <p>{t(outcome?.error?.code === 'drift' ? 'change.drift' : 'change.refusedOther')}</p>
        <p className="text-muted-foreground">
          {t(untouched ? 'change.untouched' : 'change.maybeTouched')}
        </p>
      </div>
    )
  }
  if (status === 'unknown')
    return <p className="text-sm">{t('change.unknownBody', { title: change.title })}</p>
  return null
}

function NextStep({
  change,
  onAsk,
}: {
  change: CadChangeView
  onAsk?: AskAgent
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  if (!onAsk) return null
  if (change.status === 'refused') {
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="self-start"
        data-attr="cad-change-propose-again"
        onClick={() => onAsk(t('change.proposeAgainAsk', { title: change.title }))}
      >
        {t('change.proposeAgain')}
      </Button>
    )
  }
  if (change.status === 'unknown') {
    return (
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className="self-start"
        data-attr="cad-change-look-up"
        onClick={() => onAsk(t('change.lookUpAsk', { title: change.title }))}
      >
        {t('change.lookUp')}
      </Button>
    )
  }
  return null
}
