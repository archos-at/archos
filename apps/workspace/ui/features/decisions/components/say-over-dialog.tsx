'use client'

import { useState, type JSX } from 'react'
import { toast } from 'sonner'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { sayOver } from '@/lib/project-decisions/client'
import type { DecisionView } from '@/lib/project-decisions/view'
import { MAX_OVER_NOTE } from '@/lib/project-decisions/wire'
import { useDecisionWrite } from '../hooks/use-decision-write'
import { useSeenDecision } from '../hooks/use-seen-decision'
import { DecisionWindow } from './decision-window'
import { TextRow } from './form-rows'
import { Statement } from './statement'

/** Whoever learns that something is over is often not the one who may end it. */
export function SayOverDialog({ open, projectId, decision: now, readAgain, onClose }: { open: boolean; projectId: string; decision: DecisionView; readAgain: () => Promise<void>; onClose: () => void }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const { busy, refused, run } = useDecisionWrite(readAgain)
  const { seen: decision } = useSeenDecision(now, refused)
  const [note, setNote] = useState('')
  const asked = decision.asksIfOver
  const readsItThen = asked !== null && decision.readByNames !== null && !decision.readByNames.includes(asked)
  const inOneLine = note.replace(/\s+/g, ' ').trim()
  const tell = async (): Promise<void> => {
    const done = await run(() => sayOver(projectId, decision, inOneLine || undefined))
    if (!done) return
    const told = done.answered[0]?.decision?.saidOver?.askedName
    toast.success(told ? t('nowAsked', { name: told }) : t('sayOver.leadAsked'))
    onClose()
    void readAgain()
  }
  return (
    <DecisionWindow open={open} testId="decision-say-over" title={t('changing.over')} save={t('sayOver.tell')} busy={busy} refused={refused} dirty={inOneLine !== ''} ready onSave={() => void tell()} onClose={onClose}>
      <p className="text-muted-foreground text-base" aria-hidden>
        {t('changing.over')}
      </p>
      <p className="text-2xl leading-8 font-medium break-words">
        <Statement of={decision} />
      </p>
      <div className="mt-8 flex flex-col">
        <TextRow label={t('sayOver.note')} value={note} onChange={setNote} maxLength={MAX_OVER_NOTE} testId="decision-say-over-note" />
        <p className="text-muted-foreground border-t pt-4 text-sm">{[asked === null ? t('sayOver.asksLead') : t('sayOver.asks', { name: asked }), ...(asked !== null && readsItThen ? [t('sayOver.readsWhileAsked', { name: asked })] : [])].join(' ')}</p>
      </div>
    </DecisionWindow>
  )
}
