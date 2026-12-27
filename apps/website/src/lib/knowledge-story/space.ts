export type Vec = readonly [x: number, y: number, z: number]
export type Quat = readonly [x: number, y: number, z: number, w: number]

export interface Pose {
  at: Vec
  turn: Quat
  scale: number
}

export const clamp = (value: number, low = 0, high = 1): number => Math.min(high, Math.max(low, value))
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t
export const inOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2)
export const during = (time: number, start: number, end: number): number => clamp((time - start) / (end - start))
export const eased = (time: number, start: number, end: number): number => inOut(during(time, start, end))

export const mixVec = (a: Vec, b: Vec, t: number): Vec => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]

export const distance = (a: Vec, b: Vec): number => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])

export const corners = ({ wide, high }: { wide: number; high: number }): Vec[] => [
  [-wide / 2, -high / 2, 0],
  [wide / 2, -high / 2, 0],
  [wide / 2, high / 2, 0],
  [-wide / 2, high / 2, 0],
]

export function times([ax, ay, az, aw]: Quat, [bx, by, bz, bw]: Quat): Quat {
  return [
    aw * bx + ax * bw + ay * bz - az * by,
    aw * by - ax * bz + ay * bw + az * bx,
    aw * bz + ax * by - ay * bx + az * bw,
    aw * bw - ax * bx - ay * by - az * bz,
  ]
}

const HALF_DEGREE = Math.PI / 360
export const aboutX = (degrees: number): Quat => [Math.sin(degrees * HALF_DEGREE), 0, 0, Math.cos(degrees * HALF_DEGREE)]
export const aboutY = (degrees: number): Quat => [0, Math.sin(degrees * HALF_DEGREE), 0, Math.cos(degrees * HALF_DEGREE)]
export const aboutZ = (degrees: number): Quat => [0, 0, Math.sin(degrees * HALF_DEGREE), Math.cos(degrees * HALF_DEGREE)]
export const tilt = (x: number, y: number, z: number): Quat => times(aboutY(y), times(aboutX(x), aboutZ(z)))

export const LYING = aboutX(-90)

export const seenFrom = (yaw: number, pitch: number): Quat => times(aboutX(pitch), aboutY(-yaw))

export function turned([x, y, z, w]: Quat, [vx, vy, vz]: Vec): Vec {
  const tx = 2 * (y * vz - z * vy)
  const ty = 2 * (z * vx - x * vz)
  const tz = 2 * (x * vy - y * vx)
  return [vx + w * tx + y * tz - z * ty, vy + w * ty + z * tx - x * tz, vz + w * tz + x * ty - y * tx]
}

export function mixTurn(a: Quat, b: Quat, t: number): Quat {
  const toward = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1
  const turn = a.map((value, i) => mix(value, b[i] * toward, t))
  const length = Math.hypot(...turn)
  return [turn[0] / length, turn[1] / length, turn[2] / length, turn[3] / length]
}

export const mixPose = (a: Pose, b: Pose, t: number): Pose =>
  t <= 0 ? a : t >= 1 ? b : { at: mixVec(a.at, b.at, t), turn: mixTurn(a.turn, b.turn, t), scale: mix(a.scale, b.scale, t) }

export function placed({ at, turn, scale }: Pose, [x, y, z]: Vec): Vec {
  const [tx, ty, tz] = turned(turn, [x * scale, y * scale, z * scale])
  return [at[0] + tx, at[1] + ty, at[2] + tz]
}

export function seen(view: Pose, pose: Pose): Pose {
  return { at: placed(view, pose.at), turn: times(view.turn, pose.turn), scale: view.scale * pose.scale }
}

const EYE = 20
export interface Frame {
  x: number
  y: number
  unit: number
}
export type Spot = readonly [x: number, y: number]

export function onScreen({ x, y, unit }: Frame, [vx, vy, vz]: Vec): Spot {
  const near = (unit * EYE) / Math.max(1, EYE - vz)
  return [x + vx * near, y - vy * near]
}
