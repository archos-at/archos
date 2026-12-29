'use client'

import { useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { CountPill } from '@/components/ui/count-pill'
import { useTranslations } from '@/i18n'
import { intakeProfileStepCopy } from '@/i18n/namespaces/intake-profile-step'
import type { IntakeDecision, Need } from '@/lib/project-intake/types'
import { NeedAnswer } from '../question-section'

export function GapsCard({
  gaps,
  open,
  onOpenChange,
  canDecide,
  busy,
  onDecide,
}: {
  gaps: readonly Need[]
  open: boolean
  onOpenChange: (open: boolean) => void
  canDecide: boolean
  busy: boolean
  onDecide: (decisions: IntakeDecision[]) => Promise<boolean>
}): JSX.Element | null {
  const t = useTranslations(intakeProfileStepCopy)
  const [answering, setAnswering] = useState<string | null>(null)
  if (gaps.length === 0) return null
  return (
    <section aria-labelledby="profile-gaps-heading" className="border-border rounded-[12px] border" data-testid="profile-gaps">
      <Collapsible open={open} onOpenChange={onOpenChange}>
        <header className="flex items-center justify-between gap-3 px-4 py-3 md:px-[18px]">
          <h2 id="profile-gaps-heading" className="text-muted-foreground flex items-center gap-2 text-sm font-medium">
            {t('gaps.heading')}
            <CountPill count={gaps.length} />
          </h2>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="inline" className="touch-target text-[13px]" data-attr="profile-gaps-toggle">
              {t(open ? 'gaps.hide' : 'gaps.show')}
            </Button>
          </CollapsibleTrigger>
        </header>
        <CollapsibleContent>
          <ul>
            {gaps.map((need) => (
              <li key={need.key} className="border-border/60 border-t px-4 py-2 md:px-[18px]" data-testid={`profile-gap-${need.key}`}>
                {answering === need.key ? (
                  <div className="animate-arrive py-2 motion-reduce:animate-none">
                    <NeedAnswer need={need} canDecide={canDecide} busy={busy} onDecide={onDecide} />
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground min-w-0 text-[13px]">{need.label}</span>
                    {canDecide && (
                      <Button
                        type="button"
                        variant="inline"
                        className="touch-target shrink-0 text-[13px]"
                        aria-label={t('gaps.answerAria', { label: need.label })}
                        data-attr="profile-gap-answer"
                        onClick={() => setAnswering(need.key)}
                      >
                        {t('gaps.answer')}
                      </Button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}
