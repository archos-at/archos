export const WIDTH = 1000
export const HEIGHT = 520
export const LINES = 82
export const NAMED = [3, 18, 33, 48, 63, 78] as const

const MARGIN = 8

export const heightOf = (line: number): number => Math.round((MARGIN + (line * (HEIGHT - 2 * MARGIN)) / (LINES - 1)) * 10) / 10

const reach = (line: number): number =>
  NAMED.some((named) => named === line) ? WIDTH : Math.round(660 + 240 * (0.5 + 0.5 * Math.sin(line * 1.7) * Math.cos(line * 0.61 + 1)))

export const lines = (): { d: string; named: boolean }[] =>
  Array.from({ length: LINES }, (_, line) => ({
    d: `M0 ${HEIGHT / 2}C250 ${HEIGHT / 2} 230 ${heightOf(line)} 540 ${heightOf(line)}H${reach(line)}`,
    named: NAMED.some((named) => named === line),
  }))
