export type Vec3 = [number, number, number]
export type Box = readonly [number, number, number, number, number, number]
export type Matrix = Float32Array

export interface Camera {
  target: Vec3
  /** Radians round the building, and up from the ground. */
  around: number
  above: number
  distance: number
}

const FIELD = (32 * Math.PI) / 180
export const LOWEST = 0.05
export const HIGHEST = Math.PI / 2 - 0.02
export const FIRST_LOOK = { around: Math.PI / 4, above: 0.5 }
export const INTO_A_FLOOR = { around: Math.PI / 4, above: 1.0 }

const add = (a: Vec3, b: Vec3, by = 1): Vec3 => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by]
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const between = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value))

function axesOf({ around, above }: Camera): { back: Vec3; right: Vec3; up: Vec3 } {
  const back: Vec3 = [Math.cos(above) * Math.sin(around), Math.sin(above), Math.cos(above) * Math.cos(around)]
  const right: Vec3 = [Math.cos(around), 0, -Math.sin(around)]
  return { back, right, up: cross(back, right) }
}

/** The camera that holds `box` in a frame `aspect` wide for its height. */
export function framing(box: Box, aspect: number, from: Pick<Camera, 'around' | 'above'>, air = 1.12): Camera {
  const target: Vec3 = [(box[0] + box[3]) / 2, (box[1] + box[4]) / 2, (box[2] + box[5]) / 2]
  const { back, right, up } = axesOf({ target, distance: 1, ...from })
  const high = Math.tan(FIELD / 2)
  const wide = high * aspect
  let distance = 1
  for (const x of [box[0], box[3]]) {
    for (const y of [box[1], box[4]]) {
      for (const z of [box[2], box[5]]) {
        const corner = add([x, y, z], target, -1)
        const near = dot(corner, back)
        distance = Math.max(distance, near + Math.abs(dot(corner, right)) / wide, near + Math.abs(dot(corner, up)) / high)
      }
    }
  }
  return { target, ...from, distance: distance * air }
}

export function viewMatrix(camera: Camera, aspect: number, reach: number): Matrix {
  const { back, right, up } = axesOf(camera)
  const eye = add(camera.target, back, camera.distance)
  const far = camera.distance + reach * 2
  const near = Math.max(0.05, Math.min(camera.distance / 20, camera.distance - reach * 2))
  const f = 1 / Math.tan(FIELD / 2)
  const a = (far + near) / (near - far)
  const b = (2 * far * near) / (near - far)
  const [x, y, z] = [-dot(right, eye), -dot(up, eye), -dot(back, eye)]
  // prettier-ignore
  return new Float32Array([
    (f / aspect) * right[0], f * up[0], a * back[0], -back[0],
    (f / aspect) * right[1], f * up[1], a * back[1], -back[1],
    (f / aspect) * right[2], f * up[2], a * back[2], -back[2],
    (f / aspect) * x, f * y, a * z + b, -z,
  ])
}

export const turned = (camera: Camera, dx: number, dy: number): Camera => ({
  ...camera,
  around: camera.around - dx * 0.008,
  above: between(camera.above + dy * 0.008, LOWEST, HIGHEST),
})

export function shifted(camera: Camera, dx: number, dy: number, height: number): Camera {
  const { right, up } = axesOf(camera)
  const step = (2 * camera.distance * Math.tan(FIELD / 2)) / Math.max(1, height)
  return { ...camera, target: add(add(camera.target, right, -dx * step), up, dy * step) }
}

export const nearer = (camera: Camera, factor: number, reach: number): Camera => ({ ...camera, distance: between(camera.distance / factor, 0.6, reach * 8) })

const eased = (share: number): number => 1 - (1 - share) ** 3

/** The camera part of the way from one place to another, turning the short way round. */
export function onTheWay(from: Camera, to: Camera, share: number): Camera {
  const at = eased(between(share, 0, 1))
  const mix = (a: number, b: number): number => a + (b - a) * at
  const round = Math.PI * 2
  const turn = ((((to.around - from.around) % round) + round * 1.5) % round) - Math.PI
  return {
    target: [mix(from.target[0], to.target[0]), mix(from.target[1], to.target[1]), mix(from.target[2], to.target[2])],
    around: from.around + turn * at,
    above: mix(from.above, to.above),
    distance: mix(from.distance, to.distance),
  }
}
