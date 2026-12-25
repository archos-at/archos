import type { Flat, FloorLine } from '../../lib/building/drawing'
import { DEPTH, FLOORS, house, LENGTH } from '../../lib/building/house'
import { POSES } from '../../lib/building/poses'
import { EXITS, LONGEST_WAY, wayField, wayOut, type ExitCount } from '../../lib/building/way-out'
import { trace } from '../../lib/contours'
import { arrive, draft, leave, mountStage, place, whenSeen, wireStoryButton } from '../stage'

const WIDE = { width: 1400, height: 520 }
const UPRIGHT = { width: 700, height: 1080 }
const RING_EVERY = 2
const GAUGE_END = 44
const STRIDE = 0.5
const FAR_CORNER: Flat = [38.2, 0.8]
const LENA_WAITS: Record<'wide' | 'upright', Flat> = { wide: [33, -1.2], upright: [31, 3.5] }
const NOTE_AT: Flat = [7.9, 3.4]
const EXIT_LABEL = 1.6
const NAME_WIDTH = 110
const ARROWS: Record<string, Flat> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }

/** The part of a line up to a share of its length. */
function upTo(points: readonly Flat[], share: number): Flat[] {
  const lengths = points.slice(1).map(([x, y], i) => Math.hypot(x - points[i][0], y - points[i][1]))
  let left = lengths.reduce((sum, length) => sum + length, 0) * share
  const part = [points[0]]
  for (let i = 0; i < lengths.length && left > 0; i += 1) {
    const along = Math.min(1, left / lengths[i])
    part.push([points[i][0] + (points[i + 1][0] - points[i][0]) * along, points[i][1] + (points[i + 1][1] - points[i][1]) * along])
    left -= lengths[i]
  }
  return part
}

export function mountWayOut(root: HTMLElement): void {
  const upright = matchMedia('(max-width: 767px)').matches
  const find = <T extends HTMLElement = HTMLElement>(selector: string): T | null => root.querySelector<T>(selector)
  const [result, gauge, point, comment] = ['result', 'gauge', 'point', 'comment'].map((name) => find(`[data-${name}]`))
  const lena = find('[data-person]')
  const note = comment?.querySelector('button')
  const labels = [...root.querySelectorAll<HTMLElement>('[data-exit]')]
  const switches = [...root.querySelectorAll<HTMLElement>('[data-exits]')]
  const handle = point?.querySelector('button')
  const written = new Intl.NumberFormat(root.dataset.locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const waits = LENA_WAITS[upright ? 'upright' : 'wide']
  let hand: Flat = waits
  let exits: ExitCount = 1
  let start: Flat = FAR_CORNER
  let way = wayOut(start)
  let walked = 0
  let wave = 0
  let settled = false
  let rings: readonly FloorLine[] = []

  const stage = mountStage(root, {
    building: house,
    pose: upright ? POSES.groundUpright : POSES.ground,
    poster: upright ? UPRIGHT : WIDE,
    over: ({ at }) => {
      const floor = FLOORS[0]
      place(point, at([start[0], start[1], floor]))
      EXITS.forEach(([x, y], i) => place(labels[i], at([x + (i === 0 ? -EXIT_LABEL : EXIT_LABEL), y, floor])))
      const cursor = at([...hand, floor])
      place(lena, cursor)
      lena?.classList.toggle('is-near-edge', cursor[0] > root.clientWidth - NAME_WIDTH)
      place(comment, at([...NOTE_AT, floor]))
    },
  })
  if (!stage) return
  const { x: middleX, y: middleY } = stage.pose

  const far = (): boolean => way.metres > LONGEST_WAY
  const lay = (): void => {
    const route: FloorLine[] = walked > 0 ? [{ level: 0, points: upTo(way.points, walked), colour: far() ? 'mark' : 'ink', width: 3 }] : []
    stage.floorLines = [...rings, ...route]
    if (gauge) gauge.style.transform = `scaleX(${Math.min(1, (way.metres * walked) / GAUGE_END)})`
    stage.redraw()
  }
  const say = (): void => {
    const metres = Math.round(way.metres * 10) / 10
    const text = (far() ? root.dataset.beyond : root.dataset.within) ?? ''
    if (result) result.textContent = text.replace('{metres}', written.format(metres)).replace('{over}', written.format(metres - LONGEST_WAY))
    for (const element of [result, gauge, handle]) element?.classList.toggle('is-far', far())
  }
  const setOut = (from: Flat): void => {
    way = wayOut(from, exits)
    start = way.points[0]
  }
  const walk = (lasts: number): Promise<void> => {
    say()
    return stage.tween(lasts, (share) => {
      walked = share
      lay()
    })
  }

  /** Rings of equal walking distance run out from the exit, around every wall, as far as the way may be. */
  const contoursOf = (count: ExitCount): Flat[][][] => {
    const field = wayField(count)
    return Array.from({ length: Math.floor(LONGEST_WAY / RING_EVERY) }, (_, i) => trace(field, (i + 1) * RING_EVERY) as Flat[][])
  }
  let contours = contoursOf(exits)
  const flood = (lasts: number): Promise<void> =>
    stage.tween(lasts, (share) => {
      wave = share * (contours.length + 5)
      rings = contours.flatMap((lines, i) => {
        const age = wave - i
        if (age <= 0) return []
        const last = i === contours.length - 1
        const alpha = Math.max(last ? 0.9 : 0.35, 1 - age / 5) * Math.min(1, age)
        return lines.map((points): FloorLine => ({ level: 0, points, colour: last ? 'mark' : 'soft', width: last ? 1.5 : 1, dash: last ? [5, 4] : undefined, alpha }))
      })
      lay()
    }, (share) => share)

  const glide = (to: Flat, lasts: number): Promise<void> => {
    const from = hand
    return stage.tween(lasts, (share) => {
      hand = [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share]
    }, draft)
  }

  const open = (count: ExitCount): void => {
    if (count !== exits) {
      exits = count
      contours = contoursOf(count)
      rings = []
    }
    switches.forEach((button) => (button.ariaPressed = String(Number(button.dataset.exits) === count)))
    labels[1]?.firstElementChild?.classList.toggle('is-in', count === 2)
  }

  const story = async (): Promise<void> => {
    leave(lena, note, note?.nextElementSibling)
    walked = 0
    settled = false
    rings = []
    open(1)
    if (note) note.ariaExpanded = 'true'
    setOut(FAR_CORNER)
    hand = waits
    lay()
    if (!upright) Object.assign(stage.pose, POSES.ground, { pitch: 50, yaw: -16, across: 52 })
    await stage.move(upright ? POSES.groundUpright : POSES.ground, 1700)
    arrive(lena, note)
    void stage.wait(500).then(() => arrive(note?.nextElementSibling))
    await Promise.all([flood(2300), glide(start, 1900)])
    await walk(1500)
    await stage.wait(900)
    if (note) note.ariaExpanded = 'false'
    if (upright) leave(lena)
    else await glide(waits, 900)
  }

  const take = (from: Flat, lasts: number): void => {
    stage.takeOver()
    Object.assign(stage.pose, upright ? POSES.groundUpright : POSES.ground, { revision: exits - 1 })
    if (rings.length === 0 || wave < contours.length) void flood(900)
    leave(lena)
    arrive(note, note?.nextElementSibling)
    if (note && !settled) note.ariaExpanded = 'false'
    settled = true
    setOut(from)
    if (lasts === 0) {
      walked = 1
      say()
      lay()
    } else void walk(lasts)
  }

  const planPoint = (event: PointerEvent): Flat => {
    const frame = find('[data-frame]')!.getBoundingClientRect()
    const poster = upright ? UPRIGHT : WIDE
    const metre = (poster.width * Math.min(frame.width / poster.width, frame.height / poster.height)) / (upright ? POSES.groundUpright : POSES.ground).across
    const [right, up] = [(event.clientX - frame.left - frame.width / 2) / metre, -(event.clientY - frame.top - frame.height / 2) / metre]
    const [x, y] = upright ? [middleX + up, middleY - right] : [middleX + right, middleY + up]
    return [Math.min(LENGTH, Math.max(0, x)), Math.min(DEPTH, Math.max(0, y))]
  }

  switches.forEach((button) => button.addEventListener('click', () => {
    open(Number(button.dataset.exits) as ExitCount)
    take(start, 700)
  }))
  note?.addEventListener('click', () => (note.ariaExpanded = String(note.ariaExpanded !== 'true')))
  const canvas = root.querySelector('canvas')!
  canvas.addEventListener('click', (event) => take(planPoint(event as PointerEvent), 700))
  if (handle) {
    let holding = false
    handle.addEventListener('pointerdown', (event) => {
      holding = true
      handle.setPointerCapture(event.pointerId)
    })
    handle.addEventListener('pointermove', (event) => {
      if (holding) take(planPoint(event), 0)
    })
    for (const end of ['pointerup', 'pointercancel'] as const) handle.addEventListener(end, () => (holding = false))
    handle.addEventListener('keydown', (event) => {
      const step = ARROWS[event.key]
      if (!step) return
      event.preventDefault()
      const [dx, dy] = upright ? [step[1], -step[0]] : step
      take([start[0] + dx * STRIDE, start[1] + dy * STRIDE], 0)
    })
  }

  wireStoryButton(root, stage, () => stage.play(story))
  whenSeen(root, () => stage.play(story))
}
