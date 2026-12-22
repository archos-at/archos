'use client'

import { useState, type JSX } from 'react'
import { WRAPPING_LABEL } from '@/components/ui/control-height'
import { BusyButton } from '@/components/ui/busy-button'
import { ModeLine, modeOutcome } from '@/features/work-mode'
import { useTranslations } from '@/i18n'
import { workModeCopy } from '@/i18n/namespaces/work-mode'
import type { ProposalDecision } from '@/lib/autonomy/wire'
import { CLAUSE_JOIN } from '@/lib/format'
import type { OperationTargetView } from '@/lib/proposals/types'
import { cn } from '@/lib/utils'
import { useProposalTransport } from '../hooks/proposal-transport'
import type { ProposalOfKind } from '../hooks/use-server-proposal'
import type { OperationInputRow } from '../lib/operation-input'
import { FailureReasons } from './FailureReasons'
import { ProposalShell } from './ProposalShell'

const NAMING = new Set(['displayName', 'name', 'title'])

/** The act and what it was done to, by name: „Ordner anlegen · Behörde“. */
export function doneWith(act: string, rows: readonly OperationInputRow[], targets: readonly OperationTargetView[] = []): string {
  const named = rows.flatMap(({ key, value }) => (NAMING.has(key) ? [value] : []))
  const touched = targets.flatMap(({ type, name }) => (name && type !== 'project' ? [name] : []))
  return [...new Set([act, ...named, ...touched])].join(CLAUSE_JOIN)
}

const isChangedSince = (error: unknown): boolean =>
  (error as { details?: { reason?: unknown } } | null)?.details?.reason === 'proposal-changed-since'

/** Something other than a model change that was done without asking. */
export function ModeReceipt({
  proposal,
  decision,
  what,
  onChanged,
}: {
  proposal: ProposalOfKind<'operation'>
  decision: ProposalDecision
  what: string
  onChanged: () => void
}): JSX.Element {
  const t = useTranslations(workModeCopy)
  const transport = useProposalTransport()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<'changedSince' | 'takeBackFailed' | null>(null)
  const outcome = modeOutcome(proposal.status, decision)
  const takeBack = async (): Promise<void> => {
    if (busy || !transport.takeBack) return
    setBusy(true)
    setProblem(null)
    try {
      await transport.takeBack(proposal.id)
    } catch (error) {
      setProblem(isChangedSince(error) ? 'changedSince' : 'takeBackFailed')
    } finally {
      setBusy(false)
      onChanged()
    }
  }
  return (
    <ProposalShell tone="pending">
      <ModeLine
        outcome={outcome}
        what={what}
        decision={decision}
        action={
          decision.canTakeBack && (
            <BusyButton
              type="button"
              variant="secondary"
              size="sm"
              busy={busy}
              busyLabel={t('report.takingBack')}
              className={cn(WRAPPING_LABEL.sm, 'px-[12px]')}
              onClick={() => void takeBack()}
              data-attr="work-mode-take-back"
            >
              {t('report.takeBack')}
            </BusyButton>
          )
        }
      />
      {outcome === 'failed' && <FailureReasons results={proposal.results} />}
      {problem && (decision.canTakeBack || problem === 'changedSince') && (
        <p role="status" className="text-sm">
          {t(`report.${problem}`)}
        </p>
      )}
    </ProposalShell>
  )
}
