'use client'

import type { JSX, ReactNode } from 'react'
import { AlertTriangle, CircleCheck, CircleHelp, CircleSlash, Undo2, type LucideIcon } from 'lucide-react'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations } from '@/i18n'
import { workModeCopy } from '@/i18n/namespaces/work-mode'
import type { ProposalDecision } from '@/lib/autonomy/wire'
import type { ProposedChangeStatus } from '@/lib/proposals/types'
import { cn } from '@/lib/utils'
import { useDecisionWords } from '../hooks/use-decision-words'

export const MODE_OUTCOMES = ['running', 'done', 'takenBack', 'otherwise', 'unclear', 'failed'] as const
export type ModeOutcome = (typeof MODE_OUTCOMES)[number]

const GLYPH: Record<Exclude<ModeOutcome, 'running'>, { icon: LucideIcon; ink: string }> = {
  done: { icon: CircleCheck, ink: 'text-success' },
  takenBack: { icon: Undo2, ink: 'text-muted-foreground' },
  otherwise: { icon: AlertTriangle, ink: 'text-warning' },
  unclear: { icon: CircleHelp, ink: 'text-warning' },
  failed: { icon: CircleSlash, ink: 'text-muted-foreground' },
}

export const ranByMode = (decision: ProposalDecision | null | undefined): decision is ProposalDecision =>
  decision != null && (decision.running || decision.through === 'mode')

export function modeOutcome(status: ProposedChangeStatus, { running, takenBack, measured }: ProposalDecision): ModeOutcome {
  if (running) return 'running'
  if (takenBack) return 'takenBack'
  if (measured === 'unknown') return 'unclear'
  if (status === 'failed' || measured === 'nothing_changed') return 'failed'
  return measured === 'otherwise' ? 'otherwise' : 'done'
}

const putBackBy = ({ measured }: ProposalDecision): boolean => measured === 'otherwise' || measured === 'unknown'

/** For a card that tells its own story of something done without asking. */
export function SwitchPutBack({ decision }: { decision: ProposalDecision | null | undefined }): JSX.Element | null {
  const t = useTranslations(workModeCopy)
  return ranByMode(decision) && putBackBy(decision) ? <p className="text-muted-foreground text-sm">{t('report.asksAgain')}</p> : null
}

/** What was done without asking, in one line, with the way back beside it. */
export function ModeLine({
  outcome,
  what,
  decision,
  fieldWord,
  action,
}: {
  outcome: ModeOutcome
  what: string
  decision: ProposalDecision
  fieldWord?: (field: string) => string
  action?: ReactNode
}): JSX.Element {
  const t = useTranslations(workModeCopy)
  const words = useDecisionWords()
  const glyph = outcome === 'running' ? null : GLYPH[outcome]
  const because = decision.differs.length > 0 ? [t('report.because', { differences: words.differences(decision.differs, fieldWord) })] : []
  const notes: Record<ModeOutcome, string[]> = {
    running: [t('report.runningNote')],
    done: decision.measured === 'as_announced' ? [t('report.checked')] : [],
    takenBack: decision.takenBack === 'by_mode' ? because : [],
    otherwise: decision.differs.some(({ code }) => code === 'no_way_back') ? because : [...because, t('report.notTakenBack')],
    unclear: [t('report.unchecked')],
    failed: [t('report.untouched')],
  }
  const said = [...notes[outcome], ...(putBackBy(decision) ? [t('report.asksAgain')] : [])].join(' ')
  return (
    <div className="flex min-w-0 items-start gap-2" data-testid="mode-line" data-outcome={outcome}>
      {glyph ? (
        <glyph.icon className={cn('mt-0.5 size-4 shrink-0', glyph.ink)} aria-hidden />
      ) : (
        <Spinner size="sm" aria-hidden className="text-muted-foreground mt-0.5 shrink-0" />
      )}
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-sm">
        <div role="status" className="contents">
          <p className="basis-full font-medium text-pretty [overflow-wrap:anywhere]">{t(`report.${outcome}`, { what })}</p>
          {said && <p className={cn('text-muted-foreground text-pretty', outcome === 'done' ? 'flex-[1_1_9rem]' : 'basis-full')}>{said}</p>}
        </div>
        {action}
      </div>
    </div>
  )
}
