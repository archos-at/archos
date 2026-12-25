'use client'

import type { JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import type { DecisionView } from '@/lib/project-decisions/view'
import { cn } from '@/lib/utils'
import { coversAll } from '../lib/log'
import { Statement } from './statement'

/** What already holds beside the sentence in question, so nobody lets two of them hold without seeing it. */
export function AlreadyHolds({
  beside,
  appliesTo,
  mayReplace,
  replaced,
  onReplace,
}: {
  beside: DecisionView['alongside']
  /** The part the sentence in question holds for. */
  appliesTo: string | null
  mayReplace: boolean
  replaced: string | null
  onReplace: (decisionId: string | null) => void
}): JSX.Element | null {
  const t = useTranslations(decisionsCopy)
  if (beside.length === 0) return null
  return (
    <div className="flex flex-col pt-3" data-testid="decision-already-holds">
      <p className="text-muted-foreground pb-1 text-sm">{t('answer.alreadyHolds')}</p>
      <ul className="flex flex-col">
        {beside.map((earlier) => {
          const chosen = replaced === earlier.decisionId
          return (
            <li key={earlier.decisionId} className="flex min-h-11 items-center justify-between gap-4 border-t py-1">
              <span className={cn('min-w-0 text-[15px] break-words', chosen && 'text-muted-foreground line-through')}>
                <Statement of={earlier} />
              </span>
              {mayReplace && coversAll({ appliesTo }, earlier) && (
                <Button type="button" variant="ghost" size="sm" className="-mr-3 shrink-0" aria-pressed={chosen} onClick={() => onReplace(chosen ? null : earlier.decisionId)} data-attr="decision-answer-replace" data-testid="decision-answer-replace">
                  {t(chosen ? 'answer.keep' : 'answer.replace')}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
