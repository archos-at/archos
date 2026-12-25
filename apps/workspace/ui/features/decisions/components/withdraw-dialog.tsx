'use client'

import type { JSX } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { FieldError } from '@/components/ui/field'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { answerDecisions } from '@/lib/project-decisions/client'
import type { DecisionView } from '@/lib/project-decisions/view'
import { useDecisionWrite } from '../hooks/use-decision-write'
import { useSeenDecision } from '../hooks/use-seen-decision'

export function WithdrawDialog({ open, projectId, decision: now, readAgain, onWithdrawn, onClose }: { open: boolean; projectId: string; decision: DecisionView; readAgain: () => Promise<void>; onWithdrawn: () => void; onClose: () => void }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const { busy, refused, run } = useDecisionWrite(readAgain)
  const { seen: decision } = useSeenDecision(now, refused)
  const withdraw = async (): Promise<void> => {
    const done = await run(() => answerDecisions(projectId, { answers: [{ decisionId: decision.id, revision: decision.revision, answer: 'no' }] }))
    if (!done) return
    onWithdrawn()
    onClose()
    void readAgain()
  }
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('withdraw.title')}
      description={decision.statement}
      confirmLabel={t('withdraw.confirm')}
      cancelLabel={t('cancel')}
      tone="default"
      pending={busy}
      onConfirm={withdraw}
      confirmTestId="decision-withdraw-confirm"
    >
      <Arrival>{refused && <FieldError>{t(`refused.${refused}`)}</FieldError>}</Arrival>
    </ConfirmDialog>
  )
}
