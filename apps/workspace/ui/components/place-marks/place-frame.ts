/** The outline of a place someone looks at: it fades in where the place is, and never fills, so the drawing under it stays readable. */
export const placeFrame = (shown: boolean): string =>
  shown ? `${FRAME} z-[3] border-paper-ink` : `${FRAME} z-[2] border-transparent`

const FRAME = 'absolute rounded-control border-[1.5px] duration-quick transition-[border-color,opacity] ease-out motion-reduce:transition-none'

export const FRAME_WIDTH = 1.5
