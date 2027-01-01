import { elementsIn } from '@/lib/cad/change-selection'
import type { CadChangeRow } from '@/lib/cad/wire'
import { valueSteps, writtenFields, writtenRows } from './change-table'

export interface Layer {
  name: string
  thickness: number
  core: boolean
}

export interface Composite {
  thickness: number
  /** From the outer face to the wall's reference line, in metres. */
  reference?: number | null
  layers: readonly Layer[]
  isNew?: boolean
}

export type Composites = Readonly<Record<string, Composite>>

export interface LayerChange {
  before: (Composite & { name: string }) | null
  after: Composite & { name: string }
  /** How many of the elements had the one before. */
  had: { count: number; total: number }
}

type Section = NonNullable<NonNullable<CadChangeRow['section']>['before']>

/** Only a reference line inside the wall can be drawn through both cuts. */
function onItsLine<Wall extends Composite>(wall: Wall, section: Section | undefined): Wall {
  const face = section?.outerFace
  const inside = face !== undefined && face >= 0 && face <= wall.thickness
  return { ...wall, reference: inside ? face : null }
}

const named = (value: unknown, composites: Composites): (Composite & { name: string }) | null =>
  typeof value === 'string' && Object.hasOwn(composites, value)
    ? { ...composites[value], name: value }
    : null

/** The build-up most elements had, and the one they get. Null when the change is not about one build-up. */
export function layerChange(
  rows: readonly CadChangeRow[],
  composites: Composites
): LayerChange | null {
  const changed = rows.filter((row) => named(row.after, composites))
  const after = named(changed[0]?.after, composites)
  if (!after || changed.some((row) => row.after !== after.name)) return null
  const most = valueSteps(changed)
    ?.reverse()
    .find((step) => named(step.before, composites))
  const before = most ? named(most.before, composites) : null
  const from: CadChangeRow | undefined = most?.rows[0]
  return {
    before: before && onItsLine(before, from?.section?.before),
    after: onItsLine(after, (from ?? changed[0])?.section?.after),
    had: { count: elementsIn(most?.rows ?? []), total: elementsIn(changed) },
  }
}

export function isToldByCuts(rows: readonly CadChangeRow[], { before, after }: LayerChange, toldApart: ReadonlySet<string | null>): boolean {
  const written = writtenRows(rows)
  return before !== null && writtenFields(rows).length === 1 && written.every((row) => row.after === after.name && (row.before === before.name || toldApart.has(row.guid)))
}

export interface LayerDifference {
  name: string
  before: number | null
  after: number | null
}

const SAME = 0.00005

function sums(wall: Composite): Map<string, number> {
  const found = new Map<string, number>()
  for (const { name, thickness } of wall.layers)
    found.set(name, (found.get(name) ?? 0) + thickness)
  return found
}

export function layerDifferences({ before, after }: LayerChange): LayerDifference[] {
  if (!before) return []
  const [was, becomes] = [sums(before), sums(after)]
  return [...new Set([...was.keys(), ...becomes.keys()])]
    .map((name) => ({ name, before: was.get(name) ?? null, after: becomes.get(name) ?? null }))
    .filter((one) => Math.abs((one.before ?? 0) - (one.after ?? 0)) > SAME)
}

const THIN = 0.04

export type LayerDrawing = 'core' | 'soft' | 'thin'

export const drawingOf = ({ core, thickness }: Layer): LayerDrawing =>
  core ? 'core' : thickness < THIN ? 'thin' : 'soft'
