'use client'

import type { JSX } from 'react'
import { ChevronRight } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { decisionsCopy } from '@/i18n/namespaces/decisions'
import type { DecisionView } from '@/lib/project-decisions/view'
import { mayPutRight } from '../lib/actions'
import { cn } from '@/lib/utils'
import { STANDS_STILL } from './decision-window'
import { Statement } from './statement'

/** A new decision and a slip of the pen look the same from outside, so the person says which it is. */
export function WhatChangedDialog({ open, decision, mayRecord, onDecidedAnew, onPutRight, onOver, onSayOver, onClose }: { open: boolean; decision: DecisionView; mayRecord: boolean; onDecidedAnew: () => void; onPutRight: () => void; onOver: () => void; onSayOver: () => void; onClose: () => void }): JSX.Element {
  const t = useTranslations(decisionsCopy)
  const choices = [
    { id: 'anew', title: t('changing.anew'), told: t('changing.anewTold'), choose: onDecidedAnew },
    ...(decision.may.outdate ? [{ id: 'over', title: t('changing.over'), told: t('changing.overTold'), choose: onOver }] : []),
    ...(decision.may.sayOver ? [{ id: 'say-over', title: t('changing.over'), told: decision.confirmedByName ? t('changing.sayOverTold', { name: decision.confirmedByName }) : t('changing.sayOverToldLead'), choose: onSayOver }] : []),
    ...(mayPutRight(decision) ? [{ id: 'right', title: t(decision.may.correct ? 'changing.slip' : 'changing.misplaced'), told: t(decision.may.correct ? 'changing.slipTold' : 'changing.misplacedTold'), choose: onPutRight }] : []),
  ]
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className={STANDS_STILL} data-testid="decision-what-changed">
        <DialogHeader>
          <DialogTitle>{t('changing.title')}</DialogTitle>
          <DialogDescription>
            <Statement of={decision} />
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          {choices.map(({ id, title, told, choose }) => (
            <button key={id} type="button" className={cn('hover:bg-hover flex items-center gap-3 rounded-control border px-4 py-3 text-left', FOCUS_RING)} onClick={choose} data-attr={`decision-changing-${id}`} data-testid={`decision-changing-${id}`}>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-medium">{title}</span>
                <span className="text-muted-foreground block text-sm">{told}</span>
              </span>
              <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
            </button>
          ))}
        </div>
        {!decision.may.outdate && !decision.may.sayOver && mayRecord && decision.standing === 'confirmed' && (
          <p className="text-muted-foreground px-4 py-1 text-sm" data-testid="decision-changing-over-not-mine">
            <span className="text-foreground block text-[15px] font-medium">{t('changing.over')}</span>
            {decision.saidOver ? t('changing.overSaid', { by: decision.saidOver.byName ?? t('told.someone'), name: decision.saidOver.askedName ?? t('told.lead') }) : decision.confirmedByName ? t('changing.overBy', { name: decision.confirmedByName }) : t('changing.overByLead')}
          </p>
        )}
        {!decision.may.correct && (
          <p className="text-muted-foreground text-sm" data-testid="decision-changing-not-mine">
            {decision.confirmedByName ? t('changing.slipOf', { name: decision.confirmedByName }) : t('refused.not-yours-to-correct')}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
