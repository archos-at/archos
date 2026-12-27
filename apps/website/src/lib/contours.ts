export interface Grid {
  cols: number
  rows: number
  cell: number
  values: Float32Array
}

export type Point = readonly [x: number, y: number]

export function sample(cols: number, rows: number, cell: number, height: (x: number, y: number) => number): Grid {
  const values = new Float32Array((cols + 1) * (rows + 1))
  for (let r = 0; r <= rows; r += 1) for (let c = 0; c <= cols; c += 1) values[r * (cols + 1) + c] = height(c * cell, r * cell)
  return { cols, rows, cell, values }
}

const EDGES: readonly (readonly [number, number])[][] = [
  [], [[3, 2]], [[2, 1]], [[3, 1]], [[0, 1]], [[3, 0], [2, 1]], [[0, 2]], [[3, 0]],
  [[3, 0]], [[0, 2]], [[0, 1], [3, 2]], [[0, 1]], [[3, 1]], [[2, 1]], [[3, 2]], [],
]

export function eachSegment(
  { cols, rows, cell, values }: Grid,
  level: number,
  visit: (ax: number, ay: number, bx: number, by: number, from: number, to: number) => void,
): void {
  const stride = cols + 1
  const share = (a: number, b: number): number => (level - a) / (b - a)
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const at = r * stride + c
      const [nw, ne, sw, se] = [values[at], values[at + 1], values[at + stride], values[at + stride + 1]]
      const kind = (nw > level ? 8 : 0) | (ne > level ? 4 : 0) | (se > level ? 2 : 0) | (sw > level ? 1 : 0)
      for (const [from, to] of EDGES[kind]) {
        const x = (edge: number): number => (edge === 0 ? c + share(nw, ne) : edge === 1 ? c + 1 : edge === 2 ? c + share(sw, se) : c)
        const y = (edge: number): number => (edge === 0 ? r : edge === 1 ? r + share(ne, se) : edge === 2 ? r + 1 : r + share(nw, sw))
        const key = (edge: number): number => (edge === 0 ? at * 2 : edge === 1 ? (at + 1) * 2 + 1 : edge === 2 ? (at + stride) * 2 : at * 2 + 1)
        visit(x(from) * cell, y(from) * cell, x(to) * cell, y(to) * cell, key(from), key(to))
      }
    }
  }
}

export function trace(grid: Grid, level: number): Point[][] {
  const places = new Map<number, Point>()
  const next = new Map<number, number[]>()
  const link = (a: number, b: number): void => void (next.get(a)?.push(b) ?? next.set(a, [b]))
  eachSegment(grid, level, (ax, ay, bx, by, a, b) => {
    places.set(a, [ax, ay])
    places.set(b, [bx, by])
    link(a, b)
    link(b, a)
  })
  const walk = (start: number): Point[] => {
    const line = [places.get(start)!]
    let here: number | undefined = start
    while (here !== undefined) {
      const from: number = here
      here = next.get(from)?.pop()
      if (here === undefined) break
      const back = next.get(here)!
      back.splice(back.indexOf(from), 1)
      line.push(places.get(here)!)
    }
    return line
  }
  const lines: Point[][] = []
  for (const [key, links] of next) if (links.length === 1) lines.push(walk(key))
  for (const [key, links] of next) if (links.length > 0) lines.push(walk(key))
  return lines
}

const whole = (value: number): number => Math.round(value)

export function smooth(line: readonly Point[], every = 1): string {
  const closed = line[0][0] === line[line.length - 1][0] && line[0][1] === line[line.length - 1][1]
  const points = line.filter((_, i) => i % every === 0 || (!closed && i === line.length - 1))
  if (points.length < 3) return `M${line.map(([x, y]) => `${whole(x)} ${whole(y)}`).join('L')}`
  const middle = ([ax, ay]: Point, [bx, by]: Point): string => `${whole((ax + bx) / 2)} ${whole((ay + by) / 2)}`
  const at = ([x, y]: Point): string => `${whole(x)} ${whole(y)}`
  if (!closed) {
    const bends = points.slice(1, -1).map((point, i) => `Q${at(point)} ${middle(point, points[i + 2])}`)
    return `M${at(points[0])}${bends.join('')}L${at(points[points.length - 1])}`
  }
  const around = points.map((point, i) => `Q${at(point)} ${middle(point, points[(i + 1) % points.length])}`)
  return `M${middle(points[points.length - 1], points[0])}${around.join('')}Z`
}
