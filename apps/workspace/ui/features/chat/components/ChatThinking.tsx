'use client'

import { type FC, type ReactNode, memo, useEffect, useId, useMemo, useRef, useState, useTransition } from 'react'
import { ShimmerText } from '@/components/ui/shimmer-text'
import { cn } from '@/lib/utils'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import {
  ChevronDown,
  Circle,
  TriangleAlert,
} from 'lucide-react'
import { Collapsible, CollapsibleTrigger } from '@/components/ui/collapsible'
import { motion, AnimatePresence, motionInstant, motionMove, motionQuick, motionQuickExit } from '@/components/motion'
import { HeightArrival } from '@/components/motion/height-arrival'
import { useReducedMotion } from '@/hooks/use-reduced-motion'
import { useMediaQuery } from '@/hooks/use-media-query'
import { PHONE_QUERY } from '@/hooks/phone-on-its-side'
import { SlideBelowScope, useSlideBelow } from '@/components/motion/slide-below'
import { useHeightGlide } from '@/components/motion/height-glide'
import { useMorph } from '@/components/motion/morph'
import { SectionLabel } from '@/components/ui/section-label'
import { InterruptionNotice } from './chat-thinking/interruption-notice'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { useLayoutStore } from '@/features/layout/store'
import type { CitationSource } from '../types'
import type { StoredAction, StoredThinkingStep } from '@/lib/conversations/message-provenance'
import type { RetrievalLedger } from '@/lib/conversations/message-retrieval-ledger'
import { deriveTraceLanes } from '../lib/trace-lanes'
import { buildCitationModel } from '../lib/citations'
import { liveLine, runningConnectorCall } from '../lib/turn-events'
import { deriveExecutedSteps } from '../lib/executed-steps'
import { fileWork } from '../lib/file-work'
import { useConnectionRestoring } from '../connection-restoring'
import { useChatStore } from '../store'
import { hasOpenTodo, latestTodos } from '../lib/todos'
import { useElapsedSeconds, formatElapsed, type ElapsedSince } from '../hooks/use-elapsed-seconds'
import { useThrottled, useThrottledText } from '../hooks/use-throttled-text'
import { ReasoningFlow } from './reasoning/ReasoningFlow'
import { StepIcon } from './reasoning/StepIcon'
import { SubagentGroups } from './reasoning/SubagentGroups'
import { TodoList } from './reasoning/TodoList'
import { derivationOverview } from '../lib/derivation-basis'
import { hasActions } from '../lib/work-list'
import { answerSourceAnchorPrefix } from '../lib/citations'
import { CitationScope } from './CitationScope'
import type { ConfidenceCheck } from '@/lib/conversations/confidence-check'
import {
  JOIN,
  SHORT_WARNING,
  type HeaderStatus,
  type ThinkingEnding,
  answerAsksBack,
  headerStatus,
  headerWarning,
  isSettledAnswer,
  worstFinding,
} from '../lib/derivation-header'
import { splitCount } from '../lib/split-count-label'
import { isConnectorStep } from '../lib/workspace-operations'
import { ROLL_OFFSET, type RollMotion } from './chat-thinking/roll-motion'
import { WidthGlide } from './chat-thinking/width-glide'
import { contentVariants } from './chat-thinking/disclosure-motion'
import { RollingCount } from './chat-thinking/rolling-count'
import { NoResearchLine, SingleStepLine } from './chat-thinking/settled-line'
import { StatusIcon } from './chat-thinking/status-icon'
import { ContradictedStatements } from './contradicted-statements'

export type { ThinkingEnding }

export interface ChatThinkingProps {
  steps: StoredThinkingStep[]
  isThinking?: boolean
  isInterrupted?: boolean
  isRecoveryPending?: boolean
  isWaiting?: boolean
  isStopped?: boolean
  restarted?: boolean
  onContinue?: () => void
  endedAs?: ThinkingEnding
  enabledDataSources?: string[]
  messageFiles?: Array<{ id: string; fileName: string }>
  userQuestion?: string
  /** The turn ends on a prompt or goes on from an approval, and the prompt's own line says what was done. */
  besidePrompt?: boolean
  answerConfidence?: 'low' | 'medium' | 'high'
  citations?: CitationSource[]
  confidenceCheck?: ConfidenceCheck
  answerText?: string
  answerId?: string
  escalationReason?: string
  retrievalLedger?: RetrievalLedger
  besideModelChange?: boolean
  answering?: boolean
  since?: ElapsedSince
  answerDurationMs?: number
  defaultOpen?: boolean
}

const PHASE_NOTE_MIN_GAP_MS = 3000
const ACTIVITY_MIN_HOLD_MS = 1200
const CLOCK_FROM_SECONDS = 15
const NARROW_PANEL_PX = 480

interface Activity {
  text: string
  connectorCall: StoredAction | null
}

const activityKey = ({ text, connectorCall }: Activity): string => `${connectorCall?.connectorId ?? ''}:${text}`

type SettleVariant = 'panel' | 'single' | 'no-research'

const SettleFrame: FC<{ variant: SettleVariant; children: ReactNode }> = ({ variant, children }) => {
  const frameRef = useRef<HTMLDivElement>(null)
  useHeightGlide(frameRef, variant)
  const [arrivedAs] = useState(variant)
  return (
    <div ref={frameRef} className="w-full">
      <div
        key={variant}
        className={cn(variant !== arrivedAs && 'animate-in fade-in-0 duration-base ease-out motion-reduce:animate-none')}
      >
        {children}
      </div>
    </div>
  )
}

const ChatThinkingView: FC<ChatThinkingProps> = ({
  steps,
  isThinking = true,
  isInterrupted = false,
  isRecoveryPending = false,
  isWaiting = false,
  isStopped = false,
  restarted = false,
  onContinue,
  endedAs,
  messageFiles = [],
  userQuestion = '',
  besidePrompt = false,
  answerConfidence,
  citations,
  confidenceCheck,
  answerText,
  answerId,
  escalationReason,
  retrievalLedger,
  besideModelChange = false,
  answering = false,
  since,
  answerDurationMs,
  defaultOpen = false,
}) => {
  const t = useTranslations(chatCopy)
  const reducedMotion = useReducedMotion()
  const phone = useMediaQuery(PHONE_QUERY, false)
  const panelRef = useRef<HTMLDivElement>(null)
  const blocksRef = useRef<HTMLDivElement>(null)
  const settleBlocks = useSlideBelow(blocksRef, panelRef)
  const showTechnicalSteps = useLayoutStore((s) => s.showTechnicalReasoning)

  const [open, setOpen] = useState(defaultOpen)
  useMorph(panelRef, open, '[data-derivation-trigger]')
  const wasThinking = useRef(isThinking)
  useEffect(() => {
    const settled = wasThinking.current && !isThinking
    wasThinking.current = isThinking
    const width = panelRef.current?.clientWidth ?? 0
    if (settled && width > 0 && width < NARROW_PANEL_PX) setOpen(false)
  }, [isThinking])
  const [opening, startOpening] = useTransition()
  const handleOpenChange = (next: boolean) => {
    if (next && !isThinking) startOpening(() => setOpen(next))
    else setOpen(next)
  }

  const sourceCards = useMemo(
    () => buildCitationModel({ traceLanes: deriveTraceLanes(steps), citations }),
    [steps, citations]
  )
  const fallbackId = useId()
  const anchorPrefix = answerSourceAnchorPrefix(answerId ?? fallbackId)
  const citationScope = (node: ReactNode, variant: SettleVariant) => (
    <SettleFrame variant={variant}>
      <CitationScope documents={sourceCards} anchorPrefix={anchorPrefix}>
        {node}
      </CitationScope>
    </SettleFrame>
  )
  const sourceCount = sourceCards.length

  const overview = useMemo(() => derivationOverview(steps, sourceCards), [steps, sourceCards])
  const citedCount = overview.cited

  const liveActivity = liveLine(steps, t, userQuestion || null)
  const restoring = useConnectionRestoring(useChatStore((s) => s.currentConversation?.id)) && isThinking
  const activity = useThrottled(
    {
      text: (restoring ? t('connection.restoring') : liveActivity) ?? t('thinking.working'),
      connectorCall: restoring ? null : runningConnectorCall(steps),
    },
    ACTIVITY_MIN_HOLD_MS,
    activityKey
  )
  const elapsedSeconds = useElapsedSeconds(isThinking || isWaiting, since)
  const [sawLive, setSawLive] = useState(isThinking)
  if (isThinking && !sawLive) setSawLive(true)

  const phaseNote = isThinking
    ? answering
      ? t('thinking.working')
      : t('thinking.inProgress')
    : isWaiting
      ? t('thinking.waiting')
      : isInterrupted
        ? isRecoveryPending
          ? t('thinking.recovering')
          : t('thinking.interrupted')
        : ''
  const spokenPhase = useThrottledText(phaseNote, PHASE_NOTE_MIN_GAP_MS)

  const executedSteps = useMemo(() => {
    const rowsDrawn = hasActions(steps)
    const derivedSteps = deriveExecutedSteps(steps, t).filter((s) => !rowsDrawn || s.skill)
    if (isThinking) return derivedSteps
    return derivedSteps.filter((s) => !s.skill)
  }, [steps, t, isThinking])

  const works = useMemo(() => fileWork(steps, isThinking), [steps, isThinking])
  const todos = useMemo(() => latestTodos(steps), [steps])
  const todosPinned = todos.length > 0 && (isThinking || isWaiting || hasOpenTodo(todos))
  const filesMade = works.filter((work) => work.file && work.outcome === 'made').length

  const hasSignal =
    steps.length > 0 ||
    messageFiles.length > 0 ||
    Boolean(answerConfidence) ||
    (citations?.length ?? 0) > 0 ||
    Boolean(escalationReason?.trim()) ||
    userQuestion.trim().length > 0

  if (!hasSignal) {
    return null
  }

  const summaryLabel =
    [
      citedCount > 0 || overview.steps > 0 || filesMade > 0 ? t('thinking.derivationSummary') : null,
      overview.steps > 0 && !(phone && citedCount > 0) ? t('thinking.derivationSteps', { count: overview.steps }) : null,
      citedCount > 0 ? t('thinking.derivationCited', { count: citedCount }) : null,
      filesMade > 0 ? t('thinking.files.summary', { count: filesMade }) : null,
    ]
      .filter(Boolean)
      .join(JOIN) ||
    (sourceCount > 0
      ? t('thinking.derivationSummaryWithSources', { count: sourceCount })
      : t('thinking.derivationSummary'))

  const worst = worstFinding(confidenceCheck)
  const status = headerStatus({
    isThinking,
    isWaiting,
    isInterrupted,
    isRecoveryPending,
    isStopped,
    endedAs,
    asksBack: answerAsksBack(answerText, citedCount),
    worst,
    nothingWorked: overview.nothingWorked,
  })
  const statusLabel: Record<HeaderStatus, string> = {
    live: answering ? t('thinking.working') : t('thinking.inProgress'),
    waiting: t('thinking.waiting'),
    recovering: t('thinking.recovering'),
    interrupted: t('thinking.interrupted'),
    stopped: t('thinking.stopped'),
    failed: t('thinking.failed'),
    handedOff: t('thinking.handedOff'),
    refused: t('thinking.refused'),
    askedBack: t('thinking.askedBack'),
    flagged: t('thinking.flagged'),
    done: t('thinking.done'),
  }
  const shimmer = status === 'live' && !answering
  const label = shimmer ? activity.text : summaryLabel
  const countParts = shimmer ? null : splitCount(summaryLabel)
  const labelKey = shimmer
    ? `live:${activityKey(activity)}`
    : countParts
      ? `summary:${countParts.before}#${countParts.after}`
      : `summary:${label}`
  const filesFailed = works.filter((work) => work.file && work.outcome === 'failed').length
  const pill = headerWarning(status, worst, { ...overview, files: filesFailed }, besideModelChange)
  const warning = pill && {
    ...pill,
    text: t(`thinking.derivationWarning.${pill.kind}`, { count: pill.count }),
    short: t(SHORT_WARNING[pill.kind], { count: pill.count }),
  }
  const phaseWord = statusLabel[status]
  const endingWord = status === 'live' || status === 'done' || status === 'flagged' ? null : statusLabel[status]

  const shownSeconds =
    !isThinking && answerDurationMs !== undefined
      ? Math.max(Math.floor(answerDurationMs / 1000), sawLive ? elapsedSeconds : 0)
      : elapsedSeconds
  const finishedIn = !isThinking && !isWaiting && answerDurationMs !== undefined
  const showElapsed =
    shownSeconds >= CLOCK_FROM_SECONDS && (finishedIn || (sawLive && (isWaiting || (isThinking && !answering))))

  const enter = reducedMotion ? motionInstant : motionQuick
  const leave = reducedMotion ? motionInstant : motionQuickExit
  const swap = {
    initial: { opacity: 0 },
    animate: { opacity: 1, transition: enter },
    exit: { opacity: 0, transition: leave },
  }
  const glide = reducedMotion ? motionInstant : motionMove
  const roll: RollMotion = {
    initial: { opacity: 0, y: ROLL_OFFSET },
    animate: { opacity: 1, y: 0, transition: enter },
    exit: { opacity: 0, y: `-${ROLL_OFFSET}`, transition: { ...leave, y: enter } },
  }

  const researched = overview.researched || (retrievalLedger?.length ?? 0) > 0
  if (
    isSettledAnswer(status) &&
    !researched &&
    works.length === 0 &&
    todos.length === 0 &&
    !escalationReason?.trim() &&
    !showTechnicalSteps
  ) {
    if (besidePrompt && status === 'done') return null
    return (
      <SettleFrame variant="no-research">
        <NoResearchLine status={status} warning={warning?.text} readOpenWork={overview.readOpenWork} />
      </SettleFrame>
    )
  }
  if (
    status === 'done' &&
    !worst &&
    overview.single &&
    works.length === 0 &&
    todos.length === 0 &&
    !showTechnicalSteps
  ) {
    if (overview.single.action.proposed && (besidePrompt || !isConnectorStep(overview.single.action))) return null
    return citationScope(<SingleStepLine step={overview.single} card={sourceCards[0]} />, 'single')
  }

  return citationScope(
    <div
      ref={panelRef}
      className={cn(
        '@container w-full rounded-surface transition-colors duration-quick ease-out motion-reduce:transition-none',
        open ? 'bg-desk' : 'bg-transparent'
      )}
    >
      <Collapsible open={open || opening} onOpenChange={handleOpenChange}>
        <CollapsibleTrigger asChild aria-controls={undefined /* no CollapsibleContent to name */}>
          {/* The trigger's name is the PHASE and the panel (`sr-only` below),
              not the visual line: the live activity phrase changes with every
              step, and a button whose name changes that often is re-read on
              every change, a queue of phrases already out of date. The
              phase is announced from a status outside the button. */}
          <button
            type="button"
            data-derivation-trigger
            className={cn(
              'group relative flex min-h-10 pointer-coarse:min-h-11 w-full cursor-pointer items-center gap-2 rounded-surface px-4 py-2 text-left @max-xs:px-3 transition-colors duration-snap ease-out motion-reduce:transition-none',
              FOCUS_RING_INSET
            )}
          >
            <span className="sr-only">
              {[phaseWord, summaryLabel, warning?.text].filter(Boolean).join(' · ')}
            </span>
            {/* `relative`: `popLayout` lifts the leaving icon and phrase out of
                the flow, positioned against this box. */}
            {/* One line in every state: the warning pill arrives at the
                settle, and a row that wrapped for it grew the header under
                the reader's eye. The label gives way (ellipsis) instead; the
                trigger's `sr-only` name above carries it whole. */}
            <span
              className="relative flex min-w-0 flex-nowrap items-center gap-x-2 @max-xs:gap-x-1.5"
              aria-hidden="true"
            >
              {/* Fixed icon slot, shared by every state: without it the text
                  starts at a different x whenever the status changes, and the
                  row visibly jumps at the moment the reader looks at it. */}
              <AnimatePresence mode="popLayout" initial={false}>
                <StatusIcon key={status} status={status} t={t} enter={enter} leave={leave} />
              </AnimatePresence>
              {/* The label rolls (old one up and out, new one up from below,
                  `popLayout`): `wait` left the header blank for frames, and two
                  phrases at one origin read as one word („Fertigtung"). Its box
                  opens to the new width. Keyed by the WORDS: a new count rolls
                  only the digits (`RollingCount`). */}
              <WidthGlide glideKey={labelKey} transition={glide} className="relative max-w-[calc(100%-1.75rem)] min-w-0 overflow-y-clip @max-xs:max-w-[calc(100%-1.625rem)]">
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span
                    key={labelKey}
                    data-derivation-label
                    className={cn(
                      'block truncate text-sm font-medium @max-xs:text-[13px]/5',
                      shimmer
                        ? undefined
                        : 'text-muted-foreground group-hover:text-foreground group-data-[state=open]:text-foreground transition-colors duration-quick ease-out motion-reduce:transition-none'
                    )}
                    {...roll}
                  >
                    {/* The one ambient loop before the answer: the shimmer, on an
                        inner element that moves by transform only, since the
                        roll owns this span's opacity. */}
                    {shimmer ? (
                      <span className={cn('flex min-w-0 items-center gap-1.5', activity.connectorCall && 'pl-0.5')}>
                        {activity.connectorCall && <StepIcon action={activity.connectorCall} className="size-4" />}
                        <ShimmerText className="block min-w-0">{label}</ShimmerText>
                      </span>
                    ) : countParts ? (
                      <>
                        {countParts.before}
                        <RollingCount value={countParts.count} after={countParts.after} roll={roll} />
                      </>
                    ) : (
                      label
                    )}
                  </motion.span>
                </AnimatePresence>
              </WidthGlide>
              {warning && (
                <span
                  data-testid="derivation-warning"
                  className="bg-card text-foreground inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-px text-[13px] font-medium"
                >
                  {warning.kind !== 'open' ? (
                    <TriangleAlert aria-hidden strokeWidth={2.4} className="size-3" />
                  ) : (
                    <Circle aria-hidden strokeWidth={2.4} className="size-3" />
                  )}
                  <span className="@sm:hidden">{warning.short}</span>
                  <span className="hidden @sm:inline">{warning.text}</span>
                </span>
              )}
            </span>

            {/* No box: a part that comes, goes or rolls stands left of the ones that stay. */}
            <span className="contents" aria-hidden="true">
              {/* Beside the activity once the PANEL (a container query, not `sm:`)
                  is 28rem wide: at 390 px the label read „Such…" (Herleitung
                  audit, 2026-09). From the answer's first word the label IS the
                  summary, and this slot stays empty. */}
              <WidthGlide glideKey={summaryLabel} transition={glide} className="relative hidden shrink-0 overflow-y-clip empty:hidden @md:block">
                <AnimatePresence mode="popLayout" initial={false}>
                  {shimmer && (
                    <motion.span
                      key={`summary:${summaryLabel}`}
                      data-derivation-summary
                      className="block text-xs whitespace-nowrap text-muted-foreground"
                      {...swap}
                    >
                      {summaryLabel}
                    </motion.span>
                  )}
                </AnimatePresence>
              </WidthGlide>
              {/* The ending word rolls like the label beside it. `wait` left
                  the slot empty for the whole exit before the next word came. */}
              <span className="relative shrink-0 overflow-y-clip empty:hidden">
                <AnimatePresence mode="popLayout" initial={false}>
                  {endingWord && (
                    <motion.span key={endingWord} className="block text-xs font-medium text-muted-foreground" {...roll}>
                      {endingWord}
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground transition-transform duration-quick ease-out -rotate-90 group-data-[state=open]:rotate-0 motion-reduce:transition-none" />
              {(isThinking || isWaiting || (finishedIn && showElapsed)) && (
                <span
                  data-derivation-elapsed
                  className={cn(
                    'w-[4ch] shrink-0 text-left text-xs font-medium tabular-nums text-muted-foreground',
                    finishedIn && 'hidden @sm:block'
                  )}
                >
                  <AnimatePresence initial={false}>
                    {showElapsed && (
                      <motion.span key="elapsed" className="block" {...swap}>
                        {formatElapsed(shownSeconds)}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </span>
              )}
            </span>
          </button>
        </CollapsibleTrigger>

        {/* Expanded content. It fades in (no height: growing it laid the page
            out on every frame while the graph inside was still mounting, 300–
            417 ms frame gaps on a phone, Herleitung audit 2026-09). It leaves
            with height and opacity together on the exit easing; instant under
            reduced motion. `overflow-hidden` so the collapse clips. */}
        <AnimatePresence initial={false} custom={reducedMotion}>
          {open && (
            <motion.div
              key="derivation-content"
              custom={reducedMotion}
              variants={contentVariants}
              initial="hidden"
              animate="shown"
              exit="leave"
              className="overflow-hidden [overflow-anchor:none]"
            >
              <SlideBelowScope.Provider value={settleBlocks}>
              <div ref={blocksRef} className="relative">
                  {todos.length > 0 && !todosPinned && (
                    <TodoList todos={todos} live={false} className="border-base border-t px-4 pb-3 pt-3" />
                  )}
                  {worst && <ContradictedStatements findings={worst.findings} />}
                  <div className="border-base border-t px-2 pb-3 pt-3 sm:px-4">
                    <ReasoningFlow
                      steps={steps}
                      userQuestion={userQuestion}
                      answerConfidence={answerConfidence}
                      citations={citations}
                      escalationReason={escalationReason}
                      retrievalLedger={retrievalLedger}
                      live={isThinking}
                      sourceCards={sourceCards}
                      works={works}
                    />
                  </div>

                  {/* The subagents the turn ran (AG-UI 1.0 SUBAGENT_*), nested; nothing without one. */}
                  <SubagentGroups steps={steps} className="border-base border-t px-4 pb-3 pt-3" />

                  {/* Executed steps — what actually ran, as compact chips, under
                      the graph; a running one breathes. */}
                  {executedSteps.length > 0 && (
                    <div className="border-base flex flex-col gap-2 border-t px-4 pb-3 pt-3">
                      <SectionLabel>{t('thinking.executedSteps')}</SectionLabel>
                      <div className="flex flex-wrap gap-1.5">
                        {executedSteps.map((s) => (
                          <span
                            key={s.key}
                            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-control bg-secondary px-2.5 py-1 text-xs font-medium text-muted-foreground"
                          >
                            {s.running && (
                              <span
                                aria-hidden="true"
                                className="size-1.5 animate-caret-breathe rounded-full bg-brand motion-reduce:animate-none"
                              />
                            )}
                            {/* A skill with no authored title is named by its bare
                                `/identifier`, so the identifier half renders
                                `font-mono` — the same way `SkillsUsedDisclosure`
                                writes it under the finished answer. One label
                                authority, one appearance. */}
                            {s.mono ? (
                              <>
                                {s.prefix && <span>{s.prefix}</span>}
                                <span className="font-mono">{s.mono}</span>
                              </>
                            ) : (
                              s.label
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

              </div>
              </SlideBelowScope.Provider>
            </motion.div>
          )}
        </AnimatePresence>
      </Collapsible>

      <AnimatePresence initial={false}>
        {todosPinned && (
          <HeightArrival key="todos" testId="thinking-todos">
            <TodoList todos={todos} live={isThinking} className="px-4 pb-3 pt-1.5" />
          </HeightArrival>
        )}
      </AnimatePresence>

      {/* The phase, said politely and at most every few seconds — outside the
          button, on a region mounted with the panel. A settled or stopped turn
          is said by the thread (`ChatArea`), once, with the answer's gist. */}
      <span className="sr-only" role="status" aria-live="polite">
        {spokenPhase}
      </span>

      {/* Mid-turn drop notice: a silent reconnect can leave a turn without any
          response. The collapsed header only shows a muted "Interrupted" chip,
          which does not tell the user what to do — so surface a compact,
          always-visible line (protocol-robustness item 4). While recovery is
          still in flight (FIX 3) show a calm "checking for a finished answer"
          line; only once recovery has settled with nothing found do we prompt
          a resend. */}
      <AnimatePresence initial={false}>
        {isInterrupted && (
          <HeightArrival key="interrupted" testId="thinking-interrupted">
            <InterruptionNotice
              recovering={isRecoveryPending}
              restarted={restarted}
              onContinue={onContinue}
              enter={enter}
              leave={leave}
            />
          </HeightArrival>
        )}
      </AnimatePresence>
    </div>,
    'panel'
  )
}

export const ChatThinking = memo(ChatThinkingView)
