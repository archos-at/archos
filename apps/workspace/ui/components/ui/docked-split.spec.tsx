import { act, fireEvent, render } from '@testing-library/react'
import type { JSX } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DockedSplit, type DockedSplitProps } from './docked-split'

const rootWidths = new Map<string, number>()
const observers = new Map<Element, ResizeObserverCallback>()

class RecordingResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe(target: Element): void {
    if (target.hasAttribute('data-group')) observers.set(target, this.callback)
  }
  unobserve(): void {}
  disconnect(): void {
    for (const [target, callback] of observers) if (callback === this.callback) observers.delete(target)
  }
}

const panelsOf = (group: Element | null): HTMLElement[] =>
  [...(group?.children ?? [])].filter(
    (child): child is HTMLElement => child instanceof HTMLElement && child.hasAttribute('data-panel'),
  )

function groupWidth(group: HTMLElement | null): number {
  if (!group) return 0
  const root = rootWidths.get(group.id)
  if (root !== undefined) return root
  const host = group.parentElement?.closest<HTMLElement>('[data-panel]')
  return host ? panelWidth(host) : 0
}

function panelWidth(panel: HTMLElement): number {
  const group = panel.closest<HTMLElement>('[data-group]')
  const panels = panelsOf(group)
  const total = groupWidth(group)
  const basis = panels.map((child) => Number.parseFloat(child.style.flexBasis) || 0)
  const grows = panels.map((child) => Number(child.style.flexGrow || 0))
  const index = panels.indexOf(panel)
  const sumBasis = basis.reduce((a, b) => a + b, 0)
  const free = total - sumBasis
  if (free < 0) return basis[index] + (free * basis[index]) / sumBasis
  const sumGrow = grows.reduce((a, b) => a + b, 0)
  return basis[index] + (sumGrow === 0 ? 0 : (free * grows[index]) / sumGrow)
}

function panelLeft(panel: HTMLElement): number {
  const panels = panelsOf(panel.closest('[data-group]'))
  return panels.slice(0, panels.indexOf(panel)).reduce((left, before) => left + panelWidth(before), 0)
}

function seamLeft(seam: Element): number {
  const before = seam.previousElementSibling
  return before instanceof HTMLElement ? panelLeft(before) + panelWidth(before) : 0
}

const offsetWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')
const offsetLeft = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetLeft')

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', RecordingResizeObserver)
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.hasAttribute('data-panel') ? panelWidth(this) : 0
    },
  })
  Object.defineProperty(HTMLElement.prototype, 'offsetLeft', {
    configurable: true,
    get(this: HTMLElement) {
      if (this.hasAttribute('data-separator')) return seamLeft(this)
      return this.hasAttribute('data-panel') ? panelLeft(this) : 0
    },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  if (offsetWidth) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', offsetWidth)
  if (offsetLeft) Object.defineProperty(HTMLElement.prototype, 'offsetLeft', offsetLeft)
  rootWidths.clear()
  observers.clear()
})

function deliverResizes(): void {
  for (const [element, callback] of [...observers]) {
    const inlineSize = groupWidth(element as HTMLElement)
    const entry = { target: element, borderBoxSize: [{ inlineSize, blockSize: 800 }] }
    act(() => callback([entry as unknown as ResizeObserverEntry], {} as ResizeObserver))
  }
}

function widthOf(id: string): number {
  const panel = document.getElementById(id)
  if (!panel) throw new Error(`no panel ${id}`)
  return Math.round(panelWidth(panel))
}

const filePeek = (open: boolean): DockedSplitProps => ({
  id: 'file-ask',
  open,
  width: 320,
  minWidth: 280,
  maxWidth: 960,
  defaultWidth: () => 320,
  onWidthChange: () => {},
  onDismiss: () => {},
  resizeLabel: 'Resize the file',
  panel: <div>file</div>,
  children: <div>page</div>,
})

function Shell({ peekOpen, storedPeekWidth = null }: { peekOpen: boolean; storedPeekWidth?: number | null }): JSX.Element {
  return <DockedSplit {...filePeek(peekOpen)} restoreWidth={() => storedPeekWidth} />
}

describe('DockedSplit with the real panel library', () => {
  it('leaves a phone’s whole row to the page when nothing is docked', () => {
    rootWidths.set('file-ask', 390)
    render(<Shell peekOpen={false} />)
    deliverResizes()

    expect(widthOf('file-ask-panel')).toBe(0)
    expect(widthOf('file-ask-page')).toBe(390)
  })

  it('leaves a phone’s whole row to the page when the reader once dragged the file wider', () => {
    rootWidths.set('file-ask', 390)
    render(<Shell peekOpen={false} storedPeekWidth={620} />)
    deliverResizes()

    expect(widthOf('file-ask-panel')).toBe(0)
    expect(widthOf('file-ask-page')).toBe(390)
  })

  it('stays shut when it mounts closed in a group with no width yet', () => {
    rootWidths.set('file-ask', 0)
    render(<DockedSplit {...filePeek(false)} />)

    rootWidths.set('file-ask', 390)
    deliverResizes()

    expect(widthOf('file-ask-panel')).toBe(0)
  })

  it('opens at the reader’s width beside the page, and gives the row back when shut', () => {
    rootWidths.set('file-ask', 1440)
    const { rerender } = render(<Shell peekOpen={false} />)
    deliverResizes()

    rerender(<Shell peekOpen />)
    expect(widthOf('file-ask-panel')).toBe(320)
    expect(widthOf('file-ask-page')).toBe(1120)

    rerender(<Shell peekOpen={false} />)
    expect(widthOf('file-ask-panel')).toBe(0)
    expect(widthOf('file-ask-page')).toBe(1440)
  })

  it('opens a drawing only as wide as leaves the page its floor: 392px beside a 360px chat on a tablet beside the rail', () => {
    rootWidths.set('file-ask', 752)
    const beside = (open: boolean): DockedSplitProps => ({ ...filePeek(open), width: 480, pageFloor: 360 })
    const { rerender } = render(<DockedSplit {...beside(false)} />)
    deliverResizes()

    rerender(<DockedSplit {...beside(true)} />)
    expect(widthOf('file-ask-panel')).toBe(392)
    expect(widthOf('file-ask-page')).toBe(360)
  })

  it('never cuts the width the reader chose for the page’s floor, only a drawing’s widening', () => {
    rootWidths.set('file-ask', 752)
    const own = (open: boolean): DockedSplitProps => ({ ...filePeek(open), width: 440, ownWidth: 440, pageFloor: 360 })
    const { rerender } = render(<DockedSplit {...own(false)} />)
    deliverResizes()

    rerender(<DockedSplit {...own(true)} />)
    expect(widthOf('file-ask-panel')).toBe(440)
  })

  it('opens at the reader’s width where the page keeps its floor anyway', () => {
    rootWidths.set('file-ask', 1168)
    const beside = (open: boolean): DockedSplitProps => ({ ...filePeek(open), width: 480, pageFloor: 360 })
    const { rerender } = render(<DockedSplit {...beside(false)} />)
    deliverResizes()

    rerender(<DockedSplit {...beside(true)} />)
    expect(widthOf('file-ask-panel')).toBe(480)
    expect(widthOf('file-ask-page')).toBe(688)
  })

  it('opens at the reader’s width when it mounts open', () => {
    rootWidths.set('file-ask', 1440)
    render(<Shell peekOpen />)
    deliverResizes()

    expect(widthOf('file-ask-panel')).toBe(320)
  })
})

function layRowOut(): void {
  // jsdom reflects no ARIA; the library reads this to skip a disabled seam.
  Object.defineProperty(HTMLElement.prototype, 'ariaDisabled', {
    configurable: true,
    get(this: HTMLElement) {
      return this.getAttribute('aria-disabled')
    },
  })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const element = this as HTMLElement
    if (element.hasAttribute('data-group')) return new DOMRect(0, 0, groupWidth(element), 800)
    if (element.hasAttribute('data-panel')) return new DOMRect(panelLeft(element), 0, panelWidth(element), 800)
    if (element.hasAttribute('data-separator')) return new DOMRect(seamLeft(element), 0, 1, 800)
    return new DOMRect()
  })
}

function drag(from: number, to: number): void {
  const at = (type: string, clientX: number, buttons: number): void => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY: 400, buttons })
    const target = document.getElementById('file-ask-page') ?? document.body
    act(() => void target.dispatchEvent(event))
  }
  at('pointerdown', from, 1)
  at('pointermove', to, 1)
  at('pointerup', to, 0)
}

describe('DockedSplit dragged at the window’s edge', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    delete (HTMLElement.prototype as { ariaDisabled?: unknown }).ariaDisabled
  })

  function dock(open: boolean) {
    const onWidthChange = vi.fn()
    rootWidths.set('file-ask', 1280)
    layRowOut()
    render(<DockedSplit {...filePeek(open)} onWidthChange={onWidthChange} />)
    deliverResizes()
    return onWidthChange
  }

  it('cannot be dragged open while nothing is docked', () => {
    const onWidthChange = dock(false)

    drag(1278, 850)

    expect(widthOf('file-ask-panel')).toBe(0)
    expect(widthOf('file-ask-page')).toBe(1280)
    expect(onWidthChange).not.toHaveBeenCalled()
  })

  it('raises the seam over both panels, so a double-click beside its line reaches it and resets the width', () => {
    const onWidthChange = dock(true)
    const seam = document.querySelector<HTMLElement>('[data-slot="resizable-handle"]')!

    fireEvent.doubleClick(seam)

    expect(seam.className).toContain('z-10')
    expect(onWidthChange).toHaveBeenLastCalledWith(filePeek(true).defaultWidth())
  })

  it('is dragged wider at its seam once something is', () => {
    const onWidthChange = dock(true)

    drag(960, 800)

    expect(widthOf('file-ask-panel')).toBe(480)
    expect(onWidthChange.mock.lastCall?.[0]).toBeCloseTo(480, 1)
  })
})

interface Glide {
  target: HTMLElement
  keyframes: Keyframe[]
  options: KeyframeAnimationOptions
  finish: () => void
  cancelled: boolean
  state: AnimationPlayState
}

function recordGlides(): Glide[] {
  const glides: Glide[] = []
  Object.defineProperty(document, 'timeline', { configurable: true, value: { currentTime: 0 } })
  Object.defineProperty(HTMLElement.prototype, 'animate', {
    configurable: true,
    writable: true,
    value(this: HTMLElement, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
      let settle: (motion: Animation) => void = () => {}
      let abort: (reason: unknown) => void = () => {}
      const finished = new Promise<Animation>((resolve, reject) => {
        settle = resolve
        abort = reject
      })
      finished.catch(() => {})
      const glide: Glide = { target: this, keyframes, options, finish: () => {}, cancelled: false, state: 'running' }
      const motion = {
        finished,
        get playState() {
          return glide.state
        },
        pause: () => {
          glide.state = 'paused'
        },
        set startTime(_: CSSNumberish | null) {
          glide.state = 'running'
        },
        cancel: () => {
          if (glide.cancelled) return
          glide.cancelled = true
          glide.state = 'idle'
          abort(new DOMException('cancelled', 'AbortError'))
        },
      } as unknown as Animation
      glide.finish = () => settle(motion)
      glides.push(glide)
      return motion
    },
  })
  return glides
}

const growOf = (glides: Glide[], id: string): string | undefined =>
  glides.find((glide) => glide.target.id === id)?.keyframes[0]?.flexGrow as string | undefined

function shareOf(glides: Glide[], id: string): number {
  const page = Number(growOf(glides, 'file-ask-page'))
  const panel = Number(growOf(glides, 'file-ask-panel'))
  return Number(growOf(glides, id)) / (page + panel)
}

describe('DockedSplit moving the row', () => {
  afterEach(() => {
    delete (HTMLElement.prototype as { animate?: unknown }).animate
    delete (document as { timeline?: unknown }).timeline
  })

  it('glides the page wider as the panel shuts, the real panel in the row until it has gone', async () => {
    const glides = recordGlides()
    rootWidths.set('file-ask', 1440)
    const { rerender } = render(<Shell peekOpen={false} />)
    deliverResizes()
    rerender(<Shell peekOpen />)
    for (const glide of glides.splice(0)) glide.finish()
    await act(async () => {})

    rerender(<Shell peekOpen={false} />)

    expect(shareOf(glides, 'file-ask-page')).toBeCloseTo(1120 / 1440, 3)
    expect(shareOf(glides, 'file-ask-panel')).toBeCloseTo(320 / 1440, 3)
    expect(glides.every((glide) => Number(glide.options.duration) > 0)).toBe(true)
    expect(widthOf('file-ask-page')).toBe(1440)
    expect(document.getElementById('file-ask-panel')?.textContent).toBe('file')
    expect(document.querySelector('[data-separator]')).not.toBeNull()

    await act(async () => {
      for (const glide of glides) glide.finish()
    })

    expect(document.querySelector('[data-separator]')).toBeNull()
    expect(glides.every((glide) => glide.cancelled)).toBe(true)
  })

  it('glides the page narrower as the panel opens, from the row it had, its clock started a frame after the open row is painted', () => {
    const glides = recordGlides()
    rootWidths.set('file-ask', 1440)
    const { rerender } = render(<Shell peekOpen={false} />)
    deliverResizes()

    vi.useFakeTimers({ toFake: ['requestAnimationFrame'] })
    rerender(<Shell peekOpen />)

    expect(glides.map((glide) => glide.state)).toEqual(glides.map(() => 'paused'))
    vi.advanceTimersToNextFrame()
    expect(glides.map((glide) => glide.state)).toEqual(glides.map(() => 'paused'))
    vi.advanceTimersToNextFrame()
    vi.useRealTimers()
    expect(glides.map((glide) => glide.state)).toEqual(glides.map(() => 'running'))
    expect(shareOf(glides, 'file-ask-page')).toBe(1)
    expect(shareOf(glides, 'file-ask-panel')).toBe(0)
    expect(widthOf('file-ask-panel')).toBe(320)
  })

  it('changes the row once, unmoving, for a reader who asked for less motion', () => {
    const glides = recordGlides()
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduce'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    rootWidths.set('file-ask', 1440)
    const { rerender } = render(<Shell peekOpen={false} />)
    deliverResizes()
    rerender(<Shell peekOpen />)
    rerender(<Shell peekOpen={false} />)

    expect(glides).toEqual([])
    expect(widthOf('file-ask-page')).toBe(1440)
    expect(document.querySelector('[data-separator]')).toBeNull()
  })
})
