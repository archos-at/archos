import { animate } from 'motion/react'
import { create } from 'zustand'
import { asWebAnimation, motionBase, motionSnap, prefersReducedMotion } from '@/components/motion'

/** A drawing on its way between the picture in an answer and the view beside it. */
interface SheetFlight {
  documentId: string | null
  heading: 'view' | 'picture'
  /** Whether a sheet heading for the view is clear of the answer it was lifted from. */
  hasLeft: boolean
}

const AT_REST: SheetFlight = { documentId: null, heading: 'view', hasLeft: false }

export const useSheetFlight = create<SheetFlight>(() => AT_REST)

/** Whether the view still waits for this sheet. */
export const useIsSheetOnItsWay = (documentId: string): boolean =>
  useSheetFlight((state) => state.documentId === documentId && state.heading === 'view')

export const useIsSheetInTheAir = (documentId: string): boolean => useSheetFlight((state) => state.documentId === documentId)

export type Place = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>

const TRAVEL_SECONDS = 0.6
const TRAVEL_EASE: [number, number, number, number] = [0.4, 0, 0.1, 1]
const RETURN_SECONDS = 0.46
/** Beyond this share out of view the sheet was zoomed in: it would cross the chat as a cut-off piece, so it shows itself only once it is nearly whole. */
const PEEKS_OUT = 0.05
/** The share of the way after which the answer closes the gap the sheet left. */
const CLEAR_OF_ANSWER = 0.42
/** How long the sheet waits for a view to open, and over its place for a page that is not drawn yet. */
const WAIT_MS = 5000
/** What the view keeps free around a page: left and right, above, below. */
const STAGE_INSET = { side: 25, top: 16, foot: 64 }

/** The largest sheet of `aspect` that stands whole in the view's stage. */
export function sheetWithin(stage: Place, aspect: number): Place {
  const room = { width: stage.width - 2 * STAGE_INSET.side, height: stage.height - STAGE_INSET.top - STAGE_INSET.foot }
  const width = Math.max(1, Math.min(room.width, room.height * aspect))
  const height = width / aspect
  return {
    width,
    height,
    left: stage.left + STAGE_INSET.side + (room.width - width) / 2,
    top: stage.top + STAGE_INSET.top + (room.height - height) / 2,
  }
}

const between = (from: number, to: number, share: number): number => from + (to - from) * share

export const placeBetween = (from: Place, to: Place, share: number): Place => ({
  left: between(from.left, to.left, share),
  top: between(from.top, to.top, share),
  width: between(from.width, to.width, share),
  height: between(from.height, to.height, share),
})

/** What of `place` lies outside `frame`, as shares of `place`: top, right, bottom, left. */
export function hiddenShares(place: Place, frame: Place): [number, number, number, number] {
  const outside = (length: number, whole: number): number => Math.min(1, Math.max(0, length / whole))
  return [
    outside(frame.top - place.top, place.height),
    outside(place.left + place.width - frame.left - frame.width, place.width),
    outside(place.top + place.height - frame.top - frame.height, place.height),
    outside(frame.left - place.left, place.width),
  ]
}

function copyOf(sheet: HTMLElement, { width, height, left, top }: Place): { node: HTMLElement; marks: HTMLElement[] } | null {
  const picture = sheet.querySelector('canvas')
  if (!picture || picture.width === 0 || picture.classList.contains('invisible')) return null
  const node = sheet.cloneNode(true) as HTMLElement
  const canvas = node.querySelector('canvas')
  if (!canvas) return null
  canvas.width = picture.width
  canvas.height = picture.height
  canvas.getContext('2d')?.drawImage(picture, 0, 0)
  node.classList.remove('invisible')
  node.setAttribute('aria-hidden', 'true')
  node.dataset.sheetFlight = ''
  Object.assign(node.style, {
    position: 'fixed',
    zIndex: '60',
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
    maxWidth: 'none',
    margin: '0',
    pointerEvents: 'none',
    transformOrigin: '0 0',
    willChange: 'transform',
  })
  return { node, marks: Array.from(node.children).filter((child): child is HTMLElement => child instanceof HTMLElement && !child.contains(canvas)) }
}

const isOnScreen = ({ top, height, width }: Place): boolean => width > 0 && top + height * 0.75 > 0 && top + height * 0.25 < window.innerHeight

const seenAt = (at: Place, laid: Place): string =>
  `translate3d(${at.left - laid.left}px, ${at.top - laid.top}px, 0) scale(${at.width / laid.width})`

const stageOf = (documentId: string): HTMLElement | null => {
  const stage = document.querySelector<HTMLElement>(`[data-sheet-stage="${CSS.escape(documentId)}"]`)
  return stage && !stage.closest('[data-mode=parked]') ? stage : null
}

const pageOn = (stage: HTMLElement, page: number): HTMLElement | null => stage.querySelector<HTMLElement>(`[data-page="${page}"]`)

const slideOf = (element: Element | null): number => {
  const { transform } = element ? getComputedStyle(element) : { transform: 'none' }
  return transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m41
}

/** Where the stage stands once the view beside the chat has slid in: its content keeps its width meanwhile and hangs over the edge. */
function stageAtRest(stage: HTMLElement): Place {
  const { left, top, width, height } = stage.getBoundingClientRect()
  const dock = stage.closest('[data-panel]')
  const edge = dock?.closest('[data-group]')?.getBoundingClientRect().right
  const hangsOver = dock?.firstElementChild?.getBoundingClientRect().right
  const slide = slideOf(stage.closest('[data-mode]'))
  return { left: left - slide - Math.max(0, edge !== undefined && hangsOver !== undefined ? hangsOver - edge : 0), top, width, height }
}

interface Landing {
  documentId: string
  painted: () => void
  abandon: () => void
}

let current: Landing | null = null

/** Tells a sheet on its way that the page under it is drawn. */
export const receiveSheet = (documentId: string): void => {
  if (current?.documentId === documentId) current.painted()
}

function fadeOut(node: HTMLElement): void {
  const fade = node.animate([{ opacity: 1 }, { opacity: 0 }], { ...asWebAnimation(motionBase), fill: 'forwards' })
  fade.onfinish = () => node.remove()
  fade.oncancel = () => node.remove()
}

/** Lifts the pictured sheet off its card and carries it to where the view shows the document; the view keeps its stage empty until it lands. */
export function sendSheet(sheet: HTMLElement | null, { documentId, page }: { documentId: string; page: number }): void {
  if (!sheet || prefersReducedMotion()) return
  const from = sheet.getBoundingClientRect()
  const copy = isOnScreen(from) ? copyOf(sheet, from) : null
  if (!copy) return
  current?.abandon()
  document.body.append(copy.node)
  for (const mark of copy.marks) mark.animate([{ opacity: 1 }, { opacity: 0 }], { ...asWebAnimation(motionSnap), fill: 'forwards' })
  useSheetFlight.setState({ documentId, heading: 'view', hasLeft: false })

  const kept = document.querySelector<HTMLElement>(`[data-sheet-stage="${CSS.escape(documentId)}"]`)
  let isPainted = Boolean(kept && pageOn(kept, page)?.querySelector('canvas')?.width)
  let hasArrived = false
  let frame = 0
  const timers: number[] = []
  const land = (): void => {
    if (current !== flight) return
    current = null
    cancelAnimationFrame(frame)
    for (const timer of timers) window.clearTimeout(timer)
    useSheetFlight.setState(AT_REST)
    fadeOut(copy.node)
  }
  const flight: Landing = {
    documentId,
    painted: () => {
      isPainted = true
      if (hasArrived) land()
    },
    abandon: land,
  }
  current = flight
  const leave = (): void => {
    const stage = stageOf(documentId)
    if (!stage) {
      frame = requestAnimationFrame(leave)
      return
    }
    const to = sheetWithin(stageAtRest(stage), from.width / from.height)
    const travel = copy.node.animate([{ transform: 'none' }, { transform: seenAt(to, from) }], {
      ...asWebAnimation({ duration: TRAVEL_SECONDS, ease: TRAVEL_EASE }),
      fill: 'forwards',
    })
    timers.push(window.setTimeout(() => useSheetFlight.setState({ hasLeft: true }), TRAVEL_SECONDS * CLEAR_OF_ANSWER * 1000))
    travel.onfinish = () => {
      hasArrived = true
      if (isPainted) land()
    }
  }
  timers.push(window.setTimeout(land, WAIT_MS))
  frame = requestAnimationFrame(leave)
}

/** Brings the sheet back from the view that closes into its picture, whose place moves while the answer makes room again. */
export function returnSheet(sheet: HTMLElement | null, { documentId, page }: { documentId: string; page: number }): void {
  if (!sheet || prefersReducedMotion()) return
  const stage = stageOf(documentId)
  const shown = stage && pageOn(stage, page)
  const laid = sheet.getBoundingClientRect()
  if (!stage || !shown || !isOnScreen(laid)) return
  const copy = copyOf(sheet, laid)
  if (!copy) return
  const from = shown.getBoundingClientRect()
  const hidden = hiddenShares(from, stage.getBoundingClientRect())
  current?.abandon()
  for (const mark of copy.marks) mark.style.opacity = '0'
  const show = (share: number): void => {
    copy.node.style.transform = seenAt(placeBetween(from, sheet.getBoundingClientRect(), share), laid)
    copy.node.style.clipPath = share < 1 ? `inset(${hidden.map((side) => `${side * (1 - share) * 100}%`).join(' ')})` : ''
  }
  show(0)
  document.body.append(copy.node)
  const wasZoomedIn = hidden.some((side) => side > PEEKS_OUT)
  copy.node.animate(
    wasZoomedIn ? [{ opacity: 0 }, { opacity: 0, offset: 0.3 }, { opacity: 1, offset: 0.75 }, { opacity: 1 }] : [{ opacity: 0 }, { opacity: 1 }],
    { duration: wasZoomedIn ? RETURN_SECONDS * 1000 : 120 },
  )
  useSheetFlight.setState({ documentId, heading: 'picture', hasLeft: true })
  const land = (): void => {
    if (current !== flight) return
    current = null
    travel.stop()
    useSheetFlight.setState(AT_REST)
    fadeOut(copy.node)
  }
  const flight: Landing = { documentId, painted: () => {}, abandon: land }
  current = flight
  const travel = animate(0, 1, { duration: RETURN_SECONDS, ease: TRAVEL_EASE, onUpdate: show, onComplete: land })
}
