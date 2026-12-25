import { asWebAnimation, motionBase, motionTravel } from '@/components/motion'

export interface StackTransform {
  x: number
  y: number
  scale: number
}

const IDENTITY: StackTransform = { x: 0, y: 0, scale: 1 }

const NEGLIGIBLE_SHIFT = 0.5
const NEGLIGIBLE_SCALE = 1e-3

const STEPS = 24

/** Said on the sheet while it travels to another place, so what would be in the way then can wait. */
const MOVING = 'sheetMoving'

/** Marks that lie on the stack and keep their own size while it is scaled. */
const marksOn = (node: HTMLElement): HTMLElement[] => Array.from(node.querySelectorAll<HTMLElement>('[data-keeps-its-size]'))

/** The inverse of a scale that runs evenly from `from` to 1. */
export const sizeKept = (from: number): Keyframe[] =>
  Array.from({ length: STEPS + 1 }, (_, step) => ({ scale: String(1 / (from + ((1 - from) * step) / STEPS)) }))

export const isNegligible = (transform: StackTransform): boolean =>
  Math.abs(transform.x) < NEGLIGIBLE_SHIFT &&
  Math.abs(transform.y) < NEGLIGIBLE_SHIFT &&
  Math.abs(transform.scale - 1) < NEGLIGIBLE_SCALE

export const transformCss = (transform: StackTransform): string =>
  `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})`

function show(node: HTMLElement, transform: StackTransform): void {
  node.style.transform = transformCss(transform)
  for (const mark of marksOn(node)) mark.style.scale = String(1 / transform.scale)
}

function unset(node: HTMLElement): void {
  for (const property of ['transform', 'transition', 'will-change']) node.style.removeProperty(property)
  for (const mark of marksOn(node)) mark.style.removeProperty('scale')
}

export class ContentTransform {
  private node: HTMLElement | null = null
  private settling: { moves: readonly Animation[]; done: () => void } | null = null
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
    show(node, transform)
  }

  clear(): void {
    const node = this.node
    this.finish()
    this.live = false
    if (node) unset(node)
  }

  settle(from: StackTransform, options: { animate: boolean; travels?: boolean }): void {
    const node = this.node
    this.clear()
    if (!node || isNegligible(from) || !options.animate || typeof node.animate !== 'function') {
      this.rest()
      return
    }
    const timing = asWebAnimation(options.travels ? motionTravel : motionBase)
    node.style.transformOrigin = '0 0'
    if (options.travels) node.dataset[MOVING] = ''
    const moves = [
      node.animate([{ transform: transformCss(from) }, { transform: transformCss(IDENTITY) }], timing),
      ...marksOn(node).map((mark) => mark.animate(sizeKept(from.scale), timing)),
    ]
    const settling = {
      moves,
      done: (): void => {
        if (this.settling !== settling) return
        this.settling = null
        for (const move of moves) move.cancel()
        delete node.dataset[MOVING]
        this.rest()
      },
    }
    this.settling = settling
    moves[0].onfinish = settling.done
  }

  /** Stops a movement where it is, for the next one to take over from there. */
  hold(): void {
    for (const move of this.settling?.moves ?? []) move.pause()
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
