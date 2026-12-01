'use client'

import type { FC } from 'react'
import { CountPill } from '@/components/ui/count-pill'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { subagentStepId } from '@/lib/turns/turn-fold'
import { AgentStepRow } from './AgentStepRow'

export type SubagentGroupStatus = 'running' | 'ok' | 'error' | 'ended'

export interface SubagentGroup {
  runId: string
  name: string
  description?: string
  status: SubagentGroupStatus
  steps: StoredThinkingStep[]
  children: SubagentGroup[]
}

const SUBAGENT_ROW = subagentStepId('')

const groupStatus = (row: StoredThinkingStep): SubagentGroupStatus => {
  const status = row.detail?.status
  if (status === 'ok' || status === 'error') return status
  return row.isComplete ? 'ended' : 'running'
}

const isSubagentRow = (step: StoredThinkingStep): boolean =>
  step.kind === 'status' && step.id.startsWith(SUBAGENT_ROW)

export const subagentGroups = (steps: readonly StoredThinkingStep[]): SubagentGroup[] => {
  const groups = new Map<string, SubagentGroup>()
  const parents = new Map<string, string | undefined>()
  for (const step of steps.filter(isSubagentRow)) {
    const runId = step.id.slice(SUBAGENT_ROW.length)
    const { name, description } = step.detail ?? {}
    groups.set(runId, {
      runId,
      name: typeof name === 'string' ? name : 'subagent',
      ...(typeof description === 'string' ? { description } : {}),
      status: groupStatus(step),
      steps: [],
      children: [],
    })
    parents.set(runId, step.subagentRunId)
  }
  for (const step of steps) {
    if (step.subagentRunId && !isSubagentRow(step)) groups.get(step.subagentRunId)?.steps.push(step)
  }
  const roots: SubagentGroup[] = []
  for (const [runId, group] of groups) {
    const parent = parents.get(runId)
    const home = parent ? groups.get(parent) : undefined
    if (home) home.children.push(group)
    else roots.push(group)
  }
  return roots
}

const KNOWN_NAMES: Readonly<Record<string, string>> = {
  deep_researcher: 'deepResearcher',
  'planner-agent': 'planner',
  'researcher-agent': 'researcher',
  'writer-agent': 'writer',
  'source-router-agent': 'sourceRouter',
  'general-purpose': 'generalPurpose',
  'deep-research': 'deepResearch',
}

type Translate = ReturnType<typeof useTranslations>

const Group: FC<{ group: SubagentGroup; t: Translate }> = ({ group, t }) => {
  const known = KNOWN_NAMES[group.name]
  return (
    <AgentStepRow
      testId="subagent-group"
      status={group.status}
      label={known ? t(`thinking.subagents.name.${known}`) : group.name}
      mono={!known}
      statusLabel={t(`thinking.subagents.status.${group.status}`)}
      note={group.description}
      aside={
        group.steps.length > 0 && <CountPill>{t('thinking.subagents.steps', { count: group.steps.length })}</CountPill>
      }
    >
      {group.children.length > 0 && (
        <ul className="border-base ml-1.5 flex flex-col gap-1 border-l-2 pl-3">
          {group.children.map((child) => (
            <Group key={child.runId} group={child} t={t} />
          ))}
        </ul>
      )}
    </AgentStepRow>
  )
}

export const SubagentGroups: FC<{ steps: readonly StoredThinkingStep[]; className?: string }> = ({
  steps,
  className,
}) => {
  const t = useTranslations(chatCopy)
  const roots = subagentGroups(steps)
  if (roots.length === 0) return null
  return (
    <section className={cn('flex flex-col gap-2', className)} aria-label={t('thinking.subagents.heading')}>
      <SectionLabel>{t('thinking.subagents.heading')}</SectionLabel>
      <ul className="flex flex-col gap-1">
        {roots.map((group) => (
          <Group key={group.runId} group={group} t={t} />
        ))}
      </ul>
    </section>
  )
}
