import { SITE } from './house'
import { onPlan, PLAN_SCALE, sheets, SITE_CENTRE } from './sheets'
import { eased, inOut, during, LYING, mix, mixPose, mixVec, placed, seen, seenFrom, tilt, turned, type Pose, type Vec } from './space'
import { arc } from './stroke'

export const BEATS = [1.3, 0.6, 0.75, 0.8, 0.85, 1.7, 1.2] as const
export const LAST = BEATS.length
export const RESTS = [0.8, 1.7, 2.85, 3.8, 4.8, 5.95, 6.95] as const
export const BEFORE = -0.9

export const LENGTH = BEATS.reduce<number>((sum, beat) => sum + beat, 0)

export function scrolledAt(time: number): number {
  const beat = Math.min(LAST, Math.max(0, Math.floor(time)))
  return BEATS.slice(0, beat).reduce<number>((sum, length) => sum + length, 0) + (time - beat) * (time < 0 ? 1 : (BEATS[beat] ?? 1))
}

export function timeAt(scrolled: number): number {
  if (scrolled <= 0) return Math.max(BEFORE, scrolled)
  let left = scrolled
  for (const [i, beat] of BEATS.entries()) {
    if (left < beat) return i + left / beat
    left -= beat
  }
  return Math.min(LAST + 1, LAST + left)
}

export interface Shape {
  tall: boolean
}

const PLAN = 0
export const SOURCE = 1

const pose = (at: Vec, turn: Pose['turn'], scale: number): Pose => ({ at, turn, scale })
type Placing = readonly [x: number, y: number, z: number, rx: number, ry: number, rz: number]

const EMERGED: readonly Placing[] = [
  [-3.05, 1.95, 0, -6, 16, -3],
  [0.15, 2.05, 0.6, 4, -10, 2],
  [3.15, 1.75, -0.4, -5, -16, -2],
  [-2.95, -1.75, 0.5, 6, 14, 3],
  [0.1, -1.75, -0.3, -4, 9, -2],
  [3.1, -1.95, 0.4, 7, -13, 3],
]
const EMERGED_TALL: readonly Placing[] = [
  [-1.75, 2.75, 0, -6, 14, -3],
  [1.75, 2.85, 0.4, 4, -10, 2],
  [-1.7, -0.05, -0.2, -5, 12, 2],
  [1.7, -0.1, 0.3, 6, -14, -3],
  [-1.75, -2.95, 0, -4, 9, -2],
  [1.7, -3, 0.2, 7, -13, 3],
]
const SCATTERED: readonly Placing[] = [
  [-4.1, 3.2, -5, -34, 38, -16],
  [0.2, 2.05, 2.4, 22, -36, 14],
  [4, 2.5, -4.5, -30, -28, -20],
  [-2.3, -2.2, 3, 38, 30, 17],
  [1.1, -0.95, -7.5, -26, 42, 24],
  [3, -2.6, 0.6, 34, -40, -13],
]

const SCATTERED_TALL: readonly Placing[] = [
  [-2.2, 3.5, -5, -34, 38, -16],
  [1.2, 2.7, 1.4, 22, -36, 14],
  [-2.3, 0.7, -4.5, -30, -28, -20],
  [-1.7, -2.6, 2, 38, 30, 17],
  [1.9, -0.7, -6, -26, 42, 24],
  [1.9, -3.3, 0.4, 34, -40, -13],
]

function emerged(sheet: number, { tall }: Shape): Pose {
  const [x, y, z, rx, ry, rz] = (tall ? EMERGED_TALL : EMERGED)[sheet]
  return pose([x, y, z], tilt(rx, ry, rz), 0.84)
}

function scattered(sheet: number, time: number, { tall }: Shape): Pose {
  const [x, y, z, rx, ry, rz] = (tall ? SCATTERED_TALL : SCATTERED)[sheet]
  const drift = time - 1.4
  const away = 1 + 0.05 * drift
  const spin = drift * (sheet % 2 ? 9 : -9)
  return pose([x * away, y * away, z], tilt(rx + spin, ry - spin, rz + spin * 0.5), tall ? 0.8 : 0.9)
}

const STACK = { gap: 1.16, pitch: 31 }
const stackView = (time: number, x: number, scale: number): Pose => pose([x, 0, 0], seenFrom(31 + (time - 3) * 9, STACK.pitch), scale)
const heightInStack = (sheet: number): number => (sheet - (sheets.length - 1) / 2) * STACK.gap

function stackedView(time: number, { tall }: Shape): Pose {
  const aside = eased(time, 3.94, 4.4)
  return stackView(time, mix(tall ? -1.25 : -0.9, tall ? -2.2 : -2.7, aside), mix(tall ? 0.94 : 1.02, tall ? 0.56 : 0.84, aside))
}

const stacked = (sheet: number, time: number, shape: Shape): Pose => seen(stackedView(time, shape), pose([0, heightInStack(sheet), 0], LYING, 1))

function kept(sheet: number, { tall }: Shape): Pose {
  const place = sheet - 1 - (sheets.length - 2) / 2
  return pose([place * (tall ? 1.42 : 1.72), (tall ? 3.55 : 3.05) + Math.abs(place) * 0.03, -0.5], tilt(-8, place * -7, 0), tall ? 0.42 : 0.54)
}

export function houseView(time: number, { tall }: Shape): Pose {
  const up = eased(time, 5.98, 6.62)
  const yaw = mix((time - 5.4) * 7, 37 + (time - 6.6) * 13, up)
  const pitch = mix(61, 21, up)
  const scale = mix(tall ? 0.285 : 0.325, tall ? 0.262 : 0.348, up)
  const turn = seenFrom(yaw, pitch)
  const [x, y, z] = turned(turn, [SITE_CENTRE.x * scale, mix(0, 2.6, up) * scale, SITE_CENTRE.z * scale])
  return pose([-x + (tall ? 0 : 0.08 * up), -y + mix(tall ? -0.5 : -0.7, 0.05, up), -z], turn, scale)
}

export function firstView(time: number, { tall }: Shape): Pose {
  const turn = seenFrom(24 + time * 16, 17)
  const scale = tall ? 0.275 : 0.38
  const [x, y, z] = turned(turn, [SITE_CENTRE.x * scale, 2.6 * scale, SITE_CENTRE.z * scale])
  return pose([-x, -y - 0.25, -z], turn, scale)
}

const onSite = (view: Pose): Pose => seen(view, pose([SITE_CENTRE.x, 0, SITE_CENTRE.z], LYING, 1 / PLAN_SCALE))

export function sheetPose(sheet: number, time: number, shape: Shape): Pose {
  const late = sheet * 0.022
  if (time < 1.6) return mixPose(emerged(sheet, shape), scattered(sheet, time, shape), eased(time, 0.92 + late, 1.32 + late))
  if (time < 3.6) return mixPose(scattered(sheet, time, shape), stacked(sheet, time, shape), eased(time, 2.94 + late, 3.36 + late))
  if (time < 4.7) return stacked(sheet, time, shape)
  const away = eased(time, 4.93 + late, 5.24 + late)
  return mixPose(stacked(sheet, time, shape), sheet === PLAN ? onSite(houseView(time, shape)) : kept(sheet, shape), away)
}

export const apart = (sheet: number, time: number): number => eased(time, 0.2 + sheet * 0.045, 0.52 + sheet * 0.045)
export const built = (share: number, time: number): number => eased(time, 6 + share * 0.34, 6.3 + share * 0.34)
export const drawn = (share: number, time: number): number => during(time, BEFORE + 0.1 + share * 0.45, BEFORE + 0.4 + share * 0.45)
export const solid = (share: number, time: number): number => eased(time, 6.26 + share * 0.3, 6.44 + share * 0.3)

const TRAIL = 480
const VISITS = [3, 0, 4, 1, 5, 2, 0, 3, 5, 4, 2, 1, 3, 4, 0, 5, 1] as const
const along = Array.from({ length: TRAIL }, (_, i) => i / (TRAIL - 1))

function searching(shape: Shape): Vec[] {
  const stops = VISITS.map((sheet, i): Vec => {
    const [x, y, z] = scattered(sheet, 2.5, shape).at
    const side = i * 2.4
    return [x + Math.cos(side) * 0.75, y + Math.sin(side) * 0.75, z + 1.2 * Math.sin(side * 1.7)]
  })
  return along.map((t) => {
    const leg = Math.min(stops.length - 2, Math.floor(t * (stops.length - 1)))
    const u = t * (stops.length - 1) - leg
    const [a, b, c, d] = [-1, 0, 1, 2].map((step) => stops[Math.min(stops.length - 1, Math.max(0, leg + step))])
    const bend = (axis: 0 | 1 | 2): number =>
      0.5 * (2 * b[axis] + (c[axis] - a[axis]) * u + (2 * a[axis] - 5 * b[axis] + 4 * c[axis] - d[axis]) * u * u + (3 * b[axis] - a[axis] - 3 * c[axis] + d[axis]) * u ** 3)
    return [bend(0), bend(1), bend(2)]
  })
}
const trails = { wide: searching({ tall: false }), tall: searching({ tall: true }) }

export const MARK = { x: 8.4, z: 3.25, reach: 2.15 }
const onSheet = (x: number, z: number): Vec => [...onPlan(x, z), 0]
export const PULLED_OUT = 4.92
export const LAID_DOWN = 5.16
export const markRing: Vec[] = arc(0.5, 0.5 + Math.PI * 2.06, (a) => {
  const reach = (MARK.reach + 0.12 * Math.sin(a * 2)) * PLAN_SCALE
  const [x, y] = onPlan(MARK.x, MARK.z)
  return [x + Math.cos(a) * reach, y + Math.sin(a) * reach * 0.86, 0]
})
export const CHECKED: readonly (readonly [x: number, z: number])[] = [[1.75, 3.2], [4.9, 4], [1.35, 6.5], [6.4, 8.9]]

const SWEEP = { from: 5.28, to: 5.52 }
export const sweptTo = (time: number): number => mix(SITE.x[0], SITE.x[1], inOut(during(time, SWEEP.from, SWEEP.to)))

export const DEVIATION = { drawn: 6.6, wanted: 7.35, z: [2.05, 4.5], level: 3.1 } as const
export const deviation: readonly Vec[][] = [
  ...[0, 1, 2, 3].map((i) => [0, 0.42].map((dash) => onSheet(DEVIATION.wanted, DEVIATION.z[0] + i * 0.66 + dash))),
  [onSheet(DEVIATION.drawn, DEVIATION.level), onSheet(DEVIATION.wanted, DEVIATION.level)],
  ...[DEVIATION.drawn, DEVIATION.wanted].map((x) => [onSheet(x - 0.14, DEVIATION.level + 0.14), onSheet(x + 0.14, DEVIATION.level - 0.14)]),
]

interface Thread {
  points: readonly Vec[]
  shown: number
  tone: number
  searching?: boolean
}

export function thread(time: number, shape: Shape): Thread | undefined {
  if (time < 1.95 || time > 6.12 || (time > PULLED_OUT && time < LAID_DOWN)) return undefined
  const trail = shape.tall ? trails.tall : trails.wide
  const shown = mix(0, 1, during(time, 1.98, 2.86))
  if (time < 2.94) return { points: trail, shown, tone: 1, searching: true }
  if (time <= PULLED_OUT) {
    const tone = 1 - eased(time, 4.84, PULLED_OUT)
    const view = stackedView(time, shape)
    const tight = eased(time, 2.94, 3.4)
    const reach = heightInStack(sheets.length - 1) + 0.75
    if (tight === 1) return { points: along.map((t) => placed(view, [0, mix(reach, -reach, t), 0])), shown: 1, tone }
    return { points: trail.map((from, i) => mixVec(from, placed(view, [0, mix(reach, -reach, along[i]), 0]), tight)), shown: 1, tone }
  }
  const plan = sheetPose(PLAN, time, shape)
  const x = sweptTo(time)
  const sweep = (t: number): Vec => placed(plan, onSheet(x, mix(SITE.z[0] - 0.5, SITE.z[1] + 0.5, t)))
  const tied = eased(time, 5.54, 5.66)
  if (tied === 0) return { points: along.map(sweep), shown: eased(time, LAID_DOWN, SWEEP.from), tone: 1 }
  const source = sheetPose(SOURCE, time, shape)
  const [from, to] = [placed(source, [0, -sheets[SOURCE].high / 2, 0]), placed(plan, onSheet(MARK.x, MARK.z - MARK.reach * 0.86))]
  return { points: along.map((t) => mixVec(sweep(t), curveBetween(from, to, t), tied)), shown: 1, tone: 1 }
}

function curveBetween(from: Vec, to: Vec, t: number): Vec {
  const ease = t * t * (3 - 2 * t)
  return [mix(from[0], to[0], ease), mix(from[1], to[1], t), mix(from[2], to[2], t)]
}

export interface Link {
  from: Vec
  node: Vec
  shown: number
  upright: boolean
}

export const INFORMING = 5.66
const ROLE_SHEETS = [5, 4, 2, 0] as const

export function links(time: number, shape: Shape): Link[] {
  const { tall } = shape
  if (time > 4 && time < 5.12) {
    const view = stackedView(time, shape)
    return ROLE_SHEETS.map((sheet, i) => {
      return {
        from: placed(view, [sheets[sheet].wide / 2, heightInStack(sheet), -sheets[sheet].high / 2]),
        node: [tall ? -0.15 : 1.5, (1.5 - i) * (tall ? 1.55 : 1.62), 0],
        shown: eased(time, 4.2 + i * 0.05, 4.48 + i * 0.05) * (1 - eased(time, 4.94, 5.1)),
        upright: false,
      }
    })
  }
  if (time > INFORMING && time < 6.12) {
    const from = placed(sheetPose(PLAN, time, shape), onSheet(MARK.x, MARK.z + MARK.reach * 0.86))
    return [0, 1, 2, 3].map((i) => ({
      from,
      node: [mix(tall ? -0.6 : 0.4, tall ? 2.6 : 3.3, i / 3), tall ? -3.35 : -3.55, 0],
      shown: eased(time, INFORMING + i * 0.015, INFORMING + 0.11 + i * 0.015),
      upright: true,
    }))
  }
  return []
}

export const linkPoint = ({ from, node, upright }: Link, t: number): Vec => {
  const ease = t * t * (3 - 2 * t)
  return upright ? [mix(from[0], node[0], ease), mix(from[1], node[1], t), mix(from[2], node[2], t)] : [mix(from[0], node[0], t), mix(from[1], node[1], ease), mix(from[2], node[2], t)]
}
