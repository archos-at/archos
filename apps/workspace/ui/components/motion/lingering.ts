import { asWebAnimation, motionQuick, motionQuickExit, prefersReducedMotion } from './index'

interface Scrolled {
  index: number
  top: number
  left: number
}

export interface LastSight {
  panel: HTMLElement
  scrolled: readonly Scrolled[]
}

export const LONGEST_HOLD_MS = 1500

const HELD = 'data-held'

export const contentOf = (place: HTMLElement): Element | null => Array.from(place.children).find((child) => !child.hasAttribute(HELD)) ?? null

const everythingIn = (panel: HTMLElement) => [panel, ...panel.querySelectorAll<HTMLElement>('*')]

/** The panel as it stands, taken before React removes it. What is drawn on a canvas cannot be copied, so there the panel itself stays. */
export function lastSightOf(panel: HTMLElement): LastSight {
  const scrolled = everythingIn(panel).flatMap(({ scrollTop: top, scrollLeft: left }, index) => (top || left ? [{ index, top, left }] : []))
  return { panel: panel.querySelector('canvas') ? panel : (panel.cloneNode(true) as HTMLElement), scrolled }
}

function standAsPicture({ panel, scrolled }: LastSight, place: HTMLElement): void {
  panel.setAttribute('inert', '')
  panel.setAttribute('aria-hidden', 'true')
  const elements = everythingIn(panel)
  for (const element of elements) {
    for (const name of ['id', 'role', 'aria-label', 'aria-modal', 'data-testid', 'data-viewer-cover']) element.removeAttribute(name)
    if (element.style) element.style.animation = 'none'
  }
  panel.style.pointerEvents = 'none'
  place.append(panel)
  for (const { index, top, left } of scrolled) elements[index]?.scrollTo({ top, left, behavior: 'instant' })
}

/** Lets a panel React has just taken away fade out over what it covered. Nothing can be done in it any more. */
export function fadeOutTakenAway(sight: LastSight, place: HTMLElement, leaving: Keyframe = {}): void {
  const { panel } = sight
  if (panel.isConnected || !place.isConnected || prefersReducedMotion() || typeof panel.animate !== 'function') return
  standAsPicture(sight, place)
  const fade = panel.animate([{}, { opacity: 0, ...leaving }], { ...asWebAnimation(motionQuickExit), fill: 'forwards' })
  fade.onfinish = fade.oncancel = () => panel.remove()
}

/** Keeps the last sight of a place over it while what follows is still on its way there, then fades it. Says whether it still stands. */
export function holdUntilFollowed(sight: LastSight, place: HTMLElement, hasFollowed: () => boolean): () => boolean {
  const { panel } = sight
  if (panel.isConnected || !place.isConnected || typeof panel.animate !== 'function') return () => false
  const cover = document.createElement('div')
  cover.setAttribute(HELD, '')
  cover.className = place.className
  Object.assign(cover.style, { position: 'absolute', inset: '0', zIndex: '40' })
  standAsPicture(sight, cover)
  place.append(cover)
  let holds = true
  const look = () => {
    if (hasFollowed()) letGo()
  }
  const watch = new MutationObserver(look)
  const letGo = () => {
    if (!holds) return
    holds = false
    watch.disconnect()
    place.removeEventListener('load', look, true)
    clearTimeout(longest)
    if (prefersReducedMotion()) return cover.remove()
    const fade = cover.animate([{}, { opacity: 0 }], { ...asWebAnimation(motionQuick), fill: 'forwards' })
    fade.onfinish = fade.oncancel = () => cover.remove()
  }
  const longest = setTimeout(letGo, LONGEST_HOLD_MS)
  watch.observe(place, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-busy', 'data-page-painted'] })
  place.addEventListener('load', look, true)
  requestAnimationFrame(() => requestAnimationFrame(look))
  return () => holds
}
