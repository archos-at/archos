'use client'

import { useContext, type FC, type Ref } from 'react'
import { PresenceContext } from 'motion/react'
import { ChevronRight } from 'lucide-react'
import { PresentRows } from '@/components/motion/presence-list'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { SectionLabel } from '@/components/ui/section-label'
import { useTranslations, type Translator } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { useThrottledText } from '../../hooks/use-throttled-text'
import { hasSession, type Subagent } from '../../lib/subagents'
import { subagentLine } from '../../lib/turn-events'
import { SubagentGlyph, subagentName } from './SubagentGlyph'

const ACTIVITY_MIN_HOLD_MS = 1200

const saidBy = (agent: Subagent, doing: string, t: Translator): string => {
  if (agent.status === 'running') return doing
  const ending = { ok: '', error: t('thinking.subagents.noResult'), ended: t('thinking.subagents.stopped') }
  return agent.said ?? ending[agent.status]
}

interface RowProps {
  agent: Subagent
  whole: boolean
  ref?: Ref<HTMLLIElement>
  onEnter?: (runId: string) => void
}

const SubagentRow: FC<RowProps> = ({ agent, whole, onEnter, ref }) => {
  const t = useTranslations(chatCopy)
  const doing = useThrottledText(subagentLine(agent.steps, t) ?? t('thinking.subagents.starting'), ACTIVITY_MIN_HOLD_MS)
  const said = saidBy(agent, doing, t)
  const line = (
    <>
      <span className="mt-0.5">
        <SubagentGlyph status={agent.status} />
      </span>
      <span className="flex min-w-0 flex-col gap-x-2 @md:flex-row">
        <span className={cn('text-foreground min-w-0 shrink-0 font-medium @md:max-w-[45%]', !whole && 'truncate')}>
          {subagentName(agent, t)}
          <span className="sr-only">{`, ${t(`thinking.subagents.status.${agent.status}`)}`}</span>
        </span>
        {said && (
          <span
            key={said}
            data-testid="subagent-said"
            className={cn(
              'text-muted-foreground animate-in fade-in-0 duration-quick min-w-0 flex-1 motion-reduce:animate-none',
              whole ? '[overflow-wrap:anywhere]' : 'truncate'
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
    <li ref={ref} data-testid="subagent" data-status={agent.status} className="flex min-w-0 flex-col">
      {!onEnter || !hasSession(agent) ? (
        <div className={lineClass}>{line}</div>
      ) : (
        <button
          type="button"
          data-attr="subagent-enter"
          data-subagent-row={agent.runId}
          onClick={() => onEnter(agent.runId)}
          className={cn(
            lineClass,
            'pointer-coarse:min-h-11 pointer-fine:hover:bg-hover duration-snap cursor-pointer transition-colors ease-out motion-reduce:transition-none',
            FOCUS_RING
          )}
        >
          {line}
          <ChevronRight aria-hidden strokeWidth={1.8} className="text-muted-foreground mt-0.5 size-4" />
        </button>
      )}
      {agent.children.length > 0 && (
        <ul className="flex flex-col pl-7">
          {agent.children.map((child) => (
            <SubagentRow key={child.runId} agent={child} whole={whole} onEnter={onEnter} />
          ))}
        </ul>
      )}
    </li>
  )
}

/** One line per subagent: what it does now, then what it found. A press leads into its session. */
export const SubagentList: FC<{
  agents: readonly Subagent[]
  headed?: boolean
  onEnter?: (runId: string) => void
  className?: string
}> = ({ agents, headed = false, onEnter, className }) => {
  const t = useTranslations(chatCopy)
  const comesWithTheChat = useContext(PresenceContext)?.initial === false
  const heading = t('thinking.subagents.heading')
  return (
    <div data-testid="subagent-list" className={cn('@container flex flex-col gap-1', className)}>
      {headed && <SectionLabel>{heading}</SectionLabel>}
      <ul aria-label={heading} className="flex flex-col">
        <PresentRows initial={!headed && !comesWithTheChat}>
          {agents.map((agent) => (
            <SubagentRow key={agent.runId} agent={agent} whole={headed} onEnter={onEnter} />
          ))}
        </PresentRows>
      </ul>
    </div>
  )
}
