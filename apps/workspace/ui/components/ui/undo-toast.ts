export const UNDO_MS = 10_000

const TICK_MS = 250
const TOAST = '[data-sonner-toast]'

const toastHeld = (): boolean =>
  document.querySelector(`${TOAST}:hover`) !== null || document.activeElement?.closest(TOAST) != null

export interface UndoToast {
  duration: number
  action: { label: string; onClick: () => void }
}

export function undoable(label: string, onClick: () => void): UndoToast {
  return { duration: UNDO_MS, action: { label, onClick } }
}

export function afterUnheld(run: () => void, ms: number = UNDO_MS): () => void {
  const tick = Math.min(TICK_MS, ms)
  let left = ms
  const timer = setInterval(() => {
    if (toastHeld()) return
    left -= tick
    if (left > 0) return
    clearInterval(timer)
    run()
  }, tick)
  return () => clearInterval(timer)
}
