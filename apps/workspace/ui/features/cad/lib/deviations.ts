import { alsoChangedOf, type ChangeOnCard } from './change-decision'
import { countedRows, elementsIn } from '@/lib/cad/change-selection'
import type { CadChangeRow } from '@/lib/cad/wire'
import { readable } from './change-table'
import { sameElement } from './plan-labels'

const ELEMENT_NAME = 'General_ElementID'

export type FoundRow = CadChangeRow & { found?: unknown }

export interface Deviations {
  notDone: readonly (string | null)[]
  readsDifferently: readonly (readonly FoundRow[])[]
  notConfirmed: readonly (readonly FoundRow[])[]
  unnamed: number
  unannounced: readonly (readonly FoundRow[])[]
}

const sameDeviation = ({ type, action, field, before, after, found }: FoundRow): string =>
  JSON.stringify([type, action, field, action === 'set' ? null : before, after, found])

function alike(rows: readonly FoundRow[]): FoundRow[][] {
  const groups = new Map<string, FoundRow[]>()
  for (const row of rows) groups.set(sameDeviation(row), [...(groups.get(sameDeviation(row)) ?? []), row])
  return [...groups.values()].sort((a, b) => b.length - a.length)
}

const isReadDifferently = ({ found, after }: FoundRow): boolean =>
  found !== null && found !== undefined && typeof found !== 'object' && JSON.stringify(found) !== JSON.stringify(after)

export function deviationsOf(change: ChangeOnCard): Deviations {
  const { missed = [], notConfirmed = [], unverified = 0 } = change.outcome ?? {}
  return {
    notDone: [...new Set(missed.map(({ note }) => note ?? null))],
    readsDifferently: alike(notConfirmed.filter(isReadDifferently)),
    notConfirmed: alike(notConfirmed.filter((row) => !isReadDifferently(row))),
    unnamed: Math.max(0, unverified - missed.length - notConfirmed.length),
    unannounced: alike(readable(alsoChangedOf(change).unexpected)),
  }
}

const valueAt = ({ guid, field }: CadChangeRow): string => `${guid ? sameElement(guid) : ''} ${field ?? ''}`

/** What each value reads now: the new one where it took hold, else what was found or stood before. */
export function valueNowOf(change: ChangeOnCard): (row: CadChangeRow) => unknown {
  const failed = new Map((change.status === 'applied' ? (change.outcome?.notConfirmed ?? []) : []).map((row: FoundRow) => [valueAt(row), row]))
  return (row) => {
    const other = failed.get(valueAt(row))
    return other ? (other.found ?? row.before) : row.after
  }
}

/** The name an element carries in the model now, where the change gave it another. */
export function namesNowOf(change: ChangeOnCard): ReadonlyMap<string, string> {
  const now = valueNowOf(change)
  return new Map(
    change.changes.flatMap((row) => {
      const name = row.guid && row.field === ELEMENT_NAME ? now(row) : null
      return row.guid && typeof name === 'string' && name ? [[sameElement(row.guid), name] as const] : []
    })
  )
}

export interface Taken {
  not: ReadonlySet<string>
  /** How many elements of the change took it; null where nobody can say. */
  elements: number | null
  known: boolean
}

export function takenOf(change: ChangeOnCard): Taken {
  const { missed = [], notConfirmed = [], elements, confirmedElements } = change.outcome ?? {}
  const not = new Set([...missed, ...notConfirmed].flatMap(({ guid }) => (guid ? [sameElement(guid)] : [])))
  const expected = new Set(change.changes.flatMap(({ guid }) => (guid && !not.has(sameElement(guid)) ? [sameElement(guid)] : []))).size
  const known = deviationsOf(change).unnamed === 0 && (confirmedElements === undefined || confirmedElements >= expected)
  const total = elementsIn(change.changes)
  const named = elementsIn(change.changes.filter(({ guid }) => guid !== null && not.has(sameElement(guid))))
  const withoutGuid = (rows: readonly CadChangeRow[]): number => rows.filter(({ guid }) => guid === null).length
  const nameless = Math.min(withoutGuid(notConfirmed), withoutGuid(countedRows(change.changes)))
  if (elements !== undefined && confirmedElements !== undefined) return { not, known, elements: total - (elements - confirmedElements) }
  return { not, known, elements: known ? total - named - nameless : null }
}
