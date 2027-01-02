'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, type FC, type ReactNode, type RefObject } from 'react'
import { SectionLabel } from '@/components/ui/section-label'
import { ShimmerText } from '@/components/ui/shimmer-text'
import { THREAD_COLUMN, THREAD_GUTTER, THREAD_SCROLL } from '@/components/ui/thread-column'
import { useReducedMotion } from '@/hooks/use-reduced-motion'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { buildCitationModel } from '../../lib/citations'
import { sessionEntries, type Subagent } from '../../lib/subagents'
import { deriveTraceLanes } from '../../lib/trace-lanes'
import { useChatStore } from '../../store'
import { SourceCard } from './SourceCard'
import { WorkRowView } from './WorkList'

const AT_END_PX = 48
const REPORT_BELOW_EDGE_PX = 24

/** Where the reader was in each session, so that going to another and back loses no place. */
export type SessionPlaces = Map<string, { top: number; atEnd: boolean }>

const Bubble: FC<{ children: ReactNode; pending?: boolean; testId: string }> = ({ children, pending, testId }) => (
  <p
    data-testid={testId}
    className={cn(
      'bg-card text-default rounded-bubble duration-quick w-fit max-w-[min(36rem,85%)] self-end rounded-tr-[4px] px-[14px] py-2 text-sm leading-[1.55] [overflow-wrap:anywhere] whitespace-pre-line shadow-xs transition-opacity motion-reduce:transition-none',
      pending && 'opacity-60'
    )}
  >
    {children}
  </p>
)

const Part: FC<{ label: string; children: ReactNode; ref?: RefObject<HTMLElement | null> }> = ({ label, children, ref }) => (
  <section ref={ref} aria-label={label} className="flex flex-col gap-2">
    <SectionLabel>{label}</SectionLabel>
    {children}
  </section>
)

/** The notes still on their way, which no step of the session names yet. */
const useSentNotes = (agent: Subagent): string[] => {
  const turnId = agent.turnId
  const steers = useChatStore((state) => (turnId ? state.turns?.[turnId]?.steers : undefined))
  const arrived = new Set(agent.steps.map((step) => step.id))
  return Object.entries(steers ?? {}).flatMap(([id, note]) =>
    note.subagentRunId === agent.runId && !arrived.has(`steer:${id}`) ? [note.text] : []
  )
}

/** One subagent's work as a conversation: its task, each step, what the person wrote to it, and its report. */
export const SubagentSession: FC<{ agent: Subagent; places: SessionPlaces }> = ({ agent, places }) => {
  const t = useTranslations(chatCopy)
  const reducedMotion = useReducedMotion()
  const scroller = useRef<HTMLDivElement>(null)
  const report = useRef<HTMLElement>(null)
  const entries = useMemo(() => sessionEntries(agent), [agent])
  const sent = useSentNotes(agent)
  const sources = useMemo(
    () => buildCitationModel({ traceLanes: deriveTraceLanes(agent.steps) }),
    [agent.steps]
  )
  const running = agent.status === 'running'

  const keepPlace = (): void => {
    const box = scroller.current
    if (box) places.set(agent.runId, { top: box.scrollTop, atEnd: box.scrollHeight - box.scrollTop - box.clientHeight < AT_END_PX })
  }
  useLayoutEffect(() => {
    const box = scroller.current
    const place = places.get(agent.runId)
    if (box && place) box.scrollTop = place.top
  }, [agent.runId, places])
  useLayoutEffect(() => {
    const box = scroller.current
    if (box && running && (places.get(agent.runId)?.atEnd ?? true)) box.scrollTop = box.scrollHeight
  }, [entries, sent.length, running, agent.runId, places])

  const wasRunning = useRef(running)
  useEffect(() => {
    const ended = wasRunning.current && !running
    wasRunning.current = running
    const box = scroller.current
    if (!ended || !box || !report.current || places.get(agent.runId)?.atEnd === false) return
    const top = report.current.offsetTop - REPORT_BELOW_EDGE_PX
    box.scrollTo({ top, behavior: reducedMotion ? 'auto' : 'smooth' })
  }, [running, reducedMotion, agent.runId, places])

  const ending = agent.status === 'error' ? 'noResult' : agent.status === 'ended' ? 'stopped' : null
  return (
    <div
      ref={scroller}
      onScroll={keepPlace}
      role="region"
      aria-label={t('thinking.subagents.heading')}
      tabIndex={0}
      data-testid="subagent-session"
      className={cn(THREAD_SCROLL, 'absolute inset-0 outline-none')}
    >
      <div className={cn(THREAD_COLUMN, THREAD_GUTTER, '@container relative flex flex-col gap-5 pt-5 pb-10')}>
        {agent.brief && <Bubble testId="subagent-brief">{agent.brief}</Bubble>}
        <ul aria-label={t('thinking.subagents.steps')} className="flex flex-col gap-1 text-sm">
          {entries.map((entry) =>
            entry.kind === 'work' ? (
              <WorkRowView key={entry.row.id} row={entry.row} compact />
            ) : (
              <li key={entry.note.id} className="flex flex-col py-2">
                <Bubble testId="subagent-note" pending={!entry.note.read && running}>{entry.note.text}</Bubble>
              </li>
            )
          )}
          {sent.map((text, index) => (
            <li key={`sent:${index}`} className="flex flex-col py-2">
              <Bubble testId="subagent-note" pending>{text}</Bubble>
            </li>
          ))}
          {running && !entries.some((entry) => entry.kind === 'work' && entry.row.running) && (
            <li className="py-1">
              <ShimmerText active className="text-muted-foreground">
                {t(entries.length > 0 ? 'thinking.inProgress' : 'thinking.subagents.starting')}
              </ShimmerText>
            </li>
          )}
        </ul>
        {(agent.report || (agent.status === 'ok' && agent.said)) && (
          <Part ref={report} label={t('thinking.subagents.report')}>
            <MarkdownRenderer content={[agent.said && `**${agent.said}**`, agent.report].filter(Boolean).join('\n\n')} />
          </Part>
        )}
        {ending && (
          <p role="status" className="text-muted-foreground text-sm">
            {t(`thinking.subagents.${ending}`)}
          </p>
        )}
        {!running && sources.length > 0 && (
          <Part label={t('thinking.subagents.sources')}>
            <div role="list" className="grid gap-1.5 @md:grid-cols-2">
              {sources.map((document) => (
                <SourceCard key={document.id} document={document} brief live />
              ))}
            </div>
          </Part>
        )}
      </div>
    </div>
  )
}
