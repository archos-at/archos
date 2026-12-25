import { CLEAR_HEIGHT, FLOORS, house, UPPER } from '../../lib/building/house'
import { POSES } from '../../lib/building/poses'
import { mountStage, place, settle, whenSeen, wireStoryButton } from '../stage'

const POSTER = { width: 1000, height: 640 }
const REQUIRED = 2.6
/** Where the height is measured: in the office on the upper storey, clear of its furniture. */
const MEASURED_AT = 10.3
/** The office from its outer wall to the meeting room: what lies below the required height is missing here. */
const ROOM = [0.4, 12] as const
const LABEL_AT = 7.2
const LEVEL = FLOORS[UPPER]

/** To the centimetre, as the label says it. */
const centimetres = (metres: number): number => Math.round(metres * 100)
const tooLow = (height: number): boolean => centimetres(height) < centimetres(REQUIRED)

export function mountClearance(root: HTMLElement): void {
  const slider = root.querySelector('input')
  const verdict = root.querySelector<HTMLElement>('[data-verdict]')
  const metres = root.querySelector<HTMLElement>('[data-metres]')
  const measured = root.querySelector<HTMLElement>('[data-measured]')
  const required = root.querySelector<HTMLElement>('[data-required]')
  const tag = measured?.firstElementChild as HTMLElement | null
  if (!slider || !verdict || !metres || !tag) return
  const written = new Intl.NumberFormat(root.dataset.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  let drawnShare = 0
  let pixelsPerMetre = 1

  const stage = mountStage(root, {
    building: house,
    pose: POSES.section,
    poster: POSTER,
    over: ({ at, pen, colours, metre }) => {
      pixelsPerMetre = metre
      const height = CLEAR_HEIGHT + (stage?.pose.taller ?? 0)
      const low = tooLow(height)
      const colour = low ? colours.mark : colours.ink
      const depth = POSES.section.cutY
      const point = (x: number, z: number): readonly [number, number] => {
        const [px, py] = at([x, depth, LEVEL], UPPER)
        return [px, py - z * metre]
      }
      const top = height * drawnShare
      const tick = ([x, y]: readonly [number, number]): (readonly [number, number])[] => [[x - 6, y + 6], [x + 6, y - 6]]
      const [foot, head] = [point(MEASURED_AT, 0), point(MEASURED_AT, top)]
      pen.lines([[foot, head], tick(foot), tick(head)], colour, 2, [], 1)
      const [from, to] = ROOM
      if (low) pen.fill([point(from, height), point(to, height), point(to, REQUIRED), point(from, REQUIRED)], colours.mark, drawnShare)
      place(measured, point(MEASURED_AT, Math.max(0.3, top * 0.5)))
      place(required, point(LABEL_AT, REQUIRED + 0.12))
    },
  })
  if (!stage) return

  const say = (): void => {
    const height = centimetres(CLEAR_HEIGHT + stage.pose.taller) / 100
    const low = tooLow(height)
    const text = low ? (root.dataset.low ?? '').replace('{gap}', String(centimetres(REQUIRED) - centimetres(height))) : root.dataset.met ?? ''
    if (verdict.textContent !== text) verdict.textContent = text
    verdict.classList.toggle('is-low', low)
    tag.classList.toggle('is-mark', low)
    metres.textContent = `${written.format(height)} m`
    slider.value = String(height)
    slider.setAttribute('aria-valuetext', `${written.format(height)} m`)
  }
  const raise = async (to: number, lasts: number): Promise<void> => {
    const from = stage.pose.taller
    await stage.tween(lasts, (share) => {
      stage.pose.taller = from + (to - CLEAR_HEIGHT - from) * share
      say()
    })
  }
  const set = (height: number): void => {
    stage.takeOver()
    Object.assign(stage.pose, POSES.section)
    drawnShare = 1
    stage.pose.taller = Math.min(0.3, Math.max(-0.1, height - CLEAR_HEIGHT))
    say()
    stage.redraw()
  }

  const story = async (): Promise<void> => {
    drawnShare = 0
    Object.assign(stage.pose, POSES.closed, { x: 14, across: 34, cutY: -0.01 })
    say()
    await stage.wait(300)
    await stage.move({ ...POSES.section, x: 14, across: 24 }, 1900)
    await stage.wait(200)
    await stage.move(POSES.section, 1300)
    await stage.tween(800, (share) => (drawnShare = share), settle)
    await stage.wait(1500)
    await raise(REQUIRED, 1200)
    await stage.wait(1500)
    await raise(CLEAR_HEIGHT, 900)
  }

  slider.addEventListener('input', () => set(Number(slider.value)))
  let held: { y: number; height: number } | null = null
  tag.addEventListener('pointerdown', (event) => {
    held = { y: event.clientY, height: CLEAR_HEIGHT + stage.pose.taller }
    tag.setPointerCapture(event.pointerId)
  })
  tag.addEventListener('pointermove', (event) => {
    if (held) set(held.height + (held.y - event.clientY) / pixelsPerMetre)
  })
  for (const end of ['pointerup', 'pointercancel'] as const) tag.addEventListener(end, () => (held = null))

  say()
  wireStoryButton(root, stage, () => stage.play(story))
  whenSeen(root, () => stage.play(story))
}
