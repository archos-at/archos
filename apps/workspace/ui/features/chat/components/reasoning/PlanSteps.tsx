'use client'

import type { FC } from 'react'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import type { StoredThinkingStep, StoredTodo, TodoStatus } from '@/lib/conversations/message-provenance'
import { AgentStepRow, type AgentStepStatus } from './AgentStepRow'

export const currentPlan = (steps: readonly StoredThinkingStep[]): StoredTodo[] =>
  steps.findLast((step) => step.kind === 'todos' && !step.subagentRunId)?.todos ?? []

const rowStatus = (status: TodoStatus, live: boolean): AgentStepStatus =>
  status === 'completed' ? 'ok' : status === 'pending' ? 'pending' : live ? 'running' : 'ended'

export const PlanSteps: FC<{ steps: readonly StoredThinkingStep[]; live: boolean; className?: string }> = ({
  steps,
  live,
  className,
}) => {
  const t = useTranslations(chatCopy)
  const plan = currentPlan(steps)
  if (plan.length === 0) return null
  return (
    <section className={cn('flex flex-col gap-2', className)} aria-label={t('thinking.plan.heading')}>
      <SectionLabel>{t('thinking.plan.heading')}</SectionLabel>
      <ol className="flex flex-col gap-1">
        {plan.map((todo, index) => (
          <AgentStepRow
            key={`${index}:${todo.content}`}
            testId="plan-step"
            status={rowStatus(todo.status, live)}
            label={todo.content}
            statusLabel={t(`thinking.plan.status.${todo.status}`)}
          />
        ))}
      </ol>
    </section>
  )
}
