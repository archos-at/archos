'use client'

import type { JSX, ReactNode } from 'react'
import { SectionLabel } from '@/components/ui/section-label'
import { folderName, outputSummary } from '@/features/jobs/lib/brief-text'
import { useTranslations } from '@/i18n'
import { tasksCopy } from '@/i18n/namespaces/tasks'
import { filesAResult, type TaskBrief } from '@/lib/tasks/brief'
import type { TaskView } from '@/lib/tasks/task-wire'
import type { NewerDocument } from '../lib/grounding-diff'
import { TaskBasis } from './task-basis'

function Lines({ lines }: { lines: TaskBrief['rules'] }): JSX.Element {
  return (
    <>
      {lines.map((line) => (
        <span key={line.text} className="block">
          {line.text}
        </span>
      ))}
    </>
  )
}

function Field({ label, children }: { label: string; children: ReactNode }): JSX.Element {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-meta text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm [overflow-wrap:anywhere]">{children}</dd>
    </div>
  )
}

export function HowItWorks({ task, newer }: { task: TaskView; newer: NewerDocument[] }): JSX.Element {
  const t = useTranslations(tasksCopy)
  const { brief } = task
  return (
    <section className="flex flex-col gap-3" aria-label={t('brief.howItWorks')} data-testid="task-how">
      <SectionLabel as="h3">{t('brief.howItWorks')}</SectionLabel>
      <p className="text-sm whitespace-pre-line" data-testid="task-how-prompt">
        {task.prompt}
      </p>
      <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
        <Field label={t('brief.label.basis')}>
          <TaskBasis task={task} newer={newer} />
        </Field>
        {brief && (
          <>
            <Field label={t('brief.label.output')}>{outputSummary(t, brief)}</Field>
            {brief.rules.length > 0 && <Field label={t('brief.label.rules')}><Lines lines={brief.rules} /></Field>}
            {brief.criteria.length > 0 && <Field label={t('brief.label.criteria')}><Lines lines={brief.criteria} /></Field>}
            {filesAResult(brief) && (
              <Field label={t('brief.label.approvalAndFiling')}>
                {t('brief.approverThen', {
                  name: brief.approverName ?? t('brief.someone'),
                  folder: folderName(t, brief.folder),
                })}
              </Field>
            )}
            <Field label={t('brief.label.scope')}>{t(`brief.scope.${brief.scope}`)}</Field>
          </>
        )}
      </dl>
    </section>
  )
}
