/** What one surface can hold, wait on and lay open; the plan's are below, a model declares its own. */
export interface FileViewKinds { tool: string; wait: string; layer: string }

/** An open file's interaction: the tool in hand, what it waits for, and the open layers in Escape order. */
export interface FileViewState<K extends FileViewKinds = PlanKinds> { tool: K['tool'] | null; wait: K['wait'] | null; layers: readonly K['layer'][] }

export const back = <K extends FileViewKinds>(state: FileViewState<K>): K['layer'] | null => state.layers[0] ?? null
export const take = <K extends FileViewKinds>(state: FileViewState<K>, tool: K['tool']): K['tool'] | null => (state.tool === tool ? null : tool)

export type FileTool = 'point' | 'region' | 'measure' | 'room' | 'ask'
export type ArmedWait = 'point' | 'measure' | 'room' | 'ask' | 'chain' | 'sheet' | 'setScale' | 'noScale'
export type PlanLayer = 'scale' | 'draft' | 'placed' | 'tool' | 'frame' | 'annotation' | 'room' | 'place'
export interface PlanKinds { tool: FileTool; wait: ArmedWait; layer: PlanLayer }

export interface FileViewFacts {
  tool: 'select' | 'point' | 'region' | 'ask' | 'measure'
  tape: { mode: 'drawn' | 'room' | 'count'; phase: string; points: readonly unknown[]; reading: unknown }
  draft: unknown
  scale: { setting: boolean; shown: boolean; canCalibrate: boolean }
  unscaled: boolean
  frameHeld: boolean
  selected: Readonly<Record<'frame' | 'annotation' | 'room' | 'place', boolean>>
}

const PLAN_LAYERS: readonly PlanLayer[] = ['scale', 'draft', 'placed', 'tool', 'frame', 'annotation', 'room', 'place']

export function fileViewOf(facts: FileViewFacts): FileViewState {
  const { tool, tape, draft } = facts
  const held = tool === 'select' ? null : tool === 'measure' && tape.mode === 'room' ? 'room' : tool
  const placed = tool === 'measure' && (tape.points.length > 0 || tape.phase !== 'placing')
  const open: Record<PlanLayer, boolean> = { scale: facts.scale.setting, draft: Boolean(draft), placed, tool: held !== null, ...facts.selected }
  const wait = held === null || facts.scale.setting ? null : waitFor(held, facts)
  return { tool: held, wait, layers: PLAN_LAYERS.filter((layer) => open[layer]) }
}

function waitFor(tool: FileTool, { tape, draft, unscaled, frameHeld, scale }: FileViewFacts): ArmedWait | null {
  if (tool === 'point') return draft ? null : 'point'
  if (tool === 'ask') return frameHeld ? null : 'ask'
  if (tool === 'region' || tape.mode === 'count' || tape.reading) return null
  if (tape.points.length > 0) return tape.mode === 'drawn' && tape.phase === 'placing' ? 'chain' : null
  if (!unscaled) return tool
  if (tape.mode === 'drawn') return 'sheet'
  return !scale.shown ? null : scale.canCalibrate ? 'setScale' : 'noScale'
}

export const looking = (state: FileViewState): boolean => state.tool === null && !state.layers.includes('draft')
export const holds = (state: FileViewState, tool: FileTool): boolean => state.tool === tool || (tool === 'measure' && state.tool === 'room')
