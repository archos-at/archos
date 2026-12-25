'use client'

import { useState, type JSX } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { remindOfDecision } from '@/lib/project-decisions/client'
import type { DecisionView } from '@/lib/project-decisions/view'
import { MAX_REMINDER_NOTE } from '@/lib/project-decisions/vocabulary'
import { useDecisionWrite } from '../hooks/use-decision-write'
import { DecisionWindow } from './decision-window'
import { SentenceField } from './form-rows'

/** Somebody knew nothing of it, so asking again says where it comes from. */
export function AskAgainDialog({ open, decision, readAgain, onClose }: { open: boolean; decision: DecisionView; readAgain: () => Promise<void>; onClose: () => void }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const { busy, refused, run } = useDecisionWrite(readAgain)
  const [typed, setTyped] = useState('')
  const note = typed.trim()
  const name = decision.askedName ?? t('told.someone')
  const ask = async (): Promise<void> => {
    if (note === '' || busy) return
    const asked = await run(() => remindOfDecision(decision.id, { note }).then(() => true))
    if (!asked) return
    toast.success(t('nowAsked', { name }))
    onClose()
    void readAgain()
  }
  return (
    <DecisionWindow open={open} testId="decision-ask-again" title={t('askAgain.title', { name })} about={decision.statement} save={t('askAgain.send')} busy={busy} refused={refused} dirty={note !== ''} ready={note !== ''} onSave={() => void ask()} onClose={onClose}>
      <SentenceField label={t('askAgain.where')} value={typed} maxLength={MAX_REMINDER_NOTE} onChange={setTyped} onSubmit={() => void ask()} testId="decision-ask-again-note" />
      <p className="text-muted-foreground pt-8 text-sm">{t('askAgain.reads', { name })}</p>
    </DecisionWindow>
  )
}
