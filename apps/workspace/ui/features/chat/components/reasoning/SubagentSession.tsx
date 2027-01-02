'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FC, type ReactNode, type Ref, type RefObject } from 'react'
import { useFlightFrom } from '@/components/motion/flight'
import { PresentRows } from '@/components/motion/presence-list'
import { SectionLabel } from '@/components/ui/section-label'
import { ShimmerText } from '@/components/ui/shimmer-text'
import { THREAD_COLUMN, THREAD_GUTTER, THREAD_SCROLL } from '@/components/ui/thread-column'
import { useReducedMotion } from '@/hooks/use-reduced-motion'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { steerStepId } from '@/lib/turns/turn-fold'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { useThrottled } from '../../hooks/use-throttled-text'
import { buildCitationModel } from '../../lib/citations'
import type { SteerNote } from '../../lib/steer-notes'
import { sessionEntries, type Subagent } from '../../lib/subagents'
import { deriveTraceLanes } from '../../lib/trace-lanes'
import { useChatStore } from '../../store'
import { SourceCard } from './SourceCard'
import { WorkRowView } from './WorkList'

export const NOTE_IS_WRITTEN_HERE = 'data-subagent-draft'

const ONE_CHANGE_OPENS_MS = 260
const AT_END_PX = 8
const SCROLLS_ON_FOR_MS = 1500
const REPORT_BELOW_EDGE_PX = 24

/** Where the reader was in each session, so that going to another and back loses no place. */
export type SessionPlaces = Map<string, { top: number; atEnd: boolean }>

const Bubble: FC<{ children: ReactNode; pending?: boolean; testId: string; ref?: Ref<HTMLParagraphElement> }> = ({ children, pending, testId, ref }) => (
  <p
    ref={ref}
    data-testid={testId}
    className={cn(
      'bg-card text-default rounded-bubble duration-quick w-fit max-w-[min(36rem,85%)] self-end rounded-tr-[4px] px-[14px] py-2 text-sm leading-[1.55] [overflow-wrap:anywhere] whitespace-pre-line shadow-xs transition-opacity motion-reduce:transition-none',
      pending && 'opacity-60'
    )}
  >
    {children}
  </p>
)

const Note: FC<{ note: SteerNote; pending: boolean; carried: boolean }> = ({ note, pending, carried }) => {
  const bubble = useRef<HTMLParagraphElement>(null)
  const [origin] = useState(carried ? `[${NOTE_IS_WRITTEN_HERE}]` : null)
  useFlightFrom(bubble, origin)
  return <Bubble ref={bubble} testId="subagent-note" pending={pending}>{note.text}</Bubble>
}

const FADES_IN = 'animate-in fade-in-0 duration-base ease-out motion-reduce:animate-none'

const Part: FC<{ label: string; children: ReactNode; arrives: boolean; ref?: RefObject<HTMLElement | null> }> = ({ label, children, arrives, ref }) => (
  <section ref={ref} aria-label={label} className={cn('flex flex-col gap-2', arrives && FADES_IN)}>
    <SectionLabel>{label}</SectionLabel>
    {children}
  </section>
)

/** The notes still on their way, which no step of the session names yet. */
const useSentNotes = (agent: Subagent): SteerNote[] => {
  const turnId = agent.turnId
  const steers = useChatStore((state) => (turnId ? state.turns?.[turnId]?.steers : undefined))
  const arrived = new Set(agent.steps.map((step) => step.id))
  return Object.entries(steers ?? {}).flatMap(([id, note]) =>
    note.subagentRunId === agent.runId && !arrived.has(steerStepId(id)) ? [{ id: steerStepId(id), text: note.text, read: false }] : []
  )
}

/** One subagent's work as a conversation: its task, each step, what the person wrote to it, and its report. */
export const SubagentSession: FC<{ agent: Subagent; places: SessionPlaces }> = ({ agent: newest, places }) => {
  const agent = useThrottled(newest, ONE_CHANGE_OPENS_MS, JSON.stringify)
  const t = useTranslations(chatCopy)
  const reducedMotion = useReducedMotion()
  const scroller = useRef<HTMLDivElement>(null)
  const report = useRef<HTMLElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const live = useRef<HTMLLIElement>(null)
  const worked = useMemo(() => sessionEntries(agent), [agent])
  const entries = [...worked, ...useSentNotes(agent).map((note) => ({ kind: 'note' as const, note }))]
  const [stood] = useState(() => new Set(entries.flatMap((entry) => (entry.kind === 'note' ? [entry.note.id] : []))))
  const sources = useMemo(
    () => buildCitationModel({ traceLanes: deriveTraceLanes(agent.steps) }),
    [agent.steps]
  )
  const running = agent.status === 'running'
  const [sawItRun] = useState(running)
  const betweenSteps = running && !worked.some((entry) => entry.kind === 'work' && entry.row.running)

  const lastMoved = useRef(-Infinity)
  const keepPlace = (): void => {
    const box = scroller.current
    if (!box) return
    const moves = performance.now() - lastMoved.current < SCROLLS_ON_FOR_MS
    const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < AT_END_PX
    places.set(agent.runId, { top: box.scrollTop, atEnd: atEnd || (!moves && (places.get(agent.runId)?.atEnd ?? true)) })
  }
  const readerMoves = (): void => {
    lastMoved.current = performance.now()
  }
  useLayoutEffect(() => {
    const box = scroller.current
    const place = places.get(agent.runId)
    if (box && place) box.scrollTop = place.top
  }, [agent.runId, places])
  useLayoutEffect(() => {
    const box = scroller.current
    if (!box || !content.current || !running) return
    const follow = (): void => {
      if (places.get(agent.runId)?.atEnd ?? true) box.scrollTop = box.scrollHeight
    }
    follow()
    if (typeof ResizeObserver === 'undefined') return
    const grows = new ResizeObserver(follow)
    grows.observe(content.current)
    return () => grows.disconnect()
  }, [running, agent.runId, places])

  const wasRunning = useRef(running)
  useEffect(() => {
    const ended = wasRunning.current && !running
    wasRunning.current = running
    const box = scroller.current
    if (!ended || !box || !report.current || places.get(agent.runId)?.atEnd === false) return
    const shownWhole = report.current.offsetTop + report.current.offsetHeight <= box.scrollTop + box.clientHeight
    if (shownWhole) return
    const closing = live.current?.offsetHeight ?? 0
    const top = report.current.offsetTop - closing - REPORT_BELOW_EDGE_PX
    box.scrollTo({ top, behavior: reducedMotion ? 'auto' : 'smooth' })
  }, [running, reducedMotion, agent.runId, places])

  const ending = agent.status === 'error' ? 'noResult' : agent.status === 'ended' ? 'stopped' : null
  return (
    <div
      ref={scroller}
      onScroll={keepPlace}
      onWheel={readerMoves}
      onTouchMove={readerMoves}
      onPointerDown={readerMoves}
      onKeyDown={readerMoves}
      role="region"
      aria-label={t('thinking.subagents.heading')}
      tabIndex={0}
      data-testid="subagent-session"
      className={cn(THREAD_SCROLL, 'absolute inset-0')}
    >
      <div ref={content} className={cn(THREAD_COLUMN, THREAD_GUTTER, '@container relative flex flex-col gap-5 pt-5 pb-[calc(7rem+var(--shell-inset-bottom,env(safe-area-inset-bottom)))]')}>
        {agent.brief && <Bubble testId="subagent-brief">{agent.brief}</Bubble>}
        <ul aria-label={t('thinking.subagents.steps')} className="flex flex-col gap-1 text-sm">
          <PresentRows>
            {entries.map((entry) =>
              entry.kind === 'work' ? (
                <WorkRowView key={entry.row.id} row={entry.row} compact />
              ) : (
                <li key={entry.note.id} className="flex flex-col py-2">
                  <Note note={entry.note} pending={!entry.note.read && running} carried={!stood.has(entry.note.id)} />
                </li>
              )
            )}
          </PresentRows>
          <PresentRows>
            {betweenSteps && (
              <li key="live" ref={live} className="py-1">
                <ShimmerText active className="text-muted-foreground">
                  {t(entries.length > 0 ? 'thinking.inProgress' : 'thinking.subagents.starting')}
                </ShimmerText>
              </li>
            )}
          </PresentRows>
        </ul>
        {(agent.report || (agent.status === 'ok' && agent.said)) && (
          <Part ref={report} arrives={sawItRun} label={t('thinking.subagents.report')}>
            <MarkdownRenderer content={[agent.said && `**${agent.said}**`, agent.report].filter(Boolean).join('\n\n')} />
          </Part>
        )}
        {ending && (
          <p role="status" className={cn('text-muted-foreground text-sm', sawItRun && FADES_IN)}>
            {t(`thinking.subagents.${ending}`)}
          </p>
        )}
        {!running && sources.length > 0 && (
          <Part arrives={sawItRun} label={t('thinking.subagents.sources')}>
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
