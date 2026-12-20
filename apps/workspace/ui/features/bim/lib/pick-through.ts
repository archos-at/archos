import type { BimViewerElement } from './model-index'
import { isVolume } from './plan-cut'

/** The rooms and openings of a model: volumes one sees through, never the surface under the pointer. */
export function volumeIds(elements: readonly BimViewerElement[]): ReadonlySet<number> {
  return new Set(elements.filter((element) => isVolume(element.ifcType)).map((element) => element.expressId))
}

/** What a pick passes over: what is hidden, and the volumes unless they are all that is shown, so hover, click and the menu land on what is seen. */
export function pickHiddenIds(
  hidden: ReadonlySet<number> | null | undefined,
  volumes: ReadonlySet<number>,
  isolated: ReadonlySet<number> | null | undefined
): Set<number> {
  const passed = new Set(hidden ?? [])
  const onlyVolumesShown = isolated != null && isolated.size > 0 && [...isolated].every((id) => volumes.has(id))
  if (!onlyVolumesShown) for (const id of volumes) passed.add(id)
  return passed
}

export function drawHiddenIds(
  hidden: ReadonlySet<number> | null | undefined,
  volumes: ReadonlySet<number>,
  isolated: ReadonlySet<number> | null | undefined,
  shown: Iterable<number>
): Set<number> {
  const left = pickHiddenIds(hidden, volumes, isolated)
  for (const id of shown) if (!hidden?.has(id)) left.delete(id)
  return left
}

const UNDERFOOT_TYPES = new Set(['IFCSLAB', 'IFCCOVERING'])

/** On the Grundriss the floor lies under every room: a hover over it would name the slab wherever the pointer goes. */
export function quietUnderfoot(ifcType: string | undefined, planar: boolean): boolean {
  return planar && UNDERFOOT_TYPES.has((ifcType ?? '').toUpperCase())
}
