import { MEASURED_NOW, MONTHS, TASKS, type ArchitectTask } from './architect-tasks'

export const WIDTH = 1000
export const MONTH_WIDTH = WIDTH / MONTHS.length

const PITCH = 22
const MARGIN = 28
const PUSH = 11
const REACH = 4
const SPREAD = 9
export const FIBRES = 5
const TURN = 0.8

export const ROWS: ArchitectTask[] = [...TASKS].sort((a, b) => Number(a.id) - Number(b.id))

const live = ROWS.map((task) => MONTHS.map((month) => (task.measured.includes(month) ? 1 : 0)))

const at = (value: number): number => Math.round(value * 100) / 100

const monthOf = (x: number): number => Math.min(MONTHS.length - 1, Math.max(0, Math.floor(x / MONTH_WIDTH)))

const ease = (u: number): number => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u))

const openingOfRow = (row: number, x: number): number => {
  const states = live[row]
  const month = monthOf(x)
  const half = (TURN * MONTH_WIDTH) / 2
  const fromStart = x - month * MONTH_WIDTH
  const toEnd = (month + 1) * MONTH_WIDTH - x
  if (month > 0 && fromStart < half) return states[month - 1] + (states[month] - states[month - 1]) * ease(0.5 + fromStart / (2 * half))
  if (month < MONTHS.length - 1 && toEnd < half) return states[month] + (states[month + 1] - states[month]) * ease(0.5 - toEnd / (2 * half))
  return states[month]
}

export const opening = (task: ArchitectTask, x: number): number => openingOfRow(ROWS.indexOf(task), x)

const pushOn = (row: number, from: number): number => Math.sign(row - from) * PUSH * Math.exp(-(Math.abs(row - from) - 1) / REACH)

const pushedHeight = (row: number, x: number): number =>
  ROWS.reduce((y, _, other) => (other === row ? y : y + pushOn(row, other) * openingOfRow(other, x)), row * PITCH)

const fibreOffset = (fibre: number): number => ((fibre / (FIBRES - 1)) * 2 - 1) * SPREAD

const MONTH_CENTRES = MONTHS.map((_, i) => (i + 0.5) * MONTH_WIDTH)

const pushedFibre = (row: number, fibre: number, x: number): number => pushedHeight(row, x) + fibreOffset(fibre) * openingOfRow(row, x)

const extreme = (pick: (...values: number[]) => number, fibre: number): number =>
  pick(...ROWS.flatMap((_, row) => MONTH_CENTRES.map((x) => pushedFibre(row, fibre, x))))

const TOP = MARGIN - extreme(Math.min, 0)

export const heightAt = (row: number, x: number): number => TOP + pushedHeight(row, x)

export const fibreAt = (row: number, fibre: number, x: number): number => TOP + pushedFibre(row, fibre, x)

export const HEIGHT = Math.ceil(TOP + extreme(Math.max, FIBRES - 1) + MARGIN)

const turns = MONTHS.slice(1).map((_, i) => (i + 1) * MONTH_WIDTH)

const traced = (height: (x: number) => number): string => {
  const half = (TURN * MONTH_WIDTH) / 2
  const start = height(0)
  const segments = turns.flatMap((turn) => {
    const [from, to] = [turn - half, turn + half]
    const [before, after] = [height(from), height(to)]
    if (Math.abs(before - after) < 0.01) return []
    const third = (to - from) / 3
    return [`H${at(from)}C${at(from + third)} ${at(before)} ${at(to - third)} ${at(after)} ${at(to)} ${at(after)}`]
  })
  return `M0 ${at(start)}${segments.join('')}H${WIDTH}`
}

export interface Thread {
  id: string
  current: boolean
  fibres: string[]
  end: number
}

export const threads = (): Thread[] =>
  ROWS.map((task, row) => {
    const fibres = task.measured.length > 0 ? [...Array(FIBRES).keys()].map((fibre) => traced((x) => fibreAt(row, fibre, x))) : [traced((x) => heightAt(row, x))]
    return { id: task.id, current: MEASURED_NOW.includes(task), fibres, end: heightAt(row, WIDTH) }
  })

export const MONTH_TICKS = MONTHS.map((month, i) => ({ x: at(i * MONTH_WIDTH), year: month.endsWith('-01') ? month.slice(0, 4) : null }))

export const LABEL_LINE = 20
export const NAME_COLUMN = 340
export const PHONE_SCALE = 0.86
export const PHONE_LINE = 16
const LABEL_CHARACTER = 7.6

export const labelLines = (name: string, column: number): number => Math.ceil((name.length * LABEL_CHARACTER) / column)

export interface LabelBox {
  id: string
  top: number
  bottom: number
}

export const labelBoxes = (names: Record<string, string>, column: number): LabelBox[] =>
  threads()
    .filter(({ current }) => current)
    .map(({ id, end }) => {
      const lines = labelLines(names[id], column)
      return { id, top: end - (lines - 0.5) * LABEL_LINE, bottom: end + LABEL_LINE / 2 }
    })
