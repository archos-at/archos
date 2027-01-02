import { guidKey, guidSet } from './change-selection'
import type { CadChangeProposal, CadChangeRow } from './wire'

export interface CadTakenOutBefore {
  guid: string
  elementId: string | null
  wanted: unknown
  times: number
}

const MOST_TAKEN_OUT = 20

type Searched = Pick<CadChangeProposal, 'sets' | 'numbering' | 'properties'>

function foundBySearch({ sets, numbering, properties }: Searched, changes: readonly CadChangeRow[]): CadChangeRow[] {
  const lines = [...sets, ...numbering]
  const named = guidSet([...lines.flatMap(({ guids }) => guids ?? []), ...properties.map(({ guid }) => guid)])
  const pointedAt = new Set(lines.filter(({ selected, ifcGlobalIds }) => selected || ifcGlobalIds).map(({ property }) => property))
  return changes.filter(({ guid, field }) => guid !== null && !named.has(guidKey(guid)) && !(field && pointedAt.has(field)))
}

/** What the person took out of earlier changes and a search found again; an element the request names itself is meant. */
export function takenOutBefore(given: Searched, changes: readonly CadChangeRow[], earlier: readonly (readonly CadChangeRow[])[]): CadTakenOutBefore[] {
  const place = ({ guid, action, field, after }: CadChangeRow): string => JSON.stringify([guid && guidKey(guid), action, field, after ?? null])
  const now = new Set(foundBySearch(given, changes).filter((row) => !row.follows).map(place))
  const found = new Map<string, CadTakenOutBefore>()
  for (const rows of earlier) {
    for (const [key, { guid, elementId, after }] of new Map(rows.map((row) => [place(row), row]))) {
      if (guid === null || !now.has(key)) continue
      const known = found.get(key)
      if (known) known.times += 1
      else found.set(key, { guid, elementId, wanted: after ?? null, times: 1 })
    }
  }
  return [...found.values()].sort((one, other) => other.times - one.times).slice(0, MOST_TAKEN_OUT)
}
