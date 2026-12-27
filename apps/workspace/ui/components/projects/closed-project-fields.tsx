import type { JSX } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { MonthInput } from '@/components/ui/month-input'
import { useLocale, useTranslations } from '@/i18n'
import { projectsCopy } from '@/i18n/namespaces/projects'
import { isMonth, type Month } from '@/lib/projects/month'
import { closingBounds, type closingProblem, type ProjectOutcome } from '@/lib/projects/project-status'
import { cn } from '@/lib/utils'
import { SegmentedChoice } from './segmented-choice'

export type AbschlussProblem = ReturnType<typeof closingProblem>

export const startedOnOf = (value: string): Month | null => (isMonth(value) ? value : null)

export function OutcomeField({
  value,
  onChange,
  disabled,
}: {
  value: ProjectOutcome | ''
  onChange: (value: ProjectOutcome) => void
  disabled: boolean
}): JSX.Element {
  const t = useTranslations(projectsCopy)
  return (
    <Field>
      <FieldLabel id="create-project-outcome-label">
        {t('lifecycle.closeDialog.outcome.label')}
      </FieldLabel>
      {/* Chosen, never preselected: a default would nudge the record. */}
      <SegmentedChoice
        value={value}
        onChange={(next) => onChange(next === 'cancelled' ? 'cancelled' : 'completed')}
        labelledBy="create-project-outcome-label"
        required
        disabled={disabled}
        options={[
          { value: 'completed', label: t('lifecycle.outcome.completed') },
          { value: 'cancelled', label: t('lifecycle.outcome.cancelled') },
        ]}
      />
      {/* Both hints keep their room, so choosing one does not move the dates under it. */}
      <div className="grid" data-testid="create-project-outcome-hint">
        {(['completed', 'cancelled'] as const).map((outcome) => (
          <FieldDescription
            key={outcome}
            aria-hidden={value !== outcome || undefined}
            className={cn(
              'duration-quick col-start-1 row-start-1 transition-opacity ease-out motion-reduce:transition-none',
              value !== outcome && 'opacity-0'
            )}
          >
            {t(`lifecycle.closeDialog.outcome.${outcome}Hint`)}
          </FieldDescription>
        ))}
      </div>
    </Field>
  )
}

interface PeriodFieldsProps {
  startedOn: string
  endedOn: string
  thisMonth: Month
  problem: AbschlussProblem
  disabled: boolean
  onStartedOn: (value: string) => void
  onEndedOn: (value: string) => void
}

export function PeriodFields({
  startedOn,
  endedOn,
  thisMonth,
  problem,
  disabled,
  onStartedOn,
  onEndedOn,
}: PeriodFieldsProps): JSX.Element {
  const t = useTranslations(projectsCopy)
  const { locale } = useLocale()
  const bounds = closingBounds(startedOnOf(startedOn), thisMonth)
  const placeholder = { month: t('projectRecord.month'), year: t('projectRecord.year') }
  const problemCopy =
    problem === 'beforeStart'
      ? t('form.closed.endedOnBeforeStart')
      : problem
        ? t(`lifecycle.closeDialog.endedOn.${problem}`)
        : null

  return (
    <div className="grid grid-cols-1 gap-[18px]">
      <Field>
        <FieldLabel htmlFor="create-project-started-on">
          {t('form.closed.startedOn')}
          <span className="text-muted-foreground font-normal">({t('form.closed.optional')})</span>
        </FieldLabel>
        <MonthInput
          id="create-project-started-on"
          value={startedOn}
          onChange={onStartedOn}
          locale={locale}
          monthLabel={`${t('form.closed.startedOn')}, ${t('projectRecord.month')}`}
          yearLabel={`${t('form.closed.startedOn')}, ${t('projectRecord.year')}`}
          placeholder={placeholder}
          clearLabel={t('form.closed.clearStartedOn')}
          toYear={Number(thisMonth.slice(0, 4))}
          disabled={disabled}
        />
      </Field>
      <Field>
        <FieldLabel htmlFor="create-project-ended-on">
          {t('lifecycle.closeDialog.endedOn.label')}
        </FieldLabel>
        <MonthInput
          id="create-project-ended-on"
          value={endedOn}
          onChange={onEndedOn}
          locale={locale}
          monthLabel={`${t('lifecycle.closeDialog.endedOn.label')}, ${t('projectRecord.month')}`}
          yearLabel={`${t('lifecycle.closeDialog.endedOn.label')}, ${t('projectRecord.year')}`}
          placeholder={placeholder}
          fromYear={bounds.min ? Number(bounds.min.slice(0, 4)) : undefined}
          toYear={Number(bounds.max.slice(0, 4))}
          invalid={problem !== null}
          disabled={disabled}
        />
        <Arrival>
          {problemCopy && <FieldError id="create-project-ended-on-error">{problemCopy}</FieldError>}
        </Arrival>
      </Field>
    </div>
  )
}
