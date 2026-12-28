import { foldedPattern, foldName } from './names.ts'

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

function characterClass(inner: string): string {
  const refused = /^[!^]/.test(inner)
  const members = inner.slice(refused ? 1 : 0).replace(/[\\\]^[]/g, '\\$&')
  return refused ? `[^/${members}]` : `[${members}]`
}

function translate(pattern: string): string {
  let source = ''
  let wording = ''
  const flush = (): void => {
    source += foldedPattern(wording)
    wording = ''
  }
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index] as string
    if (character === '*') {
      flush()
      if (pattern[index + 1] !== '*') source += '[^/]*'
      else {
        while (pattern[index + 1] === '*') index += 1
        if (pattern[index + 1] === '/') {
          source += '(?:[^/]*/)*'
          index += 1
        } else source += '.*'
      }
    } else if (character === '?') {
      flush()
      source += '[^/]'
    } else if (character === '[' && pattern.indexOf(']', index + 2) > 0) {
      flush()
      const end = pattern.indexOf(']', index + 2)
      source += characterClass(pattern.slice(index + 1, end))
      index = end
    } else if (character === '{' && closing(pattern, index, '{', '}') > 0) {
      flush()
      const end = closing(pattern, index, '{', '}')
      source += `(?:${choices(pattern.slice(index + 1, end)).map(translate).join('|')})`
      index = end
    } else wording += character
  }
  flush()
  return source
}

export interface NamePattern {
  /** `path` is relative, with forward slashes. */
  matches(path: string, name: string): boolean
}

/** Without a slash the pattern is about the name, wherever the file lies; with one it is about the way from the start. */
export function namePattern(written: string): NamePattern {
  const pattern = foldName(written.trim()).replace(/^\.\//, '')
  if (pattern === '') throw new BadPattern('The pattern is empty.')
  const anchored = pattern.includes('/')
  let expression: RegExp
  try {
    expression = new RegExp(`^(?:${translate(pattern.replace(/^\/+/, ''))})$`, 'su')
  } catch (error) {
    throw new BadPattern(`The pattern “${written}” cannot be read: ${(error as Error).message}`)
  }
  return { matches: (path, name) => expression.test(foldName(anchored ? path : name)) }
}
