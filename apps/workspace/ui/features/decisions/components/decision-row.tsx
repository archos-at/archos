'use client'

import type { JSX, MouseEvent } from 'react'
import Link from 'next/link'
import { ChevronRight, CircleCheck, CircleDashed, CircleHelp, CircleSlash, History, type LucideIcon } from 'lucide-react'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import { CLAUSE_JOIN } from '@/lib/format'
import { decisionHref } from '@/lib/project-decisions/href'
import type { DecisionView } from '@/lib/project-decisions/view'
import { cn } from '@/lib/utils'
import { dayOf } from '../lib/filters'
import { isContested } from '../lib/log'
import { useDecisionWords } from '../lib/use-decision-words'
import { Statement } from './statement'

const GLYPHS: Record<DecisionView['standing'], LucideIcon> = { confirmed: CircleCheck, unconfirmed: CircleDashed, open: CircleHelp, replaced: History, outdated: History, not_decided: CircleSlash }

export function StandingGlyph({ standing, className }: { standing: DecisionView['standing']; className?: string }): JSX.Element {
  const Glyph = GLYPHS[standing]
  return <Glyph className={cn('size-4 shrink-0', standing === 'confirmed' ? 'text-foreground' : 'text-muted-foreground', className)} aria-hidden />
}

const opensHere = (event: MouseEvent): boolean => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey

export function DecisionRow({ projectId, decision, onOpen }: { projectId: string; decision: DecisionView; onOpen: (decision: DecisionView) => void }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const words = useDecisionWords()
  const { standing, waitsForMe, saidOver } = decision
  const waitsFor = decision.returnedAt ? decision.createdByName : decision.askedName
  const asksItsDecider = standing === 'unconfirmed' && waitsFor !== null && waitsFor === decision.decidedByName && decision.createdByName !== null
  const who = asksItsDecider ? t('mark.writtenBy', { name: decision.createdByName ?? '' }) : standing === 'open' ? decision.createdByName && t('mark.askedBy', { name: decision.createdByName }) : decision.decidedByName
  const when = words.calendarDay(dayOf(decision))
  const asked = saidOver ? saidOver.askedName : standing === 'unconfirmed' ? waitsFor : null
  const waits = !waitsForMe && asked !== null && t('mark.waitsFor', { name: asked })
  const state = [decision.internal && t('mark.internal'), t(`mark.${standing}`), isContested(decision) && t('mark.contested'), saidOver && t('mark.saidOver', { name: saidOver.byName ?? t('told.someone') }), waits].filter(Boolean)
  return (
    <Link
      href={decisionHref(projectId, decision)}
      prefetch={false}
      className={cn('hover:bg-hover flex min-h-14 items-center gap-2.5 rounded-control px-2.5 py-2', FOCUS_RING)}
      onClick={(event) => {
        if (!opensHere(event)) return
        event.preventDefault()
        onOpen(decision)
      }}
      data-attr="decision-read"
      data-testid="decision"
      data-decision={decision.id}
    >
      <StandingGlyph standing={standing} className="mr-1" />
      <span className="min-w-0 flex-1">
        <span className={cn('block text-[15px] leading-5 font-medium break-words', standing !== 'confirmed' && 'text-muted-foreground')}>
          <Statement of={decision} />
        </span>
        <span className="text-meta text-muted-foreground mt-0.5 block" data-testid="decision-state">
          {state.join(CLAUSE_JOIN)}
          {waitsForMe && (
            <>
              {CLAUSE_JOIN}
              <span className="text-foreground font-medium">{t('mark.waitsForYou')}</span>
            </>
          )}
          <span className="md:hidden">{[who, when].filter(Boolean).map((part) => `${CLAUSE_JOIN}${part}`)}</span>
        </span>
      </span>
      <span className="text-muted-foreground hidden w-44 shrink-0 truncate text-[13px] md:block">{who}</span>
      <span className="text-muted-foreground hidden w-20 shrink-0 text-right text-[13px] tabular-nums md:block">{when}</span>
      <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
    </Link>
  )
}
