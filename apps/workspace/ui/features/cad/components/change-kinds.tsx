'use client'

import { useMemo, type JSX } from 'react'
import { Plus, Shapes, Trash2 } from 'lucide-react'
import { FactLine } from '@/components/ui/fact-line'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadChangeRow } from '@/lib/cad/wire'
import { useElementWords } from '../hooks/use-element-words'
import { keptTogether } from '../lib/values'
import { commonAction, kindsOf } from '../lib/change-table'
import { whichOf } from './change-deviations'

const NO_NEW_NAMES: ReadonlyMap<string, string> = new Map()

const ACTIONS = [
  { action: 'delete', icon: Trash2, says: 'change.removes', tone: 'danger' },
  { action: 'create', icon: Plus, says: 'change.adds', tone: 'default' },
] as const

/** What the elements of an offer are, from the model and not from the sentence above it: by library part, or by type where there is none. What goes and what comes is named apart where the offer does more than that. */
export function ChangeKinds({ rows }: { rows: readonly CadChangeRow[] }): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const words = useElementWords()
  const isMixed = useMemo(() => commonAction(rows) === null, [rows])
  const stay = useMemo(() => (isMixed ? rows.filter(({ action }) => action !== 'delete' && action !== 'create') : rows), [isMixed, rows])
  const kinds = useMemo(() => kindsOf(stay), [stay])
  const more = (count: number): string => t('plan.moreNamed', { count })
  const named = (wanted: CadChangeRow['action']): string => {
    const own = rows.filter(({ type, action, kept }) => type !== null && !kept && action === wanted)
    return [...Map.groupBy(own, ({ type }) => type).values()]
      .map((alike) => (alike.some(({ elementId }) => elementId) ? whichOf(alike, NO_NEW_NAMES, words, more) : words.byKind(alike)))
      .join(', ')
  }
  return (
    <>
      {(kinds.length > 1 || kinds.some(({ part }) => part)) && (
        <FactLine icon={Shapes} tone="default" className="text-sm tabular-nums" testId="cad-kinds">
          {keptTogether(t('change.kinds', { kinds: words.byKind(stay) }))}
        </FactLine>
      )}
      {isMixed &&
        ACTIONS.map(({ action, icon, says, tone }) => {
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
