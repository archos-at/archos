import { animate } from 'motion/react'
import { create } from 'zustand'
import { asWebAnimation, motionBase, prefersReducedMotion } from '@/components/motion'

/** A drawing on its way from the picture someone pressed to its place in the view that opens. */
interface SheetFlight {
  documentId: string | null
  /** False while the sheet still lies where it was lifted, until the view has a place for it. */
  hasLeft: boolean
}

export const useSheetFlight = create<SheetFlight>(() => ({ documentId: null, hasLeft: false }))

export const useIsSheetOnItsWay = (documentId: string): boolean => useSheetFlight((state) => state.documentId === documentId)

type Place = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>

const TRAVEL_SECONDS = 0.62
const TRAVEL_EASE: [number, number, number, number] = [0.6, 0, 0.15, 1]
/** How long the sheet waits over its place for a page that is not drawn yet. */
const WAIT_MS = 5000
/** What the view keeps free around a page: left and right, above, below. */
const STAGE_INSET = { side: 12, top: 16, foot: 64 }
/** How far of the way to a place that moved the sheet's aim goes per frame. */
const AIM_FOLLOWS = 0.3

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

function pictureOf(sheet: HTMLElement): CanvasImageSource | null {
  const canvas = sheet.querySelector('canvas')
  return canvas && canvas.width > 0 && !canvas.classList.contains('invisible') ? canvas : null
}

function copyOf(sheet: HTMLElement, { width, height, left, top }: Place): HTMLElement | null {
  const picture = pictureOf(sheet)
  if (!(picture instanceof HTMLCanvasElement)) return null
  const copy = sheet.cloneNode(true) as HTMLElement
  const canvas = copy.querySelector('canvas')
  if (!canvas) return null
  canvas.width = picture.width
  canvas.height = picture.height
  canvas.getContext('2d')?.drawImage(picture, 0, 0)
  copy.setAttribute('aria-hidden', 'true')
  copy.dataset.sheetFlight = ''
  Object.assign(copy.style, {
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
  for (const mark of copy.children) {
    if (!mark.contains(canvas)) mark.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' })
  }
  return copy
}

const isOnScreen = ({ top, height, width }: Place): boolean => width > 0 && top + height * 0.75 > 0 && top + height * 0.25 < window.innerHeight

let landing: ((painted: boolean) => void) | null = null

/** Tells a sheet on its way that the page under it is drawn. */
export const receiveSheet = (documentId: string): void => {
  if (useSheetFlight.getState().documentId === documentId) landing?.(true)
}

/** Lifts the pictured sheet off its card and carries it to where the view shows the document; the view keeps its stage empty until it lands. */
export function sendSheet(sheet: HTMLElement | null, { documentId, page }: { documentId: string; page: number }): void {
  if (!sheet || prefersReducedMotion()) return
  const from = sheet.getBoundingClientRect()
  const copy = isOnScreen(from) ? copyOf(sheet, from) : null
  if (!copy) return
  landing?.(false)
  document.body.append(copy)
  useSheetFlight.setState({ documentId, hasLeft: false })

  let share = 0
  let isPainted = false
  let frame = 0
  let aim: Place | null = null
  const startedAt = performance.now()

  const target = (): Place | null => {
    const well = document.querySelector<HTMLElement>(`[data-sheet-stage="${CSS.escape(documentId)}"]`)
    if (!well) return null
    const drawn = well.querySelector<HTMLElement>(`[data-page="${page}"]`)?.getBoundingClientRect()
    return drawn && drawn.width > 0 ? drawn : sheetWithin(well.getBoundingClientRect(), from.width / from.height)
  }
  const land = (): void => {
    landing = null
    cancelAnimationFrame(frame)
    travel?.stop()
    useSheetFlight.setState({ documentId: null, hasLeft: false })
    const fade = copy.animate([{ opacity: 1 }, { opacity: 0 }], { ...asWebAnimation(motionBase), fill: 'forwards' })
    fade.onfinish = () => copy.remove()
    fade.oncancel = () => copy.remove()
  }
  let travel: ReturnType<typeof animate> | null = null
  const step = (): void => {
    const next = target()
    if (next) {
      aim = aim ? placeBetween(aim, next, share >= 1 ? 1 : AIM_FOLLOWS) : next
      if (!travel) {
        travel = animate(0, 1, { duration: TRAVEL_SECONDS, ease: TRAVEL_EASE, onUpdate: (value) => (share = value) })
        useSheetFlight.setState({ hasLeft: true })
      }
      const at = placeBetween(from, aim, share)
      copy.style.transform = `translate3d(${at.left - from.left}px, ${at.top - from.top}px, 0) scale(${at.width / from.width})`
    }
    const waited = performance.now() - startedAt
    if ((share >= 1 && isPainted) || waited > WAIT_MS || (travel && !next)) land()
    else frame = requestAnimationFrame(step)
  }
  landing = (painted) => {
    if (painted) isPainted = true
    else land()
  }
  frame = requestAnimationFrame(step)
}
