'use client'

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type FC, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import type { Transition } from 'motion/react'
import { ArrowLeft, ArrowUp, Square } from 'lucide-react'
import {
  AnimatePresence,
  motion,
  motionEntrance,
  motionInstant,
  motionMove,
  motionQuick,
  motionQuickExit,
  motionSnapExit,
} from '@/components/motion'
import { HeightArrival } from '@/components/motion/height-arrival'
import { PresentChips } from '@/components/motion/presence-list'
import { Button } from '@/components/ui/button'
import { FIELD_FOCUS_WITHIN_RING, FOCUS_RING } from '@/components/ui/focus-ring'
import { PRESSABLE } from '@/components/ui/press'
import { Textarea } from '@/components/ui/textarea'
import { THREAD_COLUMN, THREAD_GUTTER } from '@/components/ui/thread-column'
import { useMediaQuery } from '@/hooks/use-media-query'
import { useReducedMotion } from '@/hooks/use-reduced-motion'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { openLayer } from '@/shared/navigation/layer-steps'
import { useSubagentControls } from '../../lib/subagent-controls'
import { allSubagents, hasSession, type Subagent } from '../../lib/subagents'
import { useOpenSubagent } from '../../stores/open-subagent'
import { subagentName } from './SubagentGlyph'
import { SubagentHeader, type Fades } from './SubagentHeader'
import { SubagentSession, type SessionPlaces } from './SubagentSession'
import { useSubagentStage } from './subagent-stage'
import { useTitleTravel } from './title-travel'

const TOUCH_ONLY_QUERY = '(hover: none) and (pointer: coarse)'
const MAX_NOTE_CHARS = 2_000
const ASIDE_PX = 24
const RISE_PX = 8

/** The session appears once the title has passed its place. */
const BEHIND_TITLE_S = 0.12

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

/** The whole answer stands in the chat: said where the chat itself says it, and a press leads there. */
const AnsweredButton: FC<{ onPress: () => void }> = ({ onPress }) => {
  const t = useTranslations(chatCopy)
  const reducedMotion = useReducedMotion()
  return (
    <motion.div
      className="pointer-events-none absolute inset-x-0 bottom-4 z-10 flex justify-center"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 6 }}
      transition={reducedMotion ? motionInstant : motionQuick}
    >
      <button
        type="button"
        data-attr="subagent-to-answer"
        onClick={onPress}
        className={cn(PRESSABLE, FOCUS_RING, 'bg-popover text-muted-foreground hover:text-foreground touch-target pointer-events-auto relative flex h-9 items-center gap-1.5 rounded-control px-2.5 text-xs font-medium shadow-md')}
      >
        <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />
        <span role="status">{t('thinking.subagents.answered')}</span>
      </button>
    </motion.div>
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

  const title = useRef<HTMLSpanElement>(null)
  useTitleTravel({ title, runId: shown.runId, enters: pressed && !reducedMotion, still: reducedMotion })
  const fades = (enter: Transition, leaves: Transition = motionSnapExit, y = 0): Fades => ({
    initial: pressed && !reducedMotion ? { opacity: 0, y } : false,
    animate: { opacity: 1, y: 0, transition: reducedMotion ? motionInstant : enter },
    exit: { opacity: 0, y, transition: reducedMotion ? motionInstant : leaves },
  })
  const aside = {
    hidden: (side: number) => ({ opacity: 0, x: side * ASIDE_PX }),
    shown: { opacity: 1, x: 0, transition: reducedMotion ? motionInstant : motionQuick },
    left: (side: number) => ({ opacity: 0, x: side * -ASIDE_PX, transition: reducedMotion ? motionInstant : motionQuickExit }),
  }
  const running = shown.status === 'running'
  return (
    <div
      role="dialog"
      aria-label={subagentName(shown, t)}
      data-testid="subagent-view"
      className="@container/chat absolute inset-0 isolate z-30 flex flex-col"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        event.stopPropagation()
        leave()
      }}
    >
      <motion.div className="bg-background absolute inset-0 -z-10" {...fades(motionQuick, motionMove)} />
      <SubagentHeader fades={fades(motionQuick)} title={title} agents={agents} shown={shown} onShow={enter} onLeave={leave} back={back} />
      <motion.div className="relative min-h-0 flex-1 overflow-hidden" {...fades({ ...motionEntrance, delay: BEHIND_TITLE_S }, motionSnapExit, RISE_PX)}>
        <AnimatePresence initial={false} custom={from.side}>
          <motion.div key={shown.runId} role="tabpanel" aria-label={subagentName(shown, t)} className="absolute inset-0" custom={from.side} variants={aside} initial="hidden" animate="shown" exit="left">
            <SubagentSession agent={shown} places={places} />
          </motion.div>
        </AnimatePresence>
        <AnimatePresence initial={false}>{answered && <AnsweredButton key="answered" onPress={leave} />}</AnimatePresence>
      </motion.div>
      <motion.div {...fades(motionQuick)}>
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
    </div>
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
