'use client'

import type { JSX } from 'react'
import { Button } from '@/components/ui/button'
import { AppliedFacts, ChangeDetails, TakeBackButton, useElementWords, WaitingForPerson, type AskAgent, type ChangeOnCard } from '@/features/cad'
import { ModeLine, modeOutcome, type ModeOutcome } from '@/features/work-mode'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { ProposalDecision } from '@/lib/autonomy/wire'
import type { ProposedChangeStatus } from '@/lib/proposals/types'
import { ProposalShell } from './ProposalShell'

/** What the model itself says outranks what was noted: it may have been taken back since. */
const outcomeIn = (change: ChangeOnCard, status: ProposedChangeStatus, decision: ProposalDecision): ModeOutcome =>
  change.revertedBy ? 'takenBack' : modeOutcome(status, decision)

/** Changes the program refused, or whose end nobody knows, keep their own card, which says what to do. */
export const isToldInOneLine = ({ status }: ChangeOnCard, { running }: ProposalDecision): boolean =>
  running || status === 'applied'

/** A change to the open model that was made without asking: one line, the way back beside it, the drawing on request. */
export function CadModeReceipt({
  change,
  decision,
  status,
  onAsk,
  onChanged,
}: {
  change: ChangeOnCard
  decision: ProposalDecision
  status: ProposedChangeStatus
  onAsk?: AskAgent
  onChanged: () => void | Promise<void>
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { field } = useElementWords()
  const outcome = outcomeIn(change, status, decision)
  const running = outcome === 'running'
  const mayGoBack = !running && change.revertible && !change.revertedBy
  return (
    <ProposalShell tone="pending">
      <ModeLine
        outcome={outcome}
        what={change.title}
        decision={decision}
        fieldWord={field}
        action={
          mayGoBack ? (
            <TakeBackButton change={change} onChanged={onChanged} />
          ) : outcome === 'takenBack' && decision.takenBack === 'by_mode' && onAsk ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-attr="cad-change-propose-again"
              onClick={() => onAsk(t('change.proposeAgainAsk', { title: change.title }))}
            >
              {t('change.proposeAgain')}
            </Button>
          ) : null
        }
      />
      {running && <WaitingForPerson change={change} />}
      {change.status === 'applied' && <AppliedFacts change={change} />}
      {!running && <ChangeDetails change={change} pictured />}
    </ProposalShell>
  )
}
