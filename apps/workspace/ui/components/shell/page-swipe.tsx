'use client'

import { Component, createRef, type JSX } from 'react'

import { asWebAnimation, motionDeliberate } from '@/components/motion'
import { prefersReducedMotion } from '@/components/motion/reduced-motion'
import { SIDE_DIRECTION, type RailMode } from './rail-mode'
import { useRailSide } from './rail-side'
import { stillOf, type Still } from './still-of'

const PAGE = ':scope > main'
const PHONE_BAR = '[data-slot="phone-floating-bar"]'
const LOADING = '[aria-busy="true"]'
const TRAVEL_PX = 64
/** For a page that comes from the left, whose own edge leads. From the right, the old page's edge uncovers it. */
const OVER_THE_OLD_PAGE: Keyframe[] = [{ zIndex: 1 }, { zIndex: 1 }]
const SWIPE = asWebAnimation(motionDeliberate)
/** A page that is there by then arrives as itself, a slower one as its skeleton. */
export const PAGE_AWAITED_FOR_MS = 300

interface Leaving {
  stills: Still[]
  travel: number
  fades: boolean
}

const shown = (part: HTMLElement): boolean => typeof part.animate === 'function' && part.getClientRects().length > 0

/** Beside the phone's open drawer only a strip of the page shows, and in it the new page pushes the old one out edge to edge. */
function stripBesideDrawer(page: Element): number | null {
  const drawer = document.querySelector('[data-slot="sidebar-drawer"]')
  return drawer && Math.max(0, page.getBoundingClientRect().right - drawer.getBoundingClientRect().right)
}

function onceLoaded(page: Element, then: () => void): () => void {
  if (!page.querySelector(LOADING)) {
    then()
    return () => {}
  }
  const stop = (): void => {
    observer.disconnect()
    clearTimeout(patience)
  }
  const go = (): void => {
    stop()
    then()
  }
  const observer = new MutationObserver(() => page.querySelector(LOADING) ?? go())
  const patience = setTimeout(go, PAGE_AWAITED_FOR_MS)
  observer.observe(page, { childList: true, subtree: true, attributeFilter: ['aria-busy'] })
  return stop
}

/** The switch takes the page with it: the old one stands until the new one is there, then both move the way the switch points. */
export class PageSwipe extends Component<{ side: RailMode }> {
  private readonly host = createRef<HTMLDivElement>()
  private end = (): void => {}

  override getSnapshotBeforeUpdate(before: { side: RailMode }): Leaving | null {
    const pressed = useRailSide.getState().pending?.mode === this.props.side
    if (before.side === this.props.side || !pressed || prefersReducedMotion()) return null
    const [page, ...rest] = this.parts()
    if (!page) return null
    const strip = stripBesideDrawer(page)
    const stills = [page, ...rest].map(stillOf)
    this.end()
    return { stills, travel: strip ?? TRAVEL_PX, fades: strip === null }
  }

  override componentDidUpdate(_before: unknown, _state: unknown, leaving: Leaving | null): void {
    const host = this.host.current
    if (leaving && host) this.swipe(host, leaving)
  }

  override componentWillUnmount(): void {
    this.end()
  }

  private parts(): HTMLElement[] {
    const shell = this.host.current?.parentElement
    return [PAGE, PHONE_BAR].flatMap((part) => shell?.querySelector<HTMLElement>(part) ?? []).filter(shown)
  }

  private swipe(host: HTMLElement, { stills, travel, fades }: Leaving): void {
    host.hidden = false
    for (const still of stills) still.placeIn(host)
    const by = SIDE_DIRECTION[this.props.side] * travel
    const unseen = fades ? 0 : 1
    const arrives: Keyframe[] = [
      { translate: `${by}px 0`, opacity: unseen },
      { opacity: unseen, offset: 0.3 },
      { translate: '0 0', opacity: 1 },
    ]
    const leaves: Keyframe[] = [
      { translate: '0 0', opacity: 1 },
      { opacity: unseen, offset: 0.6 },
      { translate: `${-by}px 0`, opacity: unseen },
    ]
    const parts = this.parts()
    const page = parts[0]!
    const moves = [
      ...stills.map(({ element }) => element.animate(leaves, { ...SWIPE, fill: 'forwards' })),
      ...parts.map((part) => part.animate(arrives, { ...SWIPE, fill: 'backwards' })),
      ...(by < 0 ? [page.animate(OVER_THE_OLD_PAGE, { ...SWIPE, fill: 'backwards' })] : []),
    ]
    for (const move of moves) move.pause()
    const stopWaiting = onceLoaded(page, () => {
      for (const move of moves) move.play()
    })
    this.end = () => {
      this.end = () => {}
      stopWaiting()
      for (const move of moves) move.cancel()
      host.replaceChildren()
      host.hidden = true
    }
    moves[0]!.onfinish = () => this.end()
  }

  override render(): JSX.Element {
    return <div ref={this.host} hidden inert data-slot="page-leaving" className="pointer-events-none absolute inset-0 overflow-hidden" />
  }
}
