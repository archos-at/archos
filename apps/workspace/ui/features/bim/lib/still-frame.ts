import { prefersReducedMotion } from '@/components/motion'

const HOLD_AT_MOST_MS = 500

export interface StillFrame {
  /** Lets what is drawn behind it come through. */
  dissolve: (ms: number) => void
}

/** Lays a still of the frame just drawn over the stage; it has to be taken in the same task as that frame. */
export function layStill(canvas: HTMLCanvasElement | null, dissolveMs: number): StillFrame | null {
  if (!canvas?.parentElement || canvas.width === 0 || prefersReducedMotion()) return null
  const still = document.createElement('canvas')
  still.width = canvas.width
  still.height = canvas.height
  const pen = still.getContext('2d')
  if (!pen || typeof still.animate !== 'function') return null
  pen.drawImage(canvas, 0, 0)
  still.setAttribute('aria-hidden', 'true')
  still.dataset.testid = 'model-still'
  still.className = 'pointer-events-none absolute inset-0 size-full'
  canvas.after(still)
  let leaving = false
  const dissolve = (ms: number): void => {
    if (leaving) return
    leaving = true
    clearTimeout(limit)
    const fading = still.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: 'ease-out', fill: 'forwards' })
    fading.onfinish = fading.oncancel = () => still.remove()
  }
  const limit = setTimeout(() => dissolve(dissolveMs), HOLD_AT_MOST_MS)
  return { dissolve }
}
