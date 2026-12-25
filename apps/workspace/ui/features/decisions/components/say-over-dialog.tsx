'use client'

import { useState, type JSX } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { answerDecisions } from '@/lib/project-decisions/client'
import type { DecisionView } from '@/lib/project-decisions/view'
import { useDecisionWrite } from '../hooks/use-decision-write'
import { useSeenDecision } from '../hooks/use-seen-decision'
import { DecisionWindow } from './decision-window'
import { TextRow } from './form-rows'
import { Statement } from './statement'

const MAX_NOTE = 200

/** Whoever learns that something is over is often not the one who may end it. */
export function SayOverDialog({ open, projectId, decision: now, readAgain, onClose }: { open: boolean; projectId: string; decision: DecisionView; readAgain: () => Promise<void>; onClose: () => void }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const { busy, refused, run } = useDecisionWrite(readAgain)
  const { seen: decision } = useSeenDecision(now, refused)
  const [note, setNote] = useState('')
  const tell = async (): Promise<void> => {
    const done = await run(() => answerDecisions(projectId, { answers: [{ decisionId: decision.id, revision: decision.revision, answer: 'says_over', ...(note.trim() && { note: note.trim() }) }] }))
    if (!done) return
    const asked = done.answered[0]?.decision?.saidOver?.askedName
    toast.success(asked ? t('nowAsked', { name: asked }) : t('sayOver.leadAsked'))
    onClose()
    void readAgain()
  }
  return (
    <DecisionWindow open={open} testId="decision-say-over" title={t('changing.over')} save={t('sayOver.tell')} busy={busy} refused={refused} dirty={note.trim() !== ''} ready onSave={() => void tell()} onClose={onClose}>
      <p className="text-2xl leading-8 font-medium break-words">
        <Statement of={decision} />
      </p>
      <div className="mt-8 flex flex-col">
        <TextRow label={t('sayOver.note')} value={note} onChange={setNote} maxLength={MAX_NOTE} testId="decision-say-over-note" />
        <p className="text-muted-foreground border-t pt-4 text-sm">{decision.confirmedByName ? t('sayOver.asks', { name: decision.confirmedByName }) : t('sayOver.asksLead')}</p>
      </div>
    </DecisionWindow>
  )
}
