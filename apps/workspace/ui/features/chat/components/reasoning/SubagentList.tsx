'use client'

import { useMemo, useState, type FC, type ReactNode } from 'react'
import { ChevronDown, CircleAlert, CircleCheck, CircleMinus } from 'lucide-react'
import { GlyphSwap } from '@/components/motion/swap'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { SectionLabel } from '@/components/ui/section-label'
import { Spinner } from '@/components/ui/spinner'
import { useTranslations, type Translator } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { useThrottledText } from '../../hooks/use-throttled-text'
import { buildCitationModel } from '../../lib/citations'
import { subagentWork, type Subagent, type SubagentStatus } from '../../lib/subagents'
import type { WorkRow } from '../../lib/work-list'
import { deriveTraceLanes } from '../../lib/trace-lanes'
import { subagentLine } from '../../lib/turn-events'
import { SourceCard } from './SourceCard'
import { WorkRowView } from './WorkList'

const ACTIVITY_MIN_HOLD_MS = 1200

const GLYPHS = { ok: CircleCheck, error: CircleAlert, ended: CircleMinus } as const

/** Subagents of turns stored before, which were named by their role. */
const ROLES: Readonly<Record<string, string>> = {
  deep_researcher: 'deepResearcher',
  'planner-agent': 'planner',
  'researcher-agent': 'researcher',
  'writer-agent': 'writer',
  'source-router-agent': 'sourceRouter',
  'general-purpose': 'generalPurpose',
}

const Glyph: FC<{ status: SubagentStatus }> = ({ status }) => {
  if (status === 'running') return <Spinner size="sm" aria-hidden="true" className="text-muted-foreground" />
  const Icon = GLYPHS[status]
  return (
    <Icon
      aria-hidden
      strokeWidth={1.8}
      className={cn('size-4', status === 'error' ? 'text-error' : 'text-muted-foreground')}
    />
  )
}

const saidBy = (agent: Subagent, doing: string, t: Translator): string => {
  if (agent.status === 'running') return doing
  return agent.said ?? (agent.status === 'error' ? t('thinking.subagents.noResult') : '')
}

const Part: FC<{ label: string; children: ReactNode }> = ({ label, children }) => (
  <section aria-label={label} className="flex flex-col gap-1">
    <SectionLabel>{label}</SectionLabel>
    {children}
  </section>
)

/** Everything one subagent did: its task, its steps, what it read and what it reported. */
const SubagentSession: FC<{ agent: Subagent; work: readonly WorkRow[] }> = ({ agent, work }) => {
  const t = useTranslations(chatCopy)
  const sources = useMemo(
    () => buildCitationModel({ traceLanes: deriveTraceLanes(agent.steps) }),
    [agent.steps]
  )
  return (
    <div data-testid="subagent-session" className="flex flex-col gap-3 pt-1 pb-3 pl-7 text-[13px] leading-[19px]">
      {agent.brief && (
        <Part label={t('thinking.subagents.brief')}>
          <p className="text-foreground [overflow-wrap:anywhere] whitespace-pre-line">{agent.brief}</p>
        </Part>
      )}
      {work.length > 0 && (
        <Part label={t('thinking.subagents.steps')}>
          <ul className="flex flex-col">
            {work.map((row) => (
              <WorkRowView key={row.id} row={row} compact />
            ))}
          </ul>
        </Part>
      )}
      {sources.length > 0 && (
        <Part label={t('thinking.subagents.sources')}>
          <div role="list" className="grid gap-1.5 @md:grid-cols-2">
            {sources.map((document) => (
              <SourceCard key={document.id} document={document} brief live />
            ))}
          </div>
        </Part>
      )}
      {agent.report && (
        <Part label={t('thinking.subagents.report')}>
          <MarkdownRenderer content={agent.report} compact className="text-[13px] leading-[19px]" />
        </Part>
      )}
    </div>
  )
}

interface RowProps {
  agent: Subagent
  whole: boolean
  onOpened?: () => void
}

const SubagentRow: FC<RowProps> = ({ agent, whole, onOpened }) => {
  const t = useTranslations(chatCopy)
  const [open, setOpen] = useState(false)
  const change = (next: boolean) => {
    setOpen(next)
    if (next) onOpened?.()
  }
  const doing = useThrottledText(subagentLine(agent.steps, t) ?? t('thinking.subagents.starting'), ACTIVITY_MIN_HOLD_MS)
  const role = ROLES[agent.name]
  const name = role ? t(`thinking.subagents.name.${role}`) : agent.name
  const said = saidBy(agent, doing, t)
  const work = subagentWork(agent)
  const wraps = open || whole
  const hasSession = work.length > 0 || Boolean(agent.brief ?? agent.report)
  const line = (
    <>
      <span className="relative mt-0.5 flex h-4 w-5 justify-center">
        <GlyphSwap name={agent.status}>
          <Glyph status={agent.status} />
        </GlyphSwap>
      </span>
      <span className="flex min-w-0 flex-col gap-x-2 @md:flex-row">
        <span className={cn('text-foreground min-w-0 shrink-0 font-medium @md:max-w-[45%]', !wraps && 'truncate')}>
          {name}
          <span className="sr-only">{`, ${t(`thinking.subagents.status.${agent.status}`)}`}</span>
        </span>
        {said && (
          <span
            key={agent.status}
            data-testid="subagent-said"
            className={cn(
              'text-muted-foreground min-w-0 flex-1',
              wraps ? '[overflow-wrap:anywhere]' : 'truncate',
              agent.status !== 'running' && 'animate-in fade-in-0 duration-quick motion-reduce:animate-none'
            )}
          >
            {said}
          </span>
        )}
      </span>
    </>
  )
  const lineClass =
    '-mx-2 grid w-[calc(100%+1rem)] grid-cols-[20px_minmax(0,1fr)_16px] items-start gap-x-2 rounded-control px-2 py-1.5 text-left text-[13px] leading-[19px]'
  return (
    <li data-testid="subagent" data-status={agent.status} className="flex min-w-0 flex-col">
      {!hasSession ? (
        <div className={lineClass}>{line}</div>
      ) : (
        <Collapsible open={open} onOpenChange={change}>
          <CollapsibleTrigger
            data-attr="subagent-steps"
            className={cn(
              lineClass,
              'group pointer-coarse:min-h-11 pointer-fine:hover:bg-hover duration-snap cursor-pointer transition-colors ease-out motion-reduce:transition-none',
              FOCUS_RING
            )}
          >
            {line}
            <ChevronDown
              aria-hidden
              strokeWidth={1.8}
              className="text-muted-foreground duration-quick mt-0.5 size-4 transition-transform ease-out group-data-[state=open]:rotate-180 motion-reduce:transition-none"
            />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <SubagentSession agent={agent} work={work} />
          </CollapsibleContent>
        </Collapsible>
      )}
      {agent.children.length > 0 && (
        <ul className="flex flex-col pl-7">
          {agent.children.map((child) => (
            <SubagentRow key={child.runId} agent={child} whole={whole} onOpened={onOpened} />
          ))}
        </ul>
      )}
    </li>
  )
}

export const SubagentList: FC<{
  agents: readonly Subagent[]
  headed?: boolean
  onOpened?: () => void
  className?: string
}> = ({
  agents,
  headed = false,
  onOpened,
  className,
}) => {
  const t = useTranslations(chatCopy)
  const heading = t('thinking.subagents.heading')
  return (
    <div data-testid="subagent-list" className={cn('@container flex flex-col gap-1', className)}>
      {headed && <SectionLabel>{heading}</SectionLabel>}
      <ul aria-label={heading} className="flex flex-col">
        {agents.map((agent) => (
          <SubagentRow key={agent.runId} agent={agent} whole={headed} onOpened={onOpened} />
        ))}
      </ul>
    </div>
  )
}
