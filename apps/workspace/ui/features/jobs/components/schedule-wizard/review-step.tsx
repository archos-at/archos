'use client'

import type { JSX, Ref } from 'react'
import { useState } from 'react'
import { ChevronDown, FileText } from 'lucide-react'

import { AnimatePresence } from '@/components/motion'
import { HeightArrival } from '@/components/motion/height-arrival'
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field'
import { StepHeading } from '@/components/ui/step-form'
import { Switch } from '@/components/ui/switch'
import { useTranslations } from '@/i18n'
import { jobsCopy } from '@/i18n/namespaces/jobs'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { skillDisplayName } from '@/lib/skills/display-name'
import type { TaskGrounding } from '@/lib/tasks/grounding'
import { formatAbsoluteTime } from '@/lib/format'
import { cn } from '@/lib/utils'

import { basisScope } from '../../lib/basis-scope'
import { browserTimezone, scheduleSummary, type Cadence } from '../../lib/schedule'
import type { WizardValues } from '../../lib/wizard-state'

export function ReviewStep({
  values,
  grounding,
  hiddenDocuments,
  skillName,
  sourceCount,
  cadence,
  effectiveCron,
  effectiveDueAt,
  timezone,
  editing,
  enabled,
  onEnabledChange,
  locale,
  headingRef,
}: {
  values: WizardValues
  grounding: TaskGrounding
  hiddenDocuments: number
  skillName: string | null
  sourceCount: number
  cadence: Cadence
  effectiveCron: string | null
  effectiveDueAt: Date | null
  timezone: string
  editing: boolean
  enabled: boolean
  onEnabledChange: (next: boolean) => void
  locale: string
  headingRef: Ref<HTMLHeadingElement>
}): JSX.Element {
  const t = useTranslations(jobsCopy)
  const tTasks = useTranslations(tasksCopy)
  const [promptOpen, setPromptOpen] = useState(false)
  const compiled = values.prompt.trim()

  const rhythm = scheduleSummary(t, effectiveCron, timezone, locale, { withTimezone: false })
  const dueAtText = effectiveDueAt ? formatAbsoluteTime(effectiveDueAt.toISOString(), locale, timezone) : ''
  const dueAtSentence = timezone === browserTimezone() ? dueAtText : `${dueAtText} (${timezone})`

  const hasBasis = grounding.documents.length + grounding.guidelines.length + hiddenDocuments > 0
  const summary = [
    cadence === 'recurring'
      ? t('builder.reviewSentence', { cadence: rhythm })
      : cadence === 'once'
        ? t('builder.reviewSentenceOnce', { dueAt: dueAtSentence })
        : t('builder.reviewSentenceManual'),
    hasBasis ? tTasks(`grounding.scope.${basisScope({ ...grounding, hiddenDocuments })}`) : null,
    skillName ? t('builder.reviewSentenceSkill', { skill: skillDisplayName(skillName) }) : null,
  ]
    .filter(Boolean)
    .join(' ')

  const whenValue =
    cadence === 'recurring'
      ? `${rhythm} · ${timezone}`
      : cadence === 'once'
        ? `${dueAtText} · ${timezone}`
        : t('list.manualOnly')

  return (
    <section data-testid="wizard-step-review">
      <StepHeading ref={headingRef} title={t('builder.steps.reviewTitle')} hint={t(editing ? 'builder.steps.reviewHintEditing' : 'builder.steps.reviewHint')} />

      <p className="text-foreground text-base leading-relaxed" data-testid="wizard-review-sentence">
        {summary}
      </p>

      <dl className="border-border mt-4 divide-y rounded-lg border">
        <ReviewRow label={t('builder.nameLabel')} value={values.name.trim()} />
        <ReviewRow label={t('builder.scheduleSection')} value={whenValue} />
        {hiddenDocuments > 0 && (
          <ReviewRow label={tTasks('grounding.legend')} value={tTasks('grounding.hiddenDocuments', { count: hiddenDocuments })} testId="wizard-review-hidden" />
        )}
        {grounding.documents.length > 0 && (
          <ReviewRow
            label={tTasks('grounding.documents')}
            value={grounding.documents.map((doc) => doc.name).join(', ')}
            testId="wizard-review-documents"
          />
        )}
        {hasBasis && (
          <ReviewRow
            label={tTasks('grounding.guideline')}
            value={
              grounding.guidelines.length > 0
                ? grounding.guidelines.map((guideline) => guideline.label).join(', ')
                : tTasks('grounding.noGuideline')
            }
            testId="wizard-review-guideline"
          />
        )}
        {!hasBasis && (
          <ReviewRow
            label={t('builder.sourcesSection')}
            value={
              sourceCount > 0
                ? t('builder.sourcesSummary', { count: sourceCount })
                : t('builder.sourcesAll')
            }
          />
        )}
      </dl>

      <div className="mt-4">
        <button
          type="button"
          aria-expanded={promptOpen}
          aria-controls={promptOpen ? 'wizard-review-prompt' : undefined}
          onClick={() => setPromptOpen((open) => !open)}
          className="touch-target text-muted-foreground hover:text-foreground focus-visible:ring-ring/60 flex w-full items-center gap-2 rounded-md text-sm focus-visible:ring-2"
        >
          <ChevronDown
            className={cn(
              'size-4 shrink-0 transition-transform duration-quick ease-out motion-reduce:transition-none',
              promptOpen && 'rotate-180',
            )}
            aria-hidden
          />
          <FileText className="size-4 shrink-0" aria-hidden />
          {t('builder.preview.title')}
        </button>
        <AnimatePresence initial={false}>
          {promptOpen && (
            <HeightArrival key="prompt-preview">
              <div id="wizard-review-prompt" aria-hidden={!promptOpen}>
                <p className="text-muted-foreground mt-2 text-xs leading-relaxed">
                  {t('builder.preview.subtitle')}
                </p>
                <pre
                  data-testid="job-prompt-preview"
                  className="bg-muted text-foreground mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg p-4 font-mono text-xs leading-relaxed"
                >
                  {compiled}
                </pre>
              </div>
            </HeightArrival>
          )}
        </AnimatePresence>
      </div>

      {/* The only switch left in the wizard, and only where "paused" says
          something: a task that fires on its own can be saved switched OFF,
          which is how somebody sets one up before the site work starts.
          A manual task has nothing to pause — it runs when a person presses
          the button — so offering it there produced a task that could not run
          at all and did not say why. It still appears on a manual task that is
          ALREADY paused, or there would be no way back. */}
      {(cadence !== 'manual' || !enabled) && (
        <Field
          orientation="horizontal"
          className="border-border mt-5 rounded-lg border px-3 py-2.5"
        >
          <div className="flex flex-col gap-0.5">
            <FieldLabel htmlFor="schedule-enabled">{t('builder.enabledLabel')}</FieldLabel>
            <FieldDescription>{t('builder.enabledHint')}</FieldDescription>
          </div>
          <Switch id="schedule-enabled" checked={enabled} onCheckedChange={onEnabledChange} />
        </Field>
      )}
    </section>
  )
}

function ReviewRow({ label, value, testId }: { label: string; value: string; testId?: string }): JSX.Element {
  return (
    <div className="flex items-baseline justify-between gap-4 px-3 py-2.5" data-testid={testId}>
      <dt className="text-muted-foreground shrink-0 text-xs">{label}</dt>
      <dd className="text-foreground min-w-0 text-right text-sm font-medium" title={value}>{value}</dd>
    </div>
  )
}
