'use client'

import { useId, type JSX } from 'react'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import type { DecisionSourceView, DecisionView } from '@/lib/project-decisions/wire'
import { cn } from '@/lib/utils'
import type { LogTopic } from '../lib/log'
import { DecisionSentence, HintSentence, type DecisionAction } from './decision-sentence'

const HEADING = {
  beside: 'shrink-0 pb-0.5 text-[15px] leading-6 font-semibold break-words md:w-40 md:py-1.5 md:pr-4',
  above: 'card-eyebrow text-muted-foreground mb-1.5',
  none: 'sr-only',
} as const

export function DecisionTopic({
  projectId,
  topic: { topic, entries, hints },
  heading,
  opened,
  mayRecord,
  dated,
  onOpen,
  onAction,
  onTakeOff,
}: {
  projectId: string
  topic: LogTopic
  /** Beside its sentences among others, above them where it stands alone, unseen inside its own folder. */
  heading: 'beside' | 'above' | 'none'
  opened: string | null
  mayRecord: boolean
  /** Each sentence shows its day: the reader asked for a time or for a person. */
  dated: boolean
  onOpen: (decisionId: string | null) => void
  onAction: (action: DecisionAction, decision: DecisionView) => void
  onTakeOff: (source: DecisionSourceView, decision: DecisionView) => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const id = useId()
  const sentence = (decision: DecisionView): JSX.Element => (
    <DecisionSentence projectId={projectId} decision={decision} mayRecord={mayRecord} dated={dated} opened={opened === decision.id} onOpenChange={(open) => onOpen(open ? decision.id : null)} onAction={onAction} onTakeOff={onTakeOff} />
  )
  return (
    <section aria-labelledby={id} className={cn('flex min-w-0 flex-col', heading === 'beside' && 'md:flex-row')} data-testid="decision-topic-section">
      <h2 id={id} className={HEADING[heading]}>
        {topic ?? t('noTopic')}
      </h2>
      <ul className="flex min-w-0 flex-1 flex-col">
        {entries.map(({ decision, under }) => (
          <li key={decision.id}>
            {sentence(decision)}
            {under.length > 0 && (
              <ul className="border-foreground/20 mt-0.5 mb-2 ml-0.5 flex flex-col border-l pl-4">
                {under.map((one) => (
                  <li key={one.id}>{sentence(one)}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
        {hints.map((hint, index) => (
          <li key={index}>
            <HintSentence hint={hint} />
          </li>
        ))}
      </ul>
    </section>
  )
}
