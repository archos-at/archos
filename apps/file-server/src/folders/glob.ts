import { foldName, lettersOf } from './names.ts'

export class BadPattern extends Error {}

function closing(pattern: string, start: number, open: string, close: string): number {
  let depth = 0
  for (let index = start; index < pattern.length; index += 1) {
    if (pattern[index] === open) depth += 1
    else if (pattern[index] === close && --depth === 0) return index
  }
  return -1
}

function choices(inner: string): string[] {
  const parts: string[] = []
  let depth = 0
  let from = 0
  for (let index = 0; index < inner.length; index += 1) {
    if (inner[index] === '{') depth += 1
    else if (inner[index] === '}') depth -= 1
    else if (inner[index] === ',' && depth === 0) {
      parts.push(inner.slice(from, index))
      from = index + 1
    }
  }
  return [...parts, inner.slice(from)]
}

type Takes = (character: string) => boolean

/** A point in a pattern: the character that may stand here, and where it goes on, with it (`then`) or without one (`or`). */
interface Point {
  takes: Takes | null
  then: Point | null
  or: Point[]
}

type Piece = (after: Point) => Point

const one = (takes: Takes): Piece => (after) => ({ takes, then: after, or: [] })
const inTurn = (pieces: readonly Piece[]): Piece => (after) => pieces.reduceRight((next, piece) => piece(next), after)
const either = (ways: readonly Piece[]): Piece => (after) => ({ takes: null, then: null, or: ways.map((way) => way(after)) })
const many = (takes: Takes): Piece => (after) => {
  const point: Point = { takes, then: null, or: [after] }
  point.then = point
  return point
}
const anyFolders: Piece = (after) => {
  const start: Point = { takes: null, then: null, or: [after] }
  start.or.push(inTurn([many(inName), one(isSlash)])(start))
  return start
}

const isSlash: Takes = (character) => character === '/'
const inName: Takes = (character) => character !== '/'
const wordingOf = (folded: string): Piece[] => lettersOf(folded).map((forms) => either(forms.map((form) => inTurn([...form].map((letter) => one((character) => character === letter))))))

function oneOf(inner: string): Takes {
  const refused = /^[!^]/.test(inner)
  const members = inner.slice(refused ? 1 : 0).replace(/[\\\]^[]/g, '\\$&')
  // nosemgrep: javascript.lang.security.audit.detect-non-literal-regexp.detect-non-literal-regexp -- one class of characters, its signs escaped, tried on one character
  const expression = new RegExp(refused ? `[^/${members}]` : `[${members}]`, 'u')
  return (character) => expression.test(character)
}

function piecesOf(pattern: string): Piece[] {
  const pieces: Piece[] = []
  let wording = ''
  const add = (piece: Piece): void => {
    pieces.push(...wordingOf(wording), piece)
    wording = ''
  }
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index] as string
    if (character === '*') {
      if (pattern[index + 1] !== '*') add(many(inName))
      else {
        while (pattern[index + 1] === '*') index += 1
        if (pattern[index + 1] === '/') {
          add(anyFolders)
          index += 1
        } else add(many(() => true))
      }
    } else if (character === '?') add(one(inName))
    else if (character === '[' && pattern.indexOf(']', index + 2) > 0) {
      const end = pattern.indexOf(']', index + 2)
      add(one(oneOf(pattern.slice(index + 1, end))))
      index = end
    } else if (character === '{' && closing(pattern, index, '{', '}') > 0) {
      const end = closing(pattern, index, '{', '}')
      add(either(choices(pattern.slice(index + 1, end)).map((choice) => inTurn(piecesOf(choice)))))
      index = end
    } else wording += character
  }
  return [...pieces, ...wordingOf(wording)]
}

interface Reached {
  points: Point[]
  lost: boolean
  atEnd: boolean
  by: (Reached | undefined)[]
}

const MOST_REMEMBERED = 2000

/** Goes through a name once, at all points of the pattern together: no name and no pattern makes it try again from the start. */
class Matcher {
  readonly #end: Point = { takes: null, then: null, or: [] }
  readonly #first: Point
  readonly #numbers = new Map<Point, number>()
  readonly #remembered = new Map<string, Reached>()
  #start: Reached

  constructor(pattern: string) {
    this.#first = inTurn(piecesOf(pattern))(this.#end)
    this.#start = this.#reach([this.#first])
  }

  matches(name: string): boolean {
    if (this.#remembered.size > MOST_REMEMBERED) {
      this.#remembered.clear()
      this.#start = this.#reach([this.#first])
    }
    let reached = this.#start
    for (let index = 0; index < name.length; index += 1) {
      let code = name.charCodeAt(index)
      if (code >= 0xd800 && code < 0xdc00) {
        code = name.codePointAt(index) as number
        if (code > 0xffff) index += 1
      }
      let next = reached.by[code]
      if (next === undefined) {
        next = this.#after(reached, String.fromCodePoint(code))
        reached.by[code] = next
      }
      if (next.lost) return false
      reached = next
    }
    return reached.atEnd
  }

  #after({ points }: Reached, character: string): Reached {
    return this.#reach(points.flatMap(({ takes, then }) => (takes?.(character) && then ? [then] : [])))
  }

  #reach(from: Point[]): Reached {
    const found = new Set(from)
    for (const { or } of found) for (const point of or) found.add(point)
    const points = [...found].filter((point) => point.takes !== null || point === this.#end)
    const key = points.map((point) => this.#numberOf(point)).sort((a, b) => a - b).join()
    let reached = this.#remembered.get(key)
    if (!reached) {
      reached = { points, lost: points.length === 0, atEnd: found.has(this.#end), by: [] }
      this.#remembered.set(key, reached)
    }
    return reached
  }

  #numberOf(point: Point): number {
    const number = this.#numbers.get(point) ?? this.#numbers.size
    this.#numbers.set(point, number)
    return number
  }
}

export interface NamePattern {
  matches(path: string, name: string): boolean
  /** False for a folder below which no file can match, so that nobody has to open it. `level` 1 lies in the start itself. */
  leadsInto(folder: { name: string; level: number }): boolean
}

function read(pattern: string, written: string): Matcher {
  try {
    return new Matcher(pattern)
  } catch (error) {
    throw new BadPattern(`The pattern “${written}” cannot be read: ${(error as Error).message}`)
  }
}

const SPANS_STEPS = /[{}]|\[[^\]]*\//

export function namePattern(written: string): NamePattern {
  const pattern = foldName(written.trim()).replace(/^\.\//, '')
  if (pattern === '') throw new BadPattern('The pattern is empty.')
  if (!pattern.includes('/')) {
    const matcher = read(pattern, written)
    return { matches: (_, name) => matcher.matches(foldName(name)), leadsInto: () => true }
  }
  const way = pattern.replace(/^\/+/, '')
  const matcher = read(way, written)
  const steps = way.split('/')
  const open = SPANS_STEPS.test(way) ? 0 : steps.findIndex((step) => step.includes('**'))
  const leading = steps.slice(0, open < 0 ? -1 : open).map((step) => read(step, written))
  return {
    matches: (path) => matcher.matches(foldName(path)),
    leadsInto: ({ name, level }) => leading[level - 1]?.matches(foldName(name)) ?? open >= 0,
  }
}
