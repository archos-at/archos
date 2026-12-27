import type { JSX } from 'react'
import { act, render } from '@/test-utils'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { PAGE_AWAITED_FOR_MS, PageSwipe } from './page-swipe'
import type { RailMode } from './rail-mode'
import { useRailSide } from './rail-side'

interface Played {
  element: Element
  keyframes: Keyframe[]
  animation: { pause: () => void; play: () => void; cancel: () => void; onfinish: (() => void) | null }
}

let played: Played[] = []
let reduced = false
vi.mock('@/components/motion/reduced-motion', () => ({
  prefersReducedMotion: () => reduced,
  usePrefersReducedMotion: () => reduced,
}))

beforeEach(() => {
  played = []
  reduced = false
  vi.useFakeTimers()
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([new DOMRect(0, 0, 390, 844)] as unknown as DOMRectList)
  Element.prototype.animate = function animate(this: Element, keyframes: Keyframe[]) {
    const animation = { pause: vi.fn(), play: vi.fn(), cancel: vi.fn(), onfinish: null }
    played.push({ element: this, keyframes, animation })
    return animation as unknown as Animation
  } as unknown as typeof Element.prototype.animate
})

afterEach(() => {
  act(() => useRailSide.getState().settle())
  document.querySelector('[data-slot="sidebar-drawer"]')?.remove()
  Reflect.deleteProperty(Element.prototype, 'animate')
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function Shell({ side, loading = false }: { side: RailMode; loading?: boolean }): JSX.Element {
  return (
    <div>
      <div data-slot="phone-floating-bar" />
      <main key={side}>{loading ? <div aria-busy="true" /> : <h1>{side}</h1>}</main>
      <PageSwipe side={side} />
    </div>
  )
}

const press = (mode: RailMode): void =>
  act(() => useRailSide.getState().begin({ mode, projectId: mode === 'project' ? 'p1' : null, path: '/app' }))

const leavingPage = (): HTMLElement => document.querySelector('[data-slot="page-leaving"]')!
const moveOf = (element: Element | null): Played => played.find((move) => move.element === element)!
const shift = ({ keyframes }: Played, at: 0 | -1): unknown => keyframes.at(at)!.translate
const pageOf = (container: HTMLElement): Element | null => container.querySelector('main:not([data-still])')

describe('PageSwipe', () => {
  test('to the project, the personal page leaves to the left while the project page comes from the right', () => {
    const { container, rerender } = render(<Shell side="personal" />)
    press('project')
    rerender(<Shell side="project" />)

    const old = leavingPage().firstElementChild
    expect(old).toHaveTextContent('personal')
    expect(shift(moveOf(old), -1)).toBe('-64px 0')
    expect(shift(moveOf(pageOf(container)), 0)).toBe('64px 0')
    for (const { animation } of played) expect(animation.play).toHaveBeenCalledTimes(1)
  })

  test('back to the personal side it moves the other way', () => {
    const { container, rerender } = render(<Shell side="project" />)
    press('personal')
    rerender(<Shell side="personal" />)

    expect(shift(moveOf(leavingPage().firstElementChild), -1)).toBe('64px 0')
    expect(shift(moveOf(pageOf(container)), 0)).toBe('-64px 0')
  })

  test.each([
    { side: 'project', other: 'personal', raised: [] },
    { side: 'personal', other: 'project', raised: ['MAIN'] },
  ] as const)('on the way to $side, only a page whose own edge leads lies over the old one, and the phone’s bar over both', ({ side, other, raised }) => {
    const { rerender } = render(<Shell side={other} />)
    press(side)
    rerender(<Shell side={side} />)
    expect(played.filter(({ keyframes }) => 'zIndex' in keyframes[0]!).map(({ element }) => element.tagName)).toEqual([...raised])
  })

  test('beside the open drawer the pages push each other through the strip, and neither fades', () => {
    const drawer = document.createElement('div')
    drawer.dataset.slot = 'sidebar-drawer'
    drawer.getBoundingClientRect = () => new DOMRect(0, 0, 320, 844)
    document.body.append(drawer)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 390, 844))
    const { container, rerender } = render(<Shell side="personal" />)
    press('project')
    rerender(<Shell side="project" />)

    expect(shift(moveOf(leavingPage().firstElementChild), -1)).toBe('-70px 0')
    expect(shift(moveOf(pageOf(container)), 0)).toBe('70px 0')
    for (const { keyframes } of played) expect(keyframes.map(({ opacity }) => opacity)).toEqual([1, 1, 1])
  })

  test('the old page stands until the new one has loaded', async () => {
    const { rerender } = render(<Shell side="personal" />)
    press('project')
    rerender(<Shell side="project" loading />)
    expect(leavingPage()).toHaveTextContent('personal')
    expect(played[0]!.animation.play).not.toHaveBeenCalled()

    rerender(<Shell side="project" />)
    await act(() => vi.advanceTimersByTimeAsync(0))
    expect(played[0]!.animation.play).toHaveBeenCalledTimes(1)
  })

  test('a page that takes longer arrives as its skeleton', () => {
    const { rerender } = render(<Shell side="personal" />)
    press('project')
    rerender(<Shell side="project" loading />)
    act(() => vi.advanceTimersByTime(PAGE_AWAITED_FOR_MS))
    expect(played[0]!.animation.play).toHaveBeenCalledTimes(1)
  })

  test('once it has moved, nothing of the old page is left', () => {
    const { rerender } = render(<Shell side="personal" />)
    press('project')
    rerender(<Shell side="project" />)
    act(() => played[0]!.animation.onfinish?.())
    expect(leavingPage()).toBeEmptyDOMElement()
    expect(leavingPage()).not.toBeVisible()
    for (const { animation } of played) expect(animation.cancel).toHaveBeenCalled()
  })

  test('pressed again on the way, the first swipe ends and only one old page is there', () => {
    const { rerender } = render(<Shell side="personal" />)
    press('project')
    rerender(<Shell side="project" />)
    const first = played.map(({ animation }) => animation)
    press('personal')
    rerender(<Shell side="personal" />)
    for (const animation of first) expect(animation.cancel).toHaveBeenCalled()
    expect(leavingPage().querySelectorAll('main')).toHaveLength(1)
    expect(leavingPage()).toHaveTextContent('project')
  })

  test('Back, a link and the browser’s own swipe change the page without it', () => {
    const { rerender } = render(<Shell side="personal" />)
    rerender(<Shell side="project" />)
    expect(played).toHaveLength(0)
    expect(leavingPage()).toBeEmptyDOMElement()
  })

  test('with reduced motion the page is simply there', () => {
    reduced = true
    const { rerender } = render(<Shell side="personal" />)
    press('project')
    rerender(<Shell side="project" />)
    expect(played).toHaveLength(0)
    expect(leavingPage()).toBeEmptyDOMElement()
  })
})
