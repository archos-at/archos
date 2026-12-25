export interface StackTransform {
  x: number
  y: number
  scale: number
}

const IDENTITY: StackTransform = { x: 0, y: 0, scale: 1 }

const NEGLIGIBLE_SHIFT = 0.5
const NEGLIGIBLE_SCALE = 1e-3

const SETTLE_FALLBACK_MS = 400
const TRAVEL_FALLBACK_MS = 900

export const isNegligible = (transform: StackTransform): boolean =>
  Math.abs(transform.x) < NEGLIGIBLE_SHIFT &&
  Math.abs(transform.y) < NEGLIGIBLE_SHIFT &&
  Math.abs(transform.scale - 1) < NEGLIGIBLE_SCALE

export const transformCss = (transform: StackTransform): string =>
  `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})`

/** How large the sheet is seen while it moves; what keeps its size on it, such as a place's dot, scales back by this. */
const SHEET_SCALE = '--sheet-scale'

/** Said on the sheet while it travels to another place, so what would be in the way then can wait. */
const MOVING = 'sheetMoving'
/** What keeps its size while the sheet grows or shrinks under it. */
const KEEPS_SIZE = '[data-slot=place-marker]'
const KEEP_STEPS = 24

/** Holds the marks at their size through a transition of the sheet, on the same clock as the sheet, so they stay steady while a page is being drawn. */
function keepSizes(node: HTMLElement, from: number): Animation[] {
  const { transitionDuration, transitionTimingFunction } = getComputedStyle(node)
  const duration = Number.parseFloat(transitionDuration) * (transitionDuration.includes('ms') ? 1 : 1000)
  if (!(duration > 0)) return []
  const frames = Array.from({ length: KEEP_STEPS + 1 }, (_, step) => ({ scale: String(1 / (from + ((1 - from) * step) / KEEP_STEPS)) }))
  const easing = transitionTimingFunction.split(/,(?![^(]*\))/)[0]
  return Array.from(node.querySelectorAll<HTMLElement>(KEEPS_SIZE), (mark) => mark.animate?.(frames, { duration, easing, fill: 'forwards' })).filter(Boolean)
}

function place(node: HTMLElement, transform: StackTransform | null): void {
  node.style.transform = transform ? transformCss(transform) : ''
  if (transform) node.style.setProperty(SHEET_SCALE, String(transform.scale))
  else node.style.removeProperty(SHEET_SCALE)
}

export class ContentTransform {
  private node: HTMLElement | null = null
  private settling: { timer: number; done: () => void } | null = null
  private live = false
  private readonly listeners = new Set<() => void>()

  attach(node: HTMLElement | null): void {
    if (this.node === node) return
    this.finish()
    this.node = node
  }

  get active(): boolean {
    return this.live || this.settling !== null
  }

  onRest(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  preview(transform: StackTransform): void {
    const node = this.node
    if (!node) return
    this.finish()
    this.live = true
    node.style.transformOrigin = '0 0'
    node.style.willChange = 'transform'
    node.style.transition = 'none'
    place(node, transform)
  }

  clear(): void {
    const node = this.node
    this.finish()
    this.live = false
    if (!node) return
    place(node, null)
    node.style.transition = ''
    node.style.willChange = ''
  }

  settle(from: StackTransform, options: { animate: boolean; travel?: boolean }): void {
    const node = this.node
    this.clear()
    if (!node || isNegligible(from) || !options.animate) {
      this.rest()
      return
    }
    node.style.transformOrigin = '0 0'
    node.style.willChange = 'transform'
    node.style.transition = 'none'
    place(node, from)
    void node.offsetWidth
    if (options.travel) node.dataset[MOVING] = ''
    node.style.transition = `transform ${options.travel ? 'var(--motion-travel) var(--ease-move)' : 'var(--motion-base) var(--ease-entrance)'}`
    const kept = keepSizes(node, from.scale)
    place(node, IDENTITY)
    const done = (): void => {
      node.removeEventListener('transitionend', onEnd)
      if (!this.settling) return
      window.clearTimeout(this.settling.timer)
      this.settling = null
      node.style.transition = ''
      place(node, null)
      for (const mark of kept) mark.cancel()
      delete node.dataset[MOVING]
      node.style.willChange = ''
      this.rest()
    }
    const onEnd = (event: TransitionEvent): void => {
      if (event.target === node && event.propertyName === 'transform') done()
    }
    node.addEventListener('transitionend', onEnd)
    this.settling = { timer: window.setTimeout(done, options.travel ? TRAVEL_FALLBACK_MS : SETTLE_FALLBACK_MS), done }
  }

  finish(): void {
    const settling = this.settling
    if (settling) settling.done()
  }

  release(): void {
    if (!this.live) return
    this.clear()
    this.rest()
  }

  private rest(): void {
    this.live = false
    for (const listener of this.listeners) listener()
  }
}
