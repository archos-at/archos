'use client'

import type { JSX } from 'react'
import { AlertTriangle, Link2, PencilLine, SquareDashed, Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FactLine } from '@/components/ui/fact-line'
import { StackedLabel } from '@/components/ui/stacked-label'
import { useModifierLabel } from '@/components/shell/shortcut-keys'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { formatCount } from '@/lib/format'
import { useElementWords } from '../hooks/use-element-words'
import { useTakeBack } from '../hooks/use-take-back'
import type { CadChangeRow, CadConflict } from '@/lib/cad/wire'
import {
  alsoChangedOf,
  decisionOf,
  replacesFormula,
  type ChangeOnCard,
} from '../lib/change-decision'
import { summarize, writtenFields } from '../lib/change-table'

const NAMED_CONFLICTS = 4

/** What needs a look after the change, and the way back. */
export function AppliedReport({
  change,
  onChanged,
}: {
  change: ChangeOnCard
  onChanged?: () => void | Promise<void>
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const { revertible, revertedBy } = decisionOf(change)
  const { followed, unexpected } = alsoChangedOf(change)
  const unverified = change.outcome?.unverified ?? 0
  if (revertedBy) return null
  return (
    <div className="flex flex-col items-start gap-2">
      {unverified > 0 && (
        <FactLine icon={AlertTriangle} tone="warning">
          {t('change.unverified', { count: unverified })}
        </FactLine>
      )}
      {followed.length > 0 && (
        <FactLine icon={Link2} testId="cad-followed">
          {t('change.followed', {
            count: summarize(followed).elements,
            elements: words.kinds(followed),
          })}
        </FactLine>
      )}
      {unexpected.length > 0 && (
        <FactLine icon={AlertTriangle} tone="warning" testId="cad-also-changed">
          {t('change.alsoChanged', { elements: words.kinds(unexpected) })}
        </FactLine>
      )}
      <AppliedZones change={change} />
      {revertible && onChanged ? (
        <TakeBackButton change={change} onChanged={onChanged} />
      ) : (
        <UndoStep change={change} />
      )}
    </div>
  )
}

/** What a person should know before pressing the button. */
export function BeforeApplying({
  change,
  rows,
}: {
  change: ChangeOnCard
  rows: readonly CadChangeRow[]
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const { rehearsed, zones } = decisionOf(change)
  const words = useElementWords()
  const formulas = rows.filter(replacesFormula).length
  const fields = writtenFields(rows)
  return (
    <div className="flex flex-col gap-1.5 empty:hidden">
      {fields.length > 0 && (
        <FactLine icon={PencilLine} testId="cad-written-fields">
          {t('change.writes', { fields: fields.map(words.field).join(', ') })}
        </FactLine>
      )}
      {formulas > 0 && (
        <FactLine icon={AlertTriangle} tone="warning" testId="cad-replaces-formula">
          {t('change.replacesFormula', { count: formulas })}
        </FactLine>
      )}
      {zones.planned > 0 && (
        <FactLine icon={SquareDashed} testId="cad-zones-planned">
          {t('change.zonesPlanned', { count: zones.planned })}
        </FactLine>
      )}
      {!rehearsed && (
        <p className="text-meta text-muted-foreground">{t('change.notRehearsed')}</p>
      )}
    </div>
  )
}

function AppliedZones({ change }: { change: ChangeOnCard }): JSX.Element {
  const t = useTranslations(cadCopy)
  const { following, updated, left } = decisionOf(change).zones
  return (
    <>
      {following > 0 && (
        <FactLine icon={SquareDashed} testId="cad-zones-following">
          {t('change.zonesPlanned', { count: following })}
        </FactLine>
      )}
      {updated > 0 && (
        <FactLine icon={SquareDashed} testId="cad-zones-updated">
          {t('change.zonesUpdated', { count: updated })}
        </FactLine>
      )}
      {left > 0 && (
        <FactLine icon={AlertTriangle} tone="warning" testId="cad-zones-left">
          {t('change.zonesLeft', { count: left })}
        </FactLine>
      )}
    </>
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
  const words = following + updated > 0 ? 'change.undoWithZones' : 'change.undo'
  return change.outcome?.undoName ? <FactLine icon={Undo2}>{t(words, { keys })}</FactLine> : null
}

function TakeBackButton({
  change,
  onChanged,
}: {
  change: ChangeOnCard
  onChanged: () => void | Promise<void>
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { working, problem, refused, run } = useTakeBack(change, onChanged)
  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        aria-disabled={working || undefined}
        aria-busy={working || undefined}
        className="aria-disabled:cursor-default"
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
        {(refused || problem === 'drift' || problem === 'not_revertible') && (
          <UndoStep change={change} />
        )}
      </div>
    </>
  )
}

/** Which elements somebody changed meanwhile, by name. */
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
        const { before: seen, after: now } = words.pair(conflict.seen, conflict.now)
        const name =
          conflict.elementId ?? (conflict.type ? words.place(conflict.type, null) : t('table.noId'))
        return (
          <li key={index} className="[overflow-wrap:anywhere]">
            <span className="font-medium">{name}</span>
            {conflict.field && seen !== now && (
              <span className="text-muted-foreground">
                {': '}
                {t('change.conflict', { field: words.field(conflict.field), seen, now })}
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
