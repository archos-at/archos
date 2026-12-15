import type { FileViewState } from '@/features/documents'

/** What Escape closes on a model, in this order: the measure tool, a side tool, the properties, the marks (draft, open mark, panel), the box, the selection. */
export type ModelLayer = 'tool' | 'details' | 'properties' | 'draft' | 'mark' | 'marks' | 'box' | 'selection'
export interface ModelKinds { tool: 'measure'; wait: 'first' | 'second'; layer: ModelLayer }
export type ModelViewState = FileViewState<ModelKinds>

export interface ModelViewFacts {
  measuring: boolean
  pending: boolean
  details: boolean
  properties: boolean
  marks: { open: boolean; draft: boolean; mark: boolean }
  boxed?: boolean
  selected: boolean
}

const MODEL_LAYERS: readonly ModelLayer[] = ['tool', 'details', 'properties', 'draft', 'mark', 'marks', 'box', 'selection']

export function modelViewOf({ measuring, pending, details, properties, marks, boxed = false, selected }: ModelViewFacts): ModelViewState {
  const open: Record<ModelLayer, boolean> = {
    tool: measuring,
    details,
    properties,
    draft: marks.open && marks.draft,
    mark: marks.open && marks.mark,
    marks: marks.open,
    box: boxed,
    selection: selected,
  }
  return {
    tool: measuring ? 'measure' : null,
    wait: measuring ? (pending ? 'second' : 'first') : null,
    layers: MODEL_LAYERS.filter((layer) => open[layer]),
  }
}
