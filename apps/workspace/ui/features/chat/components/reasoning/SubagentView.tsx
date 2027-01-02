'use client'

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type FC, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowUp, Square } from 'lucide-react'
import {
  AnimatePresence,
  motion,
  motionDeliberateEntrance,
  motionInstant,
  motionQuick,
  motionQuickExit,
  motionTravel,
} from '@/components/motion'
import { HeightArrival } from '@/components/motion/height-arrival'
import { PresentChips } from '@/components/motion/presence-list'
import { Button } from '@/components/ui/button'
import { FIELD_FOCUS_WITHIN_RING, FOCUS_RING } from '@/components/ui/focus-ring'
import { Textarea } from '@/components/ui/textarea'
import { THREAD_COLUMN, THREAD_GUTTER } from '@/components/ui/thread-column'
import { PHONE_QUERY } from '@/hooks/phone-on-its-side'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useReducedMotion } from '@/hooks/use-reduced-motion'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { openLayer } from '@/shared/navigation/layer-steps'
import { useSubagentControls } from '../../lib/subagent-controls'
import { allSubagents, hasSession, type Subagent } from '../../lib/subagents'
import { useOpenSubagent } from '../../stores/open-subagent'
import { SubagentGlyph, subagentName } from './SubagentGlyph'
import { SubagentSession, type SessionPlaces } from './SubagentSession'
import { useSubagentStage } from './subagent-stage'

const TOUCH_ONLY_QUERY = '(hover: none) and (pointer: coarse)'
const MAX_NOTE_CHARS = 2_000
const ASIDE_PX = 24

/** Writes to the subagent while it works, or stops it; the others go on. */
const SubagentField: FC<{ runId: string }> = ({ runId }) => {
  const t = useTranslations(chatCopy)
  const controls = useSubagentControls()
  const enterSends = !useMediaQuery(TOUCH_ONLY_QUERY)
  const [text, setText] = useState('')
  const [stopping, setStopping] = useState(false)
  const says = text.trim() !== ''
  const send = (): void => {
    if (!says) return
    controls?.say(runId, text.trim())
    setText('')
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || !enterSends) return
    event.preventDefault()
    send()
  }
  return (
    <div className={cn('bg-card flex items-end gap-1.5 rounded-xl px-3 py-2 shadow-md', FIELD_FOCUS_WITHIN_RING)}>
      <Textarea
        value={text}
        rows={1}
        maxLength={MAX_NOTE_CHARS}
        disabled={stopping}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
        enterKeyHint={enterSends ? 'send' : 'enter'}
        aria-label={t('thinking.subagents.write')}
        placeholder={t('thinking.subagents.write')}
        className="max-h-40 min-h-9 resize-none border-0 bg-transparent px-1 py-1.5 leading-[1.5] shadow-none outline-none! focus-visible:ring-0 pointer-coarse:min-h-11 pointer-coarse:py-2.5"
      />
      <Button
        variant="ghost"
        size="icon"
        data-attr="subagent-stop"
        disabled={stopping}
        onClick={() => {
          setStopping(true)
          controls?.stop(runId)
        }}
        aria-label={t('thinking.subagents.stop')}
        title={t('thinking.subagents.stop')}
        className="text-muted-foreground shrink-0 rounded-lg"
      >
        <Square className="size-3.5 fill-current" aria-hidden="true" />
      </Button>
      <PresentChips>
        {says && (
          <span key="send" className="inline-flex justify-end">
            <Button size="icon" data-attr="subagent-write" onClick={send} aria-label={t('thinking.subagents.send')} className="shrink-0 rounded-lg shadow-md">
              <ArrowUp className="size-4" aria-hidden="true" />
            </Button>
          </span>
        )}
      </PresentChips>
    </div>
  )
}

const Tabs: FC<{ agents: readonly Subagent[]; shown: Subagent; onShow: (runId: string) => void }> = ({ agents, shown, onShow }) => {
  const t = useTranslations(chatCopy)
  const list = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [shown.runId])
  const step = (event: KeyboardEvent): void => {
    const by = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    const next = agents[agents.indexOf(shown) + by]
    if (by === 0 || !next) return
    event.preventDefault()
    onShow(next.runId)
    list.current?.querySelector<HTMLElement>(`[data-subagent-tab="${CSS.escape(next.runId)}"]`)?.focus()
  }
  return (
    <div
      ref={list}
      role="tablist"
      aria-label={t('thinking.subagents.heading')}
      onKeyDown={step}
      className="scrollbar-hide flex min-w-0 flex-1 gap-1 overflow-x-auto overscroll-contain p-1"
    >
      {agents.map((agent) => {
        const selected = agent.runId === shown.runId
        return (
          <button
            key={agent.runId}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            data-attr="subagent-tab"
            data-subagent-tab={agent.runId}
            onClick={() => onShow(agent.runId)}
            className={cn(
              'duration-quick flex h-9 max-w-64 shrink-0 cursor-pointer items-center gap-1.5 rounded-control pr-3 pl-2 text-sm font-medium transition-colors ease-out motion-reduce:transition-none pointer-coarse:h-11',
              selected ? 'bg-selected text-foreground' : 'text-muted-foreground hover:bg-hover hover:text-foreground',
              FOCUS_RING
            )}
          >
            <SubagentGlyph status={agent.status} />
            <span className="truncate">{subagentName(agent, t)}</span>
            <span className="sr-only">{`, ${t(`thinking.subagents.status.${agent.status}`)}`}</span>
          </button>
        )
      })}
    </div>
  )
}

interface LayerProps {
  agents: readonly Subagent[]
  shown: Subagent
  answered: boolean
}

const SubagentLayer: FC<LayerProps> = ({ agents, shown, answered }) => {
  const t = useTranslations(chatCopy)
  const reducedMotion = useReducedMotion()
  const phone = useMediaQuery(PHONE_QUERY)
  const { pressed, enter, leave } = useOpenSubagent()
  const controls = useSubagentControls()
  const [places] = useState<SessionPlaces>(() => new Map())
  const back = useRef<HTMLButtonElement>(null)
  const index = agents.indexOf(shown)
  const [from, setFrom] = useState({ index, side: 0 })
  if (from.index !== index) setFrom({ index, side: index > from.index ? 1 : -1 })

  const leaveByStep = useEffectEvent((): boolean => {
    leave()
    return true
  })
  useEffect(() => openLayer(() => leaveByStep()), [])
  useEffect(() => back.current?.focus({ preventScroll: true }), [])

  const away = phone ? { x: '100%', opacity: 1 } : { x: 32, opacity: 0 }
  const aside = {
    hidden: (side: number) => ({ opacity: 0, x: side * ASIDE_PX }),
    shown: { opacity: 1, x: 0, transition: reducedMotion ? motionInstant : motionQuick },
    left: (side: number) => ({ opacity: 0, x: side * -ASIDE_PX, transition: reducedMotion ? motionInstant : motionQuickExit }),
  }
  const running = shown.status === 'running'
  return (
    <motion.div
      role="dialog"
      aria-label={subagentName(shown, t)}
      data-testid="subagent-view"
      className="bg-background @container/chat absolute inset-0 z-30 flex flex-col"
      initial={pressed && !reducedMotion ? away : false}
      animate={{ x: 0, opacity: 1, transition: reducedMotion ? motionInstant : phone ? motionTravel : motionDeliberateEntrance }}
      exit={{ ...away, transition: reducedMotion ? motionInstant : phone ? motionTravel : motionQuickExit }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        event.stopPropagation()
        leave()
      }}
    >
      <div className="border-base flex shrink-0 items-center gap-1 border-b px-2 pt-[max(0.375rem,var(--chat-inset-top,env(safe-area-inset-top)))] pb-1.5">
        <Button ref={back} variant="ghost" data-attr="subagent-leave" onClick={leave} aria-label={t('thinking.subagents.back')} title={t('thinking.subagents.back')} className="h-9 shrink-0 gap-0 px-2.5 pointer-coarse:h-11">
          <ArrowLeft aria-hidden="true" />
          <PresentChips>
            {answered && (
              <span key="answered" role="status" className="pl-2 whitespace-nowrap">
                {t('thinking.subagents.answered')}
              </span>
            )}
          </PresentChips>
        </Button>
        <Tabs agents={agents} shown={shown} onShow={enter} />
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <AnimatePresence initial={false} custom={from.side}>
          <motion.div key={shown.runId} role="tabpanel" aria-label={subagentName(shown, t)} className="absolute inset-0" custom={from.side} variants={aside} initial="hidden" animate="shown" exit="left">
            <SubagentSession agent={shown} places={places} />
          </motion.div>
        </AnimatePresence>
      </div>
      <AnimatePresence initial={false}>
        {running && controls && (
          <HeightArrival key="field">
            <div className={cn(THREAD_COLUMN, THREAD_GUTTER, 'pt-2 pb-[max(1rem,var(--shell-inset-bottom,env(safe-area-inset-bottom)))]')}>
              <SubagentField key={shown.runId} runId={shown.runId} />
            </div>
          </HeightArrival>
        )}
      </AnimatePresence>
    </motion.div>
  )
}

/** The session a person went into, drawn over the chat by the turn whose subagent it is. */
export const SubagentView: FC<{ agents: readonly Subagent[]; live: boolean }> = ({ agents, live }) => {
  const stage = useSubagentStage()
  const runId = useOpenSubagent((state) => state.runId)
  const all = allSubagents(agents).filter(hasSession)
  const shown = all.find((agent) => agent.runId === runId)
  const open = shown !== undefined
  const [liveWhenEntered, setLiveWhenEntered] = useState(false)
  if (open && live && !liveWhenEntered) setLiveWhenEntered(true)
  if (!open && liveWhenEntered) setLiveWhenEntered(false)

  const setCovering = stage?.setCovering
  const covering = shown?.runId
  useLayoutEffect(() => {
    if (!covering || !setCovering) return
    setCovering(covering)
    return () => setCovering(null)
  }, [covering, setCovering])

  if (!stage?.host) return null
  return createPortal(
    <AnimatePresence>{shown && <SubagentLayer key="subagent" agents={all} shown={shown} answered={liveWhenEntered && !live} />}</AnimatePresence>,
    stage.host
  )
}
