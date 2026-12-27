const RADIX_PRESS_OUTSIDE = 'dismissableLayer.pointerDownOutside'
const OPEN_LAYER = ['[role="menu"]', '[role="listbox"]', '[data-slot="popover-content"]'].map((layer) => `${layer}[data-state="open"]`).join(', ')
const TOAST = '[data-sonner-toast]'

/** Radix closes a menu when the finger lands, and the click that follows would press what the menu uncovered.
    Every layer announces a press outside and cancels the announcement to stay open: only a tap that closed one is
    dropped. A popover decides on the click itself, so the empty page is clicked first and it answers in time. */
export function keepOutsideTapsFromThePage(page: Window): () => void {
  let announced: Event[] = []
  let watching = false

  const closedALayer = (): boolean => announced.some((announcement) => !announcement.defaultPrevented)
  const isTapOnThePage = (event: MouseEvent): boolean => watching && (event.type !== 'click' || event.detail > 0)
  const drop = (event: MouseEvent): void => {
    event.preventDefault()
    event.stopImmediatePropagation()
  }

  const onPointerDown = ({ pointerType, target }: PointerEvent): void => {
    announced = []
    watching = pointerType !== 'mouse' && target instanceof Element && !target.closest(TOAST) && page.document.querySelector(OPEN_LAYER) !== null
  }
  const onPointerCancel = (): void => {
    watching = false
  }
  const onAnnouncement = (event: Event): void => {
    announced.push(event)
  }
  const onMousePress = (event: MouseEvent): void => {
    if (isTapOnThePage(event) && closedALayer()) drop(event)
  }
  const letPopoversDecide = (event: MouseEvent): void => {
    if (isTapOnThePage(event)) page.document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  }
  const onClick = (event: MouseEvent): void => {
    if (!isTapOnThePage(event)) return
    watching = false
    if (closedALayer()) drop(event)
  }

  const listening = new AbortController()
  const capture = { capture: true, signal: listening.signal }
  page.addEventListener('pointerdown', onPointerDown, capture)
  page.addEventListener('pointercancel', onPointerCancel, capture)
  page.addEventListener(RADIX_PRESS_OUTSIDE, onAnnouncement, capture)
  page.addEventListener('mousedown', onMousePress, capture)
  page.addEventListener('mouseup', onMousePress, capture)
  page.addEventListener('click', letPopoversDecide, capture)
  page.addEventListener('click', onClick, capture)
  return () => listening.abort()
}
