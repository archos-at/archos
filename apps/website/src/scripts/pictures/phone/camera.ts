import type { Player } from '../player'

export interface View {
  at: readonly [x: number, y: number]
  zoom: number
  /** How far the drawing may leave its lower edge above the sheet, in pixels. */
  lift?: number
}

/** Looks at one point of a drawing, in the drawing's own pixels, and never past its edge. */
export const cameraOf = ({ one }: Player): ((view: View) => void) => {
  const [stage, plane] = [one('[data-stage]'), one('[data-plane]')]
  return ({ at: [x, y], zoom, lift = 0 }) => {
    const within = (point: number, room: number, size: number): number => Math.min(0, Math.max(room - size * zoom, room / 2 - point * zoom))
    plane.style.setProperty('--z', String(zoom))
    plane.style.transform = `translate(${within(x, stage.offsetWidth, plane.offsetWidth)}px, ${within(y, stage.offsetHeight, plane.offsetHeight) - lift}px) scale(${zoom})`
  }
}
