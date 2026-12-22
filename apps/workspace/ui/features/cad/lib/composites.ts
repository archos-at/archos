import type { CadChangeRow } from '@/lib/cad/wire'
import { valueSteps } from './change-table'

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
}

export type Composites = Readonly<Record<string, Composite>>

export interface LayerChange {
  before: (Composite & { name: string }) | null
  after: Composite & { name: string }
}

interface Section {
  thickness: number
  outerFace?: number
}
type SectionRow = CadChangeRow & { section?: { before?: Section; after?: Section } }

/** Only a reference line inside the wall can be drawn through both cuts. */
function onItsLine<Wall extends Composite>(wall: Wall, section: Section | undefined): Wall {
  const face = wall.reference ?? section?.outerFace
  const inside = face !== undefined && face >= 0 && face <= wall.thickness
  return { ...wall, reference: inside ? face : null }
}

const named = (value: unknown, composites: Composites): (Composite & { name: string }) | null =>
  typeof value === 'string' && Object.hasOwn(composites, value)
    ? { ...composites[value], name: value }
    : null

/** The build-up most elements had, and the one they get. Null when the change is not about one build-up. */
export function layerChange(
  rows: readonly SectionRow[],
  composites: Composites
): LayerChange | null {
  const changed = rows.filter((row) => named(row.after, composites))
  const after = named(changed[0]?.after, composites)
  if (!after || changed.some((row) => row.after !== after.name)) return null
  const most = valueSteps(changed)
    ?.reverse()
    .find((step) => named(step.before, composites))
  const before = most ? named(most.before, composites) : null
  const from: SectionRow | undefined = most?.rows[0]
  return {
    before: before && onItsLine(before, from?.section?.before),
    after: onItsLine(after, (from ?? changed[0])?.section?.after),
  }
}

const THIN = 0.04

export type LayerDrawing = 'core' | 'soft' | 'thin'

export const drawingOf = ({ core, thickness }: Layer): LayerDrawing =>
  core ? 'core' : thickness < THIN ? 'thin' : 'soft'
