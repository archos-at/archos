'use client'

import { Arrival } from '@/components/motion/height-arrival'
import { useState, type JSX } from 'react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useLocale, useTranslations } from '@/i18n'
import { intakeProfileStepCopy } from '@/i18n/namespaces/intake-profile-step'
import { projectIntakeCopy } from '@/i18n/namespaces/project-intake'
import type { IntakeDecision, Suggestion } from '@/lib/project-intake/types'
import { usePressed } from '../../hooks/use-pressed'
import { choiceDecision, ContradictionChoice, optionsOf } from '../questions/contradiction-choice'
import { shortLabel } from './profile-review'

interface Decide {
  canDecide: boolean
  busy: boolean
  onDecide: (decisions: IntakeDecision[]) => Promise<boolean>
}

function ContestedValue({ item, canDecide, busy, onDecide }: Decide & { item: Suggestion }): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const tIntake = useTranslations(projectIntakeCopy)
  const { locale } = useLocale()
  const [picked, setPicked] = useState('')
  const [taking, take] = usePressed()
  const label = shortLabel(item.label)
  const chosen = optionsOf(item, locale).find((option) => option.id === picked)
  return (
    <div className="space-y-2.5" data-testid={`profile-contested-${item.key}`}>
      <p className="text-sm font-medium">{label}</p>
      <ContradictionChoice item={item} picked={picked} onPick={setPicked} disabled={!canDecide} label={t('contested.choose', { label })} />
      <Arrival className="items-start">
        {chosen && canDecide && (
          <BusyButton
            type="button"
            size="sm"
            className="touch-target"
            busy={taking}
            blocked={busy}
            busyLabel={tIntake('busy.confirm')}
            aria-label={t('contested.takeAria', { label })}
            data-attr="profile-contested-take"
            onClick={() => take(() => onDecide([choiceDecision(item, chosen)]))}
          >
            {t('contested.take')}
          </BusyButton>
        )}
      </Arrival>
    </div>
  )
}

export function ContestedCard({ asked, marked, ...decide }: Decide & { asked: readonly Suggestion[]; marked: number }): JSX.Element | null {
  const t = useTranslations(intakeProfileStepCopy)
  if (asked.length === 0) return null
  return (
    <section
      aria-labelledby="profile-contested-heading"
      className="bg-card border-border space-y-5 rounded-[12px] border px-4 py-4 md:px-[18px]"
      data-testid="profile-contested"
    >
      <h2 id="profile-contested-heading" className="text-base font-medium">
        {t('contested.heading')}
      </h2>
      {asked.map((item) => (
        <ContestedValue key={item.key} item={item} {...decide} />
      ))}
      {marked > 0 && <p className="text-muted-foreground text-[13px]">{t('contested.more', { count: marked })}</p>}
    </section>
  )
}

export function ContestedMark({ item, label, ...decide }: Decide & { item: Suggestion; label: string }): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const count = item.alternatives.length + 1
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-warning h-[30px] px-2.5 text-[13px] font-normal pointer-coarse:h-11"
          data-attr="profile-contested-open"
          aria-label={t('contested.markAria', { label, count })}
        >
          {t('contested.mark', { count })}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-[70dvh] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto">
        <ContestedValue item={item} {...decide} />
      </PopoverContent>
    </Popover>
  )
}
