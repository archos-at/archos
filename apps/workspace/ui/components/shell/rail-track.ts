import type { RailMode } from './rail-mode'

/** Folded, the switch stands upright over two rows: the person, then the project, each as high as the row it unfolds into. */
export const RAIL_TRACK = 'rounded-[6px]'
export const RAIL_TRACK_TOP = 'rounded-t-[6px] pb-1.5'
export const RAIL_TRACK_BOTTOM = 'rounded-b-[6px]'

/** The person's own side is ink, a project is paper: which of the two is open can be seen without reading. */
export const RAIL_THUMB: Record<RailMode, string> = {
  personal: 'bg-primary text-primary-foreground rounded-[4px]',
  project: 'bg-sheet text-foreground rounded-[4px] shadow-xs',
}

export const RAIL_TRACK_TILE =
  'flex h-7 w-full items-center justify-center rounded-[4px] transition-colors duration-quick ease-out hover:duration-0 motion-reduce:transition-none pointer-coarse:h-11'
