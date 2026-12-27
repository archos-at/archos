'use client'

import type { JSX } from 'react'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useLocale, useTranslations, type Locale } from '@/i18n'
import { intakeQuestionsStepCopy } from '@/i18n/namespaces/intake-questions-step'
import type { IntakeDecision, ProfileEvidence, Suggestion } from '@/lib/project-intake/types'
import { cn } from '@/lib/utils'
import { displayValue } from '../../lib/display'
import { EvidenceChips } from '../evidence-chips'

export interface ContradictionOption {
  id: string
  display: string
  evidence: readonly ProfileEvidence[]
  alternativeIndex?: number
}

export function optionsOf(item: Suggestion, locale: Locale): ContradictionOption[] {
  return [
    { id: 'current', display: item.display, evidence: item.evidence },
    ...item.alternatives.map((alternative, alternativeIndex) => ({
      id: String(alternativeIndex),
      display: displayValue(item.key, alternative.value, locale),
      evidence: alternative.evidence,
      alternativeIndex,
    })),
  ]
}

export function choiceDecision(item: Suggestion, chosen: ContradictionOption): IntakeDecision {
  return {
    key: item.key,
    action: 'confirm',
    ...(chosen.alternativeIndex === undefined ? {} : { alternativeIndex: chosen.alternativeIndex }),
  }
}

export function ContradictionChoice({
  item,
  picked,
  onPick,
  disabled,
  label,
}: {
  item: Suggestion
  picked: string
  onPick: (id: string) => void
  disabled: boolean
  label: string
}): JSX.Element {
  const t = useTranslations(intakeQuestionsStepCopy)
  const { locale } = useLocale()
  return (
    <RadioGroup
      value={picked}
      onValueChange={onPick}
      aria-label={label}
      className="gap-2.5"
      disabled={disabled}
    >
      {optionsOf(item, locale).map((option) => {
        const id = `${item.key}-${option.id}`
        return (
          <div
            key={option.id}
            className={cn(
              'border-border bg-card flex min-h-12 items-start gap-3 rounded-[8px] border px-4 py-3',
              'transition-colors duration-quick ease-out motion-reduce:transition-none',
              picked === option.id && 'border-primary ring-primary ring-1'
            )}
          >
            <RadioGroupItem value={option.id} id={id} className="mt-1" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <label htmlFor={id} className="block cursor-pointer text-[15px] font-medium">
                {option.display}
                <span className="text-muted-foreground ml-2 text-xs font-normal">
                  {option.alternativeIndex === undefined ? t('contradiction.current') : t('contradiction.found')}
                </span>
              </label>
              <EvidenceChips evidence={option.evidence} />
            </div>
          </div>
        )
      })}
    </RadioGroup>
  )
}
