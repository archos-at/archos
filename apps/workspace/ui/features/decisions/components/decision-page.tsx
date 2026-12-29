'use client'

import { useEffect, useRef, type JSX } from 'react'
import { ChevronRight, Ellipsis, History, Paperclip } from 'lucide-react'
import { GlyphSwap } from '@/components/motion/swap'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { CLAUSE_JOIN } from '@/lib/format'
import { decisionHref } from '@/lib/project-decisions/href'
import type { DecisionSourceView, DecisionView } from '@/lib/project-decisions/view'
import { cn } from '@/lib/utils'
import { offeredActions, type DecisionAction } from '../lib/actions'
import { linksAround } from '../lib/log'
import { useDecisionWords } from '../lib/use-decision-words'
import { AttachedDocuments } from './attached-documents'
import { StandingGlyph } from './decision-row'
import { Statement } from './statement'

const TO_WINDOW: ReadonlySet<DecisionAction> = new Set(['answer', 'answerAfterAll', 'change', 'withdraw'])

const NEVER_FIRST: ReadonlySet<DecisionAction> = new Set(['end', 'change', 'remind', 'holdsAgain', 'stillHolds'])

/** One decision by itself, like an opened file: what it says, whether it holds, and what one can do with it. */
export function DecisionPage({
  projectId,
  decision,
  log,
  sending,
  mayRecord,
  onAction,
  onTakeOff,
  onOpen,
}: {
  projectId: string
  decision: DecisionView
  log: readonly DecisionView[]
  sending: DecisionAction | null
  mayRecord: boolean
  onAction: (action: DecisionAction, decision: DecisionView) => void
  onTakeOff: (source: DecisionSourceView, decision: DecisionView) => void
  onOpen: (decisionId: string) => void
}): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const words = useDecisionWords()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true })
  }, [decision])
  const { next, rare } = offeredActions(decision, mayRecord)
  const named = { name: decision.saidOver?.askedName ?? decision.askedName ?? '' }
  const entries = rare.map((action): ActionMenuEntry => ({
    type: 'item',
    id: action,
    label: t(`menu.${action}`, named),
    onSelect: () => onAction(action, decision),
    movesFocus: TO_WINDOW.has(action),
    testId: `decision-menu-${action}`,
    attr: `decision-menu-${action}`,
  }))
  const links = linksAround(decision, log)
  const besideRole = links.length > 0 ? ('besides' as const) : ('alongside' as const)
  const beside = decision.alongside.filter(({ decisionId }) => !links.some(({ link }) => link.decisionId === decisionId)).map(({ decisionId, statement, appliesTo }) => ({ role: besideRole, link: { decisionId, statement, appliesTo } }))
  const aboutLinked = (id: string): string => {
    const linked = log.find((one) => one.id === id)
    return [linked?.internal && t('mark.internal'), linked?.decidedByName].filter(Boolean).join(CLAUSE_JOIN)
  }
  const around = [...links.map(({ role, link }) => ({ role, link: { ...link, appliesTo: null } })), ...beside]
  return (
    <article className="arrives flex max-w-2xl min-w-0 flex-col" aria-labelledby="decision-heading" data-testid="decision-page" data-decision={decision.id}>
      <p className="flex items-center gap-2 text-[15px] font-medium" data-testid="decision-standing">
        <GlyphSwap name={decision.standing}>
          <StandingGlyph standing={decision.standing} />
        </GlyphSwap>
        {t(`page.${decision.standing}`)}
        {decision.internal && <span className="text-muted-foreground font-normal">{t('mark.internal')}</span>}
      </p>
      <h2 id="decision-heading" ref={heading} tabIndex={-1} className="mt-3 text-2xl leading-8 font-medium break-words outline-none!">
        <Statement of={decision} />
      </h2>
      <p className="text-muted-foreground mt-3 text-[15px] leading-6 break-words" data-testid="decision-told">
        {[...words.told(decision), ...words.readBy(decision)].join(' ')}
      </p>
      {decision.saidOver && (
        <p className="mt-3 text-[15px] leading-6 break-words" data-testid="decision-said-over">
          {words.over(decision).join(' ')}
        </p>
      )}
      {next.length + entries.length > 0 && (
        <div className="mt-6 flex flex-wrap items-center gap-2" data-testid="decision-actions">
          {next.map((action, at) => (
            <BusyButton key={action} busy={sending === action} blocked={sending !== null} busyLabel={t('saving')} variant={at === 0 && !NEVER_FIRST.has(action) ? 'default' : 'secondary'} className={cn('phone:h-12 phone:flex-1 phone:px-2 phone:text-base', at === 0 && next.length > 2 && 'phone:basis-full')} onClick={() => onAction(action, decision)} data-attr={`decision-page-${action}`} data-testid={`decision-page-${action}`}>
              {t(`page.do.${action === 'stillHolds' && !decision.may.outdate ? 'holdsAgain' : action}`, named)}
            </BusyButton>
          ))}
          {entries.length > 0 && (
            <ActionMenu
              mode="dropdown"
              subject={decision.statement}
              entries={entries}
              trigger={
                <Button variant="ghost" size="icon" className="phone:size-12" aria-label={t('menu.label')} data-testid="decision-menu" data-attr="decision-menu">
                  <Ellipsis aria-hidden />
                </Button>
              }
            />
          )}
        </div>
      )}
      {around.length > 0 && (
        <dl className="mt-8 flex flex-col" data-testid="decision-around">
          {around.map(({ role, link: { decisionId, statement, appliesTo } }, at) => (
            <div key={`${role}-${decisionId ?? at}`} className={cn('pb-2', around[at - 1]?.role !== role && 'border-t pt-2')}>
              <dt className={cn('text-muted-foreground text-sm', around[at - 1]?.role === role && 'sr-only')}>{t(`page.links.${role}`)}</dt>
              <dd>
                {decisionId !== null && statement !== null ? (
                  <button type="button" className={cn('hover:bg-hover -mx-2.5 flex min-h-9 w-[calc(100%+1.25rem)] items-center justify-between gap-3 rounded-control px-2.5 py-1 text-left text-[15px] break-words pointer-coarse:min-h-11', FOCUS_RING)} onClick={() => onOpen(decisionId)} data-attr="decision-page-link" data-testid="decision-page-link">
                    <span className="min-w-0">
                      <Statement of={{ statement, appliesTo }} />
                      <span className="text-muted-foreground block text-sm">{aboutLinked(decisionId)}</span>
                    </span>
                    <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
                  </button>
                ) : (
                  <span className="text-[15px]">{t('page.internalOne')}</span>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className={cn('flex flex-col items-start gap-1 border-t pt-3', around.length > 0 ? 'mt-2' : 'mt-8')}>
        <AttachedDocuments projectId={projectId} sources={decision.sources} back={decisionHref(projectId, decision)} onTakeOff={(source) => onTakeOff(source, decision)} />
        {decision.may.attach && (
          <Button variant="ghost" className="-ml-5" onClick={() => onAction('attach', decision)} data-attr="decision-page-attach" data-testid="decision-page-attach">
            <Paperclip aria-hidden />
            {t('menu.attach')}
          </Button>
        )}
        <Button variant="ghost" className="-ml-5" onClick={() => onAction('history', decision)} data-attr="decision-page-history" data-testid="decision-page-history">
          <History aria-hidden />
          {t('menu.history')}
        </Button>
      </div>
    </article>
  )
}
