import { everyMatch, type ReadRows } from './matches'
import { MOST_SHOWN, type CadShowInput, type CadShownGroup } from './show-wire'

type Marked = CadShowInput['groups'][number]

/** The connector marks elements by name; what they have in common is looked up here, so that nobody has to list them. */
export async function namedElements(groups: readonly CadShownGroup[], readRows: ReadRows): Promise<Marked[]> {
  const marked: Marked[] = []
  for (const { color, guids, ifcGlobalIds, ...common } of groups) {
    if (Object.values(common).every((one) => one === undefined)) {
      marked.push({ color, guids: guids ?? [], ifcGlobalIds: ifcGlobalIds ?? [] })
      continue
    }
    const rows = await everyMatch(readRows, { ...common, guids, ifcGlobalIds }, MOST_SHOWN)
    marked.push({ color, guids: rows.map(({ guid }) => guid), ifcGlobalIds: [] })
  }
  return marked
}

export const colorsWithoutElements = (groups: readonly Marked[]): string[] =>
  groups.filter(({ guids, ifcGlobalIds }) => guids.length + ifcGlobalIds.length === 0).map(({ color }) => color)
