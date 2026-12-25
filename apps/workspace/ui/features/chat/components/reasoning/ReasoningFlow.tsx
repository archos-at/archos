'use client'

import { type FC, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { useLayoutStore } from '@/features/layout/store'
import { TechnicalSteps } from './TechnicalSteps'
import { LookStepRows } from './LookStepRow'
import {
  placedLookIds,
  roundGist,
  withActionRounds,
  workRounds,
  type LinkSelection,
} from '../../lib/work-list'
import { deriveTraceLanes } from '../../lib/trace-lanes'
import { buildCitationModel } from '../../lib/citations'
import { retrievalRounds } from '../../lib/retrieval-rounds'
import { ChevronsUpDown } from 'lucide-react'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { cn } from '@/lib/utils'
import { FALLBACK_W, GUTTER, SHEET_EDGE, measuredFanWidth, planFan, sheetRoom } from './flow/flow-layout'
import { defaultFoldedRounds, SpineFolding, GraphInteraction } from './flow/round-kind'
import { buildGraph } from './flow/build-graph'
import { FlowInner } from './flow/flow-inner'
import { ReasoningFlowProps } from './flow/reasoning-flow-props'

export const ReasoningFlow: FC<ReasoningFlowProps> = (props) => {
  const {
    steps,
    userQuestion,
    answerConfidence,
    citations,
    escalationReason,
    retrievalLedger,
    live,
    sourceCards,
    works,
  } = props
  const t = useTranslations(chatCopy)
  const showTechnicalReasoning = useLayoutStore((s) => s.showTechnicalReasoning)
  const containerRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useLayoutEffect(() => {
    const el = containerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const measure = () => setWidth((previous) => measuredFanWidth(previous, el.clientWidth))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const cards = useMemo(
    () => sourceCards ?? buildCitationModel({ traceLanes: deriveTraceLanes(steps), citations }),
    [sourceCards, steps, citations]
  )
  const layout = useMemo(() => planFan(sheetRoom(width || FALLBACK_W), cards.length), [width, cards.length])

  const [foldOverrides, setFoldOverrides] = useState<ReadonlyMap<number, boolean>>(new Map())
  const rounds = useMemo(() => withActionRounds(retrievalRounds(steps), steps, live), [steps, live])
  const roundCount = rounds.length
  const unplacedSteps = useMemo(() => {
    const placed = placedLookIds(workRounds(steps, live))
    return placed.size === 0
      ? steps
      : steps.filter((step) => !(step.kind === 'look' && placed.has(step.id)))
  }, [steps, live])
  const roundCountRef = useRef(roundCount)
  useEffect(() => {
    roundCountRef.current = roundCount
  }, [roundCount])
  const toggleFold = useCallback(
    (index: number) =>
      setFoldOverrides((prev) => {
        const next = new Map(prev)
        next.set(index, !(prev.get(index) ?? defaultFoldedRounds(roundCountRef.current).has(index)))
        return next
      }),
    []
  )
  const folding = useMemo<SpineFolding>(() => {
    const byDefault = defaultFoldedRounds(roundCount)
    const folded = new Set<number>()
    for (let i = 0; i < roundCount; i++) {
      if (foldOverrides.get(i) ?? byDefault.has(i)) folded.add(i)
    }
    return { folded, onToggle: toggleFold }
  }, [foldOverrides, roundCount, toggleFold])

  const [selection, setSelection] = useState<LinkSelection | null>(null)
  const [openFolds, setOpenFolds] = useState<ReadonlySet<string>>(new Set())
  const toggleOpenFold = useCallback(
    (key: string) =>
      setOpenFolds((prev) => {
        const next = new Set(prev)
        if (!next.delete(key)) next.add(key)
        return next
      }),
    []
  )
  const [everyStep, setEveryStep] = useState(false)
  const [openSteps, setOpenSteps] = useState<ReadonlySet<number>>(new Set())
  const setStepOpen = useCallback(
    (step: number, open: boolean) =>
      setOpenSteps((prev) => {
        const next = new Set(prev)
        if (open) next.add(step)
        else next.delete(step)
        return next
      }),
    []
  )
  const interaction = useMemo<GraphInteraction>(
    () => ({
      selection,
      onSelect: setSelection,
      openFolds,
      onToggleFold: toggleOpenFold,
      everyStep: everyStep || showTechnicalReasoning,
      openSteps,
      onStepOpenChange: setStepOpen,
    }),
    [selection, openFolds, toggleOpenFold, everyStep, showTechnicalReasoning, openSteps, setStepOpen]
  )

  const built = useMemo(
    () =>
      buildGraph(
        {
          steps,
          userQuestion,
          answerConfidence,
          citations,
          escalationReason,
          ...(retrievalLedger ? { retrievalLedger } : {}),
          live,
          ...(works ? { works } : {}),
        },
        t,
        layout,
        cards,
        folding,
        rounds,
        interaction
      ),
    [
      steps,
      userQuestion,
      answerConfidence,
      citations,
      escalationReason,
      retrievalLedger,
      live,
      works,
      t,
      layout,
      cards,
      folding,
      rounds,
      interaction,
    ]
  )

  return (
    <div ref={containerRef} className="flex w-full flex-col gap-3">
      <FlowInner built={built} layout={layout} live={live ?? false} />

      {!live && !showTechnicalReasoning && workRounds(steps).some((round) => roundGist(round).calls > 1) && (
        <button
          type="button"
          data-testid="reasoning-every-step"
          aria-pressed={everyStep}
          onClick={() => {
            setEveryStep(!everyStep)
            setOpenSteps(new Set())
            if (everyStep) setSelection(null)
          }}
          style={{ marginLeft: SHEET_EDGE + GUTTER }}
          className={cn(
            'text-muted-foreground hover:text-foreground -mx-1 inline-flex min-h-8 w-fit items-center gap-1.5 rounded-control px-1 text-xs transition-colors duration-snap ease-out pointer-coarse:min-h-11 motion-reduce:transition-none',
            FOCUS_RING
          )}
        >
          <ChevronsUpDown aria-hidden className="size-3.5" />
          {t(everyStep ? 'thinking.work.foldEveryStep' : 'thinking.work.openEveryStep')}
        </button>
      )}

      {/* Looks the graph's round nodes do not draw (ADR-0128): all of them in a turn
          from before the action step, none in one that has it. */}
      <LookStepRows steps={unplacedSteps} />

      {showTechnicalReasoning && steps.length > 0 && (
        <div className="border-base border-t pt-2">
          <TechnicalSteps steps={steps} t={t} />
        </div>
      )}
    </div>
  )
}
