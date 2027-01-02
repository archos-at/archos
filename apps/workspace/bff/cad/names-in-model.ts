import { elementSearch } from './older-connector'
import type { CadChangeRow } from './wire'

type Ask = Parameters<typeof elementSearch>[0]

const ID = 'General_ElementID'

/** Whether nothing else of these kinds in the open model has the name of a changed element. Many offices give every wall of one build the same. */
export async function isEachNamedOnce(rows: readonly Pick<CadChangeRow, 'type' | 'elementId'>[], ask: Ask): Promise<boolean> {
  const types = [...new Set(rows.flatMap(({ type }) => type ?? []))]
  for (const value of new Set(rows.map(({ elementId }) => elementId))) {
    const { total } = await elementSearch(ask).readRows({ types, where: [{ property: ID, operator: 'eq', value }], limit: 2, offset: 0 })
    if (total !== 1) return false
  }
  return true
}
