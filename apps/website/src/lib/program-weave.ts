import { coverOf, isOwn, OFFICE_TASKS, PROGRAMS as OFFICE_PROGRAMS, programName, type Cover, type OfficeTask } from './office-programs'

export type { Cover }

export interface Program {
  id: string
  name: string
  own: boolean
  covers: Cover[]
}

export const TASKS: OfficeTask[] = OFFICE_TASKS

export const PROGRAMS: Program[] = OFFICE_PROGRAMS.map((program) => ({
  id: program.id,
  name: programName(program),
  own: isOwn(program),
  covers: TASKS.map((task) => coverOf(program, task)),
}))

export type Span = readonly [number, number]

export interface Fibre {
  at: number
  pieces: Span[]
}

export interface Thread {
  centre: number
  fibres: Fibre[]
  path: string
}

interface Loom {
  warpCentres: number[]
  warpTops: number[]
  warpBottom: number
  warpWidth: number
  warpFibres: number
  weftCentres: number[]
  weftLeft: number
  weftRight: number
  weftFibres: number
  weftSpacing: number
  halo: number
  haloAcross: number
  fray: number
  frayDown: number
  seed: number
}

const at = (value: number): number => Math.round(value * 100) / 100

const randomFrom = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const spread = (count: number, width: number): number[] =>
  [...Array(count).keys()].map((i) => (count === 1 ? 0 : (i / (count - 1) - 0.5) * width))

const pieces = (from: number, to: number, gaps: Span[]): Span[] => {
  const spans: Span[] = []
  let start = from
  for (const [a, b] of [...gaps].sort((x, y) => x[0] - y[0])) {
    if (a > start) spans.push([start, Math.min(a, to)])
    start = Math.max(start, b)
  }
  if (start < to) spans.push([start, to])
  return spans.filter(([a, b]) => b - a > 0.5)
}

const weftBand = (loom: Loom): number => ((loom.weftFibres - 1) * loom.weftSpacing) / 2

const risesPartly = (loom: Loom, offset: number): boolean => Math.abs(offset) <= weftBand(loom) / 2

const weftOnTop = (loom: Loom, cover: Cover, offset: number): boolean =>
  cover === 'whole' || ((cover === 'partly' || cover === 'coming') && risesPartly(loom, offset))

const DASHES = 3

const gapsBetweenDashes = (from: number, to: number): Span[] => {
  const step = (to - from) / (2 * DASHES + 1)
  return [...Array(DASHES + 1).keys()].map((i): Span => [from + 2 * i * step, from + (2 * i + 1) * step])
}

const risenHalf = (loom: Loom, cover: Cover): number | null => {
  const risen = spread(loom.weftFibres, weftBand(loom) * 2).filter((offset) => weftOnTop(loom, cover, offset))
  return risen.length === 0 ? null : Math.max(...risen.map(Math.abs))
}

const across = (fibre: Fibre): string => fibre.pieces.map(([a, b]) => `M${at(a)} ${at(fibre.at)}H${at(b)}`).join('')

const down = (fibre: Fibre): string => fibre.pieces.map(([a, b]) => `M${at(fibre.at)} ${at(a)}V${at(b)}`).join('')

const woven = (covers: Cover[][], loom: Loom): { wefts: Thread[]; warps: Thread[] } => {
  const random = randomFrom(loom.seed)
  const offsets = spread(loom.weftFibres, weftBand(loom) * 2)
  const halfWarp = loom.warpWidth / 2
  const wefts = loom.weftCentres.map((centre, row) => {
    const fibres = offsets.map((offset) => {
      const gaps = loom.warpCentres.flatMap((x, column): Span[] => {
        const cover = covers[row][column]
        const crossing: Span = [x - halfWarp - loom.haloAcross, x + halfWarp + loom.haloAcross]
        if (!weftOnTop(loom, cover, offset)) return [crossing]
        return cover === 'coming' ? gapsBetweenDashes(...crossing) : []
      })
      const left = loom.weftLeft + random() * loom.fray
      const right = loom.weftRight - random() * loom.fray
      return { at: centre + offset, pieces: pieces(left, right, gaps) }
    })
    return { centre, fibres, path: fibres.map(across).join('') }
  })
  const warps = loom.warpCentres.map((centre, column) => {
    const fibres = spread(loom.warpFibres, loom.warpWidth).map((offset) => {
      const gaps = loom.weftCentres.flatMap((y, row): Span[] => {
        const half = risenHalf(loom, covers[row][column])
        return half === null ? [] : [[y - half - loom.halo, y + half + loom.halo]]
      })
      const top = loom.warpTops[column] + random() * 3
      const bottom = loom.warpBottom - random() * loom.frayDown
      return { at: centre + offset, pieces: pieces(top, bottom, gaps) }
    })
    return { centre, fibres, path: fibres.map(down).join('') }
  })
  return { wefts, warps }
}

export const WIDTH = 1000

export interface Layout {
  labels: number[]
  labelGap: number
  top: number
  row: number
  tail: number
  warpWidth: number
  warpFibres: number
  haloAcross: number
}

export const WIDE: Layout = { labels: [92, 140], labelGap: 8, top: 160, row: 40, tail: 22, warpWidth: 46, warpFibres: 7, haloAcross: 5 }

export const NARROW: Layout = { labels: [62, 62], labelGap: 6, top: 76, row: 48, tail: 18, warpWidth: 40, warpFibres: 3, haloAcross: 8 }

const WEFT_FIBRES = 7
const WEFT_SPACING = 3
const HALO = 3
const CRISP = 0.5

export interface Weave {
  height: number
  columns: number[]
  rows: number[]
  wefts: (Thread & { program: Program })[]
  warps: (Thread & { task: OfficeTask; label: number })[]
}

export const weave = (layout: Layout): Weave => {
  const pitch = WIDTH / TASKS.length
  const columns = TASKS.map((_, i) => (i + 0.5) * pitch)
  const rows = PROGRAMS.map((_, i) => layout.top + (i + 0.5) * layout.row + CRISP)
  const labelOf = (column: number): number => layout.labels[column % layout.labels.length]
  const height = layout.top + PROGRAMS.length * layout.row + layout.tail
  const { wefts, warps } = woven(
    PROGRAMS.map(({ covers }) => covers),
    {
      warpCentres: columns,
      warpTops: columns.map((_, column) => labelOf(column) + layout.labelGap),
      warpBottom: height,
      warpWidth: layout.warpWidth,
      warpFibres: layout.warpFibres,
      weftCentres: rows,
      weftLeft: 0,
      weftRight: WIDTH,
      weftFibres: WEFT_FIBRES,
      weftSpacing: WEFT_SPACING,
      halo: HALO,
      haloAcross: layout.haloAcross,
      fray: 10,
      frayDown: 12,
      seed: 31,
    },
  )
  return {
    height,
    columns,
    rows,
    wefts: wefts.map((thread, i) => ({ ...thread, program: PROGRAMS[i] })),
    warps: warps.map((thread, i) => ({ ...thread, task: TASKS[i], label: labelOf(i) })),
  }
}

export const SAMPLE_WIDTH = 44
export const SAMPLE_HEIGHT = 32

export const sample = (cover: Cover): { weft: string; warp: string } => {
  const { wefts, warps } = woven([[cover]], {
    warpCentres: [SAMPLE_WIDTH / 2 + CRISP],
    warpTops: [0],
    warpBottom: SAMPLE_HEIGHT,
    warpWidth: 20,
    warpFibres: 6,
    weftCentres: [SAMPLE_HEIGHT / 2 + CRISP],
    weftLeft: 0,
    weftRight: SAMPLE_WIDTH,
    weftFibres: WEFT_FIBRES,
    weftSpacing: WEFT_SPACING,
    halo: HALO,
    haloAcross: HALO,
    fray: 0,
    frayDown: 0,
    seed: 1,
  })
  return { weft: wefts[0].path, warp: warps[0].path }
}
