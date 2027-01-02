'use client'

import { useMemo, type JSX } from 'react'
import { Plus, Shapes, Trash2 } from 'lucide-react'
import { FactLine } from '@/components/ui/fact-line'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { isSettingOfAThing } from '@/lib/cad/change-selection'
import type { CadChangeRow } from '@/lib/cad/wire'
import { formatCount } from '@/lib/format'
import { useElementWords } from '../hooks/use-element-words'
import { keptTogether } from '../lib/values'
import { commonAction, kindsOf } from '../lib/change-table'
import { whichOf } from './change-deviations'

const NO_NEW_NAMES: ReadonlyMap<string, string> = new Map()

const ACTIONS = [
  { action: 'delete', icon: Trash2, says: 'change.removes', tone: 'danger' },
  { action: 'create', icon: Plus, says: 'change.adds', tone: 'default' },
] as const

const hasElements = (value: unknown): value is { elements: number } =>
  typeof value === 'object' && value !== null && 'elements' in value && typeof value.elements === 'number'

const isNamed = ({ type, kept }: CadChangeRow): boolean => type !== null && !kept

/** What the elements of an offer are, from the model and not from the sentence above it: by library part, or by type where there is none. What goes and what comes is named apart where the offer does more than that, or where no picture shows it. */
export function ChangeKinds({ rows, isDrawn = true }: { rows: readonly CadChangeRow[]; isDrawn?: boolean }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const { locale } = useLocale()
  const isMixed = useMemo(() => commonAction(rows) === null, [rows])
  const stay = useMemo(() => (isMixed ? rows.filter(({ action }) => action !== 'delete' && action !== 'create') : rows), [isMixed, rows])
  const kinds = useMemo(() => kindsOf(stay), [stay])
  const namesEach = isMixed || !isDrawn
  const more = (count: number): string => t('plan.moreNamed', { count })
  const story = ({ elementId, before }: CadChangeRow): string => {
    const name = [words.place('Story', null), elementId].filter(Boolean).join(' ')
    if (!hasElements(before)) return name
    const { elements } = before
    return elements === 0 ? t('change.emptyStory', { story: name }) : t('change.storyWithElements', { story: name, count: elements, shown: formatCount(elements, locale) })
  }
  const named = (wanted: CadChangeRow['action']): string => {
    const own = rows.filter((row) => isNamed(row) && row.action === wanted && (namesEach || hasElements(row.before)))
    return [...Map.groupBy(own, ({ type }) => type)]
      .map(([type, alike]) => {
        if (type === 'Story') return alike.map(story).join(', ')
        return alike.some(({ elementId }) => elementId) ? whichOf(alike, NO_NEW_NAMES, words, more) : words.byKind(alike)
      })
      .join(', ')
  }
  const saidBelow = namesEach && !isMixed && commonAction(rows) !== 'modify' && rows.every(isNamed)
  return (
    <>
      {!saidBelow && !rows.every(isSettingOfAThing) && (kinds.length > 1 || kinds.some(({ part }) => part)) && (
        <FactLine icon={Shapes} tone="default" className="text-sm tabular-nums" testId="cad-kinds">
          {keptTogether(t('change.kinds', { kinds: words.byKind(stay) }))}
        </FactLine>
      )}
      {ACTIONS.map(({ action, icon, says, tone }) => {
        const which = named(action)
        return which ? (
          <FactLine key={action} icon={icon} tone={tone} className="text-sm tabular-nums" testId={`cad-${action}s`}>
            {keptTogether(t(says, { which }))}
          </FactLine>
        ) : null
      })}
    </>
  )
}
