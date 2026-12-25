export const QUESTIONS = 1212
export const COLUMNS = 40
export const ROWS = Math.ceil(QUESTIONS / COLUMNS)
export const CELL = 10
export const WIDTH = COLUMNS * CELL
export const HEIGHT = ROWS * CELL

const INSET = 0.14

const randomFrom = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

const at = (value: number): number => Math.round(value * 100) / 100

export const strayingQuestions = (count: number, seed: number): Set<number> => {
  const random = randomFrom(seed)
  const order = [...Array(QUESTIONS).keys()]
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(random() * (QUESTIONS - i))
    ;[order[i], order[j]] = [order[j], order[i]]
  }
  return new Set(order.slice(0, count))
}

const cellOf = (question: number): readonly [number, number] => [(question % COLUMNS) * CELL, Math.floor(question / COLUMNS) * CELL]

const inLine = (question: number): string => {
  const [x, y] = cellOf(question)
  const [a, b] = [INSET * CELL, (1 - INSET) * CELL]
  return `M${at(x + a)} ${at(y + b)}L${at(x + b)} ${at(y + a)}`
}

const outOfLine = (question: number, turn: number): string => {
  const [x, y] = cellOf(question)
  const angle = (0.5 + turn * 0.5) * Math.PI
  const reach = ((1 - 2 * INSET) * CELL * Math.SQRT2) / 2
  const [dx, dy] = [Math.cos(angle) * reach, Math.sin(angle) * reach]
  const [cx, cy] = [x + CELL / 2, y + CELL / 2]
  return `M${at(cx - dx)} ${at(cy + dy)}L${at(cx + dx)} ${at(cy - dy)}`
}

export interface Hatching {
  inLine: string
  outOfLine: string
  straying: number
}

export const hatching = (straying: number, seed: number): Hatching => {
  const astray = strayingQuestions(straying, seed)
  const random = randomFrom(seed * 7 + 1)
  const questions = [...Array(QUESTIONS).keys()]
  return {
    inLine: questions.filter((question) => !astray.has(question)).map(inLine).join(''),
    outOfLine: questions.filter((question) => astray.has(question)).map((question) => outOfLine(question, random())).join(''),
    straying: astray.size,
  }
}

export const EXPERTS_ASTRAY = 66
export const MODEL_ASTRAY = 585
