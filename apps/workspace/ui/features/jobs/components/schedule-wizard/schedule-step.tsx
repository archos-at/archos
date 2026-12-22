'use client'

import type { JSX, Ref } from 'react'
import { useMemo, useRef } from 'react'

import { useHeightGlide } from '@/components/motion/height-glide'
import { AnimatePresence } from '@/components/motion'
import { HeightArrival } from '@/components/motion/height-arrival'
import { ChoiceCard, ChoiceCardGroup } from '@/components/ui/choice-card'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Advanced, StepHeading } from '@/components/ui/step-form'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { useTranslations } from '@/i18n'
import { jobsCopy } from '@/i18n/namespaces/jobs'

import {
  CADENCES,
  type Cadence,
  type CronParts,
  partsToTimeValue,
  SCHEDULE_FREQUENCIES,
  type ScheduleFrequency,
  supportedTimezones,
  timeValueToParts,
  weekdayName,
} from '../../lib/schedule'
import { UpcomingRuns } from './upcoming-runs'

export function ScheduleStep({
  cadence,
  onCadenceChange,
  dueAtLocal,
  onDueAtLocalChange,
  minDueAtLocal,
  dueAt,
  customCron,
  onCustomCronChange,
  parts,
  onPartsChange,
  cron,
  onCronChange,
  timezone,
  onTimezoneChange,
  effectiveCron,
  error,
  locale,
  headingRef,
}: {
  cadence: Cadence
  onCadenceChange: (next: Cadence) => void
  dueAtLocal: string
  onDueAtLocalChange: (next: string) => void
  minDueAtLocal: string
  dueAt: Date | null
  customCron: boolean
  onCustomCronChange: (next: boolean) => void
  parts: CronParts
  onPartsChange: (next: CronParts) => void
  cron: string
  onCronChange: (next: string) => void
  timezone: string
  onTimezoneChange: (next: string) => void
  effectiveCron: string | null
  error: string | null
  locale: string
  headingRef: Ref<HTMLHeadingElement>
}): JSX.Element {
  const t = useTranslations(jobsCopy)
  const timezones = useMemo(() => supportedTimezones(), [])
  const bodyRef = useRef<HTMLDivElement>(null)
  useSwapFade(bodyRef, cadence)
  useHeightGlide(bodyRef, cadence)

  return (
    <section data-testid="wizard-step-schedule">
      <StepHeading ref={headingRef} title={t('builder.steps.scheduleTitle')} hint={t('builder.steps.scheduleHint')} />

      {/* Cards, not chips, because each answer needs a sentence: "once" and
          "recurring" are indistinguishable from their one-word labels alone,
          and a reader choosing between them is choosing between behaviours. */}
      <ChoiceCardGroup
        value={cadence}
        onValueChange={(next) => onCadenceChange(next as Cadence)}
        aria-label={t('builder.cadence.label')}
        className="grid-cols-1 sm:grid-cols-3"
        data-testid="cadence-choice"
      >
        {CADENCES.map((option) => (
          <ChoiceCard
            key={option}
            value={option}
            label={t(`builder.cadence.${option}`)}
            hint={t(`builder.cadence.${option}Hint`)}
            className="min-h-0"
            data-testid={`cadence-${option}`}
          />
        ))}
      </ChoiceCardGroup>

      <div ref={bodyRef}>
        {cadence === 'once' && (
          <div className="space-y-5 pt-5">
            <Field>
              <FieldLabel htmlFor="due-at">{t('builder.dueAtLabel')}</FieldLabel>
              <FieldDescription>{t('builder.dueAtHint')}</FieldDescription>
              {/* `min` is advisory — the browser will not stop a typed past date
                  and the server is the real check — but it makes the calendar
                  open on the right side of today. */}
              <Input
                id="due-at"
                type="datetime-local"
                value={dueAtLocal}
                min={minDueAtLocal}
                onChange={(event) => onDueAtLocalChange(event.target.value)}
                aria-invalid={error ? true : undefined}
              />
            </Field>

            <UpcomingRuns cron={null} dueAt={dueAt} timezone={timezone} locale={locale} />

            <ScheduleError error={error} />
          </div>
        )}

        {cadence === 'recurring' && (
          <RecurringSchedule
            customCron={customCron}
            onCustomCronChange={onCustomCronChange}
            parts={parts}
            onPartsChange={onPartsChange}
            cron={cron}
            onCronChange={onCronChange}
            timezone={timezone}
            onTimezoneChange={onTimezoneChange}
            effectiveCron={effectiveCron}
            error={error}
            locale={locale}
            timezones={timezones}
          />
        )}
      </div>
    </section>
  )
}

function RecurringSchedule({
  customCron,
  onCustomCronChange,
  parts,
  onPartsChange,
  cron,
  onCronChange,
  timezone,
  onTimezoneChange,
  effectiveCron,
  error,
  locale,
  timezones,
}: {
  customCron: boolean
  onCustomCronChange: (next: boolean) => void
  parts: CronParts
  onPartsChange: (next: CronParts) => void
  cron: string
  onCronChange: (next: string) => void
  timezone: string
  onTimezoneChange: (next: string) => void
  effectiveCron: string | null
  error: string | null
  locale: string
  timezones: readonly string[]
}): JSX.Element {
  const t = useTranslations(jobsCopy)
  const bodyRef = useRef<HTMLDivElement>(null)
  const fieldsRef = useRef<HTMLDivElement>(null)
  const modeKey = customCron ? 'cron' : 'preset'
  const fieldKey = customCron ? 'cron' : parts.frequency
  useSwapFade(bodyRef, modeKey)
  useHeightGlide(bodyRef, fieldKey)
  useSwapFade(fieldsRef, parts.frequency)

  return (
    <div className="space-y-5 pt-5">
      <div ref={bodyRef} className="space-y-5">
        {!customCron && (
          <Field>
            <FieldLabel id="schedule-frequency-label">{t('builder.presetLabel')}</FieldLabel>
            {/* Chips, not a dropdown: four options that fit on one line are
                faster to compare side by side than behind a click, and the
                chosen one stays visible while the time below it is set. */}
            <ToggleGroup
              type="single"
              variant="chip"
              value={parts.frequency}
              onValueChange={(next) => {
                if (next) onPartsChange({ ...parts, frequency: next as ScheduleFrequency })
              }}
              aria-labelledby="schedule-frequency-label"
              className="gap-2"
            >
              {SCHEDULE_FREQUENCIES.map((frequency) => (
                <ToggleGroupItem key={frequency} value={frequency} data-testid={`wizard-frequency-${frequency}`}>
                  {t(`schedule.frequency.${frequency}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Field>
        )}

        <div ref={fieldsRef} className="space-y-5">
          {!customCron && (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                {/* Hourly reads only the minute, so asking for a full time
                    would be asking for an answer that is then half-ignored. */}
                {parts.frequency !== 'hourly' && (
                  <Field>
                    <FieldLabel htmlFor="schedule-time">{t('builder.timeLabel')}</FieldLabel>
                    <Input
                      id="schedule-time"
                      type="time"
                      value={partsToTimeValue(parts)}
                      onChange={(event) => {
                        const next = timeValueToParts(event.target.value)
                        if (next) onPartsChange({ ...parts, ...next })
                      }}
                      className="tabular-nums"
                    />
                  </Field>
                )}
                {parts.frequency === 'hourly' && (
                  <Field>
                    <FieldLabel htmlFor="schedule-minute">{t('builder.minuteLabel')}</FieldLabel>
                    <Select
                      value={String(parts.minute)}
                      onValueChange={(value) => onPartsChange({ ...parts, minute: Number(value) })}
                    >
                      <SelectTrigger id="schedule-minute">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {[0, 15, 30, 45].map((minute) => (
                          <SelectItem key={minute} value={String(minute)}>
                            {t('builder.minutePast', { minute: String(minute).padStart(2, '0') })}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}

                {parts.frequency === 'monthly' && (
                  <Field>
                    <FieldLabel htmlFor="schedule-monthday">{t('builder.monthDayLabel')}</FieldLabel>
                    <Select
                      value={String(parts.monthDay)}
                      onValueChange={(value) => onPartsChange({ ...parts, monthDay: Number(value) })}
                    >
                      <SelectTrigger id="schedule-monthday">
                        <SelectValue />
                      </SelectTrigger>
                      {/* Capped at 28 so a monthly schedule never skips
                          February — a "31st" schedule fires seven times a year
                          and nobody means that. */}
                      <SelectContent className="max-h-72">
                        {Array.from({ length: 28 }, (_, index) => index + 1).map((day) => (
                          <SelectItem key={day} value={String(day)}>
                            {t('builder.monthDayValue', { day })}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
              </div>

              {/* Seven toggles, not a dropdown. "Montag, Mittwoch und Freitag"
                  and "werktags" are ordinary asks, and a single-day picker sent
                  both of them to the raw cron field — where nobody could check
                  what they had written. Monday first: this product's week
                  starts there. */}
              {parts.frequency === 'weekly' && (
                <Field>
                  <FieldLabel id="schedule-weekdays-label">{t('builder.weekdayLabel')}</FieldLabel>
                  <ToggleGroup
                    type="multiple"
                    variant="chip"
                    value={parts.weekdays.map(String)}
                    onValueChange={(next) => {
                      if (next.length > 0) onPartsChange({ ...parts, weekdays: next.map(Number) })
                    }}
                    aria-labelledby="schedule-weekdays-label"
                  >
                    {[1, 2, 3, 4, 5, 6, 0].map((weekday) => (
                      <ToggleGroupItem
                        key={weekday}
                        value={String(weekday)}
                        aria-label={weekdayName(weekday, locale)}
                        data-testid={`wizard-weekday-${weekday}`}
                      >
                        {weekdayName(weekday, locale, 'short')}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                  <FieldDescription>{t('builder.weekdayHint')}</FieldDescription>
                </Field>
              )}
            </>
          )}

          {customCron && (
            <Field>
              <FieldLabel htmlFor="schedule-cron">{t('builder.cronLabel')}</FieldLabel>
              <Input
                id="schedule-cron"
                value={cron}
                placeholder={t('builder.cronPlaceholder')}
                spellCheck={false}
                autoComplete="off"
                className="font-mono"
                onChange={(event) => onCronChange(event.target.value)}
                aria-invalid={error ? true : undefined}
              />
              <FieldDescription>{t('builder.cronHint')}</FieldDescription>
            </Field>
          )}
        </div>
      </div>

      <UpcomingRuns cron={effectiveCron} timezone={timezone} locale={locale} />

      <ScheduleError error={error} />

      <Advanced
        label={t('builder.advancedSchedule')}
        summary={customCron ? t('builder.cronLabel') : null}
      >
        <Field>
          <FieldLabel htmlFor="schedule-timezone">{t('builder.timezoneLabel')}</FieldLabel>
          <Select value={timezone} onValueChange={onTimezoneChange}>
            <SelectTrigger id="schedule-timezone">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {timezones.map((tz) => (
                <SelectItem key={tz} value={tz}>
                  {tz}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <FieldDescription>{t('builder.timezoneHint')}</FieldDescription>
        </Field>

        <Field orientation="horizontal">
          <div className="flex flex-col gap-0.5">
            <FieldLabel htmlFor="schedule-custom-cron">{t('builder.customCronLabel')}</FieldLabel>
            <FieldDescription>{t('builder.customCronHint')}</FieldDescription>
          </div>
          <Switch
            id="schedule-custom-cron"
            checked={customCron}
            onCheckedChange={onCustomCronChange}
          />
        </Field>
      </Advanced>
    </div>
  )
}

function ScheduleError({ error }: { error: string | null }): JSX.Element {
  return (
    <AnimatePresence initial={false}>
      {error && (
        <HeightArrival key="error">
          <FieldError>{error}</FieldError>
        </HeightArrival>
      )}
    </AnimatePresence>
  )
}
