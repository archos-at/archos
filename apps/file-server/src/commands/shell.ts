import { createInterface } from 'node:readline/promises'
import { parseArgs, type ParseArgsOptionsConfig, stripVTControlCharacters, styleText } from 'node:util'
import { languageOfSystem } from '../config/language.ts'
import { wordsFor } from '../config/problem-words.ts'
import { Problem } from '../config/problem.ts'
import { commandWords } from './words.ts'

export type Command = (args: string[]) => Promise<number>

export const language = languageOfSystem()
export const words = commandWords(language)
export const EXIT = { fine: 0, failed: 1, usage: 2, notConnected: 3, notRunning: 4, away: 5, closed: 6 } as const

export const flag = { type: 'boolean' } as const
export const text = { type: 'string' } as const
export const texts = { type: 'string', multiple: true } as const

export const say = (line: string): void => void process.stdout.write(`${line}\n`)
export const complain = (line: string): void => void process.stderr.write(`${line}\n`)
/** Steps back on a screen; in a pipe or a file it is only the text. */
export const quiet = (line: string, stream: NodeJS.WriteStream = process.stdout): string => (line === '' ? '' : styleText('dim', line, { stream }))
export const usage = (what: string): Problem => new Problem('usage', { text: what })

export function told(problem: Pick<Problem, 'kind' | 'details'>): string {
  const { title, hint } = wordsFor(problem, language)
  return `${title}\n${hint}`
}
export const explain = (problem: Pick<Problem, 'kind' | 'details'>): void => complain(told(problem))

export function options<const Options extends ParseArgsOptionsConfig>(args: string[], config: Options, positionals = 0) {
  try {
    const parsed = parseArgs({ args, options: config, allowPositionals: positionals > 0, strict: true })
    if (parsed.positionals.length > positionals) throw usage(words.unknown(parsed.positionals.at(-1)!))
    return parsed
  } catch (error) {
    if (error instanceof Problem) throw error
    throw usage((error as Error).message)
  }
}

/** Ends when the system or the person asks for it. */
export function untilStopped(): AbortSignal {
  const stop = new AbortController()
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => stop.abort())
  return stop.signal
}

export const canAsk = (): boolean => process.stdin.isTTY === true

export async function asked(question: string, completer?: (written: string) => [string[], string]): Promise<string> {
  const line = createInterface({ input: process.stdin, output: process.stderr, completer })
  line.once('SIGINT', () => process.exit(130))
  try {
    return (await line.question(question)).trim()
  } finally {
    line.close()
  }
}

/** `2026-12-28 19:32` in every language: it sorts, and nobody takes the day for the month. */
export function moment(at: string): string {
  const time = new Date(at)
  const two = (value: number): string => String(value).padStart(2, '0')
  return `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())} ${two(time.getHours())}:${two(time.getMinutes())}`
}

export const count = (value: number): string => value.toLocaleString(language)

export function size(bytes: number): string {
  const units = ['B', 'kB', 'MB', 'GB'] as const
  const step = Math.min(units.length - 1, Math.floor(Math.log10(Math.max(bytes, 1)) / 3))
  const value = bytes / 1000 ** step
  return `${value.toLocaleString(language, { maximumFractionDigits: step > 0 && value < 100 ? 1 : 0 })} ${units[step]}`
}

const widthOf = (cell: string): number => stripVTControlCharacters(cell).length

export function table(rows: readonly (readonly string[])[], indent = ''): string {
  const widths = rows.reduce<number[]>((all, row) => row.map((cell, index) => Math.max(all[index] ?? 0, widthOf(cell))).concat(all.slice(row.length)), [])
  return rows.map((row) => `${indent}${row.map((cell, index) => cell + ' '.repeat(widths[index]! - widthOf(cell))).join('  ')}`.trimEnd()).join('\n')
}
