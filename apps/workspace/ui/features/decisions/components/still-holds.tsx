import type { JSX, RefObject } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import type { DecisionView } from '@/lib/project-decisions/view'
import type { DecisionWrite } from '../hooks/use-decision-write'
import { useDecisionWords } from '../lib/use-decision-words'
import { Statement } from './statement'

/** Somebody says that this is over. It holds until the person asked agrees. */
export function StillHolds({ decision, place, sentence, busy, refused, onAnswer, onLater }: { decision: DecisionView; place: string | null; sentence: RefObject<HTMLHeadingElement | null>; busy: boolean; refused: DecisionWrite['refused']; onAnswer: (answer: 'outdated' | 'still_holds') => void; onLater: (() => void) | null }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const words = useDecisionWords()
  const [said, ...rest] = words.over(decision)
  return (
    <div className="flex min-w-0 flex-col" data-testid="decision-still-holds">
      <p className="text-muted-foreground h-5 text-sm tabular-nums">{place}</p>
      <div className="flex flex-1 flex-col justify-center gap-3 py-10">
        <DialogTitle ref={sentence} tabIndex={-1} className="text-2xl leading-8 font-medium break-words outline-none!">
          <Statement of={decision} />
        </DialogTitle>
        <p className="text-base break-words">{[said, ...(decision.saidOver?.note ? rest.slice(0, 1) : [])].join(' ')}</p>
        <DialogDescription className="text-sm leading-5">{words.asked(decision).join(' ')}</DialogDescription>
      </div>
      <Arrival>{refused && <FieldError className="pb-4">{t(`refused.${refused}`)}</FieldError>}</Arrival>
      <div className="flex flex-row-reverse flex-wrap items-center gap-2 phone:flex-col phone:items-stretch">
        <BusyButton variant="secondary" busy={busy} busyLabel={t('saving')} onClick={() => onAnswer('outdated')} className="phone:h-12 phone:text-base" data-attr="decision-answer-over" data-testid="decision-answer-over">
          {t('page.do.end')}
        </BusyButton>
        <Button variant="secondary" className="phone:h-12 phone:text-base" disabled={busy} onClick={() => onAnswer('still_holds')} data-attr="decision-answer-still-holds" data-testid="decision-answer-still-holds">
          {t('page.do.stillHolds')}
        </Button>
        {onLater && (
          <Button variant="ghost" className="mr-auto sm:-ml-5 phone:mr-0" disabled={busy} onClick={onLater} data-attr="decision-answer-later" data-testid="decision-answer-later">
            {t('answer.later')}
          </Button>
        )}
      </div>
    </div>
  )
}
