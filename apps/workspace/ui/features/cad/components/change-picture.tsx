'use client'

import { useMemo, useState, type JSX, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { WRAPPING_LABEL } from '@/components/ui/control-height'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadChangeRow } from '@/lib/cad/wire'
import { CLAUSE_JOIN, formatCount } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ChangeSelection } from '../hooks/use-change-selection'
import { useElementWords, type ElementWords } from '../hooks/use-element-words'
import { usePointAt, usePointed } from '../hooks/pointed-elements'
import { canTakeOut, decisionOf, unlikeBy, unlikeOthers, type ChangeOnCard } from '../lib/change-decision'
import { summarize, writtenFields } from '../lib/change-table'
import { layerChange } from '../lib/composites'
import { sameElement, wordsAtElements } from '../lib/plan-labels'
import type { PlanShape, StoryPlan as Plan } from '../lib/plan-shapes'
import type { PlanTone } from '../lib/plan-tones'
import type { PlanElement } from './plan-presses'
import { StoryPicture, type StoryView } from './story-picture'
import { WallLayers } from './wall-layers'

type Change = 'changes' | 'removed' | 'added'
type Told = 'deleted' | 'demolished' | 'added'

function changeOf(shape: PlanShape, row: CadChangeRow | undefined): Change {
  if (shape.role === 'demolished' || row?.action === 'delete') return 'removed'
  return shape.role === 'new' || row?.action === 'create' ? 'added' : 'changes'
}

/** The change as a drawing: the story with its elements to press, and a wall's layers before and after. */
export function ChangePicture({
  change,
  selection,
  action,
}: {
  change: ChangeOnCard
  selection?: ChangeSelection
  /** Beside the plan, to see the same in the CAD program. */
  action?: ReactNode
}): JSX.Element | null {
  const { plans, composites, revertedBy } = decisionOf(change)
  const rows = selection?.kept ?? change.changes
  const layers = useMemo(() => layerChange(rows, composites), [rows, composites])
  const [chosen, setChosen] = useState(0)
  const [view, setView] = useState<StoryView | null>(null)
  const plan = plans[chosen] ?? plans[0]
  if (!plan && !layers) return null
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {plans.length > 1 && (
        <Stories plans={plans} rows={rows} chosen={plans.indexOf(plan)} onChoose={setChosen} />
      )}
      {plan && (
        <ChangePlan
          key={plan.story}
          change={change}
          plan={plan}
          selection={selection}
          view={view}
          onView={setView}
          action={action}
        />
      )}
      {layers && revertedBy === null && change.status !== 'refused' && <WallLayers change={layers} />}
    </div>
  )
}

function Stories({
  plans,
  rows,
  chosen,
  onChoose,
}: {
  plans: readonly Plan[]
  rows: readonly CadChangeRow[]
  chosen: number
  onChoose: (index: number) => void
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={t('plan.stories')}>
      {plans.map(({ story, storyName }, index) => {
        const { elements } = summarize(rows.filter((row) => row.story === story))
        return (
          <Button
            key={index}
            type="button"
            variant={index === chosen ? 'secondary' : 'ghost'}
            size="sm"
            aria-pressed={index === chosen}
            onClick={() => onChoose(index)}
            data-attr="cad-plan-story"
          >
            {storyName ?? t('table.story', { index: story ?? 0 })}
            <span className="tabular-nums">{formatCount(elements, locale)}</span>
          </Button>
        )
      })}
    </div>
  )
}

function ChangePlan({
  change,
  plan,
  selection,
  view,
  onView,
  action,
}: {
  change: ChangeOnCard
  plan: Plan
  selection?: ChangeSelection
  view: StoryView | null
  onView: (view: StoryView) => void
  action?: ReactNode
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const { status, changes, id, outcome } = change
  const { revertedBy, unconfirmed, conflicts } = decisionOf(change)
  const unlike = useMemo(() => new Set(unlikeOthers(change)), [change])
  const unlikeHere = useMemo(() => new Set([...unlike].map(sameElement)), [unlike])
  const [resting, setResting] = useState<string | null>(null)
  const pointed = usePointed(id)
  const pointAt = usePointAt(id)
  const painted = useMemo(() => words.surfaces(writtenFields(changes)), [changes, words])

  const rowOf = useMemo(
    () => new Map(changes.flatMap((row) => (row.guid ? [[sameElement(row.guid), row] as const] : []))),
    [changes]
  )
  const atElements = useMemo(
    () =>
      wordsAtElements(
        changes,
        (row) => words.pair(row.before, row.after, row.field).after
      ),
    [changes, words]
  )
  const elements = useMemo(
    () =>
      selection
        ? tickable(changes, selection.without, words, atElements, t('table.noId'))
        : undefined,
    [atElements, changes, selection, t, words]
  )
  const confirmed = useMemo(() => {
    if (status !== 'applied' || revertedBy) return undefined
    if (!unconfirmed && (outcome?.unverified ?? 0) > 0) return undefined
    const missing = new Set(unconfirmed?.map(sameElement))
    return new Set([...rowOf.keys()].filter((guid) => !missing.has(guid)))
  }, [outcome, revertedBy, rowOf, status, unconfirmed])

  const conflicting = new Set(conflicts.flatMap(({ guid }) => (guid ? [sameElement(guid)] : [])))
  const toneOf = (shape: PlanShape): PlanTone | null => {
    if (shape.role === 'context') return null
    const guid = shape.guid ? sameElement(shape.guid) : null
    const row = guid ? rowOf.get(guid) : undefined
    if (status === 'refused' && guid && conflicting.has(guid)) return 'conflict'
    if (revertedBy || status === 'refused') return row ? 'quiet' : null
    const kept = guid === null || (elements?.get(guid)?.ticked ?? row !== undefined)
    if (!kept) return status === 'previewed' ? 'stays' : null
    const kind = changeOf(shape, row)
    if (kind === 'changes' && status === 'previewed' && guid && unlikeHere.has(guid)) return 'unlike'
    if (kind !== 'changes') return kind
    if (status !== 'applied') return painted ? 'plain' : kind
    if (confirmed && guid && !confirmed.has(guid)) return 'stays'
    return painted ? 'plain' : 'done'
  }
  const told = ((): Told | null => {
    const shape = plan.shapes.find((one) => ['removed', 'added'].includes(toneOf(one) ?? ''))
    if (!shape) return null
    return toneOf(shape) === 'added' ? 'added' : shape.role === 'demolished' ? 'demolished' : 'deleted'
  })()
  const unlikeWords = useMemo(() => {
    const count = unlike.size
    const told = unlikeBy(change, [...unlike])
    switch (told.by) {
      case 'value':
        return t('plan.unlikeBy.value', { count, value: words.pair(told.value, null, told.field).before })
      case 'field':
        return t('plan.unlikeBy.field', { count, field: words.field(told.field) })
      case 'name':
        return t('plan.unlikeBy.name', { count, example: told.example })
      default:
        return t(`plan.unlikeBy.${told.by}`, { count })
    }
  }, [change, t, unlike, words])
  const element = resting ? elements?.get(sameElement(resting)) : undefined
  const rest = (guid: string | null): void => {
    if (guid === resting) return
    setResting(guid)
    pointAt(guid ? [guid] : [])
  }

  return (
    <StoryPicture
        view={view}
        onView={onView}
        action={action}
        plan={plan}
        label={words.plan(plan)}
        toneOf={toneOf}
        words={revertedBy || status === 'refused' ? undefined : atElements}
        confirmed={confirmed}
        pointed={pointed}
        elements={elements}
        onToggle={(guid) =>
          selection?.set(
            changes.filter((row) => row.guid === guid),
            !elements?.get(sameElement(guid))?.ticked
          )
        }
        onRest={rest}
      >
        {status === 'previewed' && selection && (
          <>
          {element ? (
            <span className="text-foreground min-w-0 [overflow-wrap:anywhere]">{element.name}</span>
          ) : (
            <>
              {told && (
                <Key className={told === 'added' ? 'bg-(--data-series-8)' : 'bg-(--data-series-4)'}>
                  {t(`plan.${told}`)}
                </Key>
              )}
              {selection.takenOut === 0 && unlike.size > 0 && (
                <span className="flex min-w-0 flex-wrap items-center justify-center gap-x-1">
                  <Key className="border-info border-[1.5px]">
                    {unlikeWords}
                  </Key>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className={cn(WRAPPING_LABEL.sm, 'px-2')}
                    onClick={() =>
                      selection.set(changes.filter(({ guid }) => guid && unlike.has(guid)), false)
                    }
                    data-attr="cad-change-leave-out"
                  >
                    {t('plan.leaveOut')}
                  </Button>
                </span>
              )}
              {selection.takenOut > 0 && (
                <span className="flex min-w-0 flex-wrap items-center justify-center gap-x-1">
                  <Key className="border-muted-foreground border border-dashed">
                    {t('plan.stays', { count: selection.takenOut })}
                  </Key>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className={cn(WRAPPING_LABEL.sm, 'px-2')}
                    onClick={selection.restore}
                    data-attr="cad-change-take-all-in"
                  >
                    {t('plan.takeIn')}
                  </Button>
                </span>
              )}
            </>
          )}
          </>
        )}
      </StoryPicture>
  )
}

function Key({ className, children }: { className: string; children: string }): JSX.Element {
  return (
    <span className="flex min-w-0 items-center gap-1.5 [overflow-wrap:anywhere] tabular-nums">
      <span className={cn('h-2 w-3.5 shrink-0', className)} aria-hidden />
      {children}
    </span>
  )
}

function tickable(
  rows: readonly CadChangeRow[],
  without: ReadonlySet<string>,
  words: ElementWords,
  atElements: ReadonlyMap<string, readonly string[]>,
  unnamed: string
): Map<string, PlanElement> {
  return new Map(
    rows.filter(canTakeOut).map((row) => {
      const key = sameElement(row.guid)
      const { before } = words.pair(row.before, row.after, row.field)
      const value = atElements.get(key)?.join(' ') ?? (row.before === null ? null : before)
      const name = [row.elementId ?? unnamed, value].filter(Boolean).join(CLAUSE_JOIN)
      return [key, { guid: row.guid, name, ticked: !without.has(row.guid) }]
    })
  )
}
