import type { BimViewerElement, ViewerVisibility } from './model-index'

export type Renumber = (ids: ReadonlySet<number>) => ReadonlySet<number>

/** A file numbers its elements anew each time it is written; what was hidden or picked follows the element by its GlobalId. */
export function renumbering(before: readonly BimViewerElement[], after: readonly BimViewerElement[]): Renumber {
  const nameOf = new Map(before.map((element) => [element.expressId, element.globalId]))
  const numberOf = new Map(after.map((element) => [element.globalId, element.expressId]))
  return (ids) => {
    if (ids.size === 0) return ids
    const kept = [...ids].map((id) => numberOf.get(nameOf.get(id) ?? '')).filter((id) => id !== undefined)
    return new Set(kept)
  }
}

export function renumberedVisibility(edits: ViewerVisibility, renumber: Renumber): ViewerVisibility {
  const isolated = edits.isolated && renumber(edits.isolated)
  const [boxed = null] = edits.boxed == null ? [] : renumber(new Set([edits.boxed]))
  return { ...edits, hidden: renumber(edits.hidden), isolated: isolated && isolated.size > 0 ? new Set(isolated) : null, boxed }
}
