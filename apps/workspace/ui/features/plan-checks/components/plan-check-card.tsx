'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { planChecksCopy } from '@/i18n/namespaces/plan-checks'
import type { PlanCheckClient } from '@/lib/plan-checks/client'
import { planCheckAppPath, type PlanCheckView } from '@/lib/plan-checks/wire'
import { usePlanCheck } from '../hooks/use-plan-check'
import { checkResult } from '../lib/findings'
import { PlanCheckPlan } from './plan-check-plan'
import { StatusChip } from './status-chip'

function Progressing({ check }: { check: PlanCheckView }): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const percent = check.progress.total > 0 ? Math.round((check.progress.done / check.progress.total) * 100) : 0
  const result = checkResult(check)
  const line =
    check.status === 'running'
      ? t('card.running', check.progress)
      : check.status === 'cancelled'
        ? t('view.result.cancelledNote')
        : result.headline === 'pending'
          ? t('view.result.pending', { count: result.pending })
          : t(`view.result.${result.headline}`)
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <StatusChip status={check.status} />
        <p className="text-name min-w-0 flex-1 truncate">{check.title}</p>
      </div>
      {check.status === 'running' && (
        <Progress value={percent} aria-label={t('progressLabel')} aria-valuetext={t('progress', check.progress)} className="bg-desk h-1 rounded-full" />
      )}
      <div className="flex flex-col gap-0.5">
        <p className={check.status === 'done' ? 'text-sm' : 'text-meta text-muted-foreground tabular-nums'} aria-live="polite" data-testid="plan-check-card-line">
          {line}
        </p>
        {check.status === 'done' && result.notChecked > 0 && (
          <p className="text-meta text-muted-foreground">{t('card.notChecked', { count: result.notChecked })}</p>
        )}
      </div>
      <Button asChild variant="secondary" size="sm" className="self-start gap-1.5" data-attr="plan-check-card-open">
        <Link href={planCheckAppPath(check.projectId, check.id)} data-testid="plan-check-card-open">
          {check.status === 'running' ? t('card.follow') : t('card.open')}
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      </Button>
    </div>
  )
}

/** A plan check in the chat: its plan while planned, its progress while it runs, its counts once done. Live. */
export function PlanCheckCard({
  projectId,
  checkId,
  title,
  client,
}: {
  projectId: string
  checkId: string
  /** The title the card was drawn with, shown until the check is read. */
  title: string
  client?: PlanCheckClient
}): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const handle = usePlanCheck(projectId, checkId, { client })
  const { load } = handle
  return (
    <div className="bg-sheet rounded-surface shadow-sm p-4" data-testid="plan-check-card">
      {load.state === 'loading' && (
        <div className="flex flex-col gap-2" role="status" aria-label={t('view.loading')}>
          <p className="text-name truncate">{title}</p>
          <Skeleton className="h-4 w-2/3" />
        </div>
      )}
      {(load.state === 'missing' || load.state === 'error') && (
        <p className="text-muted-foreground text-sm">{load.state === 'missing' ? t('card.unavailable') : t('view.error')}</p>
      )}
      {load.state === 'ready' &&
        (load.check.status === 'planned' ? (
          <PlanCheckPlan
            check={load.check}
            busy={handle.busy}
            errorKey={handle.errorKey}
            onStart={() => void handle.start()}
            onDiscard={() => void handle.cancel()}
            onSave={handle.save}
          />
        ) : (
          <Progressing check={load.check} />
        ))}
    </div>
  )
}
