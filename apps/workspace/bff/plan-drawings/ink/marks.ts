export type Op = readonly ['M' | 'L', number, number] | readonly ['C', number, number, number, number, number, number] | readonly ['Z']

export type Matrix = readonly [number, number, number, number, number, number]

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

export interface Mark {
  ops: readonly Op[]
  fill?: string
  evenOdd?: boolean
  stroke?: string
  strokeWidth?: number
  dash?: readonly number[]
  opacity: number
}

export interface Ink {
  marks: readonly Mark[]
  /** From the marks' own coordinates into the scene's. */
  matrix: Matrix
  clip?: Box
  /** Left blank, for the words that stand on an arrow. */
  gap?: Box
}

export const placedAt = (x: number, y: number, matrix: Matrix): [number, number] => [
  matrix[0] * x + matrix[2] * y + matrix[4],
  matrix[1] * x + matrix[3] * y + matrix[5],
]

/** Moves to `x`, `y` and turns by `angle` around `cx`, `cy`, given from there. */
export function movedAndTurned(x: number, y: number, angle: number, cx: number, cy: number): Matrix {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
  return [cos, sin, -sin, cos, x + cx - cos * cx + sin * cy, y + cy - sin * cx - cos * cy]
}

export function boxOfOps(ops: Iterable<Op>, matrix: Matrix = [1, 0, 0, 1, 0, 0]): Box | null {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const op of ops) {
    for (let index = 1; index < op.length; index += 2) {
      const [x, y] = placedAt(op[index] as number, op[index + 1] as number, matrix)
      left = Math.min(left, x)
      top = Math.min(top, y)
      right = Math.max(right, x)
      bottom = Math.max(bottom, y)
    }
  }
  return left === Infinity ? null : { x: left, y: top, width: right - left, height: bottom - top }
}

export function around(boxes: Iterable<Box | null>): Box | null {
  const corners = [...boxes].flatMap((box): Op[] => (box ? [['M', box.x, box.y], ['L', box.x + box.width, box.y + box.height]] : []))
  return boxOfOps(corners)
}
