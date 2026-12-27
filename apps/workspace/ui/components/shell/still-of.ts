const holdsValue = (element: Element): element is HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement =>
  element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement

function copyDrawing(from: HTMLCanvasElement, to: HTMLCanvasElement): void {
  if (from.width > 0 && from.height > 0) to.getContext('2d')?.drawImage(from, 0, 0)
}

export interface Still {
  element: HTMLElement
  /** Puts it into `host` at the place where the original stood. */
  placeIn: (host: HTMLElement) => void
}

/** A copy of an element as it stands now: scrolled, filled in and drawn like the original, and moving no more. */
export function stillOf(original: HTMLElement): Still {
  const element = original.cloneNode(true) as HTMLElement
  element.removeAttribute('id')
  element.dataset.still = ''
  const { left, top, width, height } = original.getBoundingClientRect()
  const scrolled: Array<{ to: Element; top: number; left: number }> = []
  const copies = [element, ...element.querySelectorAll('*')]
  for (const [index, from] of [original, ...original.querySelectorAll('*')].entries()) {
    const to = copies[index]!
    if (from.scrollTop !== 0 || from.scrollLeft !== 0) scrolled.push({ to, top: from.scrollTop, left: from.scrollLeft })
    if (holdsValue(from) && holdsValue(to)) to.value = from.value
    if (from instanceof HTMLCanvasElement && to instanceof HTMLCanvasElement) copyDrawing(from, to)
    if (to instanceof HTMLIFrameElement) to.removeAttribute('src')
  }
  return {
    element,
    placeIn: (host) => {
      host.append(element)
      const origin = host.getBoundingClientRect()
      Object.assign(element.style, {
        position: 'absolute',
        inset: `${top - origin.top}px auto auto ${left - origin.left}px`,
        width: `${width}px`,
        height: `${height}px`,
      })
      for (const { to, top: down, left: across } of scrolled) to.scrollTo({ top: down, left: across, behavior: 'instant' })
    },
  }
}
