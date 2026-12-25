const WITHIN_MS = 450
const WITHIN_PX = 48
const HEARD = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend', 'click', 'dblclick'] as const

const pointOf = (event: Event): { clientX: number; clientY: number } | null => {
  if (event instanceof MouseEvent) return event
  return (event as TouchEvent).changedTouches?.[0] ?? null
}

let stop = (): void => {}

/** What was pressed moves away at once. Quick taps where it stood still mean it, not the drawing under them. */
export function tapsOnWhatLeft({ clientX, clientY, detail }: Pick<MouseEvent, 'clientX' | 'clientY' | 'detail'>, again: () => void): void {
  stop()
  const byKeyboard = detail === 0
  if (byKeyboard) return
  let timer = 0
  const hear = (event: Event): void => {
    const at = pointOf(event)
    if (!at || Math.hypot(at.clientX - clientX, at.clientY - clientY) > WITHIN_PX) return
    event.stopPropagation()
    if (event.type !== 'click') return
    again()
    wait()
  }
  const wait = (): void => {
    window.clearTimeout(timer)
    timer = window.setTimeout(stop, WITHIN_MS)
  }
  stop = () => {
    window.clearTimeout(timer)
    for (const type of HEARD) window.removeEventListener(type, hear, true)
    stop = () => {}
  }
  for (const type of HEARD) window.addEventListener(type, hear, true)
  wait()
}
