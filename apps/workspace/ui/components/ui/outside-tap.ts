const OPEN_LAYER = ['[role="menu"]', '[role="listbox"]', '[data-slot="popover-content"]'].map((layer) => `${layer}[data-state="open"]`).join(', ')
const INSIDE_A_LAYER = `${OPEN_LAYER}, [data-radix-popper-content-wrapper]`
const TEXT_FIELD = 'input, textarea, [contenteditable="true"]'
const EVENTS_AFTER_A_TAP = ['mousedown', 'mouseup', 'click'] as const

function closesAnOpenLayer(target: Element): boolean {
  const layers = [...target.ownerDocument.querySelectorAll(OPEN_LAYER)]
  if (layers.length === 0 || target.closest(INSIDE_A_LAYER) || target.closest(TEXT_FIELD)) return false
  const controlled = target.closest('[aria-controls]')?.getAttribute('aria-controls')
  return !layers.some((layer) => layer.id === controlled)
}

/** Radix closes a menu when the finger lands, and the click that follows would press what the menu uncovered.
    A popover closes on that click, so an empty part of the page receives it instead. */
export function keepOutsideTapsFromThePage(page: Window): () => void {
  let swallowing = false

  const onPointerDown = (event: PointerEvent): void => {
    swallowing = event.pointerType === 'touch' && event.target instanceof Element && closesAnOpenLayer(event.target)
  }
  const onPointerCancel = (): void => {
    swallowing = false
  }
  const onMouseEvent = (event: MouseEvent): void => {
    const pressedByScriptOrKey = event.type === 'click' && event.detail === 0
    if (!swallowing || pressedByScriptOrKey) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.type !== 'click') return
    swallowing = false
    page.document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  }

  page.addEventListener('pointerdown', onPointerDown, true)
  page.addEventListener('pointercancel', onPointerCancel, true)
  for (const type of EVENTS_AFTER_A_TAP) page.addEventListener(type, onMouseEvent, true)
  return () => {
    page.removeEventListener('pointerdown', onPointerDown, true)
    page.removeEventListener('pointercancel', onPointerCancel, true)
    for (const type of EVENTS_AFTER_A_TAP) page.removeEventListener(type, onMouseEvent, true)
  }
}
