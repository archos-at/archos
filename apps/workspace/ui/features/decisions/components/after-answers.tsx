'use client'

import { useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { WhileOpen } from '@/components/ui/while-open'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import type { DecisionView } from '@/lib/project-decisions/view'
import { foldersTouched } from '../lib/log'
import { EndDialog } from './end-dialog'
import { Statement } from './statement'

/** The end of the queue: what now holds side by side, so that an opposite shows without another question on each card. */
export function AfterAnswers({
  projectId,
  answered,
  waiting,
  settled,
  decisions,
  reading,
  readAgain,
  onInstead,
  onHoldsAgain,
  onClose,
}: {
  projectId: string
  answered: number
  waiting: number
  /** Those that began or ceased to hold with the answers. */
  settled: readonly DecisionView[]
  decisions: readonly DecisionView[]
  reading: boolean
  readAgain: () => Promise<void>
  onInstead: ((outdated: DecisionView) => void) | null
  onHoldsAgain: (ended: DecisionView) => void
  onClose: () => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const [ending, setEnding] = useState<DecisionView | null>(null)
  const folders = foldersTouched(decisions, settled)
  const fresh = new Set(settled.map(({ id }) => id))
  const over = settled.filter(({ standing }) => standing === 'outdated')
  const row = 'flex min-h-11 items-center justify-between gap-4 border-t py-1'
  return (
    <div className="flex min-w-0 flex-col gap-6" data-testid="decision-after-answers">
      <div className="flex flex-col gap-1 pr-10">
        <DialogTitle className="text-2xl leading-8 font-medium">{t('after.answered', { count: answered })}</DialogTitle>
        <DialogDescription className="text-sm">{[waiting > 0 && t('after.waiting', { count: waiting }), folders.length > 0 && t('after.holds')].filter(Boolean).join(' ')}</DialogDescription>
      </div>
      {reading ? (
        <Spinner size="sm" />
      ) : (
        folders.map(({ folder, holding }) => (
          <section key={folder ?? ''} className="arrives flex flex-col" data-testid="decision-after-folder">
            <h3 className="text-muted-foreground pb-1 text-sm">{folder ?? t('noFolder')}</h3>
            <ul className="flex flex-col">
              {holding.map((one) => (
                <li key={one.id} className={row}>
                  <span className="min-w-0 text-[15px] break-words">
                    <Statement of={one} />
                  </span>
                  {fresh.has(one.id) ? (
                    <span className="text-muted-foreground shrink-0 text-sm">{t('after.new')}</span>
                  ) : (
                    one.may.outdate && (
                      <Button type="button" variant="ghost" size="sm" className="-mr-3 shrink-0" onClick={() => setEnding(one)} data-attr="decision-after-end" data-testid="decision-after-end">
                        {t('after.end')}
                      </Button>
                    )
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
      {over.length > 0 && (
        <section className="flex flex-col" data-testid="decision-after-over">
          <h3 className="text-muted-foreground pb-1 text-sm">{t('mark.outdated')}</h3>
          <ul className="flex flex-col">
            {over.map((one) => (
              <li key={one.id} className={row}>
                <span className="text-muted-foreground min-w-0 text-[15px] break-words">
                  <Statement of={one} />
                </span>
                {onInstead && (
                  <Button type="button" variant="ghost" size="sm" className="-mr-3 shrink-0" onClick={() => onInstead(one)} data-attr="decision-after-instead" data-testid="decision-after-instead">
                    {t('answer.instead')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      <Button className="self-end phone:h-12 phone:self-stretch phone:text-base" onClick={onClose} data-attr="decision-after-done" data-testid="decision-after-done">
        {t('after.done')}
      </Button>
      <WhileOpen value={ending}>{(one, open) => <EndDialog open={open} projectId={projectId} decision={decisions.find(({ id }) => id === one.id) ?? one} decisions={decisions} readAgain={readAgain} onHoldsAgain={onHoldsAgain} onClose={() => setEnding(null)} />}</WhileOpen>
    </div>
  )
}
