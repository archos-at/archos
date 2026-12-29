export const OVERLAY_ENTER =
  'data-[state=open]:duration-base data-[state=open]:ease-entrance'

/** Radix unmounts a closed overlay once React gets to it; until then it holds the exit's last frame instead of showing open again. */
const EXIT_HELD = 'data-[state=closed]:fill-mode-forwards'

/** A press meant for what lies under a panel on its way out goes there. */
export const LETS_PRESSES_THROUGH = 'data-[state=closed]:pointer-events-none!'

export const OVERLAY_EXIT = `data-[state=closed]:duration-quick data-[state=closed]:ease-exit ${EXIT_HELD} ${LETS_PRESSES_THROUGH}`

/** A panel that crosses the screen (a drawer, a sheet) needs a step longer than one that fades in place. */
export const PANEL_ENTER = 'data-[state=open]:duration-deliberate data-[state=open]:ease-travel'

export const PANEL_EXIT = `data-[state=closed]:duration-base data-[state=closed]:ease-travel ${EXIT_HELD} ${LETS_PRESSES_THROUGH}`

export const OVERLAY_REDUCED = 'motion-reduce:animate-none'

export const OVERLAY_MOTION = `${OVERLAY_ENTER} ${OVERLAY_EXIT} ${OVERLAY_REDUCED}`
