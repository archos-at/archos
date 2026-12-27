'use client'

import { useState, type JSX } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { sayOutdated } from '@/lib/project-decisions/client'
import type { DecisionView } from '@/lib/project-decisions/view'
import { useDecisionWrite } from '../hooks/use-decision-write'
import { useSeenDecision } from '../hooks/use-seen-decision'
import { coversAll, inForce } from '../lib/log'
import { DecisionWindow } from './decision-window'
import { ChangesRow } from './form-rows'
import { Statement } from './statement'

/** It held and holds no longer. Nobody has to write a new sentence for that. */
export function EndDialog({ open, projectId, decision: now, decisions, readAgain, onHoldsAgain, onClose }: { open: boolean; projectId: string; decision: DecisionView; decisions: readonly DecisionView[]; readAgain: () => Promise<void>; onHoldsAgain: (ended: DecisionView) => void; onClose: () => void }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const { busy, refused, run } = useDecisionWrite(readAgain)
  const { seen: decision } = useSeenDecision(now, refused)
  const [instead, setInstead] = useState<string | null>(null)
  const others = !decision.may.sort ? [] : inForce(decisions, decision.folder).filter((one) => one.id !== decision.id && coversAll(one, decision))
  const replacedBy = others.some(({ id }) => id === instead) ? instead : null
  const end = async (): Promise<void> => {
    const done = await run(() => sayOutdated(projectId, decision, replacedBy ?? undefined))
    if (!done) return
    const [ended] = done.answered.flatMap((one) => (one.decision?.may.takeBack ? [one.decision] : []))
    toast.success(t('answer.noLonger', { count: 1, statements: t('quoted', { statement: decision.statement }) }), ended && { action: { label: t('answer.takeBack'), onClick: () => onHoldsAgain(ended) } })
    onClose()
    void readAgain()
  }
  return (
    <DecisionWindow open={open} testId="decision-end" title={t('changing.over')} save={t('end.confirm')} busy={busy} refused={refused} dirty={false} ready onSave={() => void end()} onClose={onClose}>
      <p className="text-2xl leading-8 font-medium break-words">
        <Statement of={decision} />
      </p>
      <div className="mt-8 flex flex-col">
        <ChangesRow label={t('page.links.nowHolds')} none={t('end.nothingInstead')} candidates={others} value={replacedBy} onChange={setInstead} />
        <p className="text-muted-foreground border-t pt-4 text-sm">{t('end.stays')}</p>
      </div>
    </DecisionWindow>
  )
}
