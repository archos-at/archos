'use client'

import { useMemo, useRef, useState, type JSX, type ReactNode, type RefObject } from 'react'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { MODEL_CONTENT } from '@/lib/analytics/posthog-config'
import { cadCopy } from '@/i18n/namespaces/cad'
import { useGlide } from '../hooks/use-glide'
import { useHeldInPlace } from '../hooks/use-held-in-place'
import type { StoryPlan as Plan } from '../lib/plan-shapes'
import { bestYaw, hasHeights, stageOf } from '../lib/space'
import { StoryPlan, type StoryPlanProps } from './story-plan'
import { StorySpace } from './story-space'

export type StoryView = 'plan' | 'space'

const READ_IN_PLAN: ReadonlySet<string> = new Set(['Zone', 'Door', 'Slab', 'Label'])

/** What gets a value of its own is read where it is written; walls, columns and windows are known by where they stand in the building; doors, rooms and what moves by the plan around them. */
export function firstView(plan: Plan, words?: StoryPlanProps['words']): StoryView {
  const told = plan.shapes.filter(({ role }) => role !== 'context')
  if (words?.size || told.some(({ leftBy, type, height }) => leftBy !== undefined || (type === 'Wall' && height === undefined))) return 'plan'
  const standing = told.filter(({ type, height }) => height !== undefined && !READ_IN_PLAN.has(type))
  return told.length > 0 && standing.length * 2 >= told.length ? 'space' : 'plan'
}

const chosenViews = new Map<string, StoryView>()

/** The story as a plan or in space, with one switch between the two. */
export function StoryPicture({
  belongsTo,
  action,
  drawing,
  onlyInSpace = false,
  opensIn,
  seenFrom,
  ...picture
}: StoryPlanProps & {
  belongsTo: string
  drawing?: RefObject<HTMLDivElement | null>
  onlyInSpace?: boolean
  opensIn?: StoryView
  seenFrom?: Plan
  /** Beside the switch. A view in space takes a large model long, so it is only named once the person chose it. */
  action?: (view: StoryView) => ReactNode
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { plan } = picture
  const [view, setView] = useState<StoryView>(() => onlyInSpace ? 'space' : chosenViews.get(belongsTo) ?? opensIn ?? firstView(plan, picture.words))
  const rises = hasHeights(plan)
  const risen = useGlide(view === 'space' ? 1 : 0)
  const controls = useRef<HTMLDivElement>(null)
  const { hold } = useHeldInPlace(controls, risen.value)
  const yaw = useGlide(useMemo(() => (rises ? bestYaw(seenFrom ?? plan, stageOf(seenFrom ?? plan)) : 0), [plan, rises, seenFrom]))
  if (!rises)
    return (
      <div className="flex min-w-0 flex-col gap-1.5" data-testid="cad-story-picture" {...MODEL_CONTENT}>
        <div ref={drawing} className="min-w-0">
          <StoryPlan {...picture} />
        </div>
        {action?.('plan')}
      </div>
    )
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid="cad-story-picture" {...MODEL_CONTENT}>
      <div ref={drawing} className="min-w-0">
        {view === 'plan' && risen.value === 0 ? (
          <StoryPlan {...picture} />
        ) : (
          <StorySpace {...picture} yaw={yaw} risen={risen.value} />
        )}
      </div>
      <div ref={controls} className="flex min-w-0 flex-wrap items-center justify-between gap-x-1 gap-y-2">
      <div className="min-w-0 grow basis-[8.5rem]">{action?.(chosenViews.get(belongsTo) ?? 'plan')}</div>
      {!onlyInSpace && <ToggleGroup
        type="single"
        segmented
        className="flex-wrap"
        aria-label={t('plan.view')}
        value={view}
        onValueChange={(next) => {
          if (next !== 'plan' && next !== 'space') return
          hold(next === 'space' ? 1 : 0)
          setView(next)
          chosenViews.set(belongsTo, next)
          risen.to(next === 'space' ? 1 : 0)
        }}
      >
        <ToggleGroupItem value="plan" size="sm" className="px-[10px] text-xs max-sm:px-[7px]" data-attr="cad-view-plan">
          {t('plan.flat')}
        </ToggleGroupItem>
        <ToggleGroupItem value="space" size="sm" className="px-[10px] text-xs max-sm:px-[7px]" data-attr="cad-view-space">
          {t('plan.space')}
        </ToggleGroupItem>
      </ToggleGroup>}
      </div>
    </div>
  )
}
