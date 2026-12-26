'use client'

import { useId, type JSX } from 'react'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { useTranslations } from '@/i18n'
import { intakeFilingStepCopy } from '@/i18n/namespaces/intake-filing-step'
import { FilingCard } from './filing-atoms'

/** Nobody screens what an e-mail says, so the person who files it answers once for all of them. */
export function MailReleaseQuestion({
  count,
  released,
  onChange,
}: {
  count: number
  released: boolean
  onChange: (released: boolean) => void
}): JSX.Element | null {
  const t = useTranslations(intakeFilingStepCopy)
  const id = useId()
  if (count === 0) return null
  const options = [
    { value: 'held', label: t('mails.held'), hint: t('mails.heldHint', { count }) },
    { value: 'project', label: t('mails.project'), hint: t('mails.projectHint', { count }) },
  ]
  return (
    <FilingCard data-testid="filing-mail-question">
      <div className="px-5 py-5 md:px-6">
        <p id={id} className="text-[15px] font-medium">
          {t('mails.question', { count })}
        </p>
        <p className="text-muted-foreground mt-1 text-pretty text-[13px]">{t('mails.why')}</p>
        <RadioGroup
          aria-labelledby={id}
          value={released ? 'project' : 'held'}
          onValueChange={(value) => onChange(value === 'project')}
          className="mt-4 gap-3 md:grid-cols-2"
        >
          {options.map(({ value, label, hint }) => (
            <label key={value} className="flex cursor-pointer items-start gap-2.5 text-sm">
              <RadioGroupItem value={value} className="mt-0.5" data-attr={`intake-mails-${value}`} />
              <span>
                {label}
                <span className="text-muted-foreground block text-pretty text-[13px]">{hint}</span>
              </span>
            </label>
          ))}
        </RadioGroup>
      </div>
    </FilingCard>
  )
}
