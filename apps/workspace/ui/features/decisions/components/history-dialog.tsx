'use client'

import { useEffect, useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Spinner } from '@/components/ui/spinner'
import { useLocale, useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { formatCalendarDay } from '@/lib/format'
import { readDecision } from '@/lib/project-decisions/client'
import type { DecisionView } from '@/lib/project-decisions/view'
import type { DecisionDetail } from '@/lib/project-decisions/wire'
import { refusalOf } from '../lib/refusals'
import { useDecisionWords } from '../lib/use-decision-words'
import { STANDS_STILL } from './decision-window'
import { Statement } from './statement'

/** What a person can make sense of. The rest of a change is said by its act. */
const TOLD = ['statement', 'folder', 'appliesTo', 'reason', 'decidedOn', 'decidedByUserId', 'decidedByName'] as const

export function HistoryDialog({ open, projectId, decision, onClose }: { open: boolean; projectId: string; decision: DecisionView; onClose: () => void }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const { locale } = useLocale()
  const words = useDecisionWords()
  const [history, setHistory] = useState<DecisionDetail['history'] | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    readDecision(projectId, decision.id).then(
      (detail) => current && setHistory(detail.history),
      (error: unknown) => current && setRefused(refusalOf(error))
    )
    return () => {
      current = false
    }
  }, [projectId, decision.id, attempt])

  const told = (field: (typeof TOLD)[number], value: string): string => (field === 'decidedOn' ? formatCalendarDay(value, locale) : value)
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className={STANDS_STILL} data-testid="decision-history">
        <DialogHeader>
          <DialogTitle>{t('history.title')}</DialogTitle>
          <DialogDescription><Statement of={decision} /></DialogDescription>
        </DialogHeader>
        {history === null && refused === null && (
          <div className="flex justify-center py-6" role="status" aria-label={t('loading')}>
            <Spinner size="sm" />
          </div>
        )}
        {history === null && refused !== null && (
          <div className="arrives flex flex-col items-start gap-3">
            <p className="text-sm">{t(refused === 'gone' ? 'refused.gone' : 'history.failed')}</p>
            {refused !== 'gone' && (
              <Button
                variant="secondary"
                size="sm"
                data-attr="decision-history-retry"
                onClick={() => {
                  setRefused(null)
                  setAttempt((was) => was + 1)
                }}
              >
                {t('retry')}
              </Button>
            )}
          </div>
        )}
        {history && (
          <ol className="arrives flex flex-col gap-4">
            {history.map((event) => (
              <li key={`${event.at}-${event.act}`} className="flex flex-col text-sm leading-5">
                <span className="text-foreground">{t(event.source === 'elicitation' ? 'acts.elsewhere' : event.byAgent ? 'acts.byAgent' : 'acts.by', { act: t(`acts.${event.act}`), name: event.byName ?? t('told.someone') })}</span>
                <span className="text-muted-foreground">{words.day(event.at)}</span>
                {event.note && <span className="text-muted-foreground break-words">{t('told.note', { note: event.note })}</span>}
                {TOLD.filter((field) => field in event.before).map((field) => (
                  <span key={field} className="text-muted-foreground break-words">
                    {event.before[field] ? t('history.before', { field: t(`changed.${field}`), value: told(field, event.before[field]) }) : t('history.added', { field: t(`changed.${field}`) })}
                  </span>
                ))}
                {event.replacedBefore.map((link, index) => (
                  <span key={link.decisionId ?? index} className="text-muted-foreground break-words">
                    {link.statement === null ? t('history.replacedInternal') : t('history.before', { field: t('changed.replaces'), value: link.statement })}
                  </span>
                ))}
                {event.besideBefore.map((link, index) => (
                  <span key={link.decisionId ?? index} className="text-muted-foreground break-words">
                    {link.statement === null ? t('history.besideInternal') : t('history.before', { field: t('changed.beside'), value: link.statement })}
                  </span>
                ))}
                {[...event.attached.map((name) => ['attached', name] as const), ...event.takenOff.map((name) => ['takenOff', name] as const)].map(([what, name], index) => (
                  <span key={index} className="text-muted-foreground break-words">
                    {name === null ? t(`history.${what}Hidden`) : t(`history.${what}`, { name })}
                  </span>
                ))}
              </li>
            ))}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  )
}
