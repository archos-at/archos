'use client'

import { useMemo, useState, type JSX, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { WRAPPING_LABEL } from '@/components/ui/control-height'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadChangeRow } from '@/lib/cad/wire'
import { CLAUSE_JOIN } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { ChangeSelection } from '../hooks/use-change-selection'
import { useStoryTurn } from '../hooks/use-story-turn'
import { useElementWords, type ElementWords } from '../hooks/use-element-words'
import { usePointAt, usePointed } from '../hooks/pointed-elements'
import { alsoChangedOf, canTakeOut, decisionOf, onlyNotesAreNew, unlikeBy, unlikeOthers, type ChangeOnCard, type Which } from '../lib/change-decision'
import { askedRows, readable, writtenFields } from '../lib/change-table'
import { changedStories } from '../lib/changed-stories'
import { layerChange } from '../lib/composites'
import { heightChanges } from '../lib/heights'
import { takenOf, valueNowOf } from '../lib/deviations'
import { sameElement, wordsAtElements } from '../lib/plan-labels'
import { onlyWhereItStays, type PlanShape, type StoryPlan as Plan } from '../lib/plan-shapes'
import type { PlanTone } from '../lib/plan-tones'
import { allStoriesOf, roomOf } from '../lib/space'
import type { PlanElement } from './plan-presses'
import { firstView, StoryPicture, type StoryView } from './story-picture'
import { StoryTabs } from './story-tabs'
import { HeightCuts } from './height-cuts'
import { WallLayers } from './wall-layers'

type Change = 'changes' | 'removed' | 'added'
type StoryPictureAction = (view: StoryView) => ReactNode

const MARKS = [
  { mark: 'left', ink: 'bg-(--data-series-4)', says: 'plan.left' },
  { mark: 'arrives', ink: 'bg-info', says: 'plan.arrives' },
  { mark: 'removed', ink: 'bg-(--data-series-4)', says: 'plan.deleted' },
  { mark: 'added', ink: 'bg-(--data-series-8)', says: 'plan.added' },
] as const

/** What is new has no guid until Archicad has made it. */
function changeOf(guid: string | null, row: CadChangeRow | undefined): Change {
  if (row?.action === 'delete') return 'removed'
  return guid === null ? 'added' : 'changes'
}

export const hasPicture = (change: ChangeOnCard, rows: readonly CadChangeRow[] = change.changes): boolean => {
  const { plan, composites } = decisionOf(change)
  return plan !== null || layerChange(rows, composites) !== null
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
  action?: StoryPictureAction
}): JSX.Element | null {
  const { plan, composites, revertedBy } = decisionOf(change)
  const rows = selection?.kept ?? change.changes
  const layers = useMemo(() => layerChange(rows, composites), [rows, composites])
  const heights = useMemo(
    () => (plan ? heightChanges([plan, ...(change.picture?.furtherPlans ?? [])], rows) : []),
    [change.picture, plan, rows]
  )
  if (!plan && !layers) return null
  const isTold = revertedBy === null && change.status !== 'refused'
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {plan && <ChangePlan change={change} plan={plan} selection={selection} action={action} />}
      {isTold && <HeightCuts changes={heights} />}
      {layers && isTold && <WallLayers change={layers} proposed={change.status === 'previewed'} />}
    </div>
  )
}

function ChangePlan({
  change,
  plan: busiest,
  selection,
  action,
}: {
  change: ChangeOnCard
  plan: Plan
  selection?: ChangeSelection
  action?: StoryPictureAction
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const { locale } = useLocale()
  const { status, id } = change
  const changes = useMemo(() => askedRows(change.changes), [change.changes])
  const { revertedBy, conflicts } = decisionOf(change)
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
  const now = useMemo(() => valueNowOf(change), [change])
  const atElements = useMemo(
    () =>
      wordsAtElements(
        readable(changes),
        (row) => words.pair(row.before, now(row), row.field).after
      ),
    [changes, now, words]
  )
  const elements = useMemo(
    () =>
      selection
        ? tickable(changes, selection.without, words, atElements, t('table.noId'))
        : undefined,
    [atElements, changes, selection, t, words]
  )
  const taken = useMemo(() => takenOf(change), [change])
  const confirmed = useMemo(
    () =>
      status === 'applied' && !revertedBy && taken.known
        ? new Set([...rowOf.keys()].filter((guid) => !taken.not.has(guid)))
        : undefined,
    [revertedBy, rowOf, status, taken]
  )

  const conflicting = new Set(conflicts.flatMap(({ guid }) => (guid ? [sameElement(guid)] : [])))
  const toLookAt = (): ReadonlySet<string> => {
    if (status === 'refused') return conflicting
    return status === 'previewed' || revertedBy ? new Set() : taken.not
  }
  const settled = status !== 'previewed' && status !== 'applying'
  const unexpected = useMemo(() => (settled && !revertedBy ? alsoChangedOf(change).unexpected : []), [change, revertedBy, settled])
  const unannounced = useMemo(() => new Set(unexpected.flatMap(({ guid }) => (guid ? [sameElement(guid)] : []))), [unexpected])
  const stories = changedStories(change, selection?.kept, { elements: toLookAt(), stories: new Set(unexpected.map(({ story }) => story)) }).filter(
    (one) => one.plan !== null || one.elements > 0
  )
  const [chosen, setChosen] = useState<{ story: number | null; settled: boolean } | null>(null)
  const chosenStory = stories.find(({ story }) => story === chosen?.story)
  const problemStory = settled ? stories.find(({ needsALook, plan }) => needsALook && plan) : undefined
  const together = useMemo(
    () =>
      allStoriesOf(
        [busiest, ...(change.picture?.furtherPlans ?? [])],
        ({ role, guid }) => role !== 'context' || (guid !== null && unannounced.has(sameElement(guid)))
      ),
    [busiest, change.picture, unannounced]
  )
  const isToldTogether = useMemo(() => together !== null && firstView(together, atElements) === 'space', [atElements, together])
  const wantsAll = chosen ? chosen.story === null : isToldTogether
  const showsAll = together !== null && stories.length > 1 && wantsAll && (chosen?.settled === settled || !problemStory)
  const shownStory = showsAll ? undefined : chosen?.settled === settled ? (chosenStory ?? problemStory) : (problemStory ?? chosenStory)
  const undrawn = showsAll && status !== 'previewed' ? stories.filter((one) => one.plan === null) : []
  const notDrawn = shownStory?.plan === null ? shownStory : null
  const plan = showsAll ? together : (shownStory?.plan ?? busiest)
  const room = useMemo(
    () => roomOf([busiest, ...(change.picture?.furtherPlans ?? []), ...(together ? [together] : [])].filter(({ shapes }) => shapes.length > 0)),
    [busiest, change.picture, together]
  )
  const turn = useStoryTurn(notDrawn ? notDrawn.story : plan.story, !notDrawn)
  const toneOf = (shape: PlanShape): PlanTone | null => {
    if (shape.guid && unannounced.has(sameElement(shape.guid))) return 'conflict'
    if (shape.role === 'context') return null
    if (shape.role === 'left') return 'removed'
    const guid = shape.guid ? sameElement(shape.guid) : null
    const row = guid ? rowOf.get(guid) : undefined
    if (status === 'refused' && guid && conflicting.has(guid)) return 'conflict'
    if (revertedBy || status === 'refused') return row ? 'quiet' : null
    const kept = guid === null || (elements?.get(guid)?.ticked ?? row !== undefined)
    if (!kept) return status === 'previewed' ? 'stays' : null
    const kind = changeOf(guid, row)
    if (kind === 'changes' && status === 'previewed' && guid && unlikeHere.has(guid)) return 'unlike'
    if (kind !== 'changes') return kind
    if (status !== 'applied') return painted ? 'plain' : kind
    if (guid && taken.not.has(guid)) return 'stays'
    if (painted) return 'plain'
    return taken.known ? 'done' : 'changes'
  }
  const drawn = useMemo(() => {
    const goesNowhere = Boolean(revertedBy) || status === 'refused'
    const stays = (guid: string): boolean => goesNowhere || elements?.get(sameElement(guid))?.ticked === false
    const shapes = onlyWhereItStays(plan.shapes, stays)
    const hasLeft = ({ role, leftBy }: PlanShape): boolean => role === 'left' && leftBy !== undefined && confirmed?.has(sameElement(leftBy)) === true
    return { ...plan, shapes: shapes.filter((shape) => !hasLeft(shape)) }
  }, [confirmed, elements, plan, revertedBy, status])
  const marks = new Set<PlanTone | 'left' | 'arrives' | null>(drawn.shapes.map((shape) => (shape.role === 'left' ? 'left' : toneOf(shape))))
  if (marks.has('left') && marks.has('changes')) marks.add('arrives')
  const unlikeWords = useMemo(() => {
    const count = unlike.size
    const told = unlikeBy(change, [...unlike])
    const whichWords = ({ names, more, part }: Which): string =>
      [[names.join(', '), more > 0 && t('plan.moreNamed', { count: more })].filter(Boolean).join(' '), part].filter(Boolean).join(CLAUSE_JOIN)
    const withWhich = (unlike: string, which: Which): string => (whichWords(which) ? t('plan.unlikeWhich', { unlike, which: whichWords(which) }) : unlike)
    switch (told.by) {
      case 'values':
        return t('plan.unlikeBy.values', {
          count,
          others: told.others,
          field: words.field(told.field),
          values: new Intl.ListFormat(locale).format(
            told.values.map(({ value, which }) => {
              const said = words.pair(value, null, told.field).before
              return whichWords(which) ? `${said} (${whichWords(which)})` : said
            })
          ),
        })
      case 'field':
        return withWhich(t('plan.unlikeBy.field', { count, others: told.others, field: words.field(told.field) }), told.which)
      case 'part':
        return t('plan.unlikeBy.part', { count, part: told.part })
      case 'name':
        return t('plan.unlikeBy.name', { count, example: told.example })
      default:
        return withWhich(t(`plan.unlikeBy.${told.by}`, { count }), told.which)
    }
  }, [change, locale, t, unlike, words])
  const notDrawnNames = notDrawn && namesOn(askedRows(selection?.kept ?? changes), notDrawn.story, (count) => t('plan.moreNamed', { count }))
  const element = resting ? elements?.get(sameElement(resting)) : undefined
  const rest = (guid: string | null): void => {
    if (guid === resting) return
    setResting(guid)
    pointAt(guid ? [guid] : [])
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {stories.length > 1 && (showsAll || plan.story !== null) && (
        <StoryTabs
          stories={stories}
          all={together !== null}
          shown={notDrawn?.story ?? plan.story}
          onShow={(story) => {
            rest(null)
            if (!notDrawn) turn.leave()
            setChosen({ story, settled })
          }}
        />
      )}
      <div ref={turn.frame} className="relative min-w-0 data-gliding:[mask-image:linear-gradient(#000_calc(100%-1.5rem),transparent)]">
      {notDrawn ? (
        <>
        <div ref={turn.drawing} className="flex flex-col gap-1 py-1 text-sm" data-testid="cad-story-not-drawn">
          <p>{t('plan.notDrawn', { story: words.story(notDrawn), count: notDrawn.elements })}</p>
          {notDrawnNames && <p className="text-muted-foreground [overflow-wrap:anywhere]">{notDrawnNames}</p>}
        </div>
        <div className="mt-1.5 min-w-0">{action?.('plan')}</div>
        </>
      ) : (
      <StoryPicture
        key={plan.story}
        belongsTo={id}
        onlyInSpace={showsAll}
        opensIn={firstView(plan, atElements)}
        seenFrom={busiest}
        drawing={turn.drawing}
        room={room}
        action={action}
        plan={drawn}
        framedBy={plan.shapes}
        label={showsAll ? t('plan.allStories') : words.plan(plan)}
        toneOf={toneOf}
        words={revertedBy || status === 'refused' ? undefined : atElements}
        confirmed={showsAll ? undefined : confirmed}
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
        {undrawn.map((one) => (
          <span key={one.story} className="w-full text-center text-balance">
            {t('plan.missesHere', { story: words.story(one), count: one.elements })}
          </span>
        ))}
        {status === 'previewed' && selection && (
          <div className="grid min-h-[1lh] w-full" data-testid="cad-plan-legend">
            {element && (
              <span className="text-foreground col-start-1 row-start-1 min-w-0 self-start text-center [overflow-wrap:anywhere]">{element.name}</span>
            )}
            <div className={cn('col-start-1 row-start-1 flex min-w-0 flex-wrap items-center justify-center gap-x-[16px]', element && 'invisible')}>
              {MARKS.filter(({ mark }) => marks.has(mark)).map(({ mark, ink, says }) => (
                <Key key={mark} className={ink}>
                  {t(mark === 'added' && onlyNotesAreNew(changes) ? 'plan.annotated' : says)}
                </Key>
              ))}
              {selection.takenOut === 0 && marks.has('unlike') && (
                <span className="flex w-full min-w-0 flex-col items-start">
                  <Key className="border-info border-[1.5px]">
                    {unlikeWords}
                  </Key>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className={cn(WRAPPING_LABEL.sm, 'ml-3 px-2')}
                    onClick={() =>
                      selection.set(changes.filter(({ guid }) => guid && unlike.has(guid)), false)
                    }
                    data-attr="cad-change-leave-out"
                  >
                    {t('plan.leaveOut', { count: unlike.size })}
                  </Button>
                </span>
              )}
              {selection.takenOut > 0 && (
                <span className="flex min-w-0 flex-wrap items-center justify-center gap-x-1">
                  <Key className="border-muted-foreground border border-dashed">
                    {t('plan.stays', { count: selection.takenOut })}
                  </Key>
                  <TakeAllIn selection={selection}>{t('plan.takeIn')}</TakeAllIn>
                </span>
              )}
            </div>
          </div>
        )}
      </StoryPicture>
      )}
      </div>
    </div>
  )
}

export function TakeAllIn({ selection, children }: { selection: ChangeSelection; children: string }): JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn(WRAPPING_LABEL.sm, 'px-2')}
      onClick={selection.restore}
      data-attr="cad-change-take-all-in"
    >
      {children}
    </Button>
  )
}

function Key({ className, children }: { className: string; children: string }): JSX.Element {
  return (
    <span className="flex min-w-0 items-start gap-1.5 [overflow-wrap:anywhere] tabular-nums">
      <span className={cn('mt-1 h-2 w-3.5 shrink-0', className)} aria-hidden />
      {children}
    </span>
  )
}

const NAMED_AT_MOST = 6

function namesOn(rows: readonly CadChangeRow[], story: number, more: (count: number) => string): string {
  const names = [...new Set(rows.flatMap((row) => (row.story === story && row.elementId ? [row.elementId] : [])))]
  const left = names.length - NAMED_AT_MOST
  return [names.slice(0, left === 1 ? names.length : NAMED_AT_MOST).join(', '), left > 1 && more(left)].filter(Boolean).join(' ')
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
