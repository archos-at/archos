'use client'

import { useId, type JSX, type ReactNode } from 'react'
import { AlertTriangle, Calculator, EyeOff, Link2, PencilLine, Pin, Plus, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { WRAPPING_LABEL } from '@/components/ui/control-height'
import { FactLine } from '@/components/ui/fact-line'
import { StackedLabel } from '@/components/ui/stacked-label'
import { useModifierLabel } from '@/components/shell/shortcut-keys'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { formatCount } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useElementWords } from '../hooks/use-element-words'
import { useTakeBack, useTakingBack } from '../hooks/use-take-back'
import type { CadCaution } from '@/lib/cad/caution-wire'
import { type CadChangeRow, type CadConflict } from '@/lib/cad/wire'
import {
  alsoChangedOf,
  canTakeOut,
  decisionOf,
  unlikeBy,
  unlikeOthers,
  replacesFormula,
  type ChangeOnCard,
} from '../lib/change-decision'
import { elementsIn, guidKey, guidSet, isSettingOfAThing } from '@/lib/cad/change-selection'
import type { ChangeSelection } from '../hooks/use-change-selection'
import { askedRows, computedRows, doorsWithOneRoomName, onlyAfter, readable, saysNothing, writtenFields, writtenRows } from '../lib/change-table'
import { isToldByCuts, layerChange } from '../lib/composites'
import { keptTogether } from '../lib/values'
import { namedNotes, StepNotes, TriedSteps, UnrehearsedSteps } from './change-steps'
import { AppliedZones, ZonesLine } from './change-zones'
import { WrittenSettings, WrittenValues } from './written-values'

const NAMED_CONFLICTS = 4
const NAMED_TO_LEAVE_OUT = 2
const REVEAL = 'revealDepthFromSide'

/** What needs a look after the change, and the way back. */
export function AppliedReport({
  change,
  onChanged,
  nextStep,
}: {
  change: ChangeOnCard
  onChanged?: () => void | Promise<void>
  nextStep?: ReactNode
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const { revertible, revertedBy, stays, takeBack } = decisionOf(change)
  const { followed, moreOfTheChangedElements: own } = alsoChangedOf(change)
  const followedWords = useFollowedWords(followed)
  const answered = change.outcome?.answered ?? 0
  const takingBack = useTakingBack(change)
  if (revertedBy) return stays.length > 0 ? <Remains lead={t('change.stayed')} what={stays.map(words.field)} /> : null
  return (
    <div className="flex flex-col items-start gap-2 empty:hidden" data-card-part="report">
      {answered > 0 && (
        <FactLine icon={EyeOff} testId="cad-answered">
          {t(answered >= (change.outcome?.verified ?? 0) + (change.outcome?.unverified ?? 0) ? 'change.answered' : 'change.answeredPart')}
        </FactLine>
      )}
      {followed.length > 0 && (
        <FactLine icon={Link2} testId="cad-followed">
          {followedWords}
        </FactLine>
      )}
      {own.length > 0 && (
        <FactLine icon={PencilLine} testId="cad-own-changed">
          {t('change.ownChanged', { fields: words.adjusted(readable(own), elementsIn(change.changes)) })}
        </FactLine>
      )}
      <AppliedZones change={change} />
      {takeBack === 'not' && <FactLine icon={Pin} testId="cad-cannot-take-back">{t('change.cannotTakeBack')}</FactLine>}
      {(revertible || takingBack) && onChanged ? (
        <div className="flex flex-wrap items-start gap-2">
          <TakeBackButton change={change} working={takingBack} onChanged={onChanged} />
          {nextStep}
        </div>
      ) : (
        <>
          <UndoStep change={change} />
          {nextStep}
        </>
      )}
    </div>
  )
}

function useFollowedWords(followed: readonly CadChangeRow[]): string {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const count = elementsIn(followed)
  const elements = words.kinds(followed)
  if (followed.length === 0 || followed.some(({ field }) => field !== REVEAL)) return t('change.followed', { count, elements })
  const pairs = followed.map(({ before, after, field }) => words.pair(before, after, field))
  const [first] = pairs
  return pairs.every(({ before, after }) => before === first.before && after === first.after)
    ? t('change.followedDepth', { count, elements, ...first })
    : t('change.followedDepths', { count, elements })
}

interface Before {
  change: ChangeOnCard
  rows: readonly CadChangeRow[]
  selection?: ChangeSelection
}

export function WhatItWrites({ change, rows }: Before): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const { plan, composites } = decisionOf(change)
  const words = useElementWords()
  const asked = askedRows(rows)
  const computed = computedRows(rows)
  const total = elementsIn(rows)
  const toldAsSteps = new Set(change.unrehearsed.map(({ note }) => note))
  const written = writtenRows(readable(asked)).filter((row) => !(saysNothing(row) && toldAsSteps.has(row.field)))
  const ofElements = written.filter((row) => !isSettingOfAThing(row))
  const fields = [...new Set(written.map(({ field }) => words.field(field ?? '')))]
  const carried = change.picture?.carried ?? []
  const added = change.changes.flatMap(({ kept, type, elementId }) => (kept && type !== 'Composite' && elementId ? [elementId] : []))
  const cuts = layerChange(rows, composites)
  const unlike = plan && rows.length === change.changes.length ? unlikeOthers(change) : []
  const toldApart = new Set(unlike.length > 0 && unlikeBy(change, unlike).by === 'values' ? unlike : [])
  const isDrawn = change.status === 'previewed' && cuts !== null && isToldByCuts(readable(asked), cuts, toldApart)
  const surface = words.surfaces(writtenFields(asked)) ? onlyAfter(asked) : null
  return (
    <>
      {fields.length > 0 && !isDrawn && (surface === null ? (
        <>
          {ofElements.length > 0 && <WrittenValues rows={ofElements} total={elementsIn(ofElements)} />}
          <WrittenSettings rows={written.filter(isSettingOfAThing)} />
        </>
      ) : (
        <FactLine icon={PencilLine} testId="cad-written-fields">
          {t('change.paints', { fields: fields.join(', '), surface })}
        </FactLine>
      ))}
      {computed.length > 0 && (
        <FactLine icon={Calculator} testId="cad-computed">
          {t('change.computed', { fields: words.computed(computed, total) })}
        </FactLine>
      )}
      {carried.length > 0 && (
        <FactLine icon={Link2} testId="cad-carried">
          {t('change.carried', {
            count: carried.reduce((sum, one) => sum + one.count, 0),
            elements: new Intl.ListFormat(locale).format(carried.map((one) => words.count(one.type, one.count))),
          })}
        </FactLine>
      )}
      {added.length > 0 && (
        <FactLine icon={Plus} testId="cad-new-in-project">
          {t('change.newInProject', { names: added.join(', ') })}
        </FactLine>
      )}
    </>
  )
}

/** What a person should know before pressing the button. */
export function WhatToWeigh({ change, rows, selection }: Before): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const { takeBack, stays, zones } = decisionOf(change)
  const toldAbove = new Set(takeBack === 'partly' ? namedNotes(change) : [])
  const staysToo = stays.filter((one) => !toldAbove.has(one))
  const valuesRead = change.picture?.valuesRead
  const formulas = askedRows(rows).filter(replacesFormula).length
  return (
    <>
      {formulas > 0 && (
        <FactLine icon={AlertTriangle} tone="warning" testId="cad-replaces-formula">
          {t('change.replacesFormula', { count: formulas })}
        </FactLine>
      )}
      {doorsWithOneRoomName(rows).map(({ elementId, room }, index) => (
        <FactLine key={index} icon={AlertTriangle} tone="warning" testId="cad-door-one-room">
          {t('change.doorOneRoom', { door: elementId ?? t('types.Door'), room })}
        </FactLine>
      ))}
      {valuesRead && (
        <FactLine icon={EyeOff} tone="warning" testId="cad-values-read">
          {t('change.valuesRead', {
            read: formatCount(valuesRead.elements, locale),
            count: valuesRead.of,
            shown: formatCount(valuesRead.of, locale),
          })}
        </FactLine>
      )}
      <TriedSteps change={change} />
      <UnrehearsedSteps change={change} />
      {staysToo.length > 0 && (
        <Remains lead={t(takeBack === 'not' ? 'change.staysAll' : 'change.staysSome')} what={takeBack === 'not' ? [] : staysToo} />
      )}
      <ZonesLine says="change.zonesPlanned" zones={zones.planned} testId="cad-zones-planned" tone="default" />
      <Cautions cautions={change.cautions} rows={change.changes} selection={selection} />
    </>
  )
}

/** What the change runs into. Without any it says nothing: nobody has shown that nothing breaks. */
export function Cautions({
  cautions,
  rows = [],
  selection,
}: {
  cautions: readonly CadCaution[]
  rows?: readonly CadChangeRow[]
  selection?: ChangeSelection
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const lead = useId()
  if (cautions.length === 0) return null
  return (
    <div className="not-first:mt-1.5 flex flex-col gap-1" data-testid="cad-cautions">
      <p id={lead} className="text-meta text-muted-foreground">
        {t('change.cautions')}
      </p>
      <ul className="flex flex-col gap-1.5" aria-labelledby={lead}>
        {cautions.map((caution, index) => (
          <li key={index} className="flex min-w-0 flex-col items-start gap-0.5">
            <FactLine icon={AlertTriangle} tone="warning">
              {keptTogether(caution.text)}
            </FactLine>
            {selection && <LeaveOutNamed named={caution.elements} rows={rows} selection={selection} />}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function LeaveOutNamed({
  named,
  rows,
  selection,
  className = 'ml-4 px-2',
}: {
  named: readonly string[]
  rows: readonly CadChangeRow[]
  selection: ChangeSelection
  className?: string
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const keys = guidSet(named)
  const these = rows.filter((row) => canTakeOut(row) && keys.has(guidKey(row.guid)))
  if (these.length === 0) return null
  const names = [...new Map(these.map(({ guid, elementId }) => [guid, elementId])).values()]
  const isNamed = names.length <= NAMED_TO_LEAVE_OUT && names.every(Boolean)
  const out = these.every(({ guid }) => guid !== null && selection.without.has(guid))
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={cn(WRAPPING_LABEL.sm, className)}
      onClick={() => selection.set(these, out)}
      data-attr={out ? 'cad-change-take-in-named' : 'cad-change-leave-out-named'}
    >
      {isNamed
        ? t(out ? 'plan.takeInNamed' : 'plan.leaveOutNamed', { names: new Intl.ListFormat(locale).format(names.flatMap((name) => name ?? [])) })
        : t(out ? 'plan.takeIn' : 'plan.leaveOut', { count: names.length })}
    </Button>
  )
}

function Remains({ lead, what }: { lead: string; what: readonly string[] }): JSX.Element {
  return (
    <div className="flex flex-col gap-1" data-testid="cad-stays">
      <FactLine icon={Pin}>{lead}</FactLine>
      <StepNotes notes={what} />
    </div>
  )
}

export function Measured({ change }: { change: ChangeOnCard }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const verified = change.outcome?.verified ?? 0
  const total = verified + (change.outcome?.unverified ?? 0)
  const { leftOutByPerson } = decisionOf(change)
  return (
    <p className="text-sm tabular-nums">
      {t('change.verified', {
        verified: formatCount(verified, locale),
        total: formatCount(total, locale),
      })}
      {leftOutByPerson.length > 0 &&
        ` ${t('change.takenOut', { count: leftOutByPerson.length })}`}
    </p>
  )
}

function UndoStep({ change }: { change: ChangeOnCard }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const modifier = useModifierLabel()
  const keys = modifier === '⌘' ? '⌘Z' : `${modifier}+Z`
  const { following, updated } = decisionOf(change).zones
  const words = following.length + updated.length > 0 ? 'change.undoWithZones' : 'change.undo'
  if (!change.outcome || change.takeBack === 'not') return null
  return <FactLine icon={Undo2} testId="cad-undo-step">{change.outcome.undoName ? t(words, { keys }) : t('change.undoInSteps')}</FactLine>
}

function TakeBackButton({
  change,
  working,
  onChanged,
}: {
  change: ChangeOnCard
  working: boolean
  onChanged: () => void | Promise<void>
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { problem, refused, run } = useTakeBack(change, onChanged)
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-disabled={working || undefined}
        aria-busy={working || undefined}
        className={cn(WRAPPING_LABEL.sm, 'px-[12px] [overflow-wrap:anywhere] aria-disabled:cursor-default')}
        onClick={() => void run()}
        data-attr="cad-change-take-back"
      >
        <StackedLabel
          busy={working}
          idle={t('change.takeBack')}
          working={t('change.takingBack')}
        />
      </Button>
      <div role="status" className="flex flex-col gap-1 empty:hidden">
        {refused && (
          <>
            <p className="text-sm">{t('change.notTakenBack')}</p>
            <ConflictNames conflicts={decisionOf(refused).conflicts} />
          </>
        )}
        {problem && (
          <p className="text-sm">
            {t(problem === 'drift' ? 'change.notTakenBack' : `problems.${problem}`)}
          </p>
        )}
        {!working && (refused || problem === 'drift' || problem === 'not_revertible') && (
          <UndoStep change={change} />
        )}
      </div>
    </>
  )
}

export function ConflictNames({
  conflicts,
}: {
  conflicts: readonly CadConflict[]
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const names = [
    ...new Set(
      conflicts.map(
        ({ elementId, type }) => elementId ?? (type ? words.place(type, null) : t('table.noId'))
      )
    ),
  ]
  if (names.length === 0) return null
  const more = names.length - NAMED_CONFLICTS
  return (
    <FactLine icon={AlertTriangle} tone="warning" testId="cad-conflict-names">
      {t('change.conflicts', { names: names.slice(0, NAMED_CONFLICTS).join(', ') })}
      {more > 0 && ` ${t('change.moreConflicts', { count: more })}`}
    </FactLine>
  )
}

export function ConflictList({
  conflicts,
}: {
  conflicts: readonly CadConflict[]
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  if (conflicts.length === 0) return null
  const more = conflicts.length - NAMED_CONFLICTS
  return (
    <ul className="flex flex-col gap-1 text-sm" data-testid="cad-conflicts">
      {conflicts.slice(0, NAMED_CONFLICTS).map((conflict, index) => {
        const { before: seen, after: now } = words.pair(conflict.seen, conflict.now, conflict.field)
        const name =
          conflict.elementId ?? (conflict.type ? words.place(conflict.type, null) : t('table.noId'))
        return (
          <li key={index} className="[overflow-wrap:anywhere]">
            <span className="font-medium">{name}</span>
            {conflict.field && seen !== now && (
              <span className="text-muted-foreground">
                {': '}
                {seen ? t('change.conflict', { field: words.field(conflict.field), seen, now }) : `${words.field(conflict.field)} ${now}`}
              </span>
            )}
          </li>
        )
      })}
      {more > 0 && (
        <li className="text-muted-foreground">{t('change.moreConflicts', { count: more })}</li>
      )}
    </ul>
  )
}
