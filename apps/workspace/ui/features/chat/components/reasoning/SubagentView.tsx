'use client'

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type FC, type KeyboardEvent, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { ArrowLeft, ArrowUp, Square } from 'lucide-react'
import {
  AnimatePresence,
  motion,
  motionInstant,
  motionQuick,
  motionQuickExit,
  motionSnapExit,
} from '@/components/motion'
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
import { usePush } from './push'
import { SubagentHeader } from './SubagentHeader'
import { NOTE_IS_WRITTEN_HERE, SubagentSession, type SessionPlaces } from './SubagentSession'
import { useSubagentStage } from './subagent-stage'

const TOUCH_ONLY_QUERY = '(hover: none) and (pointer: coarse)'
const MAX_NOTE_CHARS = 2_000
const ASIDE_PX = 24
const RISE_PX = 12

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
    <div className={cn('bg-card relative flex items-end gap-1.5 rounded-xl px-3 py-2 shadow-md', FIELD_FOCUS_WITHIN_RING)}>
      <span {...{ [NOTE_IS_WRITTEN_HERE]: '' }} aria-hidden="true" className="absolute top-3.5 left-4" />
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
  return (
    <button
      type="button"
      data-attr="subagent-to-answer"
      onClick={onPress}
      className={cn(PRESSABLE, FOCUS_RING, 'bg-popover text-muted-foreground hover:text-foreground touch-target relative flex h-9 items-center gap-1.5 rounded-control px-2.5 text-xs font-medium shadow-md')}
    >
      <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />
      <span role="status">{t('thinking.subagents.answered')}</span>
    </button>
  )
}

interface LayerProps {
  agents: readonly Subagent[]
  shown: Subagent
  answered: boolean
  chat: RefObject<HTMLElement | null>
}

const SubagentLayer: FC<LayerProps> = ({ agents, shown, answered, chat }) => {
  const t = useTranslations(chatCopy)
  const reducedMotion = useReducedMotion()
  const { enter, leave } = useOpenSubagent()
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

  const layer = useRef<HTMLDivElement>(null)
  usePush(layer, chat)
  const rises = {
    initial: { opacity: 0, y: RISE_PX },
    animate: { opacity: 1, y: 0, transition: reducedMotion ? motionInstant : motionQuick },
    exit: { opacity: 0, y: RISE_PX, transition: reducedMotion ? motionInstant : motionQuickExit },
  }
  const aside = {
    hidden: (side: number) => ({ opacity: 0, x: side * ASIDE_PX }),
    shown: { opacity: 1, x: 0, transition: reducedMotion ? motionInstant : motionQuick },
    left: (side: number) => ({ opacity: 0, x: side * -ASIDE_PX, transition: reducedMotion ? motionInstant : motionSnapExit }),
  }
  const running = shown.status === 'running'
  return (
    <div
      ref={layer}
      role="dialog"
      aria-label={subagentName(shown, t)}
      data-testid="subagent-view"
      className="bg-background @container/chat absolute inset-0 isolate z-30 flex flex-col shadow-md"
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return
        event.preventDefault()
        event.stopPropagation()
        leave()
      }}
    >
      <SubagentHeader agents={agents} shown={shown} onShow={enter} onLeave={leave} back={back} />
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <AnimatePresence initial={false} custom={from.side}>
          <motion.div key={shown.runId} role="tabpanel" aria-label={subagentName(shown, t)} className="absolute inset-0" custom={from.side} variants={aside} initial="hidden" animate="shown" exit="left">
            <SubagentSession agent={shown} places={places} />
          </motion.div>
        </AnimatePresence>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 flex flex-col items-center *:pointer-events-auto">
          <AnimatePresence initial={false}>
            {answered && (
              <motion.div key="answered" className="pb-4" {...rises}>
                <AnsweredButton onPress={leave} />
              </motion.div>
            )}
            {running && controls && (
              <motion.div key="field" className="from-background w-full bg-gradient-to-t from-60% to-transparent pt-4" {...rises}>
                <div className={cn(THREAD_COLUMN, THREAD_GUTTER, 'pb-[max(1rem,var(--shell-inset-bottom,env(safe-area-inset-bottom)))]')}>
                  <SubagentField key={shown.runId} runId={shown.runId} />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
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
    <AnimatePresence initial={false}>{shown && <SubagentLayer key="subagent" agents={all} shown={shown} answered={liveWhenEntered && !live} chat={stage.chat} />}</AnimatePresence>,
    stage.host
  )
}
