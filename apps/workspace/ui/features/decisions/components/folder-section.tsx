'use client'

import { useId, type JSX } from 'react'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import type { DecisionSourceView, DecisionView } from '@/lib/project-decisions/view'
import { cn } from '@/lib/utils'
import type { LogFolder } from '../lib/log'
import { DecisionSentence, type DecisionAction } from './decision-sentence'

const HEADING = {
  beside: 'shrink-0 pb-0.5 text-[15px] leading-6 font-semibold break-words md:w-40 md:py-1.5 md:pr-4',
  above: 'card-eyebrow text-muted-foreground mb-1.5',
  none: 'sr-only',
} as const

export function FolderSection({
  projectId,
  section: { folder, entries },
  heading,
  opened,
  mayRecord,
  dated,
  asking,
  onOpen,
  onAction,
  onTakeOff,
}: {
  projectId: string
  section: LogFolder
  /** Beside its sentences among others, above them where it stands alone, unseen inside its own folder. */
  heading: 'beside' | 'above' | 'none'
  opened: string | null
  mayRecord: boolean
  /** Each sentence shows its day: the reader asked for a time or for a person. */
  dated: boolean
  /** Each that waits says for whom: the reader asked for those. */
  asking: boolean
  onOpen: (decision: DecisionView | null) => void
  onAction: (action: DecisionAction, decision: DecisionView) => void
  onTakeOff: (source: DecisionSourceView, decision: DecisionView) => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const id = useId()
  const sentence = (decision: DecisionView): JSX.Element => (
    <DecisionSentence projectId={projectId} decision={decision} mayRecord={mayRecord} dated={dated} asking={asking} opened={opened === decision.id} onOpenChange={(open) => onOpen(open ? decision : null)} onAction={onAction} onTakeOff={onTakeOff} />
  )
  return (
    <section aria-labelledby={id} className={cn('flex min-w-0 flex-col', heading === 'beside' && 'md:flex-row')} data-testid="decision-folder-section">
      <h2 id={id} className={HEADING[heading]}>
        {folder ?? t('noFolder')}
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
      </ul>
    </section>
  )
}
