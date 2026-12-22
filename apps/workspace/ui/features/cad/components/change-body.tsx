'use client'

import { useMemo, type JSX } from 'react'
import {
  AlertTriangle,
  CircleCheck,
  CircleHelp,
  CircleSlash,
  Undo2,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FactLine } from '@/components/ui/fact-line'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadChangeState, CadChangeView } from '@/lib/cad/wire'
import { CLAUSE_JOIN, formatCount } from '@/lib/format'
import { cn } from '@/lib/utils'
import { groupChanges, guidsOf, summarize } from '../lib/change-table'
import { ChangeGroups } from './change-groups'
import { ChangeRows } from './change-table'
import { ShowInModel } from './show-in-model'

export type AskAgent = (text: string) => void

type SettledState = Exclude<CadChangeState, 'applying' | 'previewed'>

const STATE_GLYPH: Record<
  SettledState,
  { icon: LucideIcon; ink: string }
> = {
  applied: { icon: CircleCheck, ink: 'text-success' },
  refused: { icon: CircleSlash, ink: 'text-muted-foreground' },
  unknown: { icon: CircleHelp, ink: 'text-warning' },
}

function ChangeStateGlyph({
  state,
  className,
}: {
  state: SettledState | 'applying'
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
  const { status, changes } = change
  return (
    <div className="flex min-w-0 flex-col gap-3" data-testid="cad-change" data-status={status}>
      <ChangeHeadline change={change} />
      <Outcome change={change} />
      <NextStep change={change} onAsk={onAsk} />
      {changes.length === 0 ? (
        <p className="text-sm">{t('change.none')}</p>
      ) : (
        <WhatChanges change={change} />
      )}
    </div>
  )
}

function ChangeHeadline({ change }: { change: CadChangeView }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const { status, title } = change
  const { elements } = summarize(change.changes)
  if (status === 'previewed')
    return (
      <div className="min-w-0" role="status">
        <p className="text-section [overflow-wrap:anywhere] text-pretty">{title}</p>
        {elements > 0 && (
          <p className="text-meta text-muted-foreground mt-0.5 tabular-nums">
            <span className="text-foreground font-medium">
              {t('change.elements', { count: elements, shown: formatCount(elements, locale) })}
            </span>
            {CLAUSE_JOIN}
            {t('change.states.previewed')}
          </p>
        )}
      </div>
    )
  return (
    <div className="flex min-w-0 items-start gap-2" role="status">
      <ChangeStateGlyph state={status} className="mt-1" />
      <div className="min-w-0 flex-1">
        <p className="text-section text-balance [overflow-wrap:anywhere]">{t(`change.states.${status}`)}</p>
        <p className="text-meta text-muted-foreground mt-0.5 [overflow-wrap:anywhere]">{title}</p>
      </div>
    </div>
  )
}

function WhatChanges({ change }: { change: CadChangeView }): JSX.Element {
  const { id, projectId, status, changes } = change
  const groups = useMemo(() => groupChanges(changes), [changes])
  const settled = status === 'refused' || status === 'unknown'
  const guids = useMemo(
    () => guidsOf(changes.filter((row) => status !== 'applied' || row.action !== 'delete')),
    [changes, status]
  )
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {!settled && (
        <ChangeGroups projectId={projectId} changeId={id} groups={groups} status={status} />
      )}
      <ShowInModel projectId={projectId} changeId={id} guids={guids} />
      <ChangeRows projectId={projectId} changeId={id} groups={groups} count={changes.length} />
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
