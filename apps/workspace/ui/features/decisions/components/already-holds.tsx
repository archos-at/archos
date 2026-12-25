'use client'

import { useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { MAX_DECISION_PART, type DecisionView } from '@/lib/project-decisions/wire'

const AT_FIRST = 3

export interface Instead {
  decisionId: string
  /** Empty where it replaces all of the earlier one. */
  part: string
}

/** What already holds beside the sentence in question, so nobody lets two of them hold without seeing it. */
export function AlreadyHolds({ topic, holding, replaced, asksPart, mayReplace, onReplace }: { topic: string; holding: readonly DecisionView[]; replaced: Instead | null; asksPart: boolean; mayReplace: boolean; onReplace: (instead: Instead | null) => void }): JSX.Element | null {
  const t = useTranslations(decisionsCopy)
  const [all, setAll] = useState(false)
  if (holding.length === 0) return null
  const shown = all ? holding : holding.slice(0, AT_FIRST)
  return (
    <div className="flex flex-col pt-3" data-testid="decision-already-holds">
      <p className="text-muted-foreground pb-1 text-sm">{t('answer.alreadyHolds', { topic })}</p>
      <ul className="flex flex-col">
        {shown.map(({ id, statement }) => {
          const chosen = replaced?.decisionId === id
          return (
            <li key={id} className="border-t py-1">
              <div className="flex min-h-9 items-center justify-between gap-4">
                <span className={chosen && !replaced.part.trim() ? 'text-muted-foreground min-w-0 text-[15px] break-words line-through' : 'min-w-0 text-[15px] break-words'}>{statement}</span>
                {mayReplace && (
                  <Button type="button" variant="ghost" size="sm" className="-mr-3 shrink-0" aria-pressed={chosen} onClick={() => onReplace(chosen ? null : { decisionId: id, part: '' })} data-attr="decision-answer-replace" data-testid="decision-answer-replace">
                    {t(chosen ? 'answer.keep' : 'answer.replace')}
                  </Button>
                )}
              </div>
              {chosen && asksPart && (
                <Input
                  value={replaced.part}
                  maxLength={MAX_DECISION_PART}
                  aria-label={t('fields.part')}
                  placeholder={t('answer.onlyFor')}
                  onChange={(event) => onReplace({ ...replaced, part: event.target.value })}
                  className="mb-2"
                  data-testid="decision-answer-only-for"
                />
              )}
            </li>
          )
        })}
      </ul>
      {holding.length > shown.length && (
        <Button type="button" variant="ghost" size="sm" className="text-muted-foreground -ml-3 self-start" onClick={() => setAll(true)} data-attr="decision-already-holds-all">
          {t('answer.moreHold', { count: holding.length - shown.length })}
        </Button>
      )}
    </div>
  )
}
