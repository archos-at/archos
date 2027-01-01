'use client'

import type { JSX } from 'react'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { useElementWords, type ElementWords } from '../hooks/use-element-words'
import type { ChangeOnCard } from '../lib/change-decision'
import { deviationsOf, namesNowOf, type FoundRow } from '../lib/deviations'
import { sameElement } from '../lib/plan-labels'
import { withUnitsBeside } from '../lib/values'

const NAMED = 3

/** What went otherwise than agreed, before anything that went as planned. */
export function ChangeDeviations({ change }: { change: ChangeOnCard }): JSX.Element {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const namesNow = namesNowOf(change)
  const { notDone, readsDifferently, notConfirmed, unnamed, unannounced } = deviationsOf(change)
  const named = notDone.flatMap((note) => note ?? [])
  const missed = change.outcome?.missed ?? []
  const which = (rows: readonly FoundRow[]): string => whichOf(rows, namesNow, words, (count) => t('plan.moreNamed', { count }))
  const told = (rows: readonly FoundRow[]): string => {
    const [{ field, before, after, found }] = rows
    const value = words.pair(found ?? before, after, field)
    return found === null || found === undefined
      ? field && value.after
        ? t('change.shouldRead', { which: which(rows), field: words.field(field), after: value.after })
        : which(rows)
      : t('change.reads', { which: which(rows), field: words.field(field ?? ''), found: value.before || String(found), after: value.after })
  }
  const unplanned = (rows: readonly FoundRow[]): string => {
    const [{ action, field, before, after }] = rows
    if (action === 'create' || action === 'delete') return t(`change.unannounced.${action}`, { which: which(rows) })
    if (!field) return which(rows)
    const value = words.pair(before, after, field)
    const went = value.before ? `${value.before} → ${value.after}` : value.after
    return `${which(rows)}, ${[words.field(field), went].filter(Boolean).join(': ')}`
  }
  const notDoneWords =
    named.length < notDone.length
      ? [t('change.notDoneCount', { count: new Set(missed.map(({ guid }, at) => guid ?? at)).size })]
      : named.map((what) => t('change.quoted', { what }))
  return (
    <div className="flex flex-col gap-2 empty:hidden" data-testid="cad-deviations">
      <Group lead={t('change.unannounced.head')} told={unannounced.map(unplanned)} testId="cad-also-changed" />
      <Group lead={t('change.notDoneHead')} told={notDoneWords} testId="cad-not-done" />
      <Group lead={t('change.readsHead')} told={readsDifferently.map(told)} testId="cad-reads-differently" />
      <Group
        lead={t('change.notConfirmedHead')}
        told={[...notConfirmed.map(told), ...(unnamed > 0 ? [t('change.unverified', { count: unnamed })] : [])]}
        testId="cad-not-confirmed"
      />
    </div>
  )
}

function whichOf(rows: readonly FoundRow[], namesNow: ReadonlyMap<string, string>, words: ElementWords, more: (count: number) => string): string {
  const [{ type }] = rows
  const nameOf = ({ guid, elementId }: FoundRow): string | null => (guid && namesNow.get(sameElement(guid))) ?? elementId
  const of = new Map(rows.map((row) => [row.guid ?? row, nameOf(row)]))
  if (of.size === 1) return [words.place(type, null), nameOf(rows[0])].filter(Boolean).join(' ')
  const names = [...of.values()].flatMap((name) => name ?? [])
  const shown = names.length === NAMED + 1 ? names : names.slice(0, NAMED)
  const rest = of.size - shown.length
  const listed = [shown.join(', '), shown.length > 0 && rest > 0 && more(rest)].filter(Boolean).join(' ')
  return listed ? `${words.count(type, of.size)} (${listed})` : words.count(type, of.size)
}

function Group({ lead, told, testId }: { lead: string; told: readonly string[]; testId: string }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  if (told.length === 0) return null
  const shown = told.length === NAMED + 1 ? told : told.slice(0, NAMED)
  const more = told.length - shown.length
  return (
    <div className="flex flex-col gap-0.5" data-testid={testId}>
      <p className="text-sm font-medium text-pretty">{lead}</p>
      <ul className="flex flex-col gap-0.5 text-sm">
        {shown.map((one) => (
          <li key={one} className="text-pretty [overflow-wrap:anywhere]">
            {withUnitsBeside(one)}
          </li>
        ))}
        {more > 0 && <li className="text-muted-foreground">{t('plan.moreNamed', { count: more })}</li>}
      </ul>
    </div>
  )
}
