import { storeyKey, type BimViewerElement } from './model-index'
import { humaniseIfcType, readableIfcType } from './stage-model'

export const NAMED_CLASSES = [
  'Wall',
  'Door',
  'Window',
  'Slab',
  'Column',
  'Beam',
  'Stair',
  'Railing',
  'Roof',
  'Space',
  'Covering',
  'CurtainWall',
  'FurnishingElement',
  'Member',
  'Plate',
] as const
export type NamedClass = (typeof NAMED_CLASSES)[number]

const NAMED = new Set<string>(NAMED_CLASSES)

/** IFC4 subtypes a reader counts as their parent: IFC4 splits furniture out of IfcFurnishingElement. */
const FAMILY: Readonly<Record<string, string>> = { Furniture: 'FurnishingElement', SystemFurnitureElement: 'FurnishingElement' }

export function classKey(ifcType: string): string {
  const key = readableIfcType(ifcType)
  return FAMILY[key] ?? key
}

export function namedClass(ifcType: string): NamedClass | null {
  const key = classKey(ifcType)
  return NAMED.has(key) ? (key as NamedClass) : null
}

export function classTitle(ifcType: string): string {
  return humaniseIfcType(ifcType)
}

export function classmates(
  elements: readonly BimViewerElement[],
  ifcType: string,
  storey: string | null
): number[] {
  const key = classKey(ifcType)
  const onStorey = storey === null ? null : storeyKey(storey)
  return elements
    .filter((element) => classKey(element.ifcType) === key && (onStorey === null || storeyKey(element.storeyName) === onStorey))
    .map((element) => element.expressId)
}

export type Isolation =
  | { kind: 'class'; ifcType: string; count: number }
  | { kind: 'one'; element: BimViewerElement }
  | { kind: 'some'; count: number }

/** What the reader isolated, in words they would use: one element, every element of a class, or a number of them. */
export function isolationOf(
  elements: readonly BimViewerElement[],
  isolated: ReadonlySet<number> | null,
  storey: string | null
): Isolation | null {
  if (!isolated || isolated.size === 0) return null
  const byId = new Map(elements.map((element) => [element.expressId, element]))
  const first = byId.get([...isolated][0] ?? -1)
  if (isolated.size === 1) return first ? { kind: 'one', element: first } : { kind: 'some', count: 1 }
  if (first) {
    const all = new Set(classmates(elements, first.ifcType, null))
    if (isolated.size === all.size && [...isolated].every((id) => all.has(id)))
      return { kind: 'class', ifcType: first.ifcType, count: classmates(elements, first.ifcType, storey).length }
  }
  return { kind: 'some', count: isolated.size }
}
