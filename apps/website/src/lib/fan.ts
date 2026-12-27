export const WIDTH = 1000
export const HEIGHT = 520
export const NAMED = [3, 18, 33, 48, 63, 78] as const
export const FOUND = NAMED[2]
export const BOX = 104

const LINES = 82
const MARGIN = 8
const LEAVING = 0.86 * BOX

export type LineKind = 'searched' | 'named' | 'found'

export const heightOf = (line: number): number => Math.round((MARGIN + (line * (HEIGHT - 2 * MARGIN)) / (LINES - 1)) * 10) / 10

const leavesAt = (line: number): number => Math.round((HEIGHT / 2 + (line / (LINES - 1) - 0.5) * LEAVING) * 10) / 10

const kindOf = (line: number): LineKind => (line === FOUND ? 'found' : NAMED.some((named) => named === line) ? 'named' : 'searched')

const reach = (line: number): number =>
  kindOf(line) === 'searched' ? Math.round(660 + 240 * (0.5 + 0.5 * Math.sin(line * 1.7) * Math.cos(line * 0.61 + 1))) : WIDTH

const drawn = (line: number): { line: number; kind: LineKind; d: string } => ({
  line,
  kind: kindOf(line),
  d: `M0 ${leavesAt(line)}C300 ${leavesAt(line)} 230 ${heightOf(line)} 540 ${heightOf(line)}H${reach(line)}`,
})

export const lines = (): { line: number; kind: LineKind; d: string }[] =>
  [...Array(LINES).keys()].filter((line) => line !== FOUND).concat(FOUND).map(drawn)
