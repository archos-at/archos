'use client'

import { Fragment, useCallback, useEffect, useRef, type JSX } from 'react'
import { Ellipsis } from 'lucide-react'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import type { DecisionHint, DecisionSourceView, DecisionView } from '@/lib/project-decisions/wire'
import { cn } from '@/lib/utils'
import { dayOf } from '../lib/filters'
import { attachedTo } from '../lib/attached'
import { isContested, unsaidPart } from '../lib/log'
import { useDecisionWords } from '../lib/use-decision-words'
import { AttachedDocuments } from './attached-documents'

export type DecisionAction = 'answer' | 'decide' | 'change' | 'correct' | 'withdraw' | 'history' | 'attach'

const SENTENCE = 'text-[17px] leading-6 break-words'

/** What does not hold says so before its words, in grey: nobody has to know a colour to tell the two apart. */
function Words({ decision }: { decision: DecisionView }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const part = unsaidPart(decision)
  const holds = decision.standing === 'confirmed'
  const marks = [decision.internal && t('mark.internal'), decision.standing !== 'confirmed' && t(`mark.${decision.standing}`)].filter((mark) => mark !== false)
  return (
    <span className={cn(SENTENCE, holds ? 'text-foreground' : 'text-muted-foreground')}>
      {marks.map((mark) => (
        <Fragment key={mark}>
          <span className="text-muted-foreground mr-1 font-medium" data-testid="decision-mark">
            {mark}
          </span>{' '}
        </Fragment>
      ))}
      {part && (
        <>
          <span className="mr-1 font-medium">{part}</span>{' '}
        </>
      )}
      {decision.statement}
      {isContested(decision) && (
        <>
          {' '}
          <span className="text-muted-foreground ml-1 text-sm" data-testid="decision-contested">
            {t('mark.contested')}
          </span>
        </>
      )}
    </span>
  )
}

export function DecisionSentence({
  projectId,
  decision,
  mayRecord,
  dated,
  opened,
  onOpenChange,
  onAction,
  onTakeOff,
}: {
  projectId: string
  decision: DecisionView
  mayRecord: boolean
  dated: boolean
  opened: boolean
  onOpenChange: (open: boolean) => void
  onAction: (action: DecisionAction, decision: DecisionView) => void
  onTakeOff: (source: DecisionSourceView, decision: DecisionView) => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const words = useDecisionWords()
  const place = useRef<HTMLDivElement>(null)
  const bringIntoView = useCallback(() => {
    if (opened) place.current?.scrollIntoView({ block: 'nearest' })
  }, [opened])
  useEffect(bringIntoView, [bringIntoView])
  const { may, standing } = decision
  const offered: Partial<Record<DecisionAction, boolean>> = {
    answer: may.answer,
    decide: may.decide,
    change: mayRecord && standing === 'confirmed',
    correct: may.correct || may.sort || may.replace,
    withdraw: may.withdraw,
    attach: may.attach,
    history: true,
  }
  const entry = (action: DecisionAction): ActionMenuEntry[] =>
    offered[action]
      ? [{ type: 'item', id: action, label: t(`menu.${action}`), onSelect: () => onAction(action, decision), movesFocus: true, testId: `decision-menu-${action}`, attr: `decision-menu-${action}` }]
      : []
  const takeOff = attachedTo(decision.sources)
    .filter(({ mayTakeOff }) => mayTakeOff)
    .map((source): ActionMenuEntry => ({
      type: 'item',
      id: `take-off-${source.id}`,
      label: t('menu.takeOff', { name: source.documentName ?? t('attach.nameless') }),
      onSelect: () => onTakeOff(source, decision),
      movesFocus: true,
      testId: 'decision-menu-take-off',
      attr: 'decision-menu-take-off',
    }))
  return (
    <Collapsible ref={place} className="scroll-mt-4 scroll-mb-24 md:scroll-mb-6" open={opened} onOpenChange={onOpenChange} data-testid="decision" data-decision={decision.id}>
      <CollapsibleTrigger className={cn('flex w-full items-baseline justify-between gap-6 rounded-control py-1.5 text-left pointer-coarse:py-2', FOCUS_RING)} data-attr="decision-open">
        <Words decision={decision} />
        {dated && <span className="text-muted-foreground shrink-0 text-sm tabular-nums">{words.calendarDay(dayOf(decision))}</span>}
      </CollapsibleTrigger>
      <CollapsibleContent onAnimationEnd={bringIntoView}>
        <div className="flex items-end gap-3 pb-2" data-testid="decision-told">
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-muted-foreground text-sm leading-5 break-words">{[...words.told(decision), ...words.readBy(decision)].join(' ')}</p>
            <AttachedDocuments projectId={projectId} sources={decision.sources} />
          </div>
          <ActionMenu
            mode="dropdown"
            subject={decision.statement}
            entries={[...(['answer', 'decide', 'change', 'attach'] as const).flatMap(entry), ...takeOff, ...(['correct', 'withdraw', 'history'] as const).flatMap(entry)]}
            trigger={
              <Button variant="ghost" size="icon" className="-my-2 shrink-0" aria-label={t('menu.label')} data-testid="decision-menu" data-attr="decision-menu">
                <Ellipsis aria-hidden />
              </Button>
            }
          />
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

/** All that somebody who may not read an internal decision is told of it. */
export function HintSentence({ hint }: { hint: DecisionHint }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  return (
    <p className={cn(SENTENCE, 'py-1.5')} data-testid="decision-hint">
      <span className="text-muted-foreground mr-1 font-medium">{t('mark.internal')}</span>{' '}
      {hint.teamStatement ?? t('hint.exists')} {hint.askName && <span className="text-muted-foreground">{t('hint.ask', { name: hint.askName })}</span>}
    </p>
  )
}
